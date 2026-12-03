import { ThinkingLevel, Type } from '@google/genai';
import {
  clearRuntimeQuotaFallback,
  getActiveModel,
  getAiClient,
  isManualOfflineEnabled,
  isQuotaOrRateLimitError,
  markRuntimeQuotaFallback,
} from './aiService.ts';
import {
  buildOfflineReplies,
  detectLanguageOffline,
  extractDueDateInfo,
  extractTimeLabel,
} from './offlineEngine.ts';
import {
  addDaysToIso,
  formatDueDateStatus,
  normalizeTodayIso,
} from '../lib/dateUtils.ts';
import type {
  DailySocialReport,
  DashboardSnapshot,
  Friend,
  FriendQAResponse,
  MediaCategory,
  MemoryItem,
  Message,
  MessageLanguage,
  MessageUrgency,
  Platform,
  ReplySuggestionsResponse,
  UserStyleProfile,
} from '../types/socialmate.ts';

function buildOptionalThinkingConfig(model: string) {
  if (model.startsWith('gemini-4')) {
    return { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } };
  }
  return {};
}

function parseJsonOrThrow<T>(rawText: string | undefined, contextLabel: string): T {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) {
    throw new Error(`Empty response returned by Gemini during ${contextLabel}.`);
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new Error(`Invalid JSON structure returned by Gemini during ${contextLabel}.`);
  }
}

export interface MessageAnalysisResult {
  urgency: MessageUrgency;
  needsReply: boolean;
  language: MessageLanguage;
  aiSummary: string;
  suggestedAction: string;
  detectedCommitment: string | null;
}

function offlineAnalyzeMessage(content: string, friend: Friend, platform: Platform): MessageAnalysisResult {
  const language = detectLanguageOffline(content);
  const lower = content.toLowerCase();
  const hasUrgent = /(urgent|asap|tomorrow|naalaiku|morning|demo|deadline|stopped working|marakkatha|today|4 pm|9:30)/i.test(lower);
  const hasRequest = /(bring|kondu var|send|share|buy|vaangitu|call|push|submit|remind|\?)/i.test(lower);
  const urgency: MessageUrgency = hasUrgent && hasRequest ? 'urgent' : hasRequest || hasUrgent ? 'important' : 'casual';
  return {
    urgency,
    needsReply: hasRequest || urgency !== 'casual',
    language,
    aiSummary: `${friend.name} sent a ${urgency} ${language} message on ${platform}.`,
    suggestedAction: hasRequest ? `Follow up on ${friend.name}'s request and send a reply.` : `Reply to ${friend.name} when free.`,
    detectedCommitment: hasRequest ? content.slice(0, 90) : null,
  };
}

export async function analyzeIncomingMessage(params: {
  content: string;
  platform: Platform;
  friend: Friend;
}): Promise<MessageAnalysisResult> {
  if (isManualOfflineEnabled()) {
    return offlineAnalyzeMessage(params.content, params.friend, params.platform);
  }

  try {
    const ai = getAiClient();
    const model = getActiveModel();
    const prompt = [
      `Analyze this incoming message for SOCIALMATE.`,
      `Friend: ${params.friend.name} (${params.friend.circle}, priority ${params.friend.priorityScore}/5)`,
      `Platform: ${params.platform}`,
      `Message: "${params.content.slice(0, 3000)}"`,
      `Understand English, Tamil, and Tanglish. Classify urgency ("urgent", "important", or "casual"), whether a reply is needed, detected language, concise 1-sentence summary, practical next action, and any explicit promise/request (or empty string). Never invent facts.`,
    ].join('\n');

    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction:
          'You are SOCIALMATE Smart Message Intelligence. Be concise, accurate, and fluent in English, Tamil, and Tanglish.',
        ...buildOptionalThinkingConfig(model),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            urgency: { type: Type.STRING, description: 'One of: urgent, important, casual' },
            needsReply: { type: Type.BOOLEAN },
            language: { type: Type.STRING, description: 'One of: English, Tamil, Tanglish' },
            aiSummary: { type: Type.STRING },
            suggestedAction: { type: Type.STRING },
            detectedCommitment: { type: Type.STRING },
          },
          required: ['urgency', 'needsReply', 'language', 'aiSummary', 'suggestedAction', 'detectedCommitment'],
        },
      },
    });

    clearRuntimeQuotaFallback();
    const parsed = parseJsonOrThrow<{
      urgency: string;
      needsReply: boolean;
      language: string;
      aiSummary: string;
      suggestedAction: string;
      detectedCommitment: string;
    }>(response.text, 'message analysis');

    const urgency: MessageUrgency =
      parsed.urgency === 'urgent' || parsed.urgency === 'important' ? parsed.urgency : 'casual';
    const language: MessageLanguage =
      parsed.language === 'Tamil' || parsed.language === 'Tanglish' ? parsed.language : 'English';

    return {
      urgency,
      needsReply: Boolean(parsed.needsReply),
      language,
      aiSummary: parsed.aiSummary.trim(),
      suggestedAction: parsed.suggestedAction.trim(),
      detectedCommitment: parsed.detectedCommitment?.trim() || null,
    };
  } catch (err) {
    if (isQuotaOrRateLimitError(err)) {
      markRuntimeQuotaFallback('AI limit reached (429)');
      return offlineAnalyzeMessage(params.content, params.friend, params.platform);
    }
    throw err;
  }
}

export async function generatePersonalizedReplies(params: {
  message: Message;
  friend: Friend;
  recentHistory: Message[];
  styleProfile: UserStyleProfile;
  targetLanguage?: MessageLanguage;
}): Promise<ReplySuggestionsResponse> {
  const buildFallback = (): ReplySuggestionsResponse => {
    const lang = params.targetLanguage ?? detectLanguageOffline(params.message.content);
    const { dayLabel } = extractDueDateInfo(params.message.content);
    const dueTime = extractTimeLabel(params.message.content);
    return {
      languageDetected: lang,
      contextNote: 'Generated locally in Offline Mode matching sender language.',
      drafts: buildOfflineReplies({
        friendName: params.friend.name,
        language: lang,
        itemName: '',
        eventContext: '',
        dayLabel,
        dueTime,
        isRequest: params.message.needsReply,
      }),
    };
  };

  if (isManualOfflineEnabled()) {
    return buildFallback();
  }

  try {
    const ai = getAiClient();
    const model = getActiveModel();
    const historyLines = params.recentHistory
      .slice(0, 4)
      .map((m) => `[${m.direction === 'incoming' ? params.friend.name : 'You'}]: ${m.content}`)
      .join('\n');

    const langDirective = params.targetLanguage
      ? `Write all 4 drafts in ${params.targetLanguage}.`
      : `Match the incoming message's language (English, Tamil, or Tanglish).`;

    const prompt = [
      `Draft 4 natural replies for ${params.styleProfile.displayName} (slang: ${params.styleProfile.usualSlang}; tone: ${params.styleProfile.defaultTone}).`,
      `Friend: ${params.friend.name} (${params.friend.circle}).`,
      historyLines ? `Recent context:\n${historyLines}` : '',
      `Incoming (${params.message.platform}): "${params.message.content}"`,
      `${langDirective} Provide tones: Short, Funny, Professional, Friendly.`,
    ]
      .filter(Boolean)
      .join('\n');

    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction:
          'You are SOCIALMATE Reply Assistant. Write concise, authentic replies in English, Tamil, or Tanglish.',
        ...buildOptionalThinkingConfig(model),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            languageDetected: { type: Type.STRING },
            contextNote: { type: Type.STRING },
            drafts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  tone: { type: Type.STRING },
                  text: { type: Type.STRING },
                  whyItFits: { type: Type.STRING },
                },
                required: ['tone', 'text', 'whyItFits'],
              },
            },
          },
          required: ['languageDetected', 'contextNote', 'drafts'],
        },
      },
    });

    clearRuntimeQuotaFallback();
    return parseJsonOrThrow<ReplySuggestionsResponse>(response.text, 'reply generation');
  } catch (err) {
    if (isQuotaOrRateLimitError(err)) {
      markRuntimeQuotaFallback('AI limit reached (429)');
      return buildFallback();
    }
    throw err;
  }
}

export async function answerFriendQuestion(params: {
  question: string;
  friend: Friend;
  messages: Message[];
  memories: MemoryItem[];
}): Promise<FriendQAResponse> {
  const localFallback = (): FriendQAResponse => {
    const ev: string[] = [];
    if (params.messages.length > 0) {
      ev.push(`Latest message (${params.messages[0].platform}): "${params.messages[0].content}"`);
    }
    if (params.memories.length > 0) {
      ev.push(`Stored ${params.memories[0].category}: ${params.memories[0].title}`);
    }
    if (ev.length === 0 && !params.friend.notes) {
      return {
        answer: `I don't have enough information yet about ${params.friend.name} to answer that.`,
        evidenceUsed: [],
        missingInformation: 'No messages or memory notes recorded yet.',
      };
    }
    return {
      answer: `Based on stored records for ${params.friend.name} (${params.friend.circle}): ${params.friend.notes || 'Topics: ' + (params.friend.topics.join(', ') || 'none')}. ${ev[0] ?? ''}`.trim(),
      evidenceUsed: ev,
      missingInformation: 'Offline mode summary — ask again when AI is online for deeper Q&A.',
    };
  };

  if (isManualOfflineEnabled()) {
    return localFallback();
  }

  try {
    const ai = getAiClient();
    const model = getActiveModel();
    const messageLog =
      params.messages
        .slice(0, 15)
        .map((m) => `- [${m.timestamp.slice(0, 10)} · ${m.platform} · ${m.direction}]: "${m.content}"`)
        .join('\n') || '- No conversations recorded yet.';
    const memoryLog =
      params.memories
        .map((mem) => `- [${mem.category} · ${mem.status}]: ${mem.title} — ${mem.details}`)
        .join('\n') || '- No memory items yet.';

    const prompt = [
      `Answer the user's question STRICTLY from the stored records below. If insufficient evidence exists, begin with "I don't have enough information yet." Never invent personal details.`,
      `Friend: ${params.friend.name} (${params.friend.circle}, style: ${params.friend.communicationStyle || 'none'}, topics: ${params.friend.topics.join(', ') || 'none'}, notes: ${params.friend.notes || 'none'})`,
      `Messages:\n${messageLog}`,
      `Memories:\n${memoryLog}`,
      `Question: "${params.question}"`,
    ].join('\n');

    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction:
          'You are SOCIALMATE Friend Intelligence. STRICT EVIDENCE ONLY. Never invent personal details.',
        ...buildOptionalThinkingConfig(model),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            answer: { type: Type.STRING },
            evidenceUsed: { type: Type.ARRAY, items: { type: Type.STRING } },
            missingInformation: { type: Type.STRING },
          },
          required: ['answer', 'evidenceUsed', 'missingInformation'],
        },
      },
    });

    clearRuntimeQuotaFallback();
    const parsed = parseJsonOrThrow<{
      answer: string;
      evidenceUsed: string[];
      missingInformation: string;
    }>(response.text, 'friend Q&A');

    return {
      answer: parsed.answer.trim(),
      evidenceUsed: Array.isArray(parsed.evidenceUsed) ? parsed.evidenceUsed : [],
      missingInformation: parsed.missingInformation?.trim() || null,
    };
  } catch (err) {
    if (isQuotaOrRateLimitError(err)) {
      markRuntimeQuotaFallback('AI limit reached (429)');
      return localFallback();
    }
    throw err;
  }
}

export interface MediaAnalysisResult {
  category: MediaCategory;
  worthWatching: boolean;
  timeSavedMinutes: number;
  suggestedEmojis: string[];
  suggestedComment: string;
  suggestedStoryReply: string;
  aiNote: string;
}

export async function analyzeSharedMedia(params: {
  platform: Platform;
  mediaType: 'Reel' | 'Story' | 'Post' | 'Note';
  title: string;
  caption: string;
  friendName: string | null;
  styleProfile: UserStyleProfile;
}): Promise<MediaAnalysisResult> {
  const localFallback = (): MediaAnalysisResult => {
    const lower = `${params.title} ${params.caption}`.toLowerCase();
    const isEdu = /(tutorial|coding|ai|exam|interview|project|demo|explain|learn)/i.test(lower);
    const isFunny = /(meme|funny|joke|lol|comedy|prank)/i.test(lower);
    const category: MediaCategory = isEdu ? 'educational' : isFunny ? 'funny' : 'casual';
    return {
      category,
      worthWatching: isEdu,
      timeSavedMinutes: isEdu ? 6 : 12,
      suggestedEmojis: isEdu ? ['💡', '🔥', '🙌'] : isFunny ? ['😂', '🤣', '👌'] : ['👍', '✨', '🙌'],
      suggestedComment: isEdu ? 'Super helpful breakdown, thanks for sharing!' : 'Haha nice one!',
      suggestedStoryReply: isEdu ? 'Saving this for later, super useful!' : 'Looks awesome!',
      aiNote: isEdu
        ? 'Educational topic worth a quick look without scrolling the feed.'
        : 'Light casual content — quick reaction is enough so you stay focused.',
    };
  };

  if (isManualOfflineEnabled()) {
    return localFallback();
  }

  try {
    const ai = getAiClient();
    const model = getActiveModel();
    const prompt = [
      `Analyze this shared ${params.platform} ${params.mediaType} so the user avoids scrolling.`,
      `Shared by: ${params.friendName ?? 'Social feed'}`,
      `Title: ${params.title}`,
      `Caption: ${params.caption}`,
      `User style: ${params.styleProfile.preferredLanguage}, slang: ${params.styleProfile.usualSlang}`,
      `Classify category as one of: funny, educational, important, casual.`,
    ].join('\n');

    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction:
          'You are SOCIALMATE Media Intelligence. Help users avoid doomscrolling with crisp summaries and reactions.',
        ...buildOptionalThinkingConfig(model),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            category: { type: Type.STRING },
            worthWatching: { type: Type.BOOLEAN },
            timeSavedMinutes: { type: Type.INTEGER },
            suggestedEmojis: { type: Type.ARRAY, items: { type: Type.STRING } },
            suggestedComment: { type: Type.STRING },
            suggestedStoryReply: { type: Type.STRING },
            aiNote: { type: Type.STRING },
          },
          required: [
            'category',
            'worthWatching',
            'timeSavedMinutes',
            'suggestedEmojis',
            'suggestedComment',
            'suggestedStoryReply',
            'aiNote',
          ],
        },
      },
    });

    clearRuntimeQuotaFallback();
    const parsed = parseJsonOrThrow<MediaAnalysisResult>(response.text, 'media analysis');
    const category: MediaCategory =
      parsed.category === 'funny' ||
      parsed.category === 'educational' ||
      parsed.category === 'important'
        ? parsed.category
        : 'casual';

    return {
      category,
      worthWatching: Boolean(parsed.worthWatching),
      timeSavedMinutes: Math.max(3, Math.min(30, Number(parsed.timeSavedMinutes) || 10)),
      suggestedEmojis:
        Array.isArray(parsed.suggestedEmojis) && parsed.suggestedEmojis.length > 0
          ? parsed.suggestedEmojis.slice(0, 4)
          : ['👍', '🙌', '✨'],
      suggestedComment: parsed.suggestedComment.trim(),
      suggestedStoryReply: parsed.suggestedStoryReply.trim(),
      aiNote: parsed.aiNote.trim(),
    };
  } catch (err) {
    if (isQuotaOrRateLimitError(err)) {
      markRuntimeQuotaFallback('AI limit reached (429)');
      return localFallback();
    }
    throw err;
  }
}

export async function generateDailySocialReport(
  snapshot: DashboardSnapshot,
  clientToday?: string
): Promise<DailySocialReport> {
  const today = normalizeTodayIso(clientToday);
  const tomorrow = addDaysToIso(today, 1);
  const incoming = snapshot.messages.filter((m) => m.direction === 'incoming');
  const openTasks = snapshot.tasks.filter((t) => !t.completed);
  const pendingMems = snapshot.memories.filter((m) => m.status === 'pending');

  const describeDate = (dueDate: string | null | undefined, dueTime?: string) => {
    const status = formatDueDateStatus(dueDate, today);
    const parts = [
      status.label || null,
      dueDate || null,
      dueTime || null,
    ].filter(Boolean);
    return parts.join(' · ');
  };

  const localFallback = (): DailySocialReport => ({
    generatedAt: new Date().toISOString(),
    whoMessaged: Array.from(new Set(incoming.map((m) => `${m.friendName ?? 'Contact'} (${m.platform})`))),
    whatTheySaid: incoming.slice(0, 6).map((m) => ({
      sender: m.friendName ?? 'Contact',
      platform: m.platform,
      summary: m.aiSummary || m.content.slice(0, 120),
    })),
    messagesNeedingReplies: incoming
      .filter((m) => m.needsReply && !m.replied)
      .map((m) => ({
        sender: m.friendName ?? 'Contact',
        urgency: m.urgency,
        reason: m.suggestedAction || m.aiSummary || 'Pending reply',
      })),
    requestsMade: incoming
      .filter((m) => m.detectedCommitment)
      .map((m) => `${m.friendName ?? 'Contact'}: ${m.detectedCommitment}`),
    pendingPromisesAndTasks: [
      ...openTasks.map((t) => `${t.title} (${describeDate(t.dueDate, t.dueTime)})`),
      ...pendingMems.map((m) => `${m.title}${m.dueDate ? ` (${describeDate(m.dueDate)})` : ''}`),
    ].slice(0, 8),
    importantConversations: incoming
      .filter((m) => m.urgency !== 'casual')
      .map((m) => `${m.friendName ?? 'Contact'} on ${m.platform}: ${m.aiSummary || m.content.slice(0, 90)}`),
    tomorrowActionPlan: openTasks
      .slice(0, 5)
      .map((t) => `${t.title} (${describeDate(t.dueDate, t.dueTime)})`),
  });

  if (isManualOfflineEnabled()) {
    return localFallback();
  }

  try {
    const ai = getAiClient();
    const model = getActiveModel();
    const prompt = [
      `Generate a concise 7-section Daily Social Report strictly from stored SOCIALMATE data.`,
      `Today's date: ${today}. Tomorrow's date: ${tomorrow}.`,
      `CRITICAL DATE RULES: Any task or commitment with a date before ${today} MUST be clearly marked OVERDUE (never call it upcoming). For birthdays and deadlines, use the exact precomputed "in N days" count provided below (today = 0, tomorrow = 1).`,
      `Incoming Messages:\n${incoming.map((m) => `- ${m.friendName} (${m.platform}, ${m.urgency}, replied=${m.replied}): "${m.content}"`).join('\n') || '- None'}`,
      `Pending Memories:\n${pendingMems.map((m) => `- [${m.category}] ${m.title} (${m.dueDate ? describeDate(m.dueDate) : 'no date'})`).join('\n') || '- None'}`,
      `Open Tasks:\n${openTasks.map((t) => `- [${t.priority}] ${t.title} (${describeDate(t.dueDate, t.dueTime)})`).join('\n') || '- None'}`,
    ].join('\n');

    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction:
          'You are SOCIALMATE Daily Social Report Agent. Produce an accurate, grounded 7-section summary.',
        ...buildOptionalThinkingConfig(model),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            whoMessaged: { type: Type.ARRAY, items: { type: Type.STRING } },
            whatTheySaid: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  sender: { type: Type.STRING },
                  platform: { type: Type.STRING },
                  summary: { type: Type.STRING },
                },
                required: ['sender', 'platform', 'summary'],
              },
            },
            messagesNeedingReplies: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  sender: { type: Type.STRING },
                  urgency: { type: Type.STRING },
                  reason: { type: Type.STRING },
                },
                required: ['sender', 'urgency', 'reason'],
              },
            },
            requestsMade: { type: Type.ARRAY, items: { type: Type.STRING } },
            pendingPromisesAndTasks: { type: Type.ARRAY, items: { type: Type.STRING } },
            importantConversations: { type: Type.ARRAY, items: { type: Type.STRING } },
            tomorrowActionPlan: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: [
            'whoMessaged',
            'whatTheySaid',
            'messagesNeedingReplies',
            'requestsMade',
            'pendingPromisesAndTasks',
            'importantConversations',
            'tomorrowActionPlan',
          ],
        },
      },
    });

    clearRuntimeQuotaFallback();
    const parsed = parseJsonOrThrow<Omit<DailySocialReport, 'generatedAt'>>(
      response.text,
      'daily social report'
    );
    return { ...parsed, generatedAt: new Date().toISOString() };
  } catch (err) {
    if (isQuotaOrRateLimitError(err)) {
      markRuntimeQuotaFallback('AI limit reached (429)');
      return localFallback();
    }
    throw err;
  }
}

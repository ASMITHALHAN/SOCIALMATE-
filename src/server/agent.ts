import {
  type Content,
  type FunctionDeclaration,
  type Part,
  ThinkingLevel,
  Type,
} from '@google/genai';
import {
  createFriend,
  createMemory,
  createMessage,
  createTask,
  findFriendByName,
  getDashboardSnapshot,
  getPendingOverview,
  getStyleProfile,
  searchAllStoredData,
  updateFriend,
  updateMessageAnalysis,
} from './db.ts';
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
  isGeneralGoalPrompt,
  runOfflineGeneralGoal,
  runOfflineHandleChat,
} from './offlineEngine.ts';
import {
  addDaysToIso,
  extractReplyDirectiveTarget,
  extractSenderFromChatText,
  formatDueDateStatus,
  normalizeTodayIso,
} from '../lib/dateUtils.ts';
import type {
  AgentStep,
  AgentToolName,
  Friend,
  FriendCircle,
  HandleItAnalysis,
  HandleItFriendUpdate,
  HandleItResult,
  MemoryCategory,
  MessageLanguage,
  MessageUrgency,
  PendingApprovalAction,
  Platform,
  ProactiveBriefing,
  ReplyApprovalDraft,
  TaskItem,
} from '../types/socialmate.ts';

const VALID_PLATFORMS = new Set<Platform>(['WhatsApp', 'Instagram', 'Snapchat', 'LinkedIn']);
const VALID_CIRCLES = new Set<FriendCircle>([
  'Family',
  'Close Friend',
  'College Teammate',
  'Classmate',
  'Professional',
]);
const VALID_CATEGORIES = new Set<MemoryCategory>([
  'Promise',
  'Birthday',
  'Plan',
  'Important Date',
  'Friend Request',
  'Note',
]);

function buildOptionalThinkingConfig(model: string) {
  if (model.startsWith('gemini-4')) {
    return { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } };
  }
  return {};
}

function makeStepId(): string {
  return `step_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function normalizePlatform(raw: unknown): Platform {
  const s = String(raw || '').trim();
  if (VALID_PLATFORMS.has(s as Platform)) return s as Platform;
  const lower = s.toLowerCase();
  if (lower.includes('insta')) return 'Instagram';
  if (lower.includes('snap')) return 'Snapchat';
  if (lower.includes('link')) return 'LinkedIn';
  return 'WhatsApp';
}

function resolveDueDate(raw: unknown, clientToday?: string): string {
  const s = String(raw || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const lower = s.toLowerCase();
  const today = normalizeTodayIso(clientToday);
  if (lower.includes('tomorrow') || lower.includes('naalaiku')) {
    return addDaysToIso(today, 1);
  }
  return today;
}

/**
 * Local-only tools (0 AI calls per tool execution!) for Call 1 planning.
 */
const LOCAL_AGENT_TOOLS: FunctionDeclaration[] = [
  {
    name: 'save_task',
    description:
      'Save a concrete actionable task into SQLite Tasks & Reminders (e.g. "Bring extra laptop charger (hackathon demo)").',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Clear task title.' },
        dueDate: { type: Type.STRING, description: 'ISO date YYYY-MM-DD.' },
        dueTime: { type: Type.STRING, description: 'Optional time label like "9:30 AM" or "4:00 PM".' },
        priority: { type: Type.STRING, description: 'One of: high, medium, low.' },
        friendName: { type: Type.STRING, description: 'Related friend name.' },
        source: { type: Type.STRING, description: 'Source label, e.g. WhatsApp from Ravi.' },
      },
      required: ['title', 'dueDate'],
    },
  },
  {
    name: 'set_reminder',
    description:
      'Create a timed reminder in Tasks & Reminders (e.g. "8:00 PM tonight" or "7:30 AM tomorrow"). Call twice if both a prep-night reminder and a morning reminder help.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Clear reminder text.' },
        dueDate: { type: Type.STRING, description: 'ISO date YYYY-MM-DD.' },
        dueTime: { type: Type.STRING, description: 'Reminder time like "8:00 PM tonight" or "7:30 AM tomorrow".' },
        friendName: { type: Type.STRING, description: 'Related contact name.' },
      },
      required: ['title', 'dueDate', 'dueTime'],
    },
  },
  {
    name: 'save_memory',
    description:
      'Save a long-term promise, birthday, plan, important date, or friend request to Personal Memory.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          description: 'One of: Promise, Birthday, Plan, Important Date, Friend Request, Note.',
        },
        title: { type: Type.STRING },
        details: { type: Type.STRING },
        dueDate: { type: Type.STRING, description: 'Optional ISO date YYYY-MM-DD.' },
        friendName: { type: Type.STRING },
      },
      required: ['category', 'title', 'details'],
    },
  },
  {
    name: 'update_friend_profile',
    description:
      'Update or create the friend profile using STRICTLY observed facts from this message (topics, style, factual note). Never invent personal details.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING },
        platform: { type: Type.STRING },
        circle: { type: Type.STRING },
        communicationStyle: { type: Type.STRING },
        addTopics: { type: Type.ARRAY, items: { type: Type.STRING } },
        appendNote: { type: Type.STRING },
      },
      required: ['name'],
    },
  },
  {
    name: 'search_memory',
    description: 'Search stored friends, messages, tasks, and memories locally.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING },
        friendName: { type: Type.STRING },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_pending_tasks',
    description: 'Get all current overdue tasks, upcoming tasks, unreplied messages, and open learning goals.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        includeOverdueOnly: { type: Type.BOOLEAN },
      },
    },
  },
];

/**
 * UNIFIED "HANDLE IT" AGENT FLOW
 * - Uses AT MOST 2 Gemini calls per goal (max 3 visible steps).
 * - All database tools run locally in code (0 AI calls).
 * - Automatically detects 429 / RESOURCE_EXHAUSTED and falls back to offlineEngine.ts
 *   with friendly notice: "AI limit reached, switching to offline mode".
 */
export async function handleWithAgent(params: {
  text: string;
  friendName?: string;
  platform?: Platform;
  forceOffline?: boolean;
  clientToday?: string;
}): Promise<HandleItResult> {
  const rawInputText = params.text.trim();
  const platform = normalizePlatform(params.platform);
  const rawFriendName = (params.friendName ?? '').trim();
  const today = normalizeTodayIso(params.clientToday);
  const tomorrow = addDaysToIso(today, 1);

  // Fast path: manual offline toggle, forceOffline flag, or missing key
  const noKey =
    !process.env.GEMINI_API_KEY ||
    process.env.GEMINI_API_KEY.trim() === '' ||
    process.env.GEMINI_API_KEY === 'MY_GEMINI_API_KEY';

  if (params.forceOffline || isManualOfflineEnabled() || noKey) {
    const notice = params.forceOffline
      ? 'Offline mode selected — handled locally with rule-based engine.'
      : isManualOfflineEnabled()
        ? 'Offline mode active in Settings — handled locally.'
        : 'AI limit reached, switching to offline mode';
    return runOfflineHandleChat({
      text: rawInputText,
      friendName: rawFriendName,
      platform,
      notice,
      clientToday: today,
    });
  }

  // General goal / question / command / reply-directive path -> True 2-call Gemini Function-Calling Agent!
  if (isGeneralGoalPrompt(rawInputText)) {
    return handleGeneralGoalOnline(rawInputText, today);
  }

  // Incoming chat path: auto-detect sender if pasted as "Priya sent: ..." or "Ravi: ..."
  const knownFriendNames = getDashboardSnapshot().friends.map((f) => f.name);
  const extractedSender = extractSenderFromChatText(rawInputText, knownFriendNames);
  const friendName =
    rawFriendName && rawFriendName.toLowerCase() !== 'friend'
      ? rawFriendName
      : extractedSender.senderName || 'Friend';
  const inputText = extractedSender.senderName ? extractedSender.cleanedText : rawInputText;

  // Incoming chat / message workflow -> AT MOST 2 Gemini calls (Call 1: Plan & Pick Local Tools, Call 2: Analysis + 4 Replies)
  const model = getActiveModel();
  const styleProfile = getStyleProfile();

  const steps: AgentStep[] = [];
  const tomorrowsWork: TaskItem[] = [];
  const reminders: TaskItem[] = [];
  let friendUpdate: HandleItFriendUpdate | null = null;
  let geminiCallsUsed = 0;

  let existingFriend: Friend | null = findFriendByName(friendName);

  // STEP 1 (Gemini Call #1): Plan & select local DB tools in one shot
  const call1Start = Date.now();
  let plannedCalls: { name?: string; args?: Record<string, unknown> }[] = [];

  try {
    const ai = getAiClient();
    geminiCallsUsed += 1;

    const planPrompt = [
      `Today is ${today}. Tomorrow is ${tomorrow}.`,
      `Incoming ${platform} message from ${friendName}:`,
      `"${inputText.slice(0, 2500)}"`,
      existingFriend
        ? `Existing friend record: ${existingFriend.name} (${existingFriend.circle}), topics: ${existingFriend.topics.join(', ') || 'none'}.`
        : `No existing friend record for ${friendName} yet.`,
      ``,
      `Call all needed local tools in this single turn:`,
      `1. If there is a request, promise, or deadline (English/Tamil/Tanglish like "kondu varriya", "bring", "naalaiku", "tomorrow", "9:30 AM"), call save_task with a clear title, dueDate, and dueTime, AND call save_memory.`,
      `2. For a tomorrow morning task or urgent errand, call set_reminder twice: e.g. one for "8:00 PM tonight" (${today}) to pack/prepare and one for "7:30 AM tomorrow" (${tomorrow}).`,
      `3. Call update_friend_profile for ${friendName} with strictly observed topics/style/factual note from this text (never invent facts).`,
      `Do NOT write reply drafts yet — just invoke the local storage tools now.`,
    ].join('\n');

    const call1Res = await ai.models.generateContent({
      model,
      contents: planPrompt,
      config: {
        systemInstruction:
          'You are SOCIALMATE Agent Planner. Pick all required local database tool calls accurately in a single turn. Understand English, Tamil, and Tanglish fluently.',
        tools: [{ functionDeclarations: LOCAL_AGENT_TOOLS }],
        ...buildOptionalThinkingConfig(model),
      },
    });

    clearRuntimeQuotaFallback();
    plannedCalls = (call1Res.functionCalls ?? []).map((fc) => ({
      name: fc.name,
      args: (fc.args ?? {}) as Record<string, unknown>,
    }));

    steps.push({
      id: makeStepId(),
      stepNumber: 1,
      kind: 'thinking',
      label: `Analysed chat & planned ${plannedCalls.length} local tool action${plannedCalls.length === 1 ? '' : 's'}`,
      input: { friendName, platform, model },
      output: { toolsSelected: plannedCalls.map((c) => c.name) },
      status: 'completed',
      durationMs: Date.now() - call1Start,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.warn(
      '[SOCIALMATE Agent Call 1 fallback]',
      model,
      err instanceof Error ? err.message.slice(0, 220) : String(err).slice(0, 220)
    );
    if (isQuotaOrRateLimitError(err)) {
      markRuntimeQuotaFallback('AI limit reached (429)');
      return runOfflineHandleChat({
        text: inputText,
        friendName,
        platform,
        notice: 'AI limit reached, switching to offline mode',
        clientToday: today,
      });
    }
    // Any other transient network error -> still protect user with offline engine
    return runOfflineHandleChat({
      text: inputText,
      friendName,
      platform,
      notice: 'AI temporarily unavailable — switched to offline mode so your message is still handled.',
      clientToday: today,
    });
  }

  // Ensure friend exists locally before running tool writes
  let createdFriend = false;
  if (!existingFriend) {
    const langGuess = detectLanguageOffline(inputText);
    existingFriend = createFriend({
      name: friendName,
      handle: '',
      platform,
      circle: 'Close Friend',
      priorityScore: 4,
      communicationStyle: langGuess === 'Tanglish' ? 'Casual Tanglish' : langGuess,
      topics: [],
      notes: `Added from ${platform} chat.`,
    });
    createdFriend = true;
  }

  // Save incoming message locally (0 AI calls)
  const offlineLangGuess = detectLanguageOffline(inputText);
  const savedMessage = createMessage({
    friendId: existingFriend.id,
    platform,
    direction: 'incoming',
    content: inputText,
    urgency: 'important',
    needsReply: true,
    replied: false,
    language: offlineLangGuess,
    aiSummary: '',
    suggestedAction: '',
    detectedCommitment: null,
  });

  // STEP 2 (Local Execution — 0 Gemini calls): Run every tool selected by Call 1
  for (const call of plannedCalls) {
    const toolName = call.name as AgentToolName;
    const args = call.args ?? {};
    const tTool = Date.now();

    if (toolName === 'save_task') {
      const title = String(args.title || '').trim();
      if (!title) continue;
      const dueDate = resolveDueDate(args.dueDate || tomorrow, today);
      const dueTime = String(args.dueTime || extractTimeLabel(inputText) || '').trim();
      const rawPrio = String(args.priority || 'high').toLowerCase();
      const priority: 'high' | 'medium' | 'low' =
        rawPrio === 'high' || rawPrio === 'low' ? rawPrio : 'medium';

      const task = createTask({
        friendId: existingFriend.id,
        title,
        dueDate,
        dueTime,
        isReminder: false,
        priority,
        source: String(args.source || `${platform} from ${existingFriend.name}`).trim(),
      });
      tomorrowsWork.push(task);

      steps.push({
        id: makeStepId(),
        stepNumber: 2,
        kind: 'tool_call',
        label: `Saved task: "${task.title}" (due ${task.dueDate}${task.dueTime ? ` ${task.dueTime}` : ''})`,
        toolName: 'save_task',
        input: args,
        output: { ok: true, taskId: task.id, dueDate: task.dueDate, dueTime: task.dueTime },
        status: 'completed',
        durationMs: Date.now() - tTool,
        timestamp: new Date().toISOString(),
      });
    } else if (toolName === 'set_reminder') {
      const title = String(args.title || '').trim();
      if (!title) continue;
      const dueDate = resolveDueDate(args.dueDate || today, today);
      const dueTime = String(args.dueTime || '8:00 PM tonight').trim();

      const rem = createTask({
        friendId: existingFriend.id,
        title,
        dueDate,
        dueTime,
        isReminder: true,
        priority: 'high',
        source: `Auto-Reminder · ${existingFriend.name}`,
      });
      reminders.push(rem);

      steps.push({
        id: makeStepId(),
        stepNumber: 2,
        kind: 'tool_call',
        label: `Set reminder: "${rem.title}" (${rem.dueTime})`,
        toolName: 'set_reminder',
        input: args,
        output: { ok: true, reminderId: rem.id, dueDate: rem.dueDate, dueTime: rem.dueTime },
        status: 'completed',
        durationMs: Date.now() - tTool,
        timestamp: new Date().toISOString(),
      });
    } else if (toolName === 'save_memory') {
      const title = String(args.title || '').trim();
      if (!title) continue;
      const rawCat = String(args.category || 'Friend Request').trim();
      const category: MemoryCategory = VALID_CATEGORIES.has(rawCat as MemoryCategory)
        ? (rawCat as MemoryCategory)
        : 'Friend Request';
      const mem = createMemory({
        friendId: existingFriend.id,
        category,
        title,
        details: String(args.details || inputText.slice(0, 180)).trim(),
        dueDate: args.dueDate ? resolveDueDate(args.dueDate, today) : null,
        source: `${platform} · SocialMate Agent`,
      });
      steps.push({
        id: makeStepId(),
        stepNumber: 2,
        kind: 'tool_call',
        label: `Saved ${category.toLowerCase()} to memory: "${mem.title}"`,
        toolName: 'save_memory',
        input: args,
        output: { ok: true, memoryId: mem.id },
        status: 'completed',
        durationMs: Date.now() - tTool,
        timestamp: new Date().toISOString(),
      });
    } else if (toolName === 'update_friend_profile') {
      const prevFriend: Friend = existingFriend;
      const addTopics = Array.isArray(args.addTopics)
        ? args.addTopics.map((t) => String(t).trim()).filter(Boolean)
        : [];
      const seen = new Set<string>(prevFriend.topics.map((t) => t.toLowerCase()));
      const newlyAdded: string[] = addTopics.filter((t) => !seen.has(t.toLowerCase()));
      const mergedTopics: string[] = [...prevFriend.topics, ...newlyAdded].slice(0, 12);

      const appendNote = args.appendNote ? String(args.appendNote).trim() : '';
      const mergedNotes: string =
        appendNote && !prevFriend.notes.includes(appendNote)
          ? [prevFriend.notes, appendNote].filter(Boolean).join(' · ')
          : prevFriend.notes;

      const styleVal = args.communicationStyle ? String(args.communicationStyle).trim() : '';
      const circleRaw = String(args.circle || '').trim();
      const circle: FriendCircle = VALID_CIRCLES.has(circleRaw as FriendCircle)
        ? (circleRaw as FriendCircle)
        : prevFriend.circle;

      existingFriend =
        updateFriend(prevFriend.id, {
          circle,
          communicationStyle: styleVal || prevFriend.communicationStyle,
          topics: mergedTopics,
          notes: mergedNotes,
        }) ?? prevFriend;

      friendUpdate = {
        friendId: existingFriend.id,
        friendName: existingFriend.name,
        created: createdFriend,
        addedTopics: newlyAdded,
        updatedStyle: styleVal || null,
        addedNote: appendNote || null,
      };

      steps.push({
        id: makeStepId(),
        stepNumber: 2,
        kind: 'tool_call',
        label: `Updated ${existingFriend.name}'s profile`,
        toolName: 'update_friend_profile',
        input: args,
        output: {
          ok: true,
          friendId: existingFriend.id,
          addedTopics: newlyAdded,
          addedNote: appendNote || null,
        },
        status: 'completed',
        durationMs: Date.now() - tTool,
        timestamp: new Date().toISOString(),
      });
    } else if (toolName === 'search_memory') {
      const matches = searchAllStoredData(
        String(args.query || ''),
        args.friendName ? String(args.friendName) : undefined
      );
      steps.push({
        id: makeStepId(),
        stepNumber: 2,
        kind: 'tool_call',
        label: `Searched memory (${matches.totalMatches} matches)`,
        toolName: 'search_memory',
        input: args,
        output: { ok: true, totalMatches: matches.totalMatches },
        status: 'completed',
        durationMs: Date.now() - tTool,
        timestamp: new Date().toISOString(),
      });
    } else if (toolName === 'get_pending_tasks') {
      const ov = getPendingOverview(Boolean(args.includeOverdueOnly), today);
      steps.push({
        id: makeStepId(),
        stepNumber: 2,
        kind: 'tool_call',
        label: `Checked pending tasks (${ov.overdueTasks.length} overdue, ${ov.upcomingTasks.length} upcoming)`,
        toolName: 'get_pending_tasks',
        input: args,
        output: { ok: true, overdue: ov.overdueTasks.length, upcoming: ov.upcomingTasks.length },
        status: 'completed',
        durationMs: Date.now() - tTool,
        timestamp: new Date().toISOString(),
      });
    }
  }

  // Local completeness guard (0 AI calls): if a tomorrow task was created without reminders, auto-create helpful reminders
  if (tomorrowsWork.length > 0 && reminders.length === 0) {
    const primaryTask = tomorrowsWork[0];
    const isTomorrowTask = primaryTask.dueDate === tomorrow;
    if (isTomorrowTask) {
      const r1 = createTask({
        friendId: existingFriend.id,
        title: `Prep tonight: ${primaryTask.title}`,
        dueDate: today,
        dueTime: '8:00 PM tonight',
        isReminder: true,
        priority: 'high',
        source: `Auto-Reminder · ${existingFriend.name}`,
      });
      const r2 = createTask({
        friendId: existingFriend.id,
        title: `Morning check: ${primaryTask.title}`,
        dueDate: tomorrow,
        dueTime: '7:30 AM tomorrow',
        isReminder: true,
        priority: 'high',
        source: `Auto-Reminder · ${existingFriend.name}`,
      });
      reminders.push(r1, r2);
      steps.push({
        id: makeStepId(),
        stepNumber: 2,
        kind: 'tool_call',
        label: 'Set 2 reminders: 8:00 PM tonight & 7:30 AM tomorrow',
        toolName: 'set_reminder',
        input: { forTask: primaryTask.title, times: ['8:00 PM tonight', '7:30 AM tomorrow'] },
        output: { ok: true, reminderIds: [r1.id, r2.id] },
        status: 'completed',
        durationMs: 1,
        timestamp: new Date().toISOString(),
      });
    }
  }

  // STEP 3 (Gemini Call #2): Structured JSON for Analysis + 4 Personalized Reply Drafts
  const call2Start = Date.now();
  let analysis: HandleItAnalysis;
  let replies: ReplyApprovalDraft[];
  let mode: 'online' | 'offline' = 'online';
  let notice: string | null = null;
  let modelUsed = model;

  try {
    const ai = getAiClient();
    geminiCallsUsed += 1;

    const synthPrompt = [
      `Analyze this ${platform} message from ${existingFriend.name} (${existingFriend.circle}) and draft 4 natural reply options for ${styleProfile.displayName}.`,
      `Incoming message: "${inputText.slice(0, 2500)}"`,
      `User style: preferred=${styleProfile.preferredLanguage}, slang="${styleProfile.usualSlang}", tone="${styleProfile.defaultTone}".`,
      `Tasks already saved: ${tomorrowsWork.map((t) => `${t.title} (${t.dueDate} ${t.dueTime ?? ''})`).join('; ') || 'None'}.`,
      `Reminders already set: ${reminders.map((r) => `${r.title} (${r.dueTime})`).join('; ') || 'None'}.`,
      ``,
      `Instructions:`,
      `- Match the sender's language (English, Tamil, or Tanglish) across the Short, Funny, and Friendly replies (Professional can be clear polite English/sender-appropriate).`,
      `- Return exactly 4 reply options with tones: "Short", "Funny", "Professional", "Friendly".`,
      `- Never invent details not present in the message.`,
    ].join('\n');

    const call2Res = await ai.models.generateContent({
      model,
      contents: synthPrompt,
      config: {
        systemInstruction:
          'You are SOCIALMATE Reply & Analysis Engine. Return crisp JSON analysis and 4 human-sounding replies. Never send automatically.',
        ...buildOptionalThinkingConfig(model),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            priority: { type: Type.STRING, description: 'One of: urgent, important, casual' },
            needsReply: { type: Type.BOOLEAN },
            summary: { type: Type.STRING },
            mood: { type: Type.STRING },
            language: { type: Type.STRING, description: 'One of: English, Tamil, Tanglish' },
            replies: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  tone: { type: Type.STRING, description: 'Short, Funny, Professional, or Friendly' },
                  text: { type: Type.STRING },
                  whyItFits: { type: Type.STRING },
                },
                required: ['tone', 'text', 'whyItFits'],
              },
            },
          },
          required: ['priority', 'needsReply', 'summary', 'mood', 'language', 'replies'],
        },
      },
    });

    clearRuntimeQuotaFallback();
    const parsed = JSON.parse((call2Res.text ?? '{}').trim()) as {
      priority: string;
      needsReply: boolean;
      summary: string;
      mood: string;
      language: string;
      replies: ReplyApprovalDraft[];
    };

    const priority: MessageUrgency =
      parsed.priority === 'urgent' || parsed.priority === 'important' ? parsed.priority : 'casual';
    const language: MessageLanguage =
      parsed.language === 'Tamil' || parsed.language === 'Tanglish' ? parsed.language : 'English';

    analysis = {
      priority,
      needsReply: Boolean(parsed.needsReply),
      summary: parsed.summary?.trim() || `${existingFriend.name} sent a message on ${platform}.`,
      mood: parsed.mood?.trim() || 'Practical',
      language,
    };

    replies = Array.isArray(parsed.replies) && parsed.replies.length > 0
      ? parsed.replies.slice(0, 4)
      : buildOfflineReplies({
          friendName: existingFriend.name,
          language,
          itemName: '',
          eventContext: '',
          dayLabel: extractDueDateInfo(inputText, today).dayLabel,
          dueTime: extractTimeLabel(inputText),
          isRequest: true,
        });

    steps.push({
      id: makeStepId(),
      stepNumber: 3,
      kind: 'tool_call',
      label: `Drafted ${replies.length} ${language} replies (awaiting your approval)`,
      toolName: 'draft_replies',
      input: { friendName: existingFriend.name, language, model },
      output: { ok: true, sent: false, draftsCount: replies.length, priority },
      status: 'completed',
      durationMs: Date.now() - call2Start,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    // Graceful mid-flight fallback if Call 2 hits 429 — zero duplicated DB writes!
    if (isQuotaOrRateLimitError(err)) {
      markRuntimeQuotaFallback('AI limit reached (429)');
      notice = 'AI limit reached, switching to offline mode';
    } else {
      notice = 'AI reply synthesis timed out — generated offline template replies instead.';
    }
    mode = 'offline';
    modelUsed = 'Local Rule Engine';

    const lang = detectLanguageOffline(inputText);
    const { dayLabel } = extractDueDateInfo(inputText, today);
    const dueTime = extractTimeLabel(inputText);
    analysis = {
      priority: tomorrowsWork.length > 0 ? 'urgent' : 'important',
      needsReply: true,
      summary:
        tomorrowsWork[0]?.title
          ? `${existingFriend.name} requested: ${tomorrowsWork[0].title}.`
          : `${existingFriend.name} sent a ${lang} message on ${platform}.`,
      mood: 'Time-Sensitive',
      language: lang,
    };
    replies = buildOfflineReplies({
      friendName: existingFriend.name,
      language: lang,
      itemName: tomorrowsWork[0]?.title?.replace(/^(Bring|Send|Buy|Call)\s+/i, '') ?? '',
      eventContext: '',
      dayLabel,
      dueTime,
      isRequest: true,
    });
    steps.push({
      id: makeStepId(),
      stepNumber: 3,
      kind: 'tool_call',
      label: `Switched to offline engine & drafted ${replies.length} ${lang} replies`,
      toolName: 'draft_replies',
      input: { friendName: existingFriend.name, language: lang, fallback: true },
      output: { ok: true, sent: false, draftsCount: replies.length },
      status: 'completed',
      durationMs: Date.now() - call2Start,
      timestamp: new Date().toISOString(),
    });
  }

  // Update the saved message metadata with final analysis
  updateMessageAnalysis(savedMessage.id, {
    urgency: analysis.priority,
    needsReply: analysis.needsReply,
    language: analysis.language,
    aiSummary: analysis.summary,
    suggestedAction: tomorrowsWork[0]?.title
      ? `${tomorrowsWork[0].title} and reply to ${existingFriend.name}.`
      : `Reply to ${existingFriend.name}.`,
    detectedCommitment: tomorrowsWork[0]?.title ?? null,
  });

  return {
    id: `handle_${Date.now()}`,
    createdAt: new Date().toISOString(),
    mode,
    notice,
    modelUsed,
    geminiCallsUsed,
    kind: 'chat',
    inputText,
    friendId: existingFriend.id,
    friendName: existingFriend.name,
    platform,
    messageId: savedMessage.id,
    analysis,
    replies,
    tomorrowsWork,
    reminders,
    friendUpdate,
    briefingText: analysis.summary,
    steps,
    snapshot: getDashboardSnapshot(),
  };
}

/**
 * Reply-to-friend directive ("Reply to Priya in my style", "Draft a reply to Amma")
 * Looks up real stored messages locally (0 AI calls), then makes AT MOST 1 Gemini call to draft 4 replies.
 */
async function handleReplyDirectiveOnline(
  inputText: string,
  targetName: string,
  today: string
): Promise<HandleItResult> {
  const t0 = Date.now();
  const model = getActiveModel();
  const styleProfile = getStyleProfile();
  const snapshotBefore = getDashboardSnapshot();
  const matchedFriend = findFriendByName(targetName);
  const friendMessages = matchedFriend
    ? snapshotBefore.messages.filter(
        (m) => m.friendId === matchedFriend.id && m.direction === 'incoming'
      )
    : [];
  const targetMsg = friendMessages.find((m) => !m.replied) ?? friendMessages[0] ?? null;

  const steps: AgentStep[] = [
    {
      id: makeStepId(),
      stepNumber: 1,
      kind: 'tool_call',
      label: matchedFriend
        ? `Searched stored messages for ${matchedFriend.name} (${friendMessages.length} incoming found)`
        : `Searched stored friends for "${targetName}" (no match found)`,
      toolName: 'search_memory',
      input: { query: targetName, friendName: targetName },
      output: {
        friendFound: Boolean(matchedFriend),
        latestMessageFound: Boolean(targetMsg),
        latestMessagePreview: targetMsg?.content.slice(0, 140) ?? null,
      },
      status: 'completed',
      durationMs: Date.now() - t0,
      timestamp: new Date().toISOString(),
    },
  ];

  if (!matchedFriend || !targetMsg) {
    return {
      id: `handle_${Date.now()}`,
      createdAt: new Date().toISOString(),
      mode: 'online',
      notice: null,
      modelUsed: model,
      geminiCallsUsed: 0,
      kind: 'goal',
      inputText,
      friendId: matchedFriend?.id ?? null,
      friendName: matchedFriend?.name ?? '',
      platform: matchedFriend?.platform ?? 'WhatsApp',
      messageId: null,
      analysis: {
        priority: 'casual',
        needsReply: false,
        summary: `I don't have enough information yet — no stored incoming message from "${targetName}" was found.`,
        mood: 'Needs Context',
        language: styleProfile.preferredLanguage,
      },
      replies: [],
      tomorrowsWork: [],
      reminders: [],
      friendUpdate: null,
      briefingText: `I don't have enough information yet — I couldn't find any incoming messages from ${targetName} in your workspace. Paste their message above and click Handle it to draft replies.`,
      steps,
      snapshot: getDashboardSnapshot(),
    };
  }

  const recentMemories = snapshotBefore.memories
    .filter((m) => m.friendId === matchedFriend.id && m.status === 'pending')
    .slice(0, 3);
  const tDraft = Date.now();

  try {
    const ai = getAiClient();
    const prompt = [
      `User instruction: "${inputText}"`,
      `Target friend: ${matchedFriend.name} (${matchedFriend.circle} on ${targetMsg.platform}), style: ${matchedFriend.communicationStyle}, topics: ${matchedFriend.topics.join(', ') || 'none'}.`,
      `Latest incoming message from ${matchedFriend.name}: "${targetMsg.content}"`,
      recentMemories.length > 0
        ? `Open commitments with ${matchedFriend.name}: ${recentMemories.map((m) => m.title).join('; ')}`
        : '',
      `User's personal chatting style: displayName=${styleProfile.displayName}, preferredLanguage=${styleProfile.preferredLanguage}, slang="${styleProfile.usualSlang}", tone="${styleProfile.defaultTone}".`,
      `Draft exactly 4 natural replies with tones "Short", "Funny", "Professional", "Friendly" matching the sender's language (${targetMsg.language}) and the user's style. Never invent facts not in the stored context.`,
    ]
      .filter(Boolean)
      .join('\n');

    const res = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction:
          'You are SOCIALMATE Reply Assistant. Return crisp JSON with 4 natural reply drafts based strictly on the stored message. Never send automatically.',
        ...buildOptionalThinkingConfig(model),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            language: { type: Type.STRING, description: 'One of: English, Tamil, Tanglish' },
            summary: { type: Type.STRING },
            replies: {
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
          required: ['language', 'summary', 'replies'],
        },
      },
    });

    clearRuntimeQuotaFallback();
    const parsed = JSON.parse((res.text ?? '{}').trim()) as {
      language?: string;
      summary?: string;
      replies?: ReplyApprovalDraft[];
    };
    const language: MessageLanguage =
      parsed.language === 'Tamil' || parsed.language === 'Tanglish'
        ? parsed.language
        : targetMsg.language || detectLanguageOffline(targetMsg.content);
    const replies =
      Array.isArray(parsed.replies) && parsed.replies.length > 0
        ? parsed.replies.slice(0, 4)
        : buildOfflineReplies({
            friendName: matchedFriend.name,
            language,
            itemName: '',
            eventContext: '',
            dayLabel: extractDueDateInfo(targetMsg.content, today).dayLabel,
            dueTime: extractTimeLabel(targetMsg.content),
            isRequest: true,
          });

    steps.push({
      id: makeStepId(),
      stepNumber: 2,
      kind: 'tool_call',
      label: `Drafted ${replies.length} ${language} replies for ${matchedFriend.name} (awaiting your approval)`,
      toolName: 'draft_replies',
      input: { friendName: matchedFriend.name, messageId: targetMsg.id, model },
      output: { ok: true, sent: false, draftsCount: replies.length },
      status: 'completed',
      durationMs: Date.now() - tDraft,
      timestamp: new Date().toISOString(),
    });

    return {
      id: `handle_${Date.now()}`,
      createdAt: new Date().toISOString(),
      mode: 'online',
      notice: null,
      modelUsed: model,
      geminiCallsUsed: 1,
      kind: 'goal',
      inputText,
      friendId: matchedFriend.id,
      friendName: matchedFriend.name,
      platform: targetMsg.platform,
      messageId: targetMsg.id,
      analysis: {
        priority: targetMsg.urgency,
        needsReply: !targetMsg.replied,
        summary:
          parsed.summary?.trim() ||
          `Replying to ${matchedFriend.name}'s ${targetMsg.platform} message: "${targetMsg.content.slice(0, 150)}"`,
        mood: 'Ready to Reply',
        language,
      },
      replies,
      tomorrowsWork: [],
      reminders: [],
      friendUpdate: null,
      briefingText: `Found ${matchedFriend.name}'s latest ${targetMsg.platform} message ("${targetMsg.content.slice(0, 140)}") and drafted ${replies.length} personalized reply options below.`,
      steps,
      snapshot: getDashboardSnapshot(),
    };
  } catch (err) {
    if (isQuotaOrRateLimitError(err)) {
      markRuntimeQuotaFallback('AI limit reached (429)');
      return runOfflineGeneralGoal({
        inputText,
        notice: 'AI limit reached, switching to offline mode',
        clientToday: today,
      });
    }
    return runOfflineGeneralGoal({
      inputText,
      notice: 'AI temporarily unavailable — drafted replies locally.',
      clientToday: today,
    });
  }
}

/**
 * General goals, commands, and questions -> True 2-call Gemini Function-Calling Agent:
 * Call 1: Gemini inspects goal and picks local DB tools (save_task, set_reminder, save_memory,
 *         update_friend_profile, search_memory, get_pending_tasks).
 * Local execution (0 AI calls): Runs tools against SQLite and captures real outputs.
 * Call 2: Synthesizes a strictly evidence-backed response from actual tool results.
 */
async function handleGeneralGoalOnline(
  inputText: string,
  clientToday?: string
): Promise<HandleItResult> {
  const today = normalizeTodayIso(clientToday);
  const tomorrow = addDaysToIso(today, 1);

  // Fast, dedicated path for "Reply to [Friend]" directives
  const replyTarget = extractReplyDirectiveTarget(inputText);
  if (replyTarget) {
    return handleReplyDirectiveOnline(inputText, replyTarget, today);
  }

  const model = getActiveModel();
  const styleProfile = getStyleProfile();
  const knownFriends = getDashboardSnapshot().friends;

  const steps: AgentStep[] = [];
  const tomorrowsWork: TaskItem[] = [];
  const reminders: TaskItem[] = [];
  let friendUpdate: HandleItFriendUpdate | null = null;
  let geminiCallsUsed = 0;

  // STEP 1 (Gemini Call #1): Plan & choose local database tools
  const call1Start = Date.now();
  let plannedCalls: { name?: string; args?: Record<string, unknown> }[] = [];
  let call1DirectText = '';

  try {
    const ai = getAiClient();
    geminiCallsUsed += 1;

    const plannerPrompt = [
      `Today is ${today}. Tomorrow is ${tomorrow}.`,
      `Known contacts in workspace: ${knownFriends.map((f) => `${f.name} (${f.circle}, ${f.platform})`).join(', ') || 'None yet'}.`,
      `User goal: "${inputText}"`,
      ``,
      `Choose the exact local tool(s) needed in this single turn:`,
      `- If the user wants to set a reminder ("Remind me...", "Set reminder..."), call set_reminder.`,
      `- If the user wants to add/save a task ("Add a task...", "Create task..."), call save_task.`,
      `- If the user wants to remember a birthday, promise, plan, or note, call save_memory.`,
      `- If the user wants to update a friend's profile, call update_friend_profile.`,
      `- If the user asks about a specific friend, past conversation, or topic ("Who is Priya?", "What did Amma say?"), call search_memory with that friendName/query.`,
      `- If the user asks about their schedule, tomorrow, overdue items, deadlines, or what they are forgetting, call get_pending_tasks.`,
      `Always call the relevant tool(s) rather than guessing from memory.`,
    ].join('\n');

    const call1Res = await ai.models.generateContent({
      model,
      contents: plannerPrompt,
      config: {
        systemInstruction:
          'You are SOCIALMATE AI Agent Planner. Select the exact local database tools needed to fulfill the user goal accurately. Never invent stored records.',
        tools: [{ functionDeclarations: LOCAL_AGENT_TOOLS }],
        ...buildOptionalThinkingConfig(model),
      },
    });

    clearRuntimeQuotaFallback();
    plannedCalls = (call1Res.functionCalls ?? []).map((fc) => ({
      name: fc.name,
      args: (fc.args ?? {}) as Record<string, unknown>,
    }));
    call1DirectText = (call1Res.text ?? '').trim();

    steps.push({
      id: makeStepId(),
      stepNumber: 1,
      kind: 'thinking',
      label:
        plannedCalls.length > 0
          ? `Planned ${plannedCalls.length} tool call${plannedCalls.length === 1 ? '' : 's'}: ${plannedCalls.map((c) => c.name).join(', ')}`
          : 'Evaluated goal directly',
      input: { goal: inputText, today, model },
      output: { toolsSelected: plannedCalls.map((c) => c.name) },
      status: 'completed',
      durationMs: Date.now() - call1Start,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.warn(
      '[SOCIALMATE Goal Call 1 fallback]',
      model,
      err instanceof Error ? err.message.slice(0, 220) : String(err).slice(0, 220)
    );
    if (isQuotaOrRateLimitError(err)) {
      markRuntimeQuotaFallback('AI limit reached (429)');
      return runOfflineGeneralGoal({
        inputText,
        notice: 'AI limit reached, switching to offline mode',
        clientToday: today,
      });
    }
    return runOfflineGeneralGoal({
      inputText,
      notice: 'AI temporarily unavailable — handled locally.',
      clientToday: today,
    });
  }

  // Fallback guard: if Call 1 picked 0 tools and gave no usable answer, inspect pending overview locally
  if (plannedCalls.length === 0 && !call1DirectText) {
    plannedCalls = [{ name: 'get_pending_tasks', args: { includeOverdueOnly: false } }];
  }

  // If Call 1 answered directly with 0 tool calls needed, return immediately (only 1 Gemini call used!)
  if (plannedCalls.length === 0 && call1DirectText) {
    return {
      id: `handle_${Date.now()}`,
      createdAt: new Date().toISOString(),
      mode: 'online',
      notice: null,
      modelUsed: model,
      geminiCallsUsed,
      kind: 'goal',
      inputText,
      friendId: null,
      friendName: '',
      platform: 'WhatsApp',
      messageId: null,
      analysis: {
        priority: 'casual',
        needsReply: false,
        summary: call1DirectText.split('\n')[0].slice(0, 180),
        mood: 'Assistant Response',
        language: styleProfile.preferredLanguage,
      },
      replies: [],
      tomorrowsWork: [],
      reminders: [],
      friendUpdate: null,
      briefingText: call1DirectText,
      steps,
      snapshot: getDashboardSnapshot(),
    };
  }

  // STEP 2 (Local Execution — 0 Gemini calls): Run every tool selected by Gemini against SQLite
  const toolEvidenceBlocks: string[] = [];
  let totalOverdueCount = 0;
  let unrepliedCount = 0;
  let upcomingDatesCount = 0;
  let overviewRan = false;
  let primaryFriendId: number | null = null;
  let primaryFriendName = '';
  let primaryPlatform: Platform = 'WhatsApp';

  for (const call of plannedCalls) {
    const toolName = call.name as AgentToolName;
    const args = call.args ?? {};
    const tTool = Date.now();

    if (toolName === 'save_task') {
      const title = String(args.title || '').trim();
      if (!title) continue;
      const dueDate = resolveDueDate(args.dueDate || today, today);
      const dueTime = String(args.dueTime || extractTimeLabel(inputText) || '').trim();
      const rawPrio = String(args.priority || 'high').toLowerCase();
      const priority: 'high' | 'medium' | 'low' =
        rawPrio === 'high' || rawPrio === 'low' ? rawPrio : 'medium';
      const relFriend = args.friendName ? findFriendByName(String(args.friendName)) : null;

      const task = createTask({
        friendId: relFriend?.id ?? null,
        title,
        dueDate,
        dueTime,
        isReminder: false,
        priority,
        source: String(args.source || 'SocialMate Agent').trim(),
      });
      tomorrowsWork.push(task);

      const statusLabel = formatDueDateStatus(task.dueDate, today).label;
      toolEvidenceBlocks.push(
        `SAVED TASK: "${task.title}" · due ${task.dueDate} (${statusLabel || task.dueDate})${task.dueTime ? ` at ${task.dueTime}` : ''} · priority: ${task.priority}.`
      );
      steps.push({
        id: makeStepId(),
        stepNumber: 2,
        kind: 'tool_call',
        label: `Saved task: "${task.title}" (due ${task.dueDate}${task.dueTime ? ` ${task.dueTime}` : ''})`,
        toolName: 'save_task',
        input: args,
        output: { ok: true, taskId: task.id, dueDate: task.dueDate, dueTime: task.dueTime },
        status: 'completed',
        durationMs: Date.now() - tTool,
        timestamp: new Date().toISOString(),
      });
    } else if (toolName === 'set_reminder') {
      const title = String(args.title || '').trim();
      if (!title) continue;
      const dueDate = resolveDueDate(args.dueDate || today, today);
      const dueTime = String(args.dueTime || extractTimeLabel(inputText) || 'Today').trim();
      const relFriend = args.friendName ? findFriendByName(String(args.friendName)) : null;

      const rem = createTask({
        friendId: relFriend?.id ?? null,
        title,
        dueDate,
        dueTime,
        isReminder: true,
        priority: 'high',
        source: relFriend ? `Reminder · ${relFriend.name}` : 'SocialMate Agent',
      });
      reminders.push(rem);

      const statusLabel = formatDueDateStatus(rem.dueDate, today).label;
      toolEvidenceBlocks.push(
        `SET REMINDER: "${rem.title}" · ${rem.dueDate} (${statusLabel || rem.dueDate}) at ${rem.dueTime}.`
      );
      steps.push({
        id: makeStepId(),
        stepNumber: 2,
        kind: 'tool_call',
        label: `Set reminder: "${rem.title}" (${rem.dueTime})`,
        toolName: 'set_reminder',
        input: args,
        output: { ok: true, reminderId: rem.id, dueDate: rem.dueDate, dueTime: rem.dueTime },
        status: 'completed',
        durationMs: Date.now() - tTool,
        timestamp: new Date().toISOString(),
      });
    } else if (toolName === 'save_memory') {
      const title = String(args.title || '').trim();
      if (!title) continue;
      const rawCat = String(args.category || 'Note').trim();
      const category: MemoryCategory = VALID_CATEGORIES.has(rawCat as MemoryCategory)
        ? (rawCat as MemoryCategory)
        : 'Note';
      const relFriend = args.friendName ? findFriendByName(String(args.friendName)) : null;
      const dueDate = args.dueDate ? resolveDueDate(args.dueDate, today) : null;

      const mem = createMemory({
        friendId: relFriend?.id ?? null,
        category,
        title,
        details: String(args.details || inputText.slice(0, 200)).trim(),
        dueDate,
        source: 'SocialMate Agent',
      });
      const st = mem.dueDate ? formatDueDateStatus(mem.dueDate, today).label : '';
      toolEvidenceBlocks.push(
        `SAVED MEMORY (${mem.category}): "${mem.title}"${mem.dueDate ? ` · ${mem.dueDate} (${st})` : ''} — ${mem.details}.`
      );
      steps.push({
        id: makeStepId(),
        stepNumber: 2,
        kind: 'tool_call',
        label: `Saved ${category.toLowerCase()} to memory: "${mem.title}"`,
        toolName: 'save_memory',
        input: args,
        output: { ok: true, memoryId: mem.id, dueDate: mem.dueDate },
        status: 'completed',
        durationMs: Date.now() - tTool,
        timestamp: new Date().toISOString(),
      });
    } else if (toolName === 'update_friend_profile') {
      const name = String(args.name || '').trim();
      if (!name) continue;
      let target = findFriendByName(name);
      let created = false;
      const plat = normalizePlatform(args.platform);
      const addTopics = Array.isArray(args.addTopics)
        ? args.addTopics.map((t) => String(t).trim()).filter(Boolean)
        : [];
      const appendNote = args.appendNote ? String(args.appendNote).trim() : '';
      const styleVal = args.communicationStyle ? String(args.communicationStyle).trim() : '';
      const circleRaw = String(args.circle || '').trim();

      if (!target) {
        target = createFriend({
          name,
          handle: '',
          platform: plat,
          circle: VALID_CIRCLES.has(circleRaw as FriendCircle)
            ? (circleRaw as FriendCircle)
            : 'Close Friend',
          priorityScore: 3,
          communicationStyle: styleVal || 'English',
          topics: addTopics,
          notes: appendNote,
        });
        created = true;
      } else {
        const seen = new Set(target.topics.map((t) => t.toLowerCase()));
        const newlyAdded = addTopics.filter((t) => !seen.has(t.toLowerCase()));
        const mergedTopics = [...target.topics, ...newlyAdded].slice(0, 12);
        const mergedNotes =
          appendNote && !target.notes.includes(appendNote)
            ? [target.notes, appendNote].filter(Boolean).join(' · ')
            : target.notes;
        target =
          updateFriend(target.id, {
            circle: VALID_CIRCLES.has(circleRaw as FriendCircle)
              ? (circleRaw as FriendCircle)
              : target.circle,
            communicationStyle: styleVal || target.communicationStyle,
            topics: mergedTopics,
            notes: mergedNotes,
          }) ?? target;
      }

      friendUpdate = {
        friendId: target.id,
        friendName: target.name,
        created,
        addedTopics: addTopics,
        updatedStyle: styleVal || null,
        addedNote: appendNote || null,
      };
      primaryFriendId = target.id;
      primaryFriendName = target.name;
      primaryPlatform = target.platform;

      toolEvidenceBlocks.push(
        `UPDATED FRIEND PROFILE: ${target.name} (${target.circle}, ${target.platform}).`
      );
      steps.push({
        id: makeStepId(),
        stepNumber: 2,
        kind: 'tool_call',
        label: `${created ? 'Created' : 'Updated'} ${target.name}'s profile`,
        toolName: 'update_friend_profile',
        input: args,
        output: { ok: true, friendId: target.id, created },
        status: 'completed',
        durationMs: Date.now() - tTool,
        timestamp: new Date().toISOString(),
      });
    } else if (toolName === 'search_memory') {
      const query = String(args.query || '').trim();
      const fName = args.friendName ? String(args.friendName).trim() : undefined;
      const matches = searchAllStoredData(query, fName);

      if (matches.friends[0]) {
        primaryFriendId = matches.friends[0].id;
        primaryFriendName = matches.friends[0].name;
        primaryPlatform = matches.friends[0].platform;
      }

      const openMatchTasks = matches.tasks.filter((t) => !t.completed);
      for (const t of openMatchTasks) {
        if (t.isReminder) {
          if (!reminders.some((r) => r.id === t.id)) reminders.push(t);
        } else {
          if (!tomorrowsWork.some((w) => w.id === t.id)) tomorrowsWork.push(t);
        }
      }

      const evidenceLines: string[] = [`SEARCH_MEMORY("${query}"${fName ? `, friend="${fName}"` : ''}) -> ${matches.totalMatches} total matches:`];
      if (matches.friends.length > 0) {
        evidenceLines.push(
          `Friends: ${matches.friends
            .map(
              (f) =>
                `${f.name} (${f.circle}, ${f.platform}, style: ${f.communicationStyle}, topics: [${f.topics.join(', ')}], notes: "${f.notes}")`
            )
            .join('; ')}`
        );
      }
      if (matches.messages.length > 0) {
        evidenceLines.push(
          `Messages: ${matches.messages
            .slice(0, 6)
            .map(
              (m) =>
                `[${m.direction} ${m.platform} ${m.friendName ?? ''}, replied=${m.replied}, urgency=${m.urgency}]: "${m.content.slice(0, 160)}"`
            )
            .join(' | ')}`
        );
      }
      if (matches.memories.length > 0) {
        evidenceLines.push(
          `Memories: ${matches.memories
            .slice(0, 6)
            .map(
              (m) =>
                `${m.category}: "${m.title}" (${m.status}${m.dueDate ? `, ${formatDueDateStatus(m.dueDate, today).label} · ${m.dueDate}` : ''}) — ${m.details}`
            )
            .join('; ')}`
        );
      }
      if (matches.tasks.length > 0) {
        evidenceLines.push(
          `Tasks/Reminders: ${matches.tasks
            .slice(0, 6)
            .map(
              (t) =>
                `${t.isReminder ? 'Reminder' : 'Task'}: "${t.title}" (completed=${t.completed}, ${formatDueDateStatus(t.dueDate, today).label} · ${t.dueDate}${t.dueTime ? ` ${t.dueTime}` : ''})`
            )
            .join('; ')}`
        );
      }
      if (matches.totalMatches === 0) {
        evidenceLines.push('NO MATCHING RECORDS FOUND.');
      }

      toolEvidenceBlocks.push(evidenceLines.join('\n'));
      steps.push({
        id: makeStepId(),
        stepNumber: 2,
        kind: 'tool_call',
        label: `Searched stored data for "${fName || query}" (${matches.totalMatches} matches)`,
        toolName: 'search_memory',
        input: args,
        output: {
          totalMatches: matches.totalMatches,
          friends: matches.friends.length,
          messages: matches.messages.length,
          memories: matches.memories.length,
          tasks: matches.tasks.length,
        },
        status: 'completed',
        durationMs: Date.now() - tTool,
        timestamp: new Date().toISOString(),
      });
    } else if (toolName === 'get_pending_tasks') {
      overviewRan = true;
      const overview = getPendingOverview(Boolean(args.includeOverdueOnly), today);
      totalOverdueCount = overview.overdueTasks.length + overview.overdueMemories.length;
      unrepliedCount = overview.unrepliedMessages.length;
      upcomingDatesCount = overview.upcomingDates.length;

      const relevantTasks = [...overview.overdueTasks, ...overview.upcomingTasks].filter(
        (t) => !t.isReminder && (t.dueDate === tomorrow || t.dueDate <= overview.today)
      );
      const relevantReminders = [...overview.overdueTasks, ...overview.upcomingTasks].filter(
        (t) => t.isReminder
      );
      for (const t of relevantTasks) {
        if (!tomorrowsWork.some((w) => w.id === t.id)) tomorrowsWork.push(t);
      }
      for (const r of relevantReminders) {
        if (!reminders.some((w) => w.id === r.id)) reminders.push(r);
      }

      toolEvidenceBlocks.push(
        [
          `PENDING OVERVIEW (Today: ${overview.today}, Tomorrow: ${tomorrow}):`,
          `OVERDUE Tasks: ${overview.overdueTasks.map((t) => `${t.title} [${formatDueDateStatus(t.dueDate, overview.today).label}, due ${t.dueDate}]`).join('; ') || 'None'}`,
          `OVERDUE Commitments/Memories: ${overview.overdueMemories.map((m) => `${m.category}: ${m.title} [${formatDueDateStatus(m.dueDate, overview.today).label}, due ${m.dueDate}]`).join('; ') || 'None'}`,
          `Upcoming Tasks & Reminders: ${overview.upcomingTasks.map((t) => `${t.title} (${formatDueDateStatus(t.dueDate, overview.today).label} · ${t.dueDate}${t.dueTime ? ` ${t.dueTime}` : ''})`).join('; ') || 'None'}`,
          `Unreplied Messages: ${overview.unrepliedMessages.map((m) => `${m.friendName} on ${m.platform} (${m.urgency}): "${m.content.slice(0, 100)}"`).join('; ') || 'None'}`,
          `Upcoming Birthdays/Deadlines/Promises: ${overview.upcomingDates.map((m) => `${m.category}: ${m.title}${m.dueDate ? ` (${formatDueDateStatus(m.dueDate, overview.today).label} · ${m.dueDate})` : ''}`).join('; ') || 'None'}`,
          `Incomplete Learning Goals: ${overview.incompleteHabits.map((h) => `${h.platform}: ${h.title} (${h.streakDays}d streak${h.deadline ? `, deadline ${formatDueDateStatus(h.deadline, overview.today).label}` : ''})`).join('; ') || 'All complete'}`,
        ].join('\n')
      );

      steps.push({
        id: makeStepId(),
        stepNumber: 2,
        kind: 'tool_call',
        label: `Inspected stored tasks, memories & unreplied chats (${totalOverdueCount} overdue, ${unrepliedCount} unreplied)`,
        toolName: 'get_pending_tasks',
        input: { includeOverdueOnly: Boolean(args.includeOverdueOnly), today: overview.today },
        output: {
          today: overview.today,
          overdueTasks: overview.overdueTasks.length,
          overdueCommitments: overview.overdueMemories.length,
          upcomingTasks: overview.upcomingTasks.length,
          unrepliedMessages: overview.unrepliedMessages.length,
          upcomingDates: overview.upcomingDates.length,
          openLearning: overview.incompleteHabits.length,
        },
        status: 'completed',
        durationMs: Date.now() - tTool,
        timestamp: new Date().toISOString(),
      });
    }
  }

  // STEP 3 (Gemini Call #2): Synthesize crisp, strictly evidence-backed response from tool results
  let briefingText = '';
  let mode: 'online' | 'offline' = 'online';
  let notice: string | null = null;
  let modelUsed = model;
  const tSynth = Date.now();

  try {
    const ai = getAiClient();
    geminiCallsUsed += 1;

    const synthPrompt = [
      `User goal: "${inputText}"`,
      `Today: ${today}. Tomorrow: ${tomorrow}.`,
      ``,
      `EXACT LOCAL TOOL RESULTS:`,
      toolEvidenceBlocks.join('\n\n') || 'No records found.',
      ``,
      `Instructions:`,
      `- Answer the user's goal concisely in 2-5 crisp bullet points or short sentences based STRICTLY on the tool results above.`,
      `- If a task, reminder, memory, or friend profile was saved/updated, confirm the exact title, date, and time saved.`,
      `- If the user asked about a person or topic and NO MATCHING RECORDS FOUND, say clearly: "I don't have enough information yet" and never invent personal details.`,
      `- STRICT DATE RULES: Preserve exact OVERDUE and "in N days" labels (today = 0, tomorrow = 1). Never call an overdue item upcoming.`,
    ].join('\n');

    const res = await ai.models.generateContent({
      model,
      contents: synthPrompt,
      config: {
        systemInstruction:
          'You are SOCIALMATE Personal AI Agent. Answer strictly from the provided local tool outputs. Be concise, clear, and honest.',
        ...buildOptionalThinkingConfig(model),
      },
    });

    clearRuntimeQuotaFallback();
    briefingText = (res.text ?? '').trim() || toolEvidenceBlocks.join('\n');

    steps.push({
      id: makeStepId(),
      stepNumber: 3,
      kind: 'thinking',
      label: 'Synthesized response from tool results',
      input: { goal: inputText, toolsExecuted: steps.length - 1, model },
      output: { ok: true, geminiCallsUsed },
      status: 'completed',
      durationMs: Date.now() - tSynth,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    if (isQuotaOrRateLimitError(err)) {
      markRuntimeQuotaFallback('AI limit reached (429)');
      notice = 'AI limit reached, switching to offline mode';
    } else {
      notice = 'AI response synthesis timed out — showing direct tool results.';
    }
    mode = 'offline';
    modelUsed = 'Local Rule Engine';
    briefingText =
      toolEvidenceBlocks.join('\n') || 'Completed local tool actions and checked your workspace.';
    steps.push({
      id: makeStepId(),
      stepNumber: 3,
      kind: 'thinking',
      label: 'Formatted local tool results in offline fallback',
      input: { fallback: true },
      output: { ok: true },
      status: 'completed',
      durationMs: Date.now() - tSynth,
      timestamp: new Date().toISOString(),
    });
  }

  const summaryLine = overviewRan
    ? `As of ${today}: ${totalOverdueCount} OVERDUE item${totalOverdueCount === 1 ? '' : 's'}, ${unrepliedCount} unreplied message${unrepliedCount === 1 ? '' : 's'}, and ${upcomingDatesCount} upcoming commitment${upcomingDatesCount === 1 ? '' : 's'}.`
    : reminders.length > 0 && tomorrowsWork.length === 0 && !overviewRan
      ? `Saved ${reminders.length} reminder${reminders.length === 1 ? '' : 's'} to Tasks & Reminders.`
      : tomorrowsWork.length > 0 && !overviewRan
        ? `Saved ${tomorrowsWork.length} task${tomorrowsWork.length === 1 ? '' : 's'} to Tasks & Reminders.`
        : briefingText.split('\n')[0].replace(/^[-*•\s]+/, '').replace(/\*\*/g, '').slice(0, 180);

  return {
    id: `handle_${Date.now()}`,
    createdAt: new Date().toISOString(),
    mode,
    notice,
    modelUsed,
    geminiCallsUsed,
    kind: 'goal',
    inputText,
    friendId: primaryFriendId,
    friendName: primaryFriendName,
    platform: primaryPlatform,
    messageId: null,
    analysis: {
      priority: totalOverdueCount > 0 ? 'urgent' : 'important',
      needsReply: unrepliedCount > 0,
      summary: summaryLine,
      mood: overviewRan ? 'Actionable Briefing' : 'Agent Action',
      language: styleProfile.preferredLanguage,
    },
    replies: [],
    tomorrowsWork,
    reminders,
    friendUpdate,
    briefingText,
    steps,
    snapshot: getDashboardSnapshot(),
  };
}

/**
 * Proactive Agent Check — runs 100% locally in code (0 Gemini calls!)
 * so opening the app never consumes free-tier Gemini quota.
 */
export async function runProactiveAgentCheck(clientToday?: string): Promise<ProactiveBriefing> {
  const t0 = Date.now();
  const overview = getPendingOverview(false, clientToday);
  const totalOverdue = overview.overdueTasks.length + overview.overdueMemories.length;

  const alerts: ProactiveBriefing['alerts'] = [];
  for (const task of overview.overdueTasks.slice(0, 2)) {
    const st = formatDueDateStatus(task.dueDate, overview.today);
    alerts.push({
      category: 'overdue_task',
      severity: 'high',
      title: `OVERDUE: ${task.title}`,
      detail: `${st.label} · Due ${task.dueDate}${task.dueTime ? ` at ${task.dueTime}` : ''} (${task.source}).`,
    });
  }
  for (const mem of overview.overdueMemories.slice(0, 2)) {
    const st = formatDueDateStatus(mem.dueDate, overview.today);
    alerts.push({
      category: 'overdue_task',
      severity: 'high',
      title: `OVERDUE ${mem.category}: ${mem.title}`,
      detail: `${st.label} · Was due ${mem.dueDate} · ${mem.details.slice(0, 90)}`,
    });
  }
  for (const msg of overview.urgentMessages.slice(0, 2)) {
    alerts.push({
      category: 'urgent_message',
      severity: 'high',
      title: `Urgent reply needed: ${msg.friendName ?? 'Contact'} (${msg.platform})`,
      detail: msg.aiSummary || msg.content.slice(0, 110),
    });
  }
  for (const mem of overview.upcomingDates.slice(0, 2)) {
    const st = formatDueDateStatus(mem.dueDate, overview.today);
    alerts.push({
      category: 'upcoming_date',
      severity: 'medium',
      title: `${mem.category}: ${mem.title}${st.label ? ` (${st.label})` : ''}`,
      detail: `${mem.dueDate ? `${mem.dueDate} · ` : ''}${mem.details.slice(0, 90)}`,
    });
  }
  for (const habit of overview.incompleteHabits.slice(0, 1)) {
    alerts.push({
      category: 'learning_streak',
      severity: habit.streakDays === 0 ? 'high' : 'medium',
      title: `${habit.platform}: ${habit.title}`,
      detail:
        habit.streakDays === 0
          ? `Streak reset — ${habit.dailyGoal}`
          : `${habit.streakDays}-day streak open today (${habit.dailyGoal}).`,
    });
  }

  const suggestedActions: ProactiveBriefing['suggestedActions'] = [];
  if (overview.urgentMessages[0]) {
    suggestedActions.push({
      id: `pro_msg_${Date.now()}`,
      label: `Reply to ${overview.urgentMessages[0].friendName ?? 'Urgent chat'}`,
      description: 'Open AI Reply Assistant to draft & approve a reply.',
      actionType: 'navigate',
      targetTab: 'replies',
    });
  }
  if (overview.incompleteHabits[0]) {
    suggestedActions.push({
      id: `pro_hab_${Date.now()}`,
      label: `Check in ${overview.incompleteHabits[0].platform}`,
      description: overview.incompleteHabits[0].dailyGoal,
      actionType: 'toggle_habit',
      habitId: overview.incompleteHabits[0].id,
    });
  }
  suggestedActions.push({
    id: `pro_tasks_${Date.now()}`,
    label: 'Review Tasks & Reminders',
    description: `${totalOverdue} OVERDUE and ${overview.upcomingTasks.length} upcoming items.`,
    actionType: 'navigate',
    targetTab: 'tasks',
  });

  const summaryParts: string[] = [];
  if (totalOverdue > 0) summaryParts.push(`${totalOverdue} OVERDUE item${totalOverdue > 1 ? 's' : ''}`);
  if (overview.urgentMessages.length > 0)
    summaryParts.push(`${overview.urgentMessages.length} urgent unreplied message${overview.urgentMessages.length > 1 ? 's' : ''}`);
  if (overview.upcomingDates.length > 0)
    summaryParts.push(`${overview.upcomingDates.length} upcoming commitment${overview.upcomingDates.length > 1 ? 's' : ''}`);

  const summary =
    summaryParts.length > 0
      ? `Attention needed: ${summaryParts.join(', ')}.`
      : 'Everything looks on track today — no overdue items or urgent unread chats.';

  const inspectionSteps: AgentStep[] = [
    {
      id: makeStepId(),
      stepNumber: 1,
      kind: 'tool_call',
      label: `Scanned local workspace (${totalOverdue} overdue, ${overview.urgentMessages.length} urgent, ${overview.incompleteHabits.length} open streaks · 0 AI quota used)`,
      toolName: 'get_pending_tasks',
      input: { includeOverdueOnly: false, today: overview.today },
      output: {
        today: overview.today,
        overdueTasks: overview.overdueTasks.length,
        overdueCommitments: overview.overdueMemories.length,
        urgentMessages: overview.urgentMessages.length,
        upcomingDates: overview.upcomingDates.length,
        incompleteHabits: overview.incompleteHabits.length,
      },
      status: 'completed',
      durationMs: Date.now() - t0,
      timestamp: new Date().toISOString(),
    },
  ];

  return {
    checkedAt: new Date().toISOString(),
    summary,
    counts: {
      overdueTasks: totalOverdue,
      unrepliedUrgent: overview.urgentMessages.length,
      upcomingDates: overview.upcomingDates.length,
      incompleteHabits: overview.incompleteHabits.length,
    },
    alerts: alerts.slice(0, 5),
    suggestedActions: suggestedActions.slice(0, 3),
    inspectionSteps,
  };
}

// Legacy SSE endpoint shim delegating safely to handleWithAgent (max 2 Gemini calls)
export async function runSocialMateAgent(
  goal: string,
  _history: { role: 'user' | 'assistant'; text: string }[],
  callbacks: {
    onStep: (step: AgentStep) => void;
    onPendingAction: (action: PendingApprovalAction) => void;
  },
  clientToday?: string
) {
  const result = await handleWithAgent({ text: goal, clientToday });
  for (const step of result.steps) {
    callbacks.onStep(step);
  }
  const pendingActions: PendingApprovalAction[] = [];
  if (result.replies.length > 0) {
    const action: PendingApprovalAction = {
      id: `approval_${Date.now()}`,
      kind: 'reply_approval',
      title: `Approve reply to ${result.friendName} (${result.platform})`,
      description: result.analysis.summary,
      friendId: result.friendId,
      friendName: result.friendName,
      platform: result.platform,
      messageId: result.messageId,
      originalMessage: result.inputText,
      language: result.analysis.language,
      drafts: result.replies,
      selectedText: result.replies[0]?.text ?? '',
      status: 'pending',
    };
    pendingActions.push(action);
    callbacks.onPendingAction(action);
  }
  return {
    finalAnswer: result.briefingText,
    steps: result.steps,
    pendingActions,
    toolsUsedCount: result.steps.length,
  };
}

// Keep unused imports clean if Content/Part aren't needed
export type _UnusedGuard = Content | Part;

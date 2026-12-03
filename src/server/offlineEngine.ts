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
} from './db.ts';
import {
  addDaysToIso,
  extractReplyDirectiveTarget,
  extractSenderFromChatText,
  formatDueDateStatus,
  isGeneralGoalText,
  normalizeTodayIso,
} from '../lib/dateUtils.ts';
import type {
  AgentStep,
  HandleItAnalysis,
  HandleItFriendUpdate,
  HandleItResult,
  MessageLanguage,
  MessageUrgency,
  Platform,
  ReplyApprovalDraft,
  TaskItem,
} from '../types/socialmate.ts';

const TANGLISH_KEYWORDS = [
  'macha',
  'naalaiku',
  'varumbothu',
  'kondu',
  'varriya',
  'iruku',
  'da',
  'pa',
  'vaangitu',
  'marakkatha',
  'thambi',
  'pannanum',
  'panren',
  'innaiku',
  'epdi',
  'sollu',
  'mudinjitu',
  'vaa',
  'venum',
  'edutha',
  'kudu',
  'panna',
];

const URGENT_KEYWORDS = [
  'urgent',
  'asap',
  'stopped working',
  'broken',
  'demo',
  'submission',
  'submit',
  'deadline',
  'exam',
  'viva',
  'morning',
  'naalaiku',
  'tomorrow',
  'marakkatha',
  'don\'t forget',
  'dont forget',
  'please',
  '9:30',
  '9 am',
  'today',
];

const REQUEST_KEYWORDS = [
  'kondu varriya',
  'kondu vaa',
  'bring',
  'send',
  'share',
  'call',
  'remind',
  'buy',
  'vaangitu',
  'print',
  'push',
  'submit',
  'pack',
  'carry',
  'get me',
  'pick up',
];

function makeStepId(): string {
  return `step_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function detectLanguageOffline(text: string): MessageLanguage {
  if (/[\u0B80-\u0BFF]/.test(text)) return 'Tamil';
  const lower = text.toLowerCase();
  const hits = TANGLISH_KEYWORDS.filter((kw) =>
    new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lower)
  );
  if (hits.length >= 1) return 'Tanglish';
  return 'English';
}

export function extractTimeLabel(text: string): string {
  const exact = text.match(/\b(\d{1,2}(?::\d{2})?\s*(?:AM|PM|am|pm))\b/);
  if (exact) return exact[1].toUpperCase().replace(/\s+/, ' ');
  const lower = text.toLowerCase();
  if (lower.includes('morning') || lower.includes('காலை')) return '9:00 AM';
  if (lower.includes('evening') || lower.includes('மாலை')) return '6:00 PM';
  if (lower.includes('night') || lower.includes('tonight')) return '8:00 PM';
  return '';
}

export function extractDueDateInfo(
  text: string,
  clientToday?: string
): {
  dueDate: string;
  isTomorrow: boolean;
  dayLabel: string;
} {
  const lower = text.toLowerCase();
  const today = normalizeTodayIso(clientToday);
  const tomorrow = addDaysToIso(today, 1);

  if (
    lower.includes('tomorrow') ||
    lower.includes('naalaiku') ||
    lower.includes('nalai') ||
    text.includes('நாளை')
  ) {
    return { dueDate: tomorrow, isTomorrow: true, dayLabel: 'tomorrow' };
  }
  return { dueDate: today, isTomorrow: false, dayLabel: 'today' };
}

function extractRequestedItemAndContext(text: string): {
  actionTitle: string;
  itemName: string;
  eventContext: string;
  topics: string[];
} {
  const lower = text.toLowerCase();
  const topics: string[] = [];
  let itemName = '';
  let eventContext = '';

  // Detect event context
  const eventPatterns: [RegExp, string][] = [
    [/hackathon\s*demo/i, 'hackathon demo'],
    [/hackathon/i, 'hackathon'],
    [/dbms\s*lab(?:\s*record)?/i, 'DBMS lab'],
    [/mentor\s*review/i, 'mentor review'],
    [/project\s*review/i, 'project review'],
    [/presentation/i, 'presentation'],
    [/viva/i, 'viva'],
    [/interview/i, 'interview'],
    [/exam/i, 'exam'],
    [/demo/i, 'demo'],
    [/meeting/i, 'meeting'],
  ];
  for (const [re, label] of eventPatterns) {
    if (re.test(text)) {
      eventContext = label;
      topics.push(label);
      break;
    }
  }

  // Detect specific item requested
  const itemPatterns: [RegExp, string, string][] = [
    [/(?:extra\s+)?laptop\s*charger/i, 'extra laptop charger', 'laptop charger'],
    [/power\s*bank/i, 'power bank', 'power bank'],
    [/charger/i, 'charger', 'charger'],
    [/lab\s*record(?:\s*sheet)?/i, 'DBMS lab record sheet', 'lab record'],
    [/milk\s+and\s+(?:apples|fruits)/i, 'milk and apples', 'home groceries'],
    [/resume(?:\s*pdf)?/i, 'updated resume PDF', 'resume'],
    [/auth\s*(?:endpoints|branch)/i, 'auth endpoints to GitHub', 'auth branch'],
    [/notes/i, 'study notes', 'notes'],
    [/usb|pen\s*drive/i, 'USB drive', 'USB drive'],
    [/book|textbook/i, 'textbook', 'textbook'],
    [/earphones|headphones/i, 'earphones', 'earphones'],
  ];

  for (const [re, pretty, topic] of itemPatterns) {
    if (re.test(text)) {
      itemName = pretty;
      topics.push(topic);
      break;
    }
  }

  // Generic extraction for "bring X" / "un X kondu varriya" / "send X" / "call X"
  if (!itemName) {
    const tanglishBring = text.match(/(?:un|unga|antha|extra)?\s*([a-zA-Z0-9\s]{3,40}?)\s+kondu\s+var/i);
    const engBring = text.match(/(?:bring|send|share|buy|pick up|pack)\s+(?:your\s+|the\s+|my\s+)?([a-zA-Z0-9\s]{3,40}?)(?:[?.!,]|$|\s+tomorrow|\s+today|\s+before|\s+by|\s+for)/i);
    if (tanglishBring?.[1]) {
      itemName = tanglishBring[1].trim();
      topics.push(itemName);
    } else if (engBring?.[1]) {
      itemName = engBring[1].trim();
      topics.push(itemName);
    }
  }

  let verb = 'Follow up on';
  if (/kondu\s+var|bring|carry|pack/i.test(lower)) verb = 'Bring';
  else if (/send|share|push/i.test(lower)) verb = 'Send';
  else if (/buy|vaangitu|pick up/i.test(lower)) verb = 'Buy';
  else if (/call|ring/i.test(lower)) verb = 'Call';
  else if (/submit/i.test(lower)) verb = 'Submit';
  else if (/remind/i.test(lower)) verb = 'Remember';

  const actionTitle = itemName
    ? `${verb} ${itemName}`
    : eventContext
      ? `Prepare for ${eventContext}`
      : 'Respond and follow up on friend request';

  return { actionTitle, itemName, eventContext, topics: Array.from(new Set(topics)) };
}

export function buildOfflineReplies(params: {
  friendName: string;
  language: MessageLanguage;
  itemName: string;
  eventContext: string;
  dayLabel: string;
  dueTime: string;
  isRequest: boolean;
}): ReplyApprovalDraft[] {
  const { friendName, language, itemName, eventContext, dayLabel, dueTime, isRequest } = params;
  const itemText = itemName || 'it';
  const timeHint = dueTime ? ` ${dueTime}` : '';
  const eventHint = eventContext ? ` ${eventContext} ku` : '';

  if (language === 'Tanglish') {
    if (isRequest) {
      return [
        {
          tone: 'Short',
          text: `Done macha, ${dayLabel === 'tomorrow' ? 'naalaiku' : 'innaiku'} ${itemText} kondu varen!`,
          whyItFits: 'Quick Tanglish confirmation.',
        },
        {
          tone: 'Funny',
          text: `Sure da, ${itemText} kondu varen — aana${eventHint} success aana canteen treat venum!`,
          whyItFits: 'Light playful banter for a close friend.',
        },
        {
          tone: 'Professional',
          text: `Sure ${friendName}, I will bring the ${itemText} ${dayLabel}${timeHint ? ` before ${dueTime}` : ''}. All the best!`,
          whyItFits: 'Clear and polite confirmation.',
        },
        {
          tone: 'Friendly',
          text: `Kandippa da! Naalaiku${timeHint} munadiye ${itemText} kondu varen, tension aagatha — all the best${eventHint}!`,
          whyItFits: 'Warm, reassuring Tanglish reply.',
        },
      ];
    }
    return [
      {
        tone: 'Short',
        text: 'Done macha, noted!',
        whyItFits: 'Quick acknowledgement.',
      },
      {
        tone: 'Funny',
        text: 'Aiyoo serida, naan paathukaren!',
        whyItFits: 'Playful friendly tone.',
      },
      {
        tone: 'Professional',
        text: `Thanks for the update, ${friendName}. Noted and will follow up soon.`,
        whyItFits: 'Polite clear response.',
      },
      {
        tone: 'Friendly',
        text: 'Sure da, thanks for telling me! Catch up soon.',
        whyItFits: 'Warm casual Tanglish.',
      },
    ];
  }

  if (language === 'Tamil') {
    return [
      {
        tone: 'Short',
        text: 'சரி, கண்டிப்பா கொண்டு வரேன்!',
        whyItFits: 'சுருக்கமான பதில்.',
      },
      {
        tone: 'Funny',
        text: 'கண்டிப்பா கொண்டு வரேன், ஆனா ட்ரீட் மறக்காத!',
        whyItFits: 'நட்பான நகைச்சுவை.',
      },
      {
        tone: 'Professional',
        text: `கண்டிப்பாக ${friendName}, ${dayLabel === 'tomorrow' ? 'நாளை' : 'இன்று'} நேரத்திற்கு ஏற்பாடு செய்கிறேன்.`,
        whyItFits: 'மரியாதையான பதில்.',
      },
      {
        tone: 'Friendly',
        text: 'கவலைப்படாதே, நான் சரியான நேரத்தில் எடுத்துட்டு வரேன்!',
        whyItFits: 'அன்பான பதில்.',
      },
    ];
  }

  // English
  if (isRequest) {
    return [
      {
        tone: 'Short',
        text: `Got it! I’ll bring the ${itemText} ${dayLabel}${timeHint ? ` by ${dueTime}` : ''}.`,
        whyItFits: 'Crisp, fast confirmation.',
      },
      {
        tone: 'Funny',
        text: `I’ve got your back with the ${itemText} — coffee is on you after the ${eventContext || 'session'}!`,
        whyItFits: 'Playful and supportive.',
      },
      {
        tone: 'Professional',
        text: `Hi ${friendName}, confirmed — I will make sure to bring the ${itemText} ${dayLabel}${timeHint ? ` before ${dueTime}` : ''}.`,
        whyItFits: 'Polite and dependable.',
      },
      {
        tone: 'Friendly',
        text: `No worries at all, ${friendName}! I’ve set a reminder so I’ll definitely bring the ${itemText} ${dayLabel}. Good luck!`,
        whyItFits: 'Warm and reassuring.',
      },
    ];
  }

  return [
    {
      tone: 'Short',
      text: 'Got it, thanks for letting me know!',
      whyItFits: 'Quick acknowledgement.',
    },
    {
      tone: 'Funny',
      text: 'Noted and locked into my brain (well, SOCIALMATE’s brain)!',
      whyItFits: 'Light and friendly.',
    },
    {
      tone: 'Professional',
      text: `Thank you for the update, ${friendName}. I will follow up shortly.`,
      whyItFits: 'Polite professional tone.',
    },
    {
      tone: 'Friendly',
      text: `Thanks ${friendName}! Appreciate the heads-up — talk soon.`,
      whyItFits: 'Warm everyday reply.',
    },
  ];
}

export function isGeneralGoalPrompt(text: string): boolean {
  return isGeneralGoalText(text);
}

function findMatchingFriendName(text: string, friends: { name: string }[]): string | null {
  const lower = text.toLowerCase();
  for (const f of friends) {
    const first = f.name.toLowerCase().split(/\s+/)[0];
    if (lower.includes(f.name.toLowerCase()) || (first.length >= 3 && new RegExp(`\\b${first}\\b`, 'i').test(lower))) {
      return f.name;
    }
  }
  return null;
}

export function runOfflineGeneralGoal(params: {
  inputText: string;
  notice: string | null;
  clientToday?: string;
}): HandleItResult {
  const started = Date.now();
  const steps: AgentStep[] = [];
  const today = normalizeTodayIso(params.clientToday);
  const inputText = params.inputText.trim();
  const lower = inputText.toLowerCase();
  const snapshotBefore = getDashboardSnapshot();

  // 1. Reply-to-friend directive ("Reply to Priya in my style", "Draft a reply to Amma")
  const replyTarget = extractReplyDirectiveTarget(inputText);
  if (replyTarget) {
    const matchedFriend = findFriendByName(replyTarget);
    const friendMessages = matchedFriend
      ? snapshotBefore.messages.filter(
          (m) => m.friendId === matchedFriend.id && m.direction === 'incoming'
        )
      : [];
    const targetMsg = friendMessages.find((m) => !m.replied) ?? friendMessages[0] ?? null;

    steps.push({
      id: makeStepId(),
      stepNumber: 1,
      kind: 'tool_call',
      label: matchedFriend
        ? `Searched stored messages for ${matchedFriend.name} (${friendMessages.length} incoming found)`
        : `Searched stored friends for "${replyTarget}" (no match found)`,
      toolName: 'search_memory',
      input: { query: replyTarget, friendName: replyTarget },
      output: {
        friendFound: Boolean(matchedFriend),
        latestMessageFound: Boolean(targetMsg),
        latestMessagePreview: targetMsg?.content.slice(0, 120) ?? null,
      },
      status: 'completed',
      durationMs: Date.now() - started,
      timestamp: new Date().toISOString(),
    });

    if (!matchedFriend || !targetMsg) {
      return {
        id: `handle_${Date.now()}`,
        createdAt: new Date().toISOString(),
        mode: 'offline',
        notice: params.notice,
        modelUsed: 'Local Rule Engine',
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
          summary: `I don't have enough information yet — no stored incoming message from "${replyTarget}" was found.`,
          mood: 'Needs Context',
          language: getStyleProfile().preferredLanguage,
        },
        replies: [],
        tomorrowsWork: [],
        reminders: [],
        friendUpdate: null,
        briefingText: `I don't have enough information yet — I couldn't find any incoming messages from ${replyTarget} in your workspace. Paste their message above and click Handle it to draft replies.`,
        steps,
        snapshot: getDashboardSnapshot(),
      };
    }

    const lang = targetMsg.language || detectLanguageOffline(targetMsg.content);
    const { dayLabel } = extractDueDateInfo(targetMsg.content, today);
    const dueTime = extractTimeLabel(targetMsg.content);
    const { itemName, eventContext } = extractRequestedItemAndContext(targetMsg.content);
    const isReq = REQUEST_KEYWORDS.some((kw) => targetMsg.content.toLowerCase().includes(kw));

    const replies = buildOfflineReplies({
      friendName: matchedFriend.name,
      language: lang,
      itemName,
      eventContext,
      dayLabel,
      dueTime,
      isRequest: isReq,
    });

    steps.push({
      id: makeStepId(),
      stepNumber: 2,
      kind: 'tool_call',
      label: `Drafted ${replies.length} ${lang} replies for ${matchedFriend.name} (awaiting your approval)`,
      toolName: 'draft_replies',
      input: { friendName: matchedFriend.name, messageId: targetMsg.id, language: lang },
      output: { ok: true, sent: false, draftsCount: replies.length },
      status: 'completed',
      durationMs: 1,
      timestamp: new Date().toISOString(),
    });

    return {
      id: `handle_${Date.now()}`,
      createdAt: new Date().toISOString(),
      mode: 'offline',
      notice: params.notice,
      modelUsed: 'Local Rule Engine',
      geminiCallsUsed: 0,
      kind: 'goal',
      inputText,
      friendId: matchedFriend.id,
      friendName: matchedFriend.name,
      platform: targetMsg.platform,
      messageId: targetMsg.id,
      analysis: {
        priority: targetMsg.urgency,
        needsReply: !targetMsg.replied,
        summary: `Latest message from ${matchedFriend.name} (${targetMsg.platform}): "${targetMsg.content.slice(0, 160)}"`,
        mood: 'Ready to Reply',
        language: lang,
      },
      replies,
      tomorrowsWork: [],
      reminders: [],
      friendUpdate: null,
      briefingText: `Found ${matchedFriend.name}'s latest ${targetMsg.platform} message and drafted ${replies.length} ${lang} reply options below. Review, edit, or approve before logging.`,
      steps,
      snapshot: getDashboardSnapshot(),
    };
  }

  // 2. Direct reminder / task / memory creation command ("Remind me to...", "Add a task...")
  const isReminderCmd =
    /^(?:please\s+)?(?:remind\s+me(?:\s+to)?|set\s+(?:a\s+)?reminder(?:\s+(?:to|for))?|add\s+(?:a\s+)?reminder(?:\s+(?:to|for))?|create\s+(?:a\s+)?reminder(?:\s+(?:to|for))?|reminder\s*:)/i.test(
      inputText
    );
  const isTaskCmd =
    /^(?:please\s+)?(?:add|create|save|schedule)\s+(?:a\s+)?(?:new\s+)?(?:task|todo|to-do)(?:\s+(?:to|for))?|^(?:todo|to-do|task)\s*:/i.test(
      inputText
    );

  if (isReminderCmd || isTaskCmd) {
    const { dueDate, dayLabel } = extractDueDateInfo(inputText, today);
    const dueTime = extractTimeLabel(inputText);
    const cleanedTitle = inputText
      .replace(
        /^(?:please\s+)?(?:remind\s+me(?:\s+to)?|set\s+(?:a\s+)?reminder(?:\s+(?:to|for))?|add\s+(?:a\s+)?reminder(?:\s+(?:to|for))?|create\s+(?:a\s+)?reminder(?:\s+(?:to|for))?|reminder\s*:|(?:add|create|save|schedule)\s+(?:a\s+)?(?:new\s+)?(?:task|todo|to-do)(?:\s+(?:to|for))?|(?:todo|to-do|task)\s*:)\s*/i,
        ''
      )
      .replace(/\s+(?:at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?|tonight|tomorrow|today|this\s+evening|in\s+the\s+morning)\b/gi, '')
      .replace(/[.!?]+$/, '')
      .trim();
    const finalTitle = cleanedTitle
      ? cleanedTitle.charAt(0).toUpperCase() + cleanedTitle.slice(1)
      : inputText;

    const mentionedFriendName = findMatchingFriendName(inputText, snapshotBefore.friends);
    const matchedFriend = mentionedFriendName ? findFriendByName(mentionedFriendName) : null;

    const saved = createTask({
      friendId: matchedFriend?.id ?? null,
      title: finalTitle,
      dueDate,
      dueTime: dueTime || (isReminderCmd ? (dayLabel === 'tomorrow' ? '9:00 AM tomorrow' : 'Today') : ''),
      isReminder: isReminderCmd,
      priority: 'high',
      source: 'SocialMate Agent',
    });

    steps.push({
      id: makeStepId(),
      stepNumber: 1,
      kind: 'tool_call',
      label: isReminderCmd
        ? `Set reminder: "${saved.title}" (${saved.dueTime || saved.dueDate})`
        : `Saved task: "${saved.title}" (due ${saved.dueDate}${saved.dueTime ? ` ${saved.dueTime}` : ''})`,
      toolName: isReminderCmd ? 'set_reminder' : 'save_task',
      input: {
        title: saved.title,
        dueDate: saved.dueDate,
        dueTime: saved.dueTime,
        friendName: matchedFriend?.name ?? null,
      },
      output: { ok: true, id: saved.id, isReminder: saved.isReminder },
      status: 'completed',
      durationMs: Date.now() - started,
      timestamp: new Date().toISOString(),
    });

    const dateStatus = formatDueDateStatus(saved.dueDate, today).label;
    const summaryText = isReminderCmd
      ? `Reminder saved: "${saved.title}" for ${dateStatus || saved.dueDate}${saved.dueTime ? ` at ${saved.dueTime}` : ''}.`
      : `Task saved: "${saved.title}" due ${dateStatus || saved.dueDate}${saved.dueTime ? ` at ${saved.dueTime}` : ''}.`;

    return {
      id: `handle_${Date.now()}`,
      createdAt: new Date().toISOString(),
      mode: 'offline',
      notice: params.notice,
      modelUsed: 'Local Rule Engine',
      geminiCallsUsed: 0,
      kind: 'goal',
      inputText,
      friendId: matchedFriend?.id ?? null,
      friendName: matchedFriend?.name ?? '',
      platform: 'WhatsApp',
      messageId: null,
      analysis: {
        priority: 'important',
        needsReply: false,
        summary: summaryText,
        mood: 'Action Completed',
        language: getStyleProfile().preferredLanguage,
      },
      replies: [],
      tomorrowsWork: isReminderCmd ? [] : [saved],
      reminders: isReminderCmd ? [saved] : [],
      friendUpdate: null,
      briefingText: `${summaryText} You can check it off anytime in Tasks & Reminders.`,
      steps,
      snapshot: getDashboardSnapshot(),
    };
  }

  // 3. Friend / Memory Q&A ("Who is Priya?", "What did we discuss with Ravi?", "What did Amma say?")
  const isFriendQuestion =
    /^(?:who\s+is|tell\s+me\s+about|what\s+did\s+we\s+(?:discuss|talk\s+about)|what\s+did\s+[a-z]+\s+(?:say|ask|send|message)|what\s+does\s+[a-z]+\s+expect|what\s+should\s+i\s+remember\s+about|search\s+memory|find\s+in\s+memory)/i.test(
      inputText
    );
  if (isFriendQuestion) {
    const mentionedName = findMatchingFriendName(inputText, snapshotBefore.friends);
    const queryTerm =
      mentionedName ||
      inputText
        .replace(
          /^(?:who\s+is|tell\s+me\s+about|what\s+did\s+we\s+(?:discuss|talk\s+about)\s*(?:with)?|what\s+should\s+i\s+remember\s+about|search\s+memory\s*(?:for)?|find\s+in\s+memory\s*(?:for)?)\s*/i,
          ''
        )
        .replace(/\s+(?:and\s+what\s+did\s+we.*|expect.*|say.*|ask.*)$/i, '')
        .replace(/[?.!]+$/, '')
        .trim();

    const matches = searchAllStoredData(queryTerm || inputText, mentionedName ?? undefined);

    steps.push({
      id: makeStepId(),
      stepNumber: 1,
      kind: 'tool_call',
      label: `Searched stored friends, chats & memory for "${queryTerm || inputText}" (${matches.totalMatches} matches)`,
      toolName: 'search_memory',
      input: { query: queryTerm || inputText, friendName: mentionedName ?? undefined },
      output: {
        totalMatches: matches.totalMatches,
        friends: matches.friends.length,
        messages: matches.messages.length,
        memories: matches.memories.length,
        tasks: matches.tasks.length,
      },
      status: 'completed',
      durationMs: Date.now() - started,
      timestamp: new Date().toISOString(),
    });

    if (matches.totalMatches === 0) {
      return {
        id: `handle_${Date.now()}`,
        createdAt: new Date().toISOString(),
        mode: 'offline',
        notice: params.notice,
        modelUsed: 'Local Rule Engine',
        geminiCallsUsed: 0,
        kind: 'goal',
        inputText,
        friendId: null,
        friendName: '',
        platform: 'WhatsApp',
        messageId: null,
        analysis: {
          priority: 'casual',
          needsReply: false,
          summary: `I don't have enough information yet about "${queryTerm || inputText}".`,
          mood: 'Evidence Check',
          language: getStyleProfile().preferredLanguage,
        },
        replies: [],
        tomorrowsWork: [],
        reminders: [],
        friendUpdate: null,
        briefingText: `I don't have enough information yet — no stored profile, message, memory, or task matched "${queryTerm || inputText}".`,
        steps,
        snapshot: getDashboardSnapshot(),
      };
    }

    const lines: string[] = [];
    const primaryFriend = matches.friends[0] ?? null;
    if (primaryFriend) {
      lines.push(
        `Profile: ${primaryFriend.name} (${primaryFriend.circle} on ${primaryFriend.platform}) · Style: ${primaryFriend.communicationStyle}${primaryFriend.topics.length ? ` · Topics: ${primaryFriend.topics.join(', ')}` : ''}.`
      );
      if (primaryFriend.notes) {
        lines.push(`Notes: ${primaryFriend.notes}`);
      }
    }
    if (matches.messages.length > 0) {
      const msgLines = matches.messages
        .slice(0, 3)
        .map(
          (m) =>
            `${m.direction === 'incoming' ? m.friendName ?? 'Contact' : 'You'} (${m.platform}): "${m.content.slice(0, 120)}"`
        );
      lines.push(`Recent messages: ${msgLines.join(' | ')}`);
    }
    if (matches.memories.length > 0) {
      lines.push(
        `Memories & commitments: ${matches.memories
          .slice(0, 3)
          .map((mem) => {
            const st = mem.dueDate ? formatDueDateStatus(mem.dueDate, today).label : '';
            return `${mem.category}: ${mem.title}${st ? ` (${st})` : ''}`;
          })
          .join('; ')}.`
      );
    }
    const openTasks = matches.tasks.filter((t) => !t.completed);
    if (openTasks.length > 0) {
      lines.push(
        `Open tasks: ${openTasks
          .slice(0, 3)
          .map((t) => `${t.title} (${formatDueDateStatus(t.dueDate, today).label || t.dueDate})`)
          .join('; ')}.`
      );
    }

    return {
      id: `handle_${Date.now()}`,
      createdAt: new Date().toISOString(),
      mode: 'offline',
      notice: params.notice,
      modelUsed: 'Local Rule Engine',
      geminiCallsUsed: 0,
      kind: 'goal',
      inputText,
      friendId: primaryFriend?.id ?? null,
      friendName: primaryFriend?.name ?? '',
      platform: primaryFriend?.platform ?? 'WhatsApp',
      messageId: null,
      analysis: {
        priority: openTasks.length > 0 ? 'important' : 'casual',
        needsReply: matches.messages.some((m) => m.direction === 'incoming' && !m.replied),
        summary: primaryFriend
          ? `Found stored context for ${primaryFriend.name}: ${matches.messages.length} message(s), ${matches.memories.length} memory item(s), and ${openTasks.length} open task(s).`
          : `Found ${matches.totalMatches} stored record(s) matching "${queryTerm}".`,
        mood: 'Evidence-Backed Answer',
        language: getStyleProfile().preferredLanguage,
      },
      replies: [],
      tomorrowsWork: openTasks.filter((t) => !t.isReminder),
      reminders: openTasks.filter((t) => t.isReminder),
      friendUpdate: null,
      briefingText: lines.join('\n'),
      steps,
      snapshot: getDashboardSnapshot(),
    };
  }

  // 4. General Schedule / Overdue / Tomorrow Overview
  const overview = getPendingOverview(false, today);
  const tomorrow = overview.tomorrow;

  steps.push({
    id: makeStepId(),
    stepNumber: 1,
    kind: 'tool_call',
    label: `Checked pending tasks & memory locally (${overview.overdueTasks.length} overdue tasks, ${overview.overdueMemories.length} overdue commitments, ${overview.unrepliedMessages.length} unreplied)`,
    toolName: 'get_pending_tasks',
    input: { includeOverdueOnly: false, today: overview.today },
    output: {
      today: overview.today,
      overdueTasksCount: overview.overdueTasks.length,
      overdueCommitmentsCount: overview.overdueMemories.length,
      upcomingCount: overview.upcomingTasks.length,
      unrepliedCount: overview.unrepliedMessages.length,
      upcomingDatesCount: overview.upcomingDates.length,
      openLearningCount: overview.incompleteHabits.length,
    },
    status: 'completed',
    durationMs: Date.now() - started,
    timestamp: new Date().toISOString(),
  });

  const tomorrowsTasks = [...overview.overdueTasks, ...overview.upcomingTasks].filter(
    (t) => !t.isReminder && (t.dueDate === tomorrow || t.dueDate <= overview.today)
  );
  const reminders = [...overview.overdueTasks, ...overview.upcomingTasks].filter(
    (t) => t.isReminder
  );

  const lines: string[] = [];
  const totalOverdue = overview.overdueTasks.length + overview.overdueMemories.length;
  if (totalOverdue > 0) {
    const overdueItems = [
      ...overview.overdueTasks.map((t) => {
        const st = formatDueDateStatus(t.dueDate, overview.today);
        return `${t.title} [${st.label}, due ${t.dueDate}]`;
      }),
      ...overview.overdueMemories.map((m) => {
        const st = formatDueDateStatus(m.dueDate, overview.today);
        return `${m.category}: ${m.title} [${st.label}, due ${m.dueDate}]`;
      }),
    ];
    lines.push(`OVERDUE (${totalOverdue}): ${overdueItems.join('; ')}.`);
  }
  if (overview.unrepliedMessages.length > 0) {
    lines.push(
      `Unreplied messages (${overview.unrepliedMessages.length}): ${overview.unrepliedMessages
        .map((m) => `${m.friendName} on ${m.platform} (${m.urgency})`)
        .join(', ')}.`
    );
  }
  if (overview.upcomingDates.length > 0) {
    lines.push(
      `Upcoming birthdays & commitments: ${overview.upcomingDates
        .map((mem) => {
          const st = formatDueDateStatus(mem.dueDate, overview.today);
          return `${mem.title}${mem.dueDate ? ` (${st.label} · ${mem.dueDate})` : ''}`;
        })
        .join('; ')}.`
    );
  }
  if (overview.incompleteHabits.length > 0) {
    lines.push(
      `Open learning goals today: ${overview.incompleteHabits
        .map((h) => {
          const st = h.deadline ? formatDueDateStatus(h.deadline, overview.today) : null;
          return `${h.platform} — ${h.title}${st?.label ? ` (${st.label})` : ''}`;
        })
        .join(', ')}.`
    );
  }

  const briefingText =
    lines.length > 0
      ? lines.join('\n')
      : lower.includes('tomorrow')
        ? 'Your schedule for tomorrow looks clear — no overdue items or urgent tasks found.'
        : 'You are all caught up — no overdue tasks, urgent unreplied messages, or missed reminders found in stored data.';

  const snapshot = getDashboardSnapshot();

  return {
    id: `handle_${Date.now()}`,
    createdAt: new Date().toISOString(),
    mode: 'offline',
    notice: params.notice,
    modelUsed: 'Local Rule Engine',
    geminiCallsUsed: 0,
    kind: 'goal',
    inputText,
    friendId: null,
    friendName: '',
    platform: 'WhatsApp',
    messageId: null,
    analysis: {
      priority: totalOverdue > 0 || overview.urgentMessages.length > 0 ? 'urgent' : 'important',
      needsReply: overview.unrepliedMessages.length > 0,
      summary: `As of ${overview.today}: ${totalOverdue} OVERDUE item${totalOverdue === 1 ? '' : 's'}, ${overview.unrepliedMessages.length} unreplied message${overview.unrepliedMessages.length === 1 ? '' : 's'}, and ${overview.upcomingDates.length} upcoming commitment${overview.upcomingDates.length === 1 ? '' : 's'}.`,
      mood: 'Organized Briefing',
      language: getStyleProfile().preferredLanguage,
    },
    replies: [],
    tomorrowsWork: tomorrowsTasks,
    reminders,
    friendUpdate: null,
    briefingText,
    steps,
    snapshot,
  };
}

export function runOfflineHandleChat(params: {
  text: string;
  friendName: string;
  platform: Platform;
  notice: string | null;
  clientToday?: string;
}): HandleItResult {
  const { platform, notice, clientToday } = params;
  const rawFriendName = params.friendName.trim();
  const rawText = params.text.trim();
  const steps: AgentStep[] = [];
  const t0 = Date.now();

  // Route goals, commands, reply directives, and questions properly
  if (isGeneralGoalPrompt(rawText)) {
    return runOfflineGeneralGoal({ inputText: rawText, notice, clientToday });
  }

  // Extract sender name if pasted as "Priya sent: ..." or "Ravi: ..."
  const knownNames = getDashboardSnapshot().friends.map((f) => f.name);
  const extracted = extractSenderFromChatText(rawText, knownNames);
  const senderName =
    rawFriendName && rawFriendName.toLowerCase() !== 'friend'
      ? rawFriendName
      : extracted.senderName || 'Friend';
  const text = extracted.senderName ? extracted.cleanedText : rawText;

  const language = detectLanguageOffline(text);
  const { dueDate, isTomorrow, dayLabel } = extractDueDateInfo(text, clientToday);
  const dueTime = extractTimeLabel(text);
  const lower = text.toLowerCase();

  const hasRequestKeyword = REQUEST_KEYWORDS.some((kw) => lower.includes(kw));
  const hasUrgentKeyword = URGENT_KEYWORDS.some((kw) => lower.includes(kw));
  const hasQuestion = text.includes('?') || /varriya|can you|could you|will you|did you/i.test(lower);

  const priority: MessageUrgency =
    hasUrgentKeyword && (hasRequestKeyword || hasQuestion)
      ? 'urgent'
      : hasRequestKeyword || hasUrgentKeyword
        ? 'important'
        : 'casual';

  const needsReply = hasQuestion || hasRequestKeyword || priority !== 'casual';
  const mood = lower.includes('stopped working') || lower.includes('please')
    ? 'Urgent / Seeking Help'
    : priority === 'urgent'
      ? 'Time-Sensitive'
      : priority === 'important'
        ? 'Focused / Practical'
        : 'Casual / Friendly';

  const { actionTitle, itemName, eventContext, topics } = extractRequestedItemAndContext(text);

  const summary = hasRequestKeyword
    ? `${senderName} asked you to ${actionTitle.toLowerCase()} ${dayLabel}${dueTime ? ` around ${dueTime}` : ''}${eventContext ? ` for the ${eventContext}` : ''}.`
    : `${senderName} sent a ${priority} ${language} message on ${platform}.`;

  // 1. Find or create friend & save message
  let friend = findFriendByName(senderName);
  let createdFriend = false;
  if (!friend) {
    friend = createFriend({
      name: senderName,
      handle: '',
      platform,
      circle: 'Close Friend',
      priorityScore: priority === 'urgent' ? 4 : 3,
      communicationStyle: language === 'Tanglish' ? 'Casual Tanglish' : language,
      topics,
      notes: `Added from ${platform} chat.`,
    });
    createdFriend = true;
  }

  const savedMessage = createMessage({
    friendId: friend.id,
    platform,
    direction: 'incoming',
    content: text,
    urgency: priority,
    needsReply,
    replied: false,
    language,
    aiSummary: summary,
    suggestedAction: hasRequestKeyword ? `${actionTitle} and confirm with ${senderName}.` : `Reply to ${senderName}.`,
    detectedCommitment: hasRequestKeyword ? actionTitle : null,
  });

  steps.push({
    id: makeStepId(),
    stepNumber: 1,
    kind: 'tool_call',
    label: `Analysed chat from ${friend.name} (${priority}, ${language})`,
    toolName: 'analyze_chat',
    input: { senderName: friend.name, platform, text },
    output: {
      messageId: savedMessage.id,
      priority,
      needsReply,
      mood,
      language,
      summary,
    },
    status: 'completed',
    durationMs: Date.now() - t0,
    timestamp: new Date().toISOString(),
  });

  // 2. Save task(s) & memory if request/promise detected
  const tomorrowsWork: TaskItem[] = [];
  const reminders: TaskItem[] = [];

  if (hasRequestKeyword || priority === 'urgent') {
    const taskTitle = eventContext ? `${actionTitle} (${eventContext})` : actionTitle;
    const savedTask = createTask({
      friendId: friend.id,
      title: taskTitle,
      dueDate,
      dueTime: dueTime || (isTomorrow ? '9:00 AM' : 'Today'),
      isReminder: false,
      priority: priority === 'urgent' ? 'high' : 'medium',
      source: `${platform} from ${friend.name}`,
    });
    tomorrowsWork.push(savedTask);

    steps.push({
      id: makeStepId(),
      stepNumber: 2,
      kind: 'tool_call',
      label: `Saved task: "${savedTask.title}" (due ${savedTask.dueDate}${savedTask.dueTime ? ` ${savedTask.dueTime}` : ''})`,
      toolName: 'save_task',
      input: {
        title: savedTask.title,
        dueDate: savedTask.dueDate,
        dueTime: savedTask.dueTime,
        priority: savedTask.priority,
      },
      output: { ok: true, taskId: savedTask.id },
      status: 'completed',
      durationMs: 2,
      timestamp: new Date().toISOString(),
    });

    createMemory({
      friendId: friend.id,
      category: 'Friend Request',
      title: taskTitle,
      details: `${friend.name} asked on ${platform}: "${text.slice(0, 180)}"`,
      dueDate,
      source: `${platform} · Offline Engine`,
    });

    // 3. Auto-create smart reminders (e.g. 8:00 PM tonight & 7:30 AM tomorrow for morning tomorrow tasks)
    const todayDate = normalizeTodayIso(clientToday);
    if (isTomorrow) {
      const tonightRem = createTask({
        friendId: friend.id,
        title: `Pack/prepare: ${actionTitle} for ${friend.name}`,
        dueDate: todayDate,
        dueTime: '8:00 PM tonight',
        isReminder: true,
        priority: 'high',
        source: `Auto-Reminder · ${friend.name}`,
      });
      const morningRem = createTask({
        friendId: friend.id,
        title: `Don't forget: ${actionTitle}${dueTime ? ` (needed by ${dueTime})` : ''}`,
        dueDate,
        dueTime: '7:30 AM tomorrow',
        isReminder: true,
        priority: 'high',
        source: `Auto-Reminder · ${friend.name}`,
      });
      reminders.push(tonightRem, morningRem);

      steps.push({
        id: makeStepId(),
        stepNumber: 2,
        kind: 'tool_call',
        label: `Set 2 reminders: 8:00 PM tonight & 7:30 AM tomorrow`,
        toolName: 'set_reminder',
        input: {
          reminders: ['8:00 PM tonight', '7:30 AM tomorrow'],
          forTask: taskTitle,
        },
        output: { ok: true, reminderIds: [tonightRem.id, morningRem.id] },
        status: 'completed',
        durationMs: 2,
        timestamp: new Date().toISOString(),
      });
    } else {
      const todayRem = createTask({
        friendId: friend.id,
        title: `Reminder: ${actionTitle} for ${friend.name}`,
        dueDate: todayDate,
        dueTime: dueTime || 'In 1 hour',
        isReminder: true,
        priority: 'high',
        source: `Auto-Reminder · ${friend.name}`,
      });
      reminders.push(todayRem);

      steps.push({
        id: makeStepId(),
        stepNumber: 2,
        kind: 'tool_call',
        label: `Set reminder: "${todayRem.title}" (${todayRem.dueTime})`,
        toolName: 'set_reminder',
        input: { title: todayRem.title, dueTime: todayRem.dueTime },
        output: { ok: true, reminderId: todayRem.id },
        status: 'completed',
        durationMs: 1,
        timestamp: new Date().toISOString(),
      });
    }
  }

  // 4. Update Friend Profile (case-insensitive topic merge, observed facts only)
  const seenTopics = new Set(friend.topics.map((t) => t.toLowerCase()));
  const newlyAddedTopics = topics.filter((t) => !seenTopics.has(t.toLowerCase()));
  const mergedTopics = [...friend.topics, ...newlyAddedTopics].slice(0, 12);
  const newNote = hasRequestKeyword
    ? `Asked to ${actionTitle.toLowerCase()}${eventContext ? ` for ${eventContext}` : ''} (${dueDate}).`
    : '';
  const mergedNotes =
    newNote && !friend.notes.includes(newNote)
      ? [friend.notes, newNote].filter(Boolean).join(' · ')
      : friend.notes;
  const styleObserved =
    language === 'Tanglish' && !friend.communicationStyle.toLowerCase().includes('tanglish')
      ? 'Casual Tanglish'
      : null;

  updateFriend(friend.id, {
    topics: mergedTopics,
    notes: mergedNotes,
    communicationStyle: styleObserved ?? friend.communicationStyle,
  });

  const friendUpdate: HandleItFriendUpdate = {
    friendId: friend.id,
    friendName: friend.name,
    created: createdFriend,
    addedTopics: newlyAddedTopics,
    updatedStyle: styleObserved,
    addedNote: newNote || null,
  };

  steps.push({
    id: makeStepId(),
    stepNumber: 2,
    kind: 'tool_call',
    label: `Updated ${friend.name}'s profile`,
    toolName: 'update_friend_profile',
    input: { name: friend.name, addedTopics: newlyAddedTopics, addedNote: newNote },
    output: { ok: true, friendId: friend.id, topics: mergedTopics },
    status: 'completed',
    durationMs: 1,
    timestamp: new Date().toISOString(),
  });

  // 5. Draft 4 replies matching language
  const replies = buildOfflineReplies({
    friendName: friend.name,
    language,
    itemName,
    eventContext,
    dayLabel,
    dueTime,
    isRequest: hasRequestKeyword,
  });

  steps.push({
    id: makeStepId(),
    stepNumber: 3,
    kind: 'tool_call',
    label: `Drafted ${replies.length} ${language} reply options (awaiting your approval)`,
    toolName: 'draft_replies',
    input: { friendName: friend.name, language },
    output: { ok: true, sent: false, draftsCount: replies.length },
    status: 'completed',
    durationMs: 1,
    timestamp: new Date().toISOString(),
  });

  const analysis: HandleItAnalysis = {
    priority,
    needsReply,
    summary,
    mood,
    language,
  };

  return {
    id: `handle_${Date.now()}`,
    createdAt: new Date().toISOString(),
    mode: 'offline',
    notice,
    modelUsed: 'Local Rule Engine',
    geminiCallsUsed: 0,
    kind: 'chat',
    inputText: text,
    friendId: friend.id,
    friendName: friend.name,
    platform,
    messageId: savedMessage.id,
    analysis,
    replies,
    tomorrowsWork,
    reminders,
    friendUpdate,
    briefingText: summary,
    steps,
    snapshot: getDashboardSnapshot(),
  };
}

/**
 * Pure local proactive inspection — 0 Gemini quota consumed on app open!
 */
export function runLocalProactiveOverview() {
  const overview = getPendingOverview(false);
  const allSearch = searchAllStoredData('');
  return { overview, totalFriends: allSearch.friends.length };
}

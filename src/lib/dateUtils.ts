/**
 * Shared local-calendar date utilities (browser & server).
 * Always derives "today" from local calendar year/month/day (never UTC slice)
 * and computes exact calendar day diffs using UTC midnight so DST never causes off-by-one bugs.
 */

export function getLocalDateIso(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseIsoDateToUtcMs(isoDate: string | null | undefined): number | null {
  if (!isoDate || typeof isoDate !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  return parseIsoDateToUtcMs(value) !== null;
}

export function normalizeTodayIso(clientToday?: string | null): string {
  if (typeof clientToday === 'string' && isValidIsoDate(clientToday)) {
    return clientToday.trim().slice(0, 10);
  }
  return getLocalDateIso(new Date());
}

export function addDaysToIso(isoDate: string, days: number): string {
  const ms = parseIsoDateToUtcMs(isoDate);
  const baseMs = ms ?? parseIsoDateToUtcMs(getLocalDateIso(new Date()))!;
  const shifted = new Date(baseMs + days * 86_400_000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Exact calendar day count from todayIso to targetIso.
 * today = 0, tomorrow = 1, yesterday = -1.
 */
export function getDaysFromToday(
  targetIso: string | null | undefined,
  todayIso: string = getLocalDateIso(new Date())
): number | null {
  const targetMs = parseIsoDateToUtcMs(targetIso);
  const todayMs = parseIsoDateToUtcMs(todayIso);
  if (targetMs === null || todayMs === null) return null;
  return Math.round((targetMs - todayMs) / 86_400_000);
}

export function isOverdueDate(
  targetIso: string | null | undefined,
  todayIso: string = getLocalDateIso(new Date())
): boolean {
  const diff = getDaysFromToday(targetIso, todayIso);
  return diff !== null && diff < 0;
}

export interface DueDateStatus {
  daysDiff: number | null;
  isOverdue: boolean;
  isToday: boolean;
  isTomorrow: boolean;
  label: string;
  shortLabel: string;
}

export function formatDueDateStatus(
  targetIso: string | null | undefined,
  todayIso: string = getLocalDateIso(new Date())
): DueDateStatus {
  const diff = getDaysFromToday(targetIso, todayIso);
  if (diff === null) {
    return {
      daysDiff: null,
      isOverdue: false,
      isToday: false,
      isTomorrow: false,
      label: '',
      shortLabel: '',
    };
  }
  if (diff < 0) {
    const overdueDays = Math.abs(diff);
    return {
      daysDiff: diff,
      isOverdue: true,
      isToday: false,
      isTomorrow: false,
      label: `OVERDUE (${overdueDays} ${overdueDays === 1 ? 'day' : 'days'} ago)`,
      shortLabel: 'OVERDUE',
    };
  }
  if (diff === 0) {
    return {
      daysDiff: 0,
      isOverdue: false,
      isToday: true,
      isTomorrow: false,
      label: 'Today (in 0 days)',
      shortLabel: 'Today (in 0 days)',
    };
  }
  if (diff === 1) {
    return {
      daysDiff: 1,
      isOverdue: false,
      isToday: false,
      isTomorrow: true,
      label: 'Tomorrow (in 1 day)',
      shortLabel: 'Tomorrow (in 1 day)',
    };
  }
  return {
    daysDiff: diff,
    isOverdue: false,
    isToday: false,
    isTomorrow: false,
    label: `in ${diff} days`,
    shortLabel: `in ${diff} days`,
  };
}

/**
 * Detects whether pasted text looks like a forwarded/pasted incoming message from someone
 * (e.g. "Ravi sent: ...", "Priya sent this chat: ...", "From Amma: ...").
 */
export function extractSenderFromChatText(
  text: string,
  knownFriendNames: string[] = []
): { senderName: string | null; cleanedText: string } {
  const trimmed = text.trim();
  if (!trimmed) return { senderName: null, cleanedText: '' };

  const resolveKnownName = (candidate: string): string => {
    const clean = candidate.trim().replace(/^@/, '');
    const lower = clean.toLowerCase();
    const exact = knownFriendNames.find((n) => n.toLowerCase() === lower);
    if (exact) return exact;
    const partial = knownFriendNames.find(
      (n) => n.toLowerCase().startsWith(`${lower} `) || n.toLowerCase().split(/\s+/)[0] === lower
    );
    return partial ?? clean;
  };

  // Pattern 1: "Ravi sent this chat: ..." / "Priya sent: ..." / "Ravi messaged: ..."
  const sentPattern =
    /^([A-Z][a-zA-Z]{1,24}(?:\s+[A-Z][a-zA-Z]{1,20})?)\s+(?:sent(?:\s+(?:me|this(?:\s+(?:chat|message|msg|text))?))?|messaged(?:\s+me)?|texted(?:\s+me)?|said)\s*[:\-–]?\s*(.+)$/is;
  const sentMatch = sentPattern.exec(trimmed);
  if (sentMatch) {
    const rawName = sentMatch[1].trim();
    const skipWords = new Set(['i', 'we', 'he', 'she', 'they', 'someone', 'please', 'can', 'could']);
    if (!skipWords.has(rawName.toLowerCase())) {
      let body = sentMatch[2].trim();
      // Strip trailing agent instruction like ". Handle it." or "Handle this."
      body = body.replace(/(?:^|\s*[.!]\s*)(?:please\s+)?handle\s+(?:it|this)\.?\s*$/i, '').trim();
      body = body.replace(/^["'“”]+|["'“”]+$/g, '').trim();
      return {
        senderName: resolveKnownName(rawName),
        cleanedText: body || trimmed,
      };
    }
  }

  // Pattern 2: "From Ravi: ..." or "Ravi: ..."
  const colonPattern = /^(?:from\s+)?([A-Z][a-zA-Z]{1,24})\s*:\s*(.+)$/s;
  const colonMatch = colonPattern.exec(trimmed);
  if (colonMatch) {
    const rawName = colonMatch[1].trim();
    const nonNames = new Set([
      'note',
      'todo',
      'task',
      'reminder',
      'goal',
      'question',
      'summary',
      'update',
      'alert',
      'urgent',
      'important',
      're',
      'fwd',
    ]);
    if (!nonNames.has(rawName.toLowerCase())) {
      return {
        senderName: resolveKnownName(rawName),
        cleanedText: colonMatch[2].trim() || trimmed,
      };
    }
  }

  return { senderName: null, cleanedText: trimmed };
}

/**
 * Extracts a target friend name from a reply directive like
 * "Reply to Priya in my style", "Draft a reply to Amma", "What should I reply to Ravi?".
 */
export function extractReplyDirectiveTarget(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const patterns = [
    /^(?:please\s+)?(?:draft|write|suggest|generate|make|help\s+me)\s+(?:a\s+)?(?:repl(?:y|ies)|response)\s+(?:to|for)\s+([a-zA-Z][a-zA-Z\s]{1,28}?)(?:\s+(?:in|with|about|on|for|using|quickly|now|please)\b|[?.!,]|$)/i,
    /^(?:please\s+)?(?:reply|respond)\s+to\s+([a-zA-Z][a-zA-Z\s]{1,28}?)(?:\s+(?:in|with|about|on|for|using|quickly|now|please)\b|[?.!,]|$)/i,
    /^what\s+should\s+i\s+reply\s+to\s+([a-zA-Z][a-zA-Z\s]{1,28}?)(?:\s+(?:about|on|for)\b|[?.!,]|$)/i,
  ];

  for (const re of patterns) {
    const m = re.exec(trimmed);
    if (m?.[1]) {
      const candidate = m[1].trim();
      const generic = new Set(['this', 'that', 'it', 'them', 'him', 'her', 'the message', 'my friend']);
      if (candidate && !generic.has(candidate.toLowerCase())) {
        return candidate;
      }
    }
  }
  return null;
}

/**
 * Shared detector for assistant goals, personal-memory questions, direct commands,
 * and reply directives (as opposed to pasted incoming messages from a friend).
 */
export function isGeneralGoalText(text: string): boolean {
  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();
  if (!lower) return false;

  // Negative guard: explicit pasted incoming chat like "Ravi sent: ..." or "Priya: ..."
  if (extractSenderFromChatText(trimmed).senderName) {
    return false;
  }

  // Reply directive ("Reply to Priya in my style", "Draft a reply to Amma")
  if (extractReplyDirectiveTarget(trimmed)) {
    return true;
  }

  // Direct commands to SOCIALMATE
  if (
    /^(?:please\s+)?(?:remind\s+me|set\s+(?:a\s+)?reminder|add\s+(?:a\s+)?reminder|create\s+(?:a\s+)?reminder)\b/i.test(
      trimmed
    ) ||
    /^(?:please\s+)?(?:add|create|save|schedule|log)\s+(?:a\s+)?(?:new\s+)?(?:task|todo|to-do|memory|promise|birthday|plan|note|deadline)\b/i.test(
      trimmed
    ) ||
    /^(?:todo|to-do|task|reminder)\s*:/i.test(trimmed) ||
    /^(?:please\s+)?(?:remember\s+that|save\s+that|note\s+that|update\s+.+?'s\s+profile)\b/i.test(
      trimmed
    )
  ) {
    return true;
  }

  // Questions about stored workspace, schedule, tasks, friends, or memories
  if (
    /^(?:what\s+am\s+i\s+forgetting|prepare\s+(?:me\s+for\s+|my\s+)?tomorrow|what(?:'s|s|\s+is|\s+are)\s+(?:due|overdue|pending|coming\s+up|on\s+my\s+schedule|my\s+schedule|my\s+tasks|my\s+reminders|my\s+plan))\b/i.test(
      trimmed
    ) ||
    /^(?:show|list|check|give\s+me|summarize|get)\s+(?:me\s+)?(?:all\s+)?(?:my\s+)?(?:overdue|pending|upcoming|today(?:'s)?|tomorrow(?:'s)?|daily|tasks|reminders|memories|promises|commitments|birthdays|deadlines|messages|unreplied|schedule|report|summary|briefing|learning|streaks|friends)\b/i.test(
      trimmed
    ) ||
    /^(?:daily\s+(?:report|summary|briefing)|social\s+(?:report|summary)|my\s+(?:pending|schedule|tasks|reminders|memories|commitments|promises)|upcoming\s+(?:birthdays|deadlines|tasks|events))\b/i.test(
      trimmed
    ) ||
    /^(?:do\s+i\s+have\s+any|did\s+i\s+(?:miss|forget|promise)|what\s+did\s+i\s+(?:miss|promise|forget)|what\s+do\s+i\s+(?:have|need\s+to\s+do|owe))\b/i.test(
      trimmed
    ) ||
    /^(?:who\s+is|tell\s+me\s+about|what\s+did\s+we\s+(?:discuss|talk\s+about)|what\s+did\s+[a-z]+\s+(?:say|ask|send|message)|what\s+does\s+[a-z]+\s+expect|what\s+should\s+i\s+remember\s+about|search\s+memory|find\s+in\s+memory|any\s+overdue)\b/i.test(
      trimmed
    ) ||
    (lower.includes('forgetting') && lower.length < 90) ||
    (lower.includes('prepare') && lower.includes('tomorrow') && lower.length < 90)
  ) {
    return true;
  }

  return false;
}


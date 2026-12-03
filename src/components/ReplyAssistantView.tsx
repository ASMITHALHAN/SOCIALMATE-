import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  Copy,
  Edit3,
  Loader2,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { api, type AiRuntimeStatus, formatRelativeTime } from '../lib/api';
import {
  formatDueDateStatus,
  getLocalDateIso,
  isGeneralGoalText,
} from '../lib/dateUtils';
import type {
  AgentStep,
  DashboardSnapshot,
  Friend,
  HandleItResult,
  Message,
  Platform,
  TaskItem,
  UserStyleProfile,
} from '../types/socialmate';

interface ReplyAssistantViewProps {
  messages: Message[];
  friends: Friend[];
  tasks: TaskItem[];
  styleProfile: UserStyleProfile;
  aiStatus: AiRuntimeStatus | null;
  initialMessageId: number | null;
  onHandleComplete: (
    snapshot: DashboardSnapshot,
    aiStatus: AiRuntimeStatus | null,
    fromCache: boolean
  ) => void;
  onApproveReply: (payload: {
    messageId?: number | null;
    friendId?: number | null;
    friendName?: string;
    platform?: Platform;
    replyText: string;
  }) => Promise<void>;
  onToggleTask: (id: number) => Promise<void>;
}

const PLATFORMS: Platform[] = ['WhatsApp', 'Instagram', 'Snapchat', 'LinkedIn'];

const RAVI_DEMO_MESSAGE =
  'Macha naalaiku college varumbothu un extra laptop charger kondu varriya? Morning 9:30 AM hackathon demo iruku da, mine stopped working.';

const QUICK_CHIPS = [
  {
    label: "Handle Ravi's chat",
    friendName: 'Ravi',
    platform: 'WhatsApp' as Platform,
    text: RAVI_DEMO_MESSAGE,
    isGoal: false,
  },
  {
    label: 'What am I forgetting?',
    friendName: '',
    platform: 'WhatsApp' as Platform,
    text: 'What am I forgetting this week?',
    isGoal: true,
  },
  {
    label: 'Prepare my tomorrow',
    friendName: '',
    platform: 'WhatsApp' as Platform,
    text: 'Prepare my tomorrow',
    isGoal: true,
  },
  {
    label: 'Reply to Priya',
    friendName: '',
    platform: 'WhatsApp' as Platform,
    text: 'Reply to Priya in my style',
    isGoal: true,
  },
];

function priorityColorClass(priority: 'urgent' | 'important' | 'casual'): string {
  if (priority === 'urgent') return 'text-red-600 dark:text-red-400 font-semibold';
  if (priority === 'important') return 'text-amber-700 dark:text-amber-400 font-semibold';
  return 'text-slate-600 dark:text-slate-400 font-medium';
}

function renderInlineBold(line: string) {
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900 dark:text-slate-100">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function FormattedBriefing({ text }: { text: string }) {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return null;

  return (
    <div className="pt-2 space-y-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
      {lines.map((line, i) => {
        const isBullet = /^[-*•]\s+/.test(line);
        const cleanLine = isBullet ? line.replace(/^[-*•]\s+/, '') : line;
        if (isBullet) {
          return (
            <div key={i} className="flex items-start gap-2.5">
              <span
                aria-hidden="true"
                className="mt-2 h-1.5 w-1.5 rounded-full bg-blue-500/80 dark:bg-blue-400 shrink-0"
              />
              <p className="flex-1 min-w-0">{renderInlineBold(cleanLine)}</p>
            </div>
          );
        }
        return <p key={i}>{renderInlineBold(cleanLine)}</p>;
      })}
    </div>
  );
}

export function ReplyAssistantView({
  messages,
  friends,
  tasks,
  styleProfile,
  aiStatus,
  initialMessageId,
  onHandleComplete,
  onApproveReply,
  onToggleTask,
}: ReplyAssistantViewProps) {
  const incomingMessages = useMemo(
    () => messages.filter((m) => m.direction === 'incoming'),
    [messages]
  );

  const todayIso = getLocalDateIso(new Date());

  const [friendName, setFriendName] = useState('');
  const [platform, setPlatform] = useState<Platform>('WhatsApp');
  const [selectedInboxId, setSelectedInboxId] = useState('');
  const [inputText, setInputText] = useState('');
  const [forceOffline, setForceOffline] = useState(Boolean(styleProfile.offlineMode));
  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<HandleItResult | null>(null);

  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editedDrafts, setEditedDrafts] = useState<Record<number, string>>({});
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [approvedIndex, setApprovedIndex] = useState<number | null>(null);
  const [approvingIndex, setApprovingIndex] = useState<number | null>(null);

  const [activityOpen, setActivityOpen] = useState(true);
  const [expandedStepIds, setExpandedStepIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setForceOffline(Boolean(styleProfile.offlineMode));
  }, [styleProfile.offlineMode]);

  useEffect(() => {
    if (!initialMessageId) return;
    const match = incomingMessages.find((m) => m.id === initialMessageId);
    if (match) {
      setFriendName(match.friendName ?? 'Friend');
      setPlatform(match.platform);
      setSelectedInboxId(String(match.id));
      setInputText(match.content);
      setErrorMsg(null);
    }
  }, [initialMessageId, incomingMessages]);

  const liveTomorrowsWork = useMemo(() => {
    if (!result) return [];
    const byId = new Map(tasks.map((t) => [t.id, t]));
    return result.tomorrowsWork.map((t) => byId.get(t.id) ?? t);
  }, [result, tasks]);

  const liveReminders = useMemo(() => {
    if (!result) return [];
    const byId = new Map(tasks.map((t) => [t.id, t]));
    return result.reminders.map((r) => byId.get(r.id) ?? r);
  }, [result, tasks]);

  async function executeHandleIt(
    override?: { text: string; friendName: string; platform: Platform; isGoal?: boolean },
    bypassCache = false
  ) {
    const textToRun = (override?.text ?? inputText).trim();
    const isGoal = override?.isGoal ?? isGeneralGoalText(textToRun);
    const senderToRun = isGoal ? '' : (override?.friendName ?? friendName).trim();
    const platformToRun = override?.platform ?? platform;

    if (!textToRun || running) return;

    if (override) {
      setFriendName(isGoal ? '' : override.friendName);
      setPlatform(override.platform);
      setSelectedInboxId('');
      setInputText(override.text);
    } else if (isGoal) {
      setFriendName('');
      setSelectedInboxId('');
    }

    setRunning(true);
    setErrorMsg(null);
    setEditingIndex(null);
    setEditedDrafts({});
    setApprovedIndex(null);

    try {
      const { result: handleRes, aiStatus: nextStatus } = await api.handleWithAgent(
        {
          text: textToRun,
          friendName: senderToRun,
          platform: platformToRun,
          forceOffline,
          modelKey: styleProfile.activeAiModel,
        },
        { bypassCache }
      );
      setResult(handleRes);
      onHandleComplete(handleRes.snapshot, nextStatus, Boolean(handleRes.fromCache));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to handle this message right now.');
    } finally {
      setRunning(false);
    }
  }

  function getReplyText(idx: number, originalText: string): string {
    return editedDrafts[idx] !== undefined ? editedDrafts[idx] : originalText;
  }

  function handleCopyReply(idx: number, text: string) {
    navigator.clipboard?.writeText(text);
    setCopiedIndex(idx);
    setTimeout(() => {
      setCopiedIndex((curr) => (curr === idx ? null : curr));
    }, 1800);
  }

  async function handleApproveCard(idx: number, text: string) {
    if (!result || !text.trim()) return;
    setApprovingIndex(idx);
    try {
      await onApproveReply({
        messageId: result.messageId,
        friendId: result.friendId,
        friendName: result.friendName,
        platform: result.platform,
        replyText: text.trim(),
      });
      setApprovedIndex(idx);
      setEditingIndex(null);
    } finally {
      setApprovingIndex(null);
    }
  }

  function toggleStepExpand(stepId: string) {
    setExpandedStepIds((prev) => ({ ...prev, [stepId]: !prev[stepId] }));
  }

  return (
    <div className="space-y-7">
      {/* Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            AI Reply Assistant
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Paste any chat in English, Tamil, or Tanglish—SOCIALMATE extracts tasks, sets reminders, updates profiles, and drafts replies.
          </p>
        </div>
        <p className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 shrink-0">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          SOCIALMATE never acts without your approval.
        </p>
      </div>

      {/* Unified Input Composer */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800/80">
        {/* Top Metadata Row */}
        <div className="px-5 py-4 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-4">
            <label
              htmlFor="agent-friend-name"
              className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1"
            >
              Friend <span className="font-normal text-slate-400">(optional for goals)</span>
            </label>
            <input
              id="agent-friend-name"
              type="text"
              list="socialmate-friends-list"
              value={friendName}
              onChange={(e) => setFriendName(e.target.value)}
              placeholder="e.g. Ravi, Amma, Priya"
              className="w-full px-3 py-2 text-sm bg-slate-50/70 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
            />
            <datalist id="socialmate-friends-list">
              {friends.map((f) => (
                <option key={f.id} value={f.name} />
              ))}
            </datalist>
          </div>

          <div className="sm:col-span-3">
            <label
              htmlFor="agent-platform"
              className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1"
            >
              Platform
            </label>
            <select
              id="agent-platform"
              value={platform}
              onChange={(e) => setPlatform(e.target.value as Platform)}
              className="w-full px-3 py-2 text-sm bg-slate-50/70 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
            >
              {PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-5">
            <label
              htmlFor="inbox-quick-pick"
              className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1"
            >
              Or pick from Inbox
            </label>
            <select
              id="inbox-quick-pick"
              value={selectedInboxId}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedInboxId(nextId);
                const picked = incomingMessages.find((m) => m.id === Number(nextId));
                if (picked) {
                  setFriendName(picked.friendName ?? 'Friend');
                  setPlatform(picked.platform);
                  setInputText(picked.content);
                }
              }}
              className="w-full px-3 py-2 text-sm bg-slate-50/70 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-700 dark:text-slate-300"
            >
              <option value="" disabled>
                Choose a received message...
              </option>
              {incomingMessages.slice(0, 8).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.friendName} ({m.platform} · {formatRelativeTime(m.timestamp)})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Message Textarea */}
        <div className="p-5">
          <label htmlFor="agent-message-input" className="sr-only">
            Message or goal
          </label>
          <textarea
            id="agent-message-input"
            rows={3}
            value={inputText}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                executeHandleIt();
              }
            }}
            onChange={(e) => {
              const nextText = e.target.value;
              setInputText(nextText);
              if (isGeneralGoalText(nextText)) {
                setFriendName('');
                setSelectedInboxId('');
              }
            }}
            placeholder='Paste a friend chat, or ask SOCIALMATE anything — e.g. "Remind me to call Amma at 7 PM", "Who is Priya?", "Reply to Priya in my style", or "Prepare my tomorrow".'
            className="w-full text-[15px] leading-relaxed bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none resize-y"
          />
          {errorMsg && (
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-400 font-medium">{errorMsg}</p>
          )}
        </div>

        {/* Action & Quick Chips Footer */}
        <div className="px-5 py-3.5 bg-slate-50/60 dark:bg-slate-950/40 rounded-b-xl flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {QUICK_CHIPS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                disabled={running}
                onClick={() => executeHandleIt(chip)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3.5 shrink-0">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={forceOffline}
                onChange={(e) => setForceOffline(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
              />
              <span>Offline</span>
            </label>

            {result?.fromCache && (
              <button
                type="button"
                disabled={running}
                onClick={() => executeHandleIt(undefined, true)}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white inline-flex items-center gap-1 whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </button>
            )}

            <button
              type="button"
              disabled={running || !inputText.trim()}
              onClick={() => executeHandleIt()}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {running ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Handling...
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  Handle it
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      {/* Live Running Indicator */}
      {running && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl px-6 py-4 flex items-center gap-3 text-sm text-slate-600 dark:text-slate-300">
          <Loader2 className="h-4 w-4 animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
          <span>
            SOCIALMATE Agent is planning tools, checking your workspace, and drafting results...
          </span>
        </div>
      )}

      {/* Unified Results Sheet (Single Elevation, Zero Nested Cards) */}
      {result && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl divide-y divide-slate-200/80 dark:divide-slate-800 overflow-hidden">
          {/* Notice Strip (Offline fallback or cache hit) */}
          {(result.notice || result.fromCache) && (
            <div className="px-6 py-3 bg-amber-50/70 dark:bg-amber-950/25 flex items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  {result.fromCache
                    ? 'Served from local cache (0 Gemini calls used).'
                    : result.notice}
                </span>
              </div>
              <span className="font-mono tabular-nums text-amber-700 dark:text-amber-300 shrink-0">
                {result.mode === 'offline' ? 'Offline mode' : 'AI online'}
              </span>
            </div>
          )}

          {/* Analysis */}
          <div className="p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Analysis</h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className={priorityColorClass(result.analysis.priority)}>
                  {result.analysis.priority.charAt(0).toUpperCase() +
                    result.analysis.priority.slice(1)}
                </span>
                <span aria-hidden="true">·</span>
                <span>{result.analysis.needsReply ? 'Needs reply' : 'No reply needed'}</span>
                <span aria-hidden="true">·</span>
                <span>{result.analysis.mood}</span>
                <span aria-hidden="true">·</span>
                <span>{result.analysis.language}</span>
              </div>
            </div>

            <p className="text-[15px] text-slate-800 dark:text-slate-200 leading-relaxed">
              {result.analysis.summary}
            </p>

            {result.kind === 'goal' && result.briefingText && (
              <FormattedBriefing text={result.briefingText} />
            )}
          </div>

          {/* Reply Options (2x2 clean grid, no heavy nested boxes) */}
          {result.replies.length > 0 && (
            <div>
              <div className="px-6 py-3.5 bg-slate-50/50 dark:bg-slate-950/30 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Reply Options for {result.friendName} ({result.platform})
                </h2>
                {approvedIndex !== null ? (
                  <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                    <Check className="h-3.5 w-3.5" />
                    Approved & logged
                  </span>
                ) : (
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Review before approving
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-px bg-slate-200/70 dark:bg-slate-800">
                {result.replies.map((draft, idx) => {
                  const currentText = getReplyText(idx, draft.text);
                  const isEditing = editingIndex === idx;
                  const isApproved = approvedIndex === idx;
                  const isApproving = approvingIndex === idx;
                  const isCopied = copiedIndex === idx;

                  return (
                    <div
                      key={`${draft.tone}_${idx}`}
                      className={`p-5 flex flex-col justify-between gap-4 ${
                        isApproved
                          ? 'bg-emerald-50/40 dark:bg-emerald-950/20'
                          : 'bg-white dark:bg-slate-900'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {draft.tone}
                          </span>
                          <span className="text-slate-400 dark:text-slate-500 truncate">
                            {draft.whyItFits}
                          </span>
                        </div>

                        {isEditing ? (
                          <textarea
                            rows={3}
                            value={currentText}
                            onChange={(e) =>
                              setEditedDrafts((prev) => ({ ...prev, [idx]: e.target.value }))
                            }
                            className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-blue-500 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none"
                          />
                        ) : (
                          <p className="text-[14.5px] text-slate-800 dark:text-slate-200 leading-relaxed">
                            {currentText}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingIndex(isEditing ? null : idx)}
                          className="px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md inline-flex items-center gap-1"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          {isEditing ? 'Done' : 'Edit'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyReply(idx, currentText)}
                          className="px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md inline-flex items-center gap-1"
                        >
                          {isCopied ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          {isCopied ? 'Copied' : 'Copy'}
                        </button>
                        <button
                          type="button"
                          disabled={isApproving || isApproved || !currentText.trim()}
                          onClick={() => handleApproveCard(idx, currentText)}
                          className="px-3 py-1 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-60 inline-flex items-center gap-1"
                        >
                          {isApproved ? (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              Approved
                            </>
                          ) : (
                            <>
                              <Send className="h-3.5 w-3.5" />
                              {isApproving ? 'Saving...' : 'Approve'}
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Tomorrow's Work & Reminders (Clean 2-Column Split) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200/80 dark:divide-slate-800">
            <div className="p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Tomorrow’s Work
                </h2>
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  {liveTomorrowsWork.length}
                </span>
              </div>
              {liveTomorrowsWork.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No new action tasks extracted.
                </p>
              ) : (
                <ul className="space-y-3">
                  {liveTomorrowsWork.map((task) => {
                    const status = formatDueDateStatus(task.dueDate, todayIso);
                    return (
                      <li key={task.id} className="flex items-start gap-2.5">
                        <button
                          type="button"
                          onClick={() => onToggleTask(task.id)}
                          aria-label={`Toggle "${task.title}"`}
                          className="mt-0.5 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 shrink-0"
                        >
                          {task.completed ? (
                            <span className="h-4 w-4 rounded-sm bg-emerald-600 text-white inline-flex items-center justify-center">
                              <Check className="h-3 w-3" />
                            </span>
                          ) : (
                            <Circle className="h-4 w-4" />
                          )}
                        </button>
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-sm font-medium leading-snug ${
                              task.completed
                                ? 'line-through text-slate-400 dark:text-slate-500'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {task.title}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                            {!task.completed && status.label && (
                              <>
                                <span
                                  className={
                                    status.isOverdue
                                      ? 'font-sans font-semibold text-red-600 dark:text-red-400'
                                      : status.isTomorrow
                                        ? 'font-sans font-medium text-blue-600 dark:text-blue-400'
                                        : 'font-sans font-medium text-slate-700 dark:text-slate-300'
                                  }
                                >
                                  {status.label}
                                </span>
                                {' · '}
                              </>
                            )}
                            {task.dueDate}
                            {task.dueTime ? ` · ${task.dueTime}` : ''}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Reminders
                </h2>
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  {liveReminders.length}
                </span>
              </div>
              {liveReminders.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No reminders needed for this item.
                </p>
              ) : (
                <ul className="space-y-3">
                  {liveReminders.map((rem) => {
                    const status = formatDueDateStatus(rem.dueDate, todayIso);
                    return (
                      <li key={rem.id} className="flex items-start gap-2.5">
                        <button
                          type="button"
                          onClick={() => onToggleTask(rem.id)}
                          aria-label={`Toggle reminder "${rem.title}"`}
                          className="mt-0.5 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 shrink-0"
                        >
                          {rem.completed ? (
                            <span className="h-4 w-4 rounded-sm bg-emerald-600 text-white inline-flex items-center justify-center">
                              <Check className="h-3 w-3" />
                            </span>
                          ) : (
                            <Circle className="h-4 w-4" />
                          )}
                        </button>
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-sm font-medium leading-snug ${
                              rem.completed
                                ? 'line-through text-slate-400 dark:text-slate-500'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {rem.title}
                          </p>
                          <p className="mt-0.5 text-xs font-mono tabular-nums">
                            {!rem.completed && status.isOverdue ? (
                              <span className="font-sans font-semibold text-red-600 dark:text-red-400">
                                {status.label}
                                {rem.dueTime ? ` · ${rem.dueTime}` : ''}
                              </span>
                            ) : (
                              <span className="text-amber-700 dark:text-amber-400">
                                {rem.dueTime || rem.dueDate}
                                {!rem.completed && status.label ? ` · ${status.label}` : ''}
                              </span>
                            )}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Friend Profile Update */}
          {result.friendUpdate && (
            <div className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                Friend Update · {result.friendUpdate.friendName}
              </span>
              <span className="sm:text-right">
                {[
                  result.friendUpdate.created ? 'Created new profile' : null,
                  result.friendUpdate.addedTopics.length > 0
                    ? `Topics: ${result.friendUpdate.addedTopics.join(', ')}`
                    : null,
                  result.friendUpdate.addedNote ? result.friendUpdate.addedNote : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Profile already up to date.'}
              </span>
            </div>
          )}

          {/* Collapsible Agent Activity Footer */}
          <div className="bg-slate-50/50 dark:bg-slate-950/30">
            <button
              type="button"
              onClick={() => setActivityOpen((prev) => !prev)}
              className="w-full px-6 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-100/60 dark:hover:bg-slate-800/40 transition-colors"
            >
              <span className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                {activityOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                )}
                Agent Activity ({result.steps.length} steps)
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {result.modelUsed} · {result.geminiCallsUsed} AI call
                {result.geminiCallsUsed === 1 ? '' : 's'}
              </span>
            </button>

            {activityOpen && (
              <ul className="divide-y divide-slate-200/70 dark:divide-slate-800 border-t border-slate-200/70 dark:border-slate-800">
                {result.steps.map((step: AgentStep) => {
                  const isOpen = Boolean(expandedStepIds[step.id]);
                  return (
                    <li key={step.id} className="px-6 py-3">
                      <button
                        type="button"
                        onClick={() => toggleStepExpand(step.id)}
                        className="w-full flex items-center justify-between gap-3 text-left"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span className="text-xs text-slate-700 dark:text-slate-300 truncate">
                            {step.label}
                          </span>
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                          {step.durationMs !== undefined ? `${step.durationMs}ms` : ''}
                        </span>
                      </button>

                      {isOpen && (step.input || step.output) && (
                        <div className="mt-2.5 grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] font-mono">
                          {step.input && (
                            <pre className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 whitespace-pre-wrap overflow-x-auto">
                              {JSON.stringify(step.input, null, 2)}
                            </pre>
                          )}
                          {step.output && (
                            <pre className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 whitespace-pre-wrap overflow-x-auto">
                              {JSON.stringify(step.output, null, 2)}
                            </pre>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      )}

      {/* Clean Empty Prompt Guide (shown before first run) */}
      {!result && !running && (
        <div className="px-6 py-8 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-center">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            Paste a chat above or click “Handle Ravi's chat” to see the full workflow
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Results appear here cleanly organized into Analysis, Reply Options, Tomorrow’s Work, Reminders, and Friend Updates.
          </p>
        </div>
      )}
    </div>
  );
}

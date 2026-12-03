import { useMemo, useState } from 'react';
import { Plus, Send } from 'lucide-react';
import { Avatar } from './Avatar';
import { api, formatRelativeTime } from '../lib/api';
import { formatDueDateStatus, getLocalDateIso } from '../lib/dateUtils';
import type {
  Friend,
  FriendCircle,
  FriendQAResponse,
  MemoryItem,
  Message,
  Platform,
} from '../types/socialmate';

interface FriendsViewProps {
  friends: Friend[];
  messages: Message[];
  memories: MemoryItem[];
  onCreateFriend: (payload: {
    name: string;
    handle: string;
    platform: Platform;
    circle: FriendCircle;
    priorityScore: number;
    communicationStyle: string;
    topics: string[];
    notes: string;
  }) => Promise<Friend>;
  onUpdateFriend: (
    id: number,
    payload: Partial<{
      circle: FriendCircle;
      priorityScore: number;
      communicationStyle: string;
      topics: string[];
      notes: string;
    }>
  ) => Promise<void>;
}

const CIRCLES: FriendCircle[] = [
  'Family',
  'Close Friend',
  'College Teammate',
  'Classmate',
  'Professional',
];

const QUICK_QUESTIONS = [
  'Who is this friend?',
  'What did we discuss last time?',
  'What does this friend expect from me?',
  'What should I remember about this person?',
];

export function FriendsView({
  friends,
  messages,
  memories,
  onCreateFriend,
  onUpdateFriend,
}: FriendsViewProps) {
  const [circleFilter, setCircleFilter] = useState<'All' | FriendCircle>('All');
  const [selectedId, setSelectedId] = useState<number>(friends[0]?.id ?? 0);
  const [showAddForm, setShowAddForm] = useState(false);

  // Add contact state
  const [newName, setNewName] = useState('');
  const [newHandle, setNewHandle] = useState('');
  const [newPlatform, setNewPlatform] = useState<Platform>('WhatsApp');
  const [newCircle, setNewCircle] = useState<FriendCircle>('Close Friend');
  const [newPriority, setNewPriority] = useState(4);
  const [newStyle, setNewStyle] = useState('');
  const [newTopics, setNewTopics] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [savingFriend, setSavingFriend] = useState(false);

  // Q&A state
  const [question, setQuestion] = useState('');
  const [qaLoading, setQaLoading] = useState(false);
  const [qaError, setQaError] = useState<string | null>(null);
  const [qaResult, setQaResult] = useState<FriendQAResponse | null>(null);

  const filteredFriends = useMemo(() => {
    if (circleFilter === 'All') return friends;
    return friends.filter((f) => f.circle === circleFilter);
  }, [friends, circleFilter]);

  const activeFriend = useMemo(
    () => friends.find((f) => f.id === selectedId) ?? filteredFriends[0] ?? friends[0] ?? null,
    [friends, filteredFriends, selectedId]
  );

  const friendMessages = useMemo(
    () => (activeFriend ? messages.filter((m) => m.friendId === activeFriend.id) : []),
    [messages, activeFriend]
  );

  const friendMemories = useMemo(
    () => (activeFriend ? memories.filter((m) => m.friendId === activeFriend.id) : []),
    [memories, activeFriend]
  );

  async function handleAsk(promptText?: string) {
    if (!activeFriend) return;
    const q = (promptText ?? question).trim();
    if (!q) return;
    setQuestion(q);
    setQaLoading(true);
    setQaError(null);
    try {
      const res = await api.askFriendIntelligence(activeFriend.id, q);
      setQaResult(res);
    } catch (err) {
      setQaError(err instanceof Error ? err.message : 'Unable to query Friend Intelligence.');
    } finally {
      setQaLoading(false);
    }
  }

  async function handleAddFriend(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setSavingFriend(true);
    try {
      const created = await onCreateFriend({
        name: newName.trim(),
        handle: newHandle.trim(),
        platform: newPlatform,
        circle: newCircle,
        priorityScore: newPriority,
        communicationStyle: newStyle.trim(),
        topics: newTopics
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        notes: newNotes.trim(),
      });
      setSelectedId(created.id);
      setShowAddForm(false);
      setNewName('');
      setNewHandle('');
      setNewStyle('');
      setNewTopics('');
      setNewNotes('');
    } finally {
      setSavingFriend(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            Friend Intelligence & Priority Circles
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Dedicated profiles tracking conversations, communication styles, and commitments—strictly backed by recorded evidence.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAddForm((prev) => !prev)}
          className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          {showAddForm ? 'Close Form' : 'Add Contact'}
        </button>
      </div>

      {/* Add Contact Inline Panel */}
      {showAddForm && (
        <form
          onSubmit={handleAddFriend}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
        >
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            New Friend or Contact Profile
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Name
              </label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Divya"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Handle or Phone
              </label>
              <input
                type="text"
                value={newHandle}
                onChange={(e) => setNewHandle(e.target.value)}
                placeholder="@divya.r"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Primary Platform
              </label>
              <select
                value={newPlatform}
                onChange={(e) => setNewPlatform(e.target.value as Platform)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="WhatsApp">WhatsApp</option>
                <option value="Instagram">Instagram</option>
                <option value="Snapchat">Snapchat</option>
                <option value="LinkedIn">LinkedIn</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Priority Circle
              </label>
              <select
                value={newCircle}
                onChange={(e) => setNewCircle(e.target.value as FriendCircle)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                {CIRCLES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Communication Style
              </label>
              <input
                type="text"
                value={newStyle}
                onChange={(e) => setNewStyle(e.target.value)}
                placeholder="e.g. Casual Tanglish, short replies"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Topics Discussed (comma separated)
              </label>
              <input
                type="text"
                value={newTopics}
                onChange={(e) => setNewTopics(e.target.value)}
                placeholder="AI Club, Semester notes, Movies"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Priority Level (1–5)
              </label>
              <select
                value={newPriority}
                onChange={(e) => setNewPriority(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value={5}>5 — Highest Priority</option>
                <option value={4}>4 — High Priority</option>
                <option value={3}>3 — Normal Priority</option>
                <option value={2}>2 — Low Priority</option>
                <option value={1}>1 — Minimal</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Factual Notes
            </label>
            <input
              type="text"
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              placeholder="Only verified facts, e.g. Lab partner in 6th semester"
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingFriend}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
            >
              {savingFriend ? 'Saving...' : 'Save Contact'}
            </button>
          </div>
        </form>
      )}

      {/* Circle Filter Bar */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg overflow-x-auto w-fit max-w-full">
        {(['All', ...CIRCLES] as const).map((circle) => (
          <button
            key={circle}
            type="button"
            onClick={() => setCircleFilter(circle)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              circleFilter === circle
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {circle}
          </button>
        ))}
      </div>

      {/* Directory + Intelligence Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Directory (4 cols) */}
        <section className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
            Contacts ({filteredFriends.length})
          </div>
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {filteredFriends.map((friend) => {
              const isSelected = activeFriend?.id === friend.id;
              return (
                <li key={friend.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(friend.id);
                      setQaResult(null);
                      setQaError(null);
                    }}
                    className={`w-full text-left px-4 py-3.5 flex items-center gap-3 transition-colors ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <Avatar name={friend.name} src={friend.avatarUrl} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {friend.name}
                        </p>
                        <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                          P{friend.priorityScore}/5
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {friend.circle} · {friend.platform}
                      </p>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        {/* Right Profile & Evidence-Backed Q&A (8 cols) */}
        {activeFriend && (
          <section className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
            {/* Profile Header */}
            <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <Avatar name={activeFriend.name} src={activeFriend.avatarUrl} size="lg" />
                <div>
                  <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-50">
                    {activeFriend.name}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {activeFriend.circle} · {activeFriend.platform}
                    {activeFriend.handle ? ` · ${activeFriend.handle}` : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <label className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  Priority:
                </label>
                <select
                  aria-label="Contact priority score"
                  value={activeFriend.priorityScore}
                  onChange={(e) =>
                    onUpdateFriend(activeFriend.id, { priorityScore: Number(e.target.value) })
                  }
                  className="px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n}/5
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Contact circle"
                  value={activeFriend.circle}
                  onChange={(e) =>
                    onUpdateFriend(activeFriend.id, { circle: e.target.value as FriendCircle })
                  }
                  className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  {CIRCLES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Recorded Facts */}
            <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
              <div>
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Communication Style
                </h3>
                <p className="mt-1.5 text-slate-800 dark:text-slate-200">
                  {activeFriend.communicationStyle || 'Not recorded yet.'}
                </p>
                <h3 className="mt-4 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Topics Discussed
                </h3>
                <p className="mt-1.5 text-slate-700 dark:text-slate-300">
                  {activeFriend.topics.length > 0
                    ? activeFriend.topics.join(' · ')
                    : 'No topics recorded yet.'}
                </p>
              </div>
              <div>
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Recorded Notes
                </h3>
                <p className="mt-1.5 text-slate-800 dark:text-slate-200">
                  {activeFriend.notes || 'No personal notes saved yet.'}
                </p>
                <h3 className="mt-4 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Pending Commitments ({friendMemories.filter((m) => m.status === 'pending').length})
                </h3>
                {friendMemories.filter((m) => m.status === 'pending').length === 0 ? (
                  <p className="mt-1.5 text-slate-500 dark:text-slate-400">None pending.</p>
                ) : (
                  <ul className="mt-1.5 space-y-1 text-slate-800 dark:text-slate-200">
                    {friendMemories
                      .filter((m) => m.status === 'pending')
                      .map((mem) => {
                        const st = formatDueDateStatus(mem.dueDate, getLocalDateIso(new Date()));
                        return (
                          <li key={mem.id} className="text-xs">
                            <span className="font-medium">{mem.title}</span>
                            {mem.dueDate ? (
                              <>
                                {st.label && (
                                  <span
                                    className={
                                      st.isOverdue
                                        ? ' font-semibold text-red-600 dark:text-red-400'
                                        : ' font-medium text-blue-600 dark:text-blue-400'
                                    }
                                  >
                                    {' '}· {st.label}
                                  </span>
                                )}
                                <span className="text-slate-500 font-mono"> ({mem.dueDate})</span>
                              </>
                            ) : null}
                          </li>
                        );
                      })}
                  </ul>
                )}
              </div>
            </div>

            {/* Ask Friend Intelligence (Evidence-Only) */}
            <div className="p-6 space-y-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Ask Friend Intelligence
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Answers strictly from recorded conversations, notes, and commitments—never invents details.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {QUICK_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={qaLoading}
                    onClick={() => handleAsk(q)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
                  >
                    {q}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAsk();
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder={`Ask about ${activeFriend.name}...`}
                  className="flex-1 px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
                <button
                  type="submit"
                  disabled={qaLoading || !question.trim()}
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Send className="h-3.5 w-3.5" />
                  {qaLoading ? 'Checking...' : 'Ask'}
                </button>
              </form>

              {qaError && (
                <p className="text-sm text-red-600 dark:text-red-400">{qaError}</p>
              )}

              {qaResult && (
                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                  <p className="text-sm text-slate-900 dark:text-slate-100 leading-relaxed">
                    {qaResult.answer}
                  </p>
                  {qaResult.evidenceUsed.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Evidence Used
                      </p>
                      <ul className="mt-1 space-y-1 text-xs text-slate-600 dark:text-slate-300 list-disc pl-4">
                        {qaResult.evidenceUsed.map((ev, idx) => (
                          <li key={idx}>{ev}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {qaResult.missingInformation && (
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      Not recorded yet: {qaResult.missingInformation}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Recorded Conversation Log */}
            <div className="p-6">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-3">
                Recent Messages with {activeFriend.name} ({friendMessages.length})
              </h3>
              {friendMessages.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No messages logged with {activeFriend.name} yet.
                </p>
              ) : (
                <ul className="space-y-3">
                  {friendMessages.slice(0, 6).map((m) => (
                    <li key={m.id} className="text-sm">
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {m.direction === 'outgoing' ? 'You' : activeFriend.name}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{m.platform}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatRelativeTime(m.timestamp)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-slate-700 dark:text-slate-300">{m.content}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

import { useMemo, useState } from 'react';
import { RefreshCw, Reply, Search } from 'lucide-react';
import { Avatar } from './Avatar';
import { formatRelativeTime } from '../lib/api';
import type { Friend, Message, Platform } from '../types/socialmate';

interface MessagesViewProps {
  messages: Message[];
  friends: Friend[];
  onReplyToMessage: (message: Message) => void;
  onReanalyzeMessage: (id: number) => Promise<void>;
  onOpenNewMessage: () => void;
}

type FilterKey = 'all' | 'needs_reply' | 'urgent' | Platform;

const filterButtons: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'needs_reply', label: 'Needs Reply' },
  { key: 'urgent', label: 'Urgent' },
  { key: 'WhatsApp', label: 'WhatsApp' },
  { key: 'Instagram', label: 'Instagram' },
  { key: 'LinkedIn', label: 'LinkedIn' },
  { key: 'Snapchat', label: 'Snapchat' },
];

function urgencyLabelClass(urgency: Message['urgency']): string {
  if (urgency === 'urgent') return 'text-red-600 dark:text-red-400 font-semibold';
  if (urgency === 'important') return 'text-amber-700 dark:text-amber-400 font-semibold';
  return 'text-slate-500 dark:text-slate-400';
}

export function MessagesView({
  messages,
  onReplyToMessage,
  onReanalyzeMessage,
  onOpenNewMessage,
}: MessagesViewProps) {
  const [filter, setFilter] = useState<FilterKey>('all');
  const [query, setQuery] = useState('');
  const [analyzingId, setAnalyzingId] = useState<number | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return messages.filter((m) => {
      if (filter === 'needs_reply' && (!m.needsReply || m.replied || m.direction !== 'incoming')) {
        return false;
      }
      if (filter === 'urgent' && m.urgency !== 'urgent') {
        return false;
      }
      if (
        (filter === 'WhatsApp' ||
          filter === 'Instagram' ||
          filter === 'LinkedIn' ||
          filter === 'Snapchat') &&
        m.platform !== filter
      ) {
        return false;
      }
      if (q) {
        const hay = `${m.friendName ?? ''} ${m.content} ${m.aiSummary} ${m.platform} ${m.language}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [messages, filter, query]);

  async function handleReanalyze(id: number) {
    setAnalyzingId(id);
    try {
      await onReanalyzeMessage(id);
    } finally {
      setAnalyzingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            Unified Messages
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Every authorized conversation across WhatsApp, Instagram, LinkedIn, and Snapchat analyzed for urgency and commitments.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenNewMessage}
          className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          Log & Analyze Message
        </button>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg overflow-x-auto">
          {filterButtons.map((btn) => (
            <button
              key={btn.key}
              type="button"
              onClick={() => setFilter(btn.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filter === btn.key
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search friend, text, or Tanglish..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          />
        </div>
      </div>

      {/* Messages Ledger */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              No messages match this filter.
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Try switching filters or log a new message.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {filtered.map((msg) => (
              <li
                key={msg.id}
                className="px-6 py-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
              >
                <div className="flex items-start gap-3.5">
                  <Avatar name={msg.friendName ?? 'Contact'} src={msg.friendAvatarUrl} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {msg.direction === 'outgoing' ? `You → ${msg.friendName}` : msg.friendName}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{msg.platform}</span>
                        <span aria-hidden="true">·</span>
                        {msg.direction === 'outgoing' ? (
                          <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                            Sent
                          </span>
                        ) : (
                          <span className={urgencyLabelClass(msg.urgency)}>
                            {msg.urgency.charAt(0).toUpperCase() + msg.urgency.slice(1)}
                          </span>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatRelativeTime(msg.timestamp)}
                        </span>
                      </div>

                      {msg.direction === 'incoming' && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={analyzingId === msg.id}
                            onClick={() => handleReanalyze(msg.id)}
                            className="px-2.5 py-1 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${analyzingId === msg.id ? 'animate-spin' : ''}`}
                            />
                            {analyzingId === msg.id ? 'Analyzing...' : 'Refresh'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onReplyToMessage(msg)}
                            className="px-3 py-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/60 rounded-md transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Reply className="h-3.5 w-3.5" />
                            Reply
                          </button>
                        </div>
                      )}
                    </div>

                    <p className="mt-1.5 text-[14.5px] text-slate-800 dark:text-slate-200 leading-relaxed">
                      {msg.content}
                    </p>

                    {(msg.aiSummary || msg.detectedCommitment) && (
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        {msg.aiSummary && <span>{msg.aiSummary}</span>}
                        {msg.detectedCommitment && (
                          <span className="text-amber-700 dark:text-amber-400 font-medium">
                            Task: {msg.detectedCommitment}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

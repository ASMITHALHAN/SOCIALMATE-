import { useState } from 'react';
import { Check, Copy, FileText, Film } from 'lucide-react';
import { api } from '../lib/api';
import type {
  DailySocialReport,
  Friend,
  MediaItem,
  Platform,
} from '../types/socialmate';

interface SocialSummaryViewProps {
  friends: Friend[];
  mediaItems: MediaItem[];
  onAnalyzeMedia: (payload: {
    platform: Platform;
    mediaType: 'Reel' | 'Story' | 'Post' | 'Note';
    title: string;
    caption: string;
    friendId: number | null;
  }) => Promise<void>;
  onToggleMediaReviewed: (id: number) => Promise<void>;
}

export function SocialSummaryView({
  friends,
  mediaItems,
  onAnalyzeMedia,
  onToggleMediaReviewed,
}: SocialSummaryViewProps) {
  const [subTab, setSubTab] = useState<'report' | 'media'>('report');

  // Daily report state
  const [report, setReport] = useState<DailySocialReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  // Media analyzer form state
  const [platform, setPlatform] = useState<Platform>('Instagram');
  const [mediaType, setMediaType] = useState<'Reel' | 'Story' | 'Post' | 'Note'>('Reel');
  const [friendId, setFriendId] = useState<string>('');
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [analyzingMedia, setAnalyzingMedia] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function handleGenerateReport() {
    setReportLoading(true);
    setReportError(null);
    try {
      const res = await api.generateDailyReport();
      setReport(res.report);
    } catch (err) {
      setReportError(err instanceof Error ? err.message : 'Unable to generate Daily Social Report.');
    } finally {
      setReportLoading(false);
    }
  }

  async function handleAddMedia(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !caption.trim()) return;
    setAnalyzingMedia(true);
    setMediaError(null);
    try {
      await onAnalyzeMedia({
        platform,
        mediaType,
        title: title.trim(),
        caption: caption.trim(),
        friendId: friendId ? Number(friendId) : null,
      });
      setTitle('');
      setCaption('');
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Unable to analyze shared content.');
    } finally {
      setAnalyzingMedia(false);
    }
  }

  function copySnippet(key: string, text: string) {
    navigator.clipboard?.writeText(text);
    setCopiedId(key);
    setTimeout(() => setCopiedId(null), 1600);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            Social Media Summary & Daily Report
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Get a complete 7-point daily briefing and filter shared reels, stories, and posts without falling into endless feeds.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setSubTab('report')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
              subTab === 'report'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            Daily Social Report
          </button>
          <button
            type="button"
            onClick={() => setSubTab('media')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
              subTab === 'media'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Film className="h-3.5 w-3.5" />
            Reels, Stories & Posts ({mediaItems.length})
          </button>
        </div>
      </div>

      {subTab === 'report' ? (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                7-Point Daily Social Report
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Synthesizes your live SQLite inbox, promises, tasks, and learning goals using Gemini.
              </p>
            </div>
            <button
              type="button"
              disabled={reportLoading}
              onClick={handleGenerateReport}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {reportLoading ? 'Generating Report...' : report ? 'Refresh Daily Report' : 'Generate Today’s Report'}
            </button>
          </div>

          {reportError && (
            <p className="text-sm text-red-600 dark:text-red-400">{reportError}</p>
          )}

          {!report && !reportLoading && (
            <div className="py-10 text-center max-w-lg mx-auto">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Ready to summarize your day across all social platforms.
              </p>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Click “Generate Today’s Report” to see who messaged, what they said, pending replies, requests made, open commitments, important threads, and your tomorrow plan.
              </p>
            </div>
          )}

          {report && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6 text-sm">
              <div>
                <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                  01. Who Messaged
                </h3>
                <ul className="mt-2 space-y-1.5 text-slate-700 dark:text-slate-300 list-disc pl-4">
                  {report.whoMessaged.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div>
                <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                  02. What They Said
                </h3>
                <ul className="mt-2 space-y-2 text-slate-700 dark:text-slate-300">
                  {report.whatTheySaid.map((item, idx) => (
                    <li key={idx}>
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {item.sender} ({item.platform}):
                      </span>{' '}
                      {item.summary}
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                  03. Messages Needing Replies
                </h3>
                <ul className="mt-2 space-y-2 text-slate-700 dark:text-slate-300">
                  {report.messagesNeedingReplies.map((item, idx) => (
                    <li key={idx}>
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {item.sender}
                      </span>{' '}
                      <span className="text-xs text-red-600 dark:text-red-400">
                        ({item.urgency})
                      </span>{' '}
                      — {item.reason}
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                  04. Requests Made
                </h3>
                <ul className="mt-2 space-y-1.5 text-slate-700 dark:text-slate-300 list-disc pl-4">
                  {report.requestsMade.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div>
                <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                  05. Pending Promises & Tasks
                </h3>
                <ul className="mt-2 space-y-1.5 text-slate-700 dark:text-slate-300 list-disc pl-4">
                  {report.pendingPromisesAndTasks.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div>
                <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                  06. Important Conversations
                </h3>
                <ul className="mt-2 space-y-1.5 text-slate-700 dark:text-slate-300 list-disc pl-4">
                  {report.importantConversations.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div className="md:col-span-2 pt-5 border-t border-slate-200 dark:border-slate-800">
                <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                  07. What You Should Do Tomorrow
                </h3>
                <ol className="mt-2 space-y-1.5 text-slate-800 dark:text-slate-200 list-decimal pl-5">
                  {report.tomorrowActionPlan.map((step, idx) => (
                    <li key={idx}>{step}</li>
                  ))}
                </ol>
                <p className="mt-4 text-xs text-slate-400 font-mono tabular-nums">
                  Generated {new Date(report.generatedAt).toLocaleTimeString()}
                </p>
              </div>
            </div>
          )}
        </section>
      ) : (
        <div className="space-y-6">
          {/* Analyze Shared Reel / Story Form */}
          <form
            onSubmit={handleAddMedia}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
          >
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Analyze a Shared Reel, Story, Note, or Post
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Paste the topic or caption to decide whether it’s worth watching and get instant reactions without doomscrolling.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Platform
                </label>
                <select
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value as Platform)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  <option value="Instagram">Instagram</option>
                  <option value="Snapchat">Snapchat</option>
                  <option value="WhatsApp">WhatsApp</option>
                  <option value="LinkedIn">LinkedIn</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Content Type
                </label>
                <select
                  value={mediaType}
                  onChange={(e) =>
                    setMediaType(e.target.value as 'Reel' | 'Story' | 'Post' | 'Note')
                  }
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  <option value="Reel">Reel</option>
                  <option value="Story">Story</option>
                  <option value="Post">Post</option>
                  <option value="Note">Note</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Shared By (Optional)
                </label>
                <select
                  value={friendId}
                  onChange={(e) => setFriendId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  <option value="">General feed</option>
                  {friends.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.circle})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Title or Topic
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Python AsyncIO explained in 30 seconds"
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Caption or Summary
                </label>
                <input
                  type="text"
                  required
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Paste caption or describe what the reel/story shows..."
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
              </div>
            </div>

            {mediaError && <p className="text-sm text-red-600 dark:text-red-400">{mediaError}</p>}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={analyzingMedia}
                className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
              >
                {analyzingMedia ? 'Analyzing with Gemini...' : 'Analyze Content'}
              </button>
            </div>
          </form>

          {/* Analyzed Media Feed */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
            {mediaItems.map((item) => (
              <div key={item.id} className="p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
                        {item.title}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {item.platform} {item.mediaType}
                      </span>
                      {item.friendName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>From {item.friendName}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="capitalize font-medium text-slate-700 dark:text-slate-300">
                        {item.category}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          item.worthWatching
                            ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                            : 'text-amber-700 dark:text-amber-400 font-medium'
                        }
                      >
                        {item.worthWatching
                          ? 'Worth watching'
                          : `Skip scroll (saves ~${item.timeSavedMinutes}m)`}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                      {item.caption}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onToggleMediaReviewed(item.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                      item.reviewed
                        ? 'border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {item.reviewed ? 'Handled' : 'Mark Handled'}
                  </button>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-400">
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    Focus guidance:{' '}
                  </span>
                  {item.aiNote}
                </p>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs">
                  <div>
                    <p className="font-medium text-slate-500 dark:text-slate-400">
                      Quick Emoji Reactions
                    </p>
                    <div className="mt-1.5 flex items-center gap-2">
                      {item.suggestedEmojis.map((emoji, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => copySnippet(`emoji-${item.id}-${idx}`, emoji)}
                          className="px-2.5 py-1 text-base bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md"
                          title="Copy emoji"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <p className="font-medium text-slate-500 dark:text-slate-400">
                        Suggested Comment
                      </p>
                      <button
                        type="button"
                        onClick={() => copySnippet(`comment-${item.id}`, item.suggestedComment)}
                        className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                      >
                        {copiedId === `comment-${item.id}` ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedId === `comment-${item.id}` ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <p className="mt-1 text-slate-800 dark:text-slate-200">
                      {item.suggestedComment}
                    </p>
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <p className="font-medium text-slate-500 dark:text-slate-400">
                        Suggested Story Reply
                      </p>
                      <button
                        type="button"
                        onClick={() => copySnippet(`reply-${item.id}`, item.suggestedStoryReply)}
                        className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                      >
                        {copiedId === `reply-${item.id}` ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedId === `reply-${item.id}` ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <p className="mt-1 text-slate-800 dark:text-slate-200">
                      {item.suggestedStoryReply}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </section>
        </div>
      )}
    </div>
  );
}

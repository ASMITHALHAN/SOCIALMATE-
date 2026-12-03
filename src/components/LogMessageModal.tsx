import { useState } from 'react';
import { X } from 'lucide-react';
import type { Friend, Platform } from '../types/socialmate';

interface LogMessageModalProps {
  open: boolean;
  friends: Friend[];
  onClose: () => void;
  onSubmit: (payload: {
    friendId: number;
    platform: Platform;
    content: string;
    autoAnalyze: boolean;
  }) => Promise<void>;
}

const SAMPLE_MESSAGES: { label: string; platform: Platform; text: string }[] = [
  {
    label: 'Tanglish Promise',
    platform: 'WhatsApp',
    text: 'Macha naalaiku college varumbothu un powerbank kondu varriya? Afternoon presentation iruku da.',
  },
  {
    label: 'Tamil Family',
    platform: 'WhatsApp',
    text: 'அப்பா நாளைக்கு காலை 8 மணிக்கு கோவிலுக்கு போகலாம்னு சொன்னார், ready-ஆ இரு.',
  },
  {
    label: 'English Career',
    platform: 'LinkedIn',
    text: 'Hi! Could you send your updated resume PDF by tomorrow 5 PM for our summer AI intern shortlist?',
  },
];

export function LogMessageModal({
  open,
  friends,
  onClose,
  onSubmit,
}: LogMessageModalProps) {
  const [friendId, setFriendId] = useState<number>(friends[0]?.id ?? 1);
  const [platform, setPlatform] = useState<Platform>('WhatsApp');
  const [content, setContent] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!content.trim()) return;
    const chosenFriendId = friends.some((f) => f.id === friendId)
      ? friendId
      : (friends[0]?.id ?? 0);
    if (!chosenFriendId) return;

    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        friendId: chosenFriendId,
        platform,
        content: content.trim(),
        autoAnalyze: true,
      });
      setContent('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to analyze and save message.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="log-message-title"
    >
      <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2
              id="log-message-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Log & Analyze Incoming Message
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Gemini classifies urgency, understands English/Tamil/Tanglish, and auto-saves any friend request or promise.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                From Contact
              </label>
              <select
                value={friendId}
                onChange={(e) => setFriendId(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                {friends.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.circle})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Platform
              </label>
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as Platform)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="WhatsApp">WhatsApp</option>
                <option value="Instagram">Instagram</option>
                <option value="Snapchat">Snapchat</option>
                <option value="LinkedIn">LinkedIn</option>
              </select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Message Content (English, Tamil, or Tanglish)
              </label>
            </div>
            <textarea
              rows={4}
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Paste any incoming message here..."
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400">Try a preset:</span>
            {SAMPLE_MESSAGES.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setPlatform(preset.platform);
                  setContent(preset.text);
                }}
                className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md"
              >
                {preset.label}
              </button>
            ))}
          </div>

          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !content.trim()}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
            >
              {submitting ? 'Analyzing with Gemini...' : 'Analyze & Save Message'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { Check, Moon, Plus, Sun } from 'lucide-react';
import { formatDueDateStatus, getLocalDateIso } from '../lib/dateUtils';
import type {
  LearningHabit,
  LearningPlatform,
  MessageLanguage,
  UserStyleProfile,
} from '../types/socialmate';

const LEARNING_PLATFORMS: LearningPlatform[] = [
  'LeetCode',
  'Duolingo',
  'GitHub',
  'LinkedIn',
  'College',
  'Personal',
];

interface LearningTrackerViewProps {
  habits: LearningHabit[];
  onCreateHabit: (payload: {
    platform: LearningPlatform;
    title: string;
    dailyGoal: string;
    deadline: string | null;
    notes: string;
  }) => Promise<void>;
  onToggleHabit: (id: number) => Promise<void>;
}

export function LearningTrackerView({
  habits,
  onCreateHabit,
  onToggleHabit,
}: LearningTrackerViewProps) {
  const todayIso = getLocalDateIso(new Date());
  const [platform, setPlatform] = useState<LearningPlatform>('LeetCode');
  const [title, setTitle] = useState('');
  const [dailyGoal, setDailyGoal] = useState('');
  const [deadline, setDeadline] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const completedToday = habits.filter((h) => h.completedToday).length;
  const totalStreakDays = habits.reduce((sum, h) => sum + h.streakDays, 0);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !dailyGoal.trim()) return;
    setSaving(true);
    try {
      await onCreateHabit({
        platform,
        title: title.trim(),
        dailyGoal: dailyGoal.trim(),
        deadline: deadline || null,
        notes: notes.trim(),
      });
      setTitle('');
      setDailyGoal('');
      setDeadline('');
      setNotes('');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            Learning Guardian
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Protect daily consistency across LeetCode, Duolingo, GitHub, LinkedIn, college assignments, and personal learning goals.
          </p>
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
          Today: {completedToday}/{habits.length} done · Combined streak: {totalStreakDays}d
        </div>
      </div>

      {/* Habits Ledger */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              <th className="py-3 px-4 font-medium w-12">Check</th>
              <th className="py-3 px-4 font-medium">Platform</th>
              <th className="py-3 px-4 font-medium">Goal & Daily Target</th>
              <th className="py-3 px-4 font-medium">Deadline</th>
              <th className="py-3 px-4 font-medium text-right">Streak</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {habits.map((habit) => (
              <tr
                key={habit.id}
                className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
              >
                <td className="py-3.5 px-4">
                  <button
                    type="button"
                    onClick={() => onToggleHabit(habit.id)}
                    aria-label={`Check in ${habit.title}`}
                    className={`h-5 w-5 rounded-md flex items-center justify-center border transition-colors ${
                      habit.completedToday
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'border-slate-300 dark:border-slate-600 hover:border-blue-500'
                    }`}
                  >
                    {habit.completedToday && <Check className="h-3.5 w-3.5" />}
                  </button>
                </td>
                <td className="py-3.5 px-4 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                  {habit.platform}
                </td>
                <td className="py-3.5 px-4">
                  <p
                    className={`font-medium ${
                      habit.completedToday
                        ? 'line-through text-slate-400 dark:text-slate-500'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {habit.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {habit.dailyGoal}
                    {habit.notes ? ` · ${habit.notes}` : ''}
                  </p>
                </td>
                <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                  {habit.deadline ? (() => {
                    const st = formatDueDateStatus(habit.deadline, todayIso);
                    return (
                      <span>
                        {!habit.completedToday && st.label && (
                          <span
                            className={
                              st.isOverdue
                                ? 'font-semibold text-red-600 dark:text-red-400 mr-1.5'
                                : st.isToday || st.isTomorrow
                                  ? 'font-medium text-blue-600 dark:text-blue-400 mr-1.5'
                                  : 'font-medium text-slate-700 dark:text-slate-300 mr-1.5'
                            }
                          >
                            {st.label}
                          </span>
                        )}
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {habit.deadline}
                        </span>
                      </span>
                    );
                  })() : (
                    <span className="text-slate-400">Ongoing</span>
                  )}
                </td>
                <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                  {habit.streakDays} days
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Add Learning Goal */}
      <form
        onSubmit={handleAdd}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
      >
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Add Learning Goal or Deadline
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <select
            value={platform}
            onChange={(e) => setPlatform(e.target.value as LearningPlatform)}
            className="px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            {LEARNING_PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Operating Systems Midterm"
            className="px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
          />
          <input
            type="text"
            required
            value={dailyGoal}
            onChange={(e) => setDailyGoal(e.target.value)}
            placeholder="e.g. Revise 2 chapters per day"
            className="px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
          />
          <input
            type="date"
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
            className="px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional notes or focus area"
            className="flex-1 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
          />
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            {saving ? 'Adding...' : 'Add Goal'}
          </button>
        </div>
      </form>
    </div>
  );
}

interface SettingsViewProps {
  styleProfile: UserStyleProfile;
  aiStatus: {
    mode: 'online' | 'offline';
    model: string;
    reason: string | null;
    availableModels: { id: string; label: string }[];
  } | null;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onSaveStyleProfile: (profile: UserStyleProfile) => Promise<void>;
  onClearAiCache: () => void;
  cachedCount: number;
}

const DEFAULT_MODEL_OPTIONS = [
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash-Lite (Recommended · Highest Free Quota)',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Flash (Hydrogen)',
  },
];

const PLATFORM_INTEGRATIONS = [
  {
    name: 'WhatsApp Business Cloud API',
    method: 'Official Meta Cloud REST API + Webhooks',
    policy: 'Requires Meta App verification & user-authorized webhook number',
    phase: 'Phase 6 Roadmap',
  },
  {
    name: 'Instagram Messaging API',
    method: 'Official Meta Graph API (OAuth 2.0)',
    policy: 'Supports professional/creator accounts within Meta messaging window rules',
    phase: 'Phase 6 Roadmap',
  },
  {
    name: 'LinkedIn API',
    method: 'Official LinkedIn OAuth 2.0 REST API',
    policy: 'Authorized profile, posts, and approved partner messaging endpoints only',
    phase: 'Phase 6 Roadmap',
  },
  {
    name: 'Snapchat Kit',
    method: 'Official Snap Login / Creative Kit',
    policy: 'Direct private DM scraping is prohibited; manual log & authorized share workflows only',
    phase: 'Policy Compliant',
  },
];

export function SettingsView({
  styleProfile,
  aiStatus,
  darkMode,
  onToggleDarkMode,
  onSaveStyleProfile,
  onClearAiCache,
  cachedCount,
}: SettingsViewProps) {
  const [form, setForm] = useState<UserStyleProfile>({
    ...styleProfile,
    activeAiModel: styleProfile.activeAiModel || 'gemini-3.1-flash-lite',
    offlineMode: Boolean(styleProfile.offlineMode),
  });
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const modelOptions =
    aiStatus?.availableModels && aiStatus.availableModels.length > 0
      ? aiStatus.availableModels
      : DEFAULT_MODEL_OPTIONS;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    try {
      await onSaveStyleProfile(form);
      setSavedMsg('AI engine settings, chatting style, and safety preferences saved.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
          Settings & Style Preferences
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Configure your Flash-class Gemini model, offline fallback, personal English/Tamil/Tanglish style, and authorized platform integrations.
        </p>
      </div>

      {/* Appearance & Theme */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Interface Appearance
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Switch between crisp daylight workspace and low-glare dark mode.
          </p>
        </div>
        <button
          type="button"
          onClick={onToggleDarkMode}
          className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg inline-flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          {darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        </button>
      </section>

      {/* AI Engine, Quota Safety & Personal Chatting Style Form */}
      <form
        onSubmit={handleSave}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6"
      >
        {/* AI Engine & Quota Section */}
        <div className="space-y-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                AI Model & Offline Resilience
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Max 2 Gemini calls per goal with automatic offline fallback on 429 limits. API credentials are stored securely server-side in Settings &gt; Secrets.
              </p>
            </div>
            <span
              className={`text-xs font-semibold ${
                aiStatus?.mode === 'offline'
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {aiStatus?.mode === 'offline' ? 'Offline mode' : 'AI online'}
              {aiStatus?.reason ? ` · ${aiStatus.reason}` : ''}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
            <div>
              <label
                htmlFor="settings-ai-model"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Gemini Model (Flash-Class)
              </label>
              <select
                id="settings-ai-model"
                value={form.activeAiModel}
                onChange={(e) => setForm({ ...form, activeAiModel: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                {modelOptions.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between gap-3 px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-xs">
                <p className="font-medium text-slate-800 dark:text-slate-200">
                  Local Response Cache
                </p>
                <p className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {cachedCount} cached result{cachedCount === 1 ? '' : 's'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClearAiCache}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Clear Cache
              </button>
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-sm text-slate-800 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(form.offlineMode)}
              onChange={(e) => setForm({ ...form, offlineMode: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            Force Offline Mode (handle chats locally with rule-based engine — 0 Gemini calls)
          </label>
        </div>

        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Personal Chatting Style & Safety
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Used by the AI Reply Assistant and Media Summarizer to keep suggestions sounding genuinely like you.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Your Display Name
            </label>
            <input
              type="text"
              value={form.displayName}
              onChange={(e) => setForm({ ...form, displayName: e.target.value })}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Default Reply Language
            </label>
            <select
              value={form.preferredLanguage}
              onChange={(e) =>
                setForm({ ...form, preferredLanguage: e.target.value as MessageLanguage })
              }
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <option value="Tanglish">Tanglish (Tamil in English script)</option>
              <option value="English">English</option>
              <option value="Tamil">Tamil (தமிழ்)</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Usual Slang & Everyday Phrases
          </label>
          <input
            type="text"
            value={form.usualSlang}
            onChange={(e) => setForm({ ...form, usualSlang: e.target.value })}
            placeholder="e.g. macha, da, bro, sure pa, done!"
            className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Tone Guidelines
          </label>
          <textarea
            rows={2}
            value={form.defaultTone}
            onChange={(e) => setForm({ ...form, defaultTone: e.target.value })}
            className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          <label className="flex items-center gap-2.5 text-sm text-slate-800 dark:text-slate-200">
            <input
              type="checkbox"
              checked={form.approvalRequiredBeforeSend}
              onChange={(e) =>
                setForm({ ...form, approvalRequiredBeforeSend: e.target.checked })
              }
              className="h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            Require manual review and approval before logging any AI reply
          </label>

          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
        </div>

        {savedMsg && (
          <p className="text-sm text-emerald-700 dark:text-emerald-400 font-medium">{savedMsg}</p>
        )}
      </form>

      {/* Official API Policy & Integration Architecture */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Authorized Platform Integrations & Compliance
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            SOCIALMATE uses official REST APIs and OAuth 2.0 exclusively—never scraping or bypassing platform restrictions.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-3 px-5 font-medium">Platform</th>
                <th className="py-3 px-5 font-medium">Authorized Mechanism</th>
                <th className="py-3 px-5 font-medium">Compliance Note</th>
                <th className="py-3 px-5 font-medium text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {PLATFORM_INTEGRATIONS.map((item) => (
                <tr key={item.name}>
                  <td className="py-3.5 px-5 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {item.name}
                  </td>
                  <td className="py-3.5 px-5 text-slate-700 dark:text-slate-300">{item.method}</td>
                  <td className="py-3.5 px-5 text-slate-500 dark:text-slate-400">{item.policy}</td>
                  <td className="py-3.5 px-5 text-right font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {item.phase}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

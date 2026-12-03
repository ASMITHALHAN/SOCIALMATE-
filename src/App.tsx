import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Brain,
  CheckSquare,
  FileBarChart2,
  Home,
  Menu,
  MessageSquare,
  Moon,
  Plus,
  Reply,
  Settings,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { api, type AiRuntimeStatus, clearAiCache, getAiCacheCount } from './lib/api';
import { HomeDashboardView } from './components/HomeDashboardView';
import { MessagesView } from './components/MessagesView';
import { FriendsView } from './components/FriendsView';
import { ReplyAssistantView } from './components/ReplyAssistantView';
import { SocialSummaryView } from './components/SocialSummaryView';
import { PersonalMemoryView, TasksRemindersView } from './components/MemoryAndTasksViews';
import { LearningTrackerView, SettingsView } from './components/LearningAndSettingsViews';
import { LogMessageModal } from './components/LogMessageModal';
import type { DashboardSnapshot, Message } from './types/socialmate';

type NavKey =
  | 'home'
  | 'replies'
  | 'messages'
  | 'friends'
  | 'summary'
  | 'memory'
  | 'tasks'
  | 'learning'
  | 'settings';

interface NavGroup {
  label: string;
  items: { key: NavKey; label: string; icon: typeof Home }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Workspace',
    items: [
      { key: 'home', label: 'Home', icon: Home },
      { key: 'replies', label: 'AI Reply Assistant', icon: Reply },
      { key: 'messages', label: 'Messages', icon: MessageSquare },
    ],
  },
  {
    label: 'People & Memory',
    items: [
      { key: 'friends', label: 'Friends', icon: Users },
      { key: 'memory', label: 'Personal Memory', icon: Brain },
      { key: 'tasks', label: 'Tasks & Reminders', icon: CheckSquare },
    ],
  },
  {
    label: 'Focus & Setup',
    items: [
      { key: 'summary', label: 'Daily Summary', icon: FileBarChart2 },
      { key: 'learning', label: 'Learning Tracker', icon: BookOpen },
      { key: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

export default function App() {
  const [activeTab, setActiveTab] = useState<NavKey>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [aiStatus, setAiStatus] = useState<AiRuntimeStatus | null>(null);
  const [cachedCount, setCachedCount] = useState<number>(() => getAiCacheCount());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [replyMessageId, setReplyMessageId] = useState<number | null>(null);
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const fetchSnapshotAndStatus = useCallback(async () => {
    try {
      setLoadError(null);
      const [data, status] = await Promise.all([api.getDashboard(), api.getAiStatus()]);
      setSnapshot(data);
      setAiStatus(status);
      setCachedCount(getAiCacheCount());
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load SOCIALMATE workspace.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSnapshotAndStatus();
  }, [fetchSnapshotAndStatus]);

  const handleLoadDemoData = useCallback(async () => {
    setDemoLoading(true);
    try {
      const { snapshot: nextSnap } = await api.loadDemoData();
      setSnapshot(nextSnap);
      setCachedCount(getAiCacheCount());
      showToast('Demo data loaded.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load demo data.');
    } finally {
      setDemoLoading(false);
    }
  }, [showToast]);

  const activeNavLabel = ALL_NAV_ITEMS.find((n) => n.key === activeTab)?.label ?? 'Home';

  const pendingReplyCount = snapshot
    ? snapshot.messages.filter((m) => m.direction === 'incoming' && m.needsReply && !m.replied)
        .length
    : 0;

  const openTaskCount = snapshot ? snapshot.tasks.filter((t) => !t.completed).length : 0;

  function handleOpenReplyAssistant(message: Message) {
    setReplyMessageId(message.id);
    setActiveTab('replies');
  }

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/35 backdrop-blur-[1px] lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar (248px desktop) */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-62 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200/90 dark:border-slate-800 flex flex-col transition-transform duration-200 lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              setActiveTab('home');
              setMobileMenuOpen(false);
            }}
            className="text-[15px] font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap"
          >
            SOCIALMATE
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation"
            className="lg:hidden p-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 rounded-md"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-6" aria-label="Main navigation">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="space-y-1">
              <p className="px-3 pb-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                {group.label}
              </p>
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.key;
                const count =
                  item.key === 'messages'
                    ? pendingReplyCount
                    : item.key === 'tasks'
                      ? openTaskCount
                      : 0;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.key);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 text-[13.5px] font-medium rounded-lg transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-950 dark:text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0 truncate">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          isActive
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {count > 0 && (
                      <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500">
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="px-4 py-3 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setActiveTab('settings');
              setMobileMenuOpen(false);
            }}
            title={aiStatus?.reason || `Model: ${aiStatus?.model ?? 'gemini-3.1-flash-lite'}`}
            className={`text-xs font-medium truncate ${
              aiStatus?.mode === 'offline'
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {aiStatus?.mode === 'offline' ? 'Offline mode' : 'AI online'}
          </button>

          <button
            type="button"
            onClick={() => setDarkMode((prev) => !prev)}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
          >
            {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Top Bar: Breadcrumb on left, 1 primary action on right */}
        <header className="sticky top-0 z-20 h-14 bg-white/90 dark:bg-slate-900/90 backdrop-blur-xs border-b border-slate-200/80 dark:border-slate-800 px-5 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 dark:text-slate-500 hidden sm:inline">SOCIALMATE</span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">/</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {activeNavLabel}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setLogModalOpen(true)}
            className="px-3.5 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            Log Message
          </button>
        </header>

        {/* Quiet Toast Notification */}
        {toast && (
          <div className="px-5 sm:px-8 pt-4">
            <div className="max-w-5xl mx-auto px-4 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-900 rounded-lg flex items-center justify-between gap-4">
              <span>{toast}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label="Dismiss message"
                className="text-emerald-700 dark:text-emerald-300"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Viewport Content */}
        <main className="flex-1 px-5 sm:px-8 py-7 lg:py-9">
          <div className="max-w-5xl mx-auto">
            {loading ? (
              <div className="space-y-5">
                <div className="h-8 w-64 bg-slate-200/80 dark:bg-slate-800 rounded-lg animate-pulse" />
                <div className="h-24 w-full bg-slate-200/80 dark:bg-slate-800 rounded-xl animate-pulse" />
                <div className="h-72 w-full bg-slate-200/80 dark:bg-slate-800 rounded-xl animate-pulse" />
              </div>
            ) : loadError || !snapshot ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
                <p className="text-sm font-semibold text-red-600 dark:text-red-400">
                  {loadError ?? 'Failed to load workspace data.'}
                </p>
                <button
                  type="button"
                  onClick={fetchSnapshotAndStatus}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700"
                >
                  Retry Connection
                </button>
              </div>
            ) : (
              <>
                {activeTab === 'home' && (
                  <HomeDashboardView
                    snapshot={snapshot}
                    demoLoading={demoLoading}
                    onNavigate={(tab) => setActiveTab(tab as NavKey)}
                    onReplyToMessage={handleOpenReplyAssistant}
                    onLoadDemoData={handleLoadDemoData}
                    onToggleTask={async (id) => {
                      await api.toggleTask(id);
                      await fetchSnapshotAndStatus();
                    }}
                    onToggleHabit={async (id) => {
                      await api.toggleLearningHabit(id);
                      await fetchSnapshotAndStatus();
                    }}
                  />
                )}

                {activeTab === 'replies' && (
                  <ReplyAssistantView
                    messages={snapshot.messages}
                    friends={snapshot.friends}
                    tasks={snapshot.tasks}
                    styleProfile={snapshot.styleProfile}
                    aiStatus={aiStatus}
                    initialMessageId={replyMessageId}
                    onHandleComplete={(nextSnap, nextStatus, fromCache) => {
                      if (!fromCache) {
                        setSnapshot(nextSnap);
                      }
                      if (nextStatus) setAiStatus(nextStatus);
                      setCachedCount(getAiCacheCount());
                    }}
                    onApproveReply={async (payload) => {
                      await api.approveAgentReply(payload);
                      await fetchSnapshotAndStatus();
                      showToast(
                        `Reply approved and logged for ${payload.friendName ?? 'contact'}.`
                      );
                    }}
                    onToggleTask={async (id) => {
                      await api.toggleTask(id);
                      await fetchSnapshotAndStatus();
                    }}
                  />
                )}

                {activeTab === 'messages' && (
                  <MessagesView
                    messages={snapshot.messages}
                    friends={snapshot.friends}
                    onReplyToMessage={handleOpenReplyAssistant}
                    onOpenNewMessage={() => setLogModalOpen(true)}
                    onReanalyzeMessage={async (id) => {
                      await api.reanalyzeMessage(id);
                      await fetchSnapshotAndStatus();
                      showToast('Message re-analyzed.');
                    }}
                  />
                )}

                {activeTab === 'friends' && (
                  <FriendsView
                    friends={snapshot.friends}
                    messages={snapshot.messages}
                    memories={snapshot.memories}
                    onCreateFriend={async (payload) => {
                      const { friend } = await api.createFriend(payload);
                      await fetchSnapshotAndStatus();
                      showToast(`Added ${friend.name} to ${friend.circle}.`);
                      return friend;
                    }}
                    onUpdateFriend={async (id, payload) => {
                      await api.updateFriend(id, payload);
                      await fetchSnapshotAndStatus();
                      showToast('Updated contact priority profile.');
                    }}
                  />
                )}

                {activeTab === 'summary' && (
                  <SocialSummaryView
                    friends={snapshot.friends}
                    mediaItems={snapshot.mediaItems}
                    onAnalyzeMedia={async (payload) => {
                      await api.analyzeMedia(payload);
                      await fetchSnapshotAndStatus();
                      showToast('Analyzed shared content and generated reactions.');
                    }}
                    onToggleMediaReviewed={async (id) => {
                      await api.toggleMediaReviewed(id);
                      await fetchSnapshotAndStatus();
                    }}
                  />
                )}

                {activeTab === 'memory' && (
                  <PersonalMemoryView
                    memories={snapshot.memories}
                    friends={snapshot.friends}
                    onCreateMemory={async (payload) => {
                      await api.createMemory(payload);
                      await fetchSnapshotAndStatus();
                      showToast('Saved to Personal Memory.');
                    }}
                    onToggleMemory={async (id) => {
                      await api.toggleMemory(id);
                      await fetchSnapshotAndStatus();
                    }}
                    onDeleteMemory={async (id) => {
                      await api.deleteMemory(id);
                      await fetchSnapshotAndStatus();
                    }}
                  />
                )}

                {activeTab === 'tasks' && (
                  <TasksRemindersView
                    tasks={snapshot.tasks}
                    friends={snapshot.friends}
                    onCreateTask={async (payload) => {
                      await api.createTask(payload);
                      await fetchSnapshotAndStatus();
                      showToast('Added reminder task.');
                    }}
                    onToggleTask={async (id) => {
                      await api.toggleTask(id);
                      await fetchSnapshotAndStatus();
                    }}
                    onDeleteTask={async (id) => {
                      await api.deleteTask(id);
                      await fetchSnapshotAndStatus();
                    }}
                  />
                )}

                {activeTab === 'learning' && (
                  <LearningTrackerView
                    habits={snapshot.learningHabits}
                    onCreateHabit={async (payload) => {
                      await api.createLearningHabit(payload);
                      await fetchSnapshotAndStatus();
                      showToast('Added goal to Learning Guardian.');
                    }}
                    onToggleHabit={async (id) => {
                      await api.toggleLearningHabit(id);
                      await fetchSnapshotAndStatus();
                    }}
                  />
                )}

                {activeTab === 'settings' && (
                  <SettingsView
                    styleProfile={snapshot.styleProfile}
                    aiStatus={aiStatus}
                    darkMode={darkMode}
                    onToggleDarkMode={() => setDarkMode((prev) => !prev)}
                    cachedCount={cachedCount}
                    onClearAiCache={() => {
                      clearAiCache();
                      setCachedCount(0);
                      showToast('Cleared local AI response cache.');
                    }}
                    onSaveStyleProfile={async (profile) => {
                      const res = await api.saveStyleProfile(profile);
                      if (res.aiStatus) setAiStatus(res.aiStatus);
                      await fetchSnapshotAndStatus();
                      showToast('Saved AI settings and chatting style preferences.');
                    }}
                  />
                )}
              </>
            )}
          </div>
        </main>
      </div>

      {/* Log & Analyze Incoming Message Modal */}
      {snapshot && (
        <LogMessageModal
          open={logModalOpen}
          friends={snapshot.friends}
          onClose={() => setLogModalOpen(false)}
          onSubmit={async (payload) => {
            const res = await api.createMessage(payload);
            await fetchSnapshotAndStatus();
            if (res.createdMemory) {
              showToast(
                `Analyzed (${res.message.urgency}) & saved commitment: "${res.createdMemory.title}"`
              );
            } else {
              showToast(`Message analyzed as ${res.message.urgency} (${res.message.language}).`);
            }
          }}
        />
      )}
    </div>
  );
}

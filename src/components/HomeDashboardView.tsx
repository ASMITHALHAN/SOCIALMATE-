import {
  AlertTriangle,
  ArrowRight,
  Check,
  Circle,
  Database,
  Reply,
  Sparkles,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { formatRelativeTime } from '../lib/api';
import {
  addDaysToIso,
  formatDueDateStatus,
  getLocalDateIso,
  isOverdueDate,
} from '../lib/dateUtils';
import type { DashboardSnapshot, Message } from '../types/socialmate';

interface HomeDashboardViewProps {
  snapshot: DashboardSnapshot;
  demoLoading?: boolean;
  onNavigate: (tab: string) => void;
  onReplyToMessage: (message: Message) => void;
  onToggleTask: (id: number) => Promise<void>;
  onToggleHabit: (id: number) => Promise<void>;
  onLoadDemoData: () => Promise<void>;
}

const urgencyRank: Record<Message['urgency'], number> = {
  urgent: 0,
  important: 1,
  casual: 2,
};

function urgencyTextClass(urgency: Message['urgency']): string {
  if (urgency === 'urgent') return 'text-red-600 dark:text-red-400 font-medium';
  if (urgency === 'important') return 'text-amber-700 dark:text-amber-400 font-medium';
  return 'text-slate-500 dark:text-slate-400';
}

export function HomeDashboardView({
  snapshot,
  demoLoading,
  onNavigate,
  onReplyToMessage,
  onToggleTask,
  onToggleHabit,
  onLoadDemoData,
}: HomeDashboardViewProps) {
  const todayIso = getLocalDateIso(new Date());
  const tomorrowIso = addDaysToIso(todayIso, 1);

  const incomingPending = snapshot.messages
    .filter((m) => m.direction === 'incoming' && m.needsReply && !m.replied)
    .sort((a, b) => urgencyRank[a.urgency] - urgencyRank[b.urgency]);

  const urgentCount = incomingPending.filter((m) => m.urgency === 'urgent').length;
  const openTasks = snapshot.tasks.filter((t) => !t.completed);
  const overdueTasks = openTasks.filter((t) => isOverdueDate(t.dueDate, todayIso));

  const todaysReminders = openTasks.filter(
    (t) => t.isReminder || (t.dueDate === todayIso && Boolean(t.dueTime))
  );
  const tomorrowsWork = openTasks.filter(
    (t) => !t.isReminder && (t.dueDate === tomorrowIso || t.dueDate <= todayIso)
  );

  const pendingMemories = snapshot.memories.filter((m) => m.status === 'pending');
  const overdueMemories = pendingMemories.filter((m) => isOverdueDate(m.dueDate, todayIso));
  const totalOverdueCount = overdueTasks.length + overdueMemories.length;
  const firstOverdueTitle = overdueTasks[0]?.title ?? overdueMemories[0]?.title ?? '';

  const habitsDone = snapshot.learningHabits.filter((h) => h.completedToday).length;
  const scrollMinutesSaved = snapshot.mediaItems.reduce(
    (sum, item) =>
      sum + (item.worthWatching ? Math.round(item.timeSavedMinutes / 2) : item.timeSavedMinutes),
    0
  );

  const dueSoonCount = totalOverdueCount + todaysReminders.length;

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            Welcome back, {snapshot.styleProfile.displayName}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Your Social Life, Your Time, Your Control.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={demoLoading}
            onClick={onLoadDemoData}
            className="px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Database className="h-3.5 w-3.5" />
            {demoLoading ? 'Loading...' : 'Load Demo'}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('replies')}
            className="px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap inline-flex items-center gap-1.5"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Handle a Message
          </button>
        </div>
      </div>

      {/* Slim Reminder Banner (when overdue or due soon) */}
      {dueSoonCount > 0 && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl border border-amber-200/90 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
        >
          <div className="flex items-center gap-2.5 text-[13px] text-amber-950 dark:text-amber-100">
            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              {totalOverdueCount > 0 && (
                <>
                  <strong className="font-semibold text-red-700 dark:text-red-400">
                    {totalOverdueCount} OVERDUE
                  </strong>{' '}
                  ({firstOverdueTitle})
                  {todaysReminders.length > 0 ? ' · ' : ''}
                </>
              )}
              {todaysReminders.length > 0 && (
                <>
                  <strong className="font-semibold">
                    {todaysReminders.length} reminder{todaysReminders.length > 1 ? 's' : ''} due
                    soon
                  </strong>
                  {todaysReminders[0]?.dueTime ? ` · Next at ${todaysReminders[0].dueTime}` : ''}
                </>
              )}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('tasks')}
            className="text-xs font-medium text-amber-800 dark:text-amber-300 hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            Open Tasks
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 4-Column Summary Strip */}
      <section
        aria-label="Daily overview metrics"
        className="grid grid-cols-2 lg:grid-cols-4 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-slate-800"
      >
        <div className="px-5 py-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Pending Replies</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
            {incomingPending.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            <span className={urgentCount > 0 ? 'text-red-600 dark:text-red-400 font-medium' : ''}>
              {urgentCount} urgent
            </span>
          </p>
        </div>

        <div className="px-5 py-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Tomorrow’s Work</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
            {tomorrowsWork.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {todaysReminders.length} reminders set
          </p>
        </div>

        <div className="px-5 py-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Learning Today</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
            {habitsDone}/{snapshot.learningHabits.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Streaks active</p>
        </div>

        <div className="px-5 py-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Scroll Time Saved</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {scrollMinutesSaved}m
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {pendingMemories.length} saved memories
          </p>
        </div>
      </section>

      {/* Unified Schedule Sheet: Tomorrow's Work + Today's Reminders */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200/80 dark:divide-slate-800">
        {/* Tomorrow's Work */}
        <div>
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800/80">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Tomorrow’s Work
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('tasks')}
              className="text-xs font-medium text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400"
            >
              View all
            </button>
          </div>
          {tomorrowsWork.length === 0 ? (
            <p className="px-6 py-8 text-sm text-slate-500 dark:text-slate-400">
              All clear for today and tomorrow.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {tomorrowsWork.slice(0, 5).map((task) => {
                const status = formatDueDateStatus(task.dueDate, todayIso);
                return (
                  <li key={task.id} className="px-6 py-3.5 flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => onToggleTask(task.id)}
                      aria-label={`Mark "${task.title}" complete`}
                      className="mt-0.5 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors shrink-0"
                    >
                      <Circle className="h-4 w-4" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 leading-snug">
                        {task.title}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        <span
                          className={
                            status.isOverdue
                              ? 'text-red-600 dark:text-red-400 font-semibold'
                              : status.isTomorrow
                                ? 'text-blue-600 dark:text-blue-400 font-medium'
                                : 'text-slate-700 dark:text-slate-300 font-medium'
                          }
                        >
                          {status.label || task.dueDate}
                        </span>
                        {task.dueTime && (
                          <span className="font-mono tabular-nums"> · {task.dueTime}</span>
                        )}
                        <span> · {task.source}</span>
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Today's Reminders */}
        <div>
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800/80">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Today’s Reminders
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('tasks')}
              className="text-xs font-medium text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400"
            >
              Manage
            </button>
          </div>
          {todaysReminders.length === 0 ? (
            <p className="px-6 py-8 text-sm text-slate-500 dark:text-slate-400">
              No reminders scheduled right now.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {todaysReminders.slice(0, 5).map((rem) => {
                const status = formatDueDateStatus(rem.dueDate, todayIso);
                return (
                  <li key={rem.id} className="px-6 py-3.5 flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => onToggleTask(rem.id)}
                      aria-label={`Mark reminder "${rem.title}" complete`}
                      className="mt-0.5 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors shrink-0"
                    >
                      <Circle className="h-4 w-4" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 leading-snug">
                        {rem.title}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {status.isOverdue ? (
                          <span className="text-red-600 dark:text-red-400 font-semibold">
                            {status.label}
                          </span>
                        ) : (
                          <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400 font-medium">
                            {rem.dueTime || status.label || rem.dueDate}
                          </span>
                        )}
                        {status.isOverdue && rem.dueTime && (
                          <span className="font-mono tabular-nums"> · {rem.dueTime}</span>
                        )}
                        <span> · {rem.source}</span>
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      {/* Priority Messages & Learning Guardian */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Priority Reply Queue */}
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800/80">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Messages Needing Replies
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('messages')}
              className="text-xs font-medium text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 inline-flex items-center gap-1"
            >
              All Messages
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {incomingPending.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Inbox zero — every important message is handled.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {incomingPending.slice(0, 4).map((msg) => (
                <li
                  key={msg.id}
                  className="px-6 py-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                >
                  <div className="flex items-start gap-3.5">
                    <Avatar name={msg.friendName ?? 'Contact'} src={msg.friendAvatarUrl} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 min-w-0">
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {msg.friendName}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className={urgencyTextClass(msg.urgency)}>
                            {msg.urgency.charAt(0).toUpperCase() + msg.urgency.slice(1)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{msg.platform}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {formatRelativeTime(msg.timestamp)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onReplyToMessage(msg)}
                          className="px-2.5 py-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/60 rounded-md transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <Reply className="h-3.5 w-3.5" />
                          Reply
                        </button>
                      </div>
                      <p className="mt-1.5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed line-clamp-2">
                        “{msg.content}”
                      </p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Learning Guardian Today */}
        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800/80">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Learning Today
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('learning')}
              className="text-xs font-medium text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400"
            >
              Tracker
            </button>
          </div>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {snapshot.learningHabits.slice(0, 4).map((habit) => (
              <li
                key={habit.id}
                className="px-6 py-3.5 flex items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => onToggleHabit(habit.id)}
                  className="flex items-center gap-3 text-left min-w-0 flex-1 group"
                >
                  <span
                    className={`h-4 w-4 rounded-sm flex items-center justify-center border shrink-0 transition-colors ${
                      habit.completedToday
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'border-slate-300 dark:border-slate-600 group-hover:border-blue-500'
                    }`}
                  >
                    {habit.completedToday && <Check className="h-3 w-3" />}
                  </span>
                  <div className="min-w-0">
                    <p
                      className={`text-sm font-medium truncate ${
                        habit.completedToday
                          ? 'line-through text-slate-400 dark:text-slate-500'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {habit.platform} — {habit.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {habit.dailyGoal}
                    </p>
                  </div>
                </button>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                  {habit.streakDays}d
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

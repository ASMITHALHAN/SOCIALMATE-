import { useMemo, useState } from 'react';
import { Check, Circle, Plus, Trash2 } from 'lucide-react';
import { formatDueDateStatus, getLocalDateIso } from '../lib/dateUtils';
import type {
  Friend,
  MemoryCategory,
  MemoryItem,
  TaskItem,
} from '../types/socialmate';

const MEMORY_CATEGORIES: MemoryCategory[] = [
  'Promise',
  'Friend Request',
  'Plan',
  'Birthday',
  'Important Date',
  'Note',
];

interface PersonalMemoryViewProps {
  memories: MemoryItem[];
  friends: Friend[];
  onCreateMemory: (payload: {
    friendId: number | null;
    category: MemoryCategory;
    title: string;
    details: string;
    dueDate: string | null;
  }) => Promise<void>;
  onToggleMemory: (id: number) => Promise<void>;
  onDeleteMemory: (id: number) => Promise<void>;
}

export function PersonalMemoryView({
  memories,
  friends,
  onCreateMemory,
  onToggleMemory,
  onDeleteMemory,
}: PersonalMemoryViewProps) {
  const todayIso = getLocalDateIso(new Date());
  const [filter, setFilter] = useState<'All' | MemoryCategory>('All');
  const [category, setCategory] = useState<MemoryCategory>('Promise');
  const [friendId, setFriendId] = useState<string>('');
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    if (filter === 'All') return memories;
    return memories.filter((m) => m.category === filter);
  }, [memories, filter]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      await onCreateMemory({
        friendId: friendId ? Number(friendId) : null,
        category,
        title: title.trim(),
        details: details.trim(),
        dueDate: dueDate || null,
      });
      setTitle('');
      setDetails('');
      setDueDate('');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
          Personal Memory Vault
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Promises, birthdays, plans, important dates, and friends’ requests saved automatically from messages or added manually.
        </p>
      </div>

      {/* Add Memory Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
      >
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Remember Something Important
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as MemoryCategory)}
            className="px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            {MEMORY_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={friendId}
            onChange={(e) => setFriendId(e.target.value)}
            className="px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            <option value="">Personal / General</option>
            {friends.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name} ({f.circle})
              </option>
            ))}
          </select>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Bring USB drive for Karthik"
            className="px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
          />
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Extra context or reminder note (optional)"
            className="flex-1 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
          />
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save to Memory'}
          </button>
        </div>
      </form>

      {/* Category Filter */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg overflow-x-auto w-fit max-w-full">
        {(['All', ...MEMORY_CATEGORIES] as const).map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setFilter(cat)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              filter === cat
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Memory Ledger */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No items stored under this category yet.
          </div>
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {filtered.map((item) => {
              const dateStatus = formatDueDateStatus(item.dueDate, todayIso);
              const isPending = item.status !== 'completed';
              return (
                <li
                  key={item.id}
                  className="px-5 py-4 flex items-start justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => onToggleMemory(item.id)}
                      aria-label={`Toggle "${item.title}"`}
                      className={`mt-0.5 h-5 w-5 rounded-md flex items-center justify-center border shrink-0 transition-colors ${
                        item.status === 'completed'
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'border-slate-300 dark:border-slate-600 hover:border-blue-500'
                      }`}
                    >
                      {item.status === 'completed' && <Check className="h-3.5 w-3.5" />}
                    </button>
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-semibold ${
                          item.status === 'completed'
                            ? 'line-through text-slate-400 dark:text-slate-500'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {item.category}
                        </span>
                        {item.friendName ? ` · ${item.friendName}` : ''}
                        {item.dueDate && (
                          <>
                            {' · '}
                            {isPending && dateStatus.label ? (
                              <span
                                className={
                                  dateStatus.isOverdue
                                    ? 'font-semibold text-red-600 dark:text-red-400'
                                    : dateStatus.isToday || dateStatus.isTomorrow
                                      ? 'font-medium text-blue-600 dark:text-blue-400'
                                      : 'font-medium text-slate-700 dark:text-slate-300'
                                }
                              >
                                {dateStatus.label}
                              </span>
                            ) : null}
                            <span className="font-mono tabular-nums">
                              {isPending && dateStatus.label ? ` (${item.dueDate})` : item.dueDate}
                            </span>
                          </>
                        )}
                        {` · ${item.source}`}
                      </p>
                      {item.details && (
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                          {item.details}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteMemory(item.id)}
                    aria-label={`Delete "${item.title}"`}
                    className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-colors shrink-0"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

interface TasksRemindersViewProps {
  tasks: TaskItem[];
  friends: Friend[];
  onCreateTask: (payload: {
    friendId: number | null;
    title: string;
    dueDate: string;
    priority: 'high' | 'medium' | 'low';
  }) => Promise<void>;
  onToggleTask: (id: number) => Promise<void>;
  onDeleteTask: (id: number) => Promise<void>;
}

export function TasksRemindersView({
  tasks,
  friends,
  onCreateTask,
  onToggleTask,
  onDeleteTask,
}: TasksRemindersViewProps) {
  const todayIso = getLocalDateIso(new Date());
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'done'>('all');
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState(todayIso);
  const [priority, setPriority] = useState<'high' | 'medium' | 'low'>('high');
  const [friendId, setFriendId] = useState<string>('');
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    return tasks.filter((t) => {
      if (statusFilter === 'open') return !t.completed;
      if (statusFilter === 'done') return t.completed;
      return true;
    });
  }, [tasks, statusFilter]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      await onCreateTask({
        friendId: friendId ? Number(friendId) : null,
        title: title.trim(),
        dueDate,
        priority,
      });
      setTitle('');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
          Tasks & Reminders
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Actionable commitments extracted from messages alongside your personal reminders.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
      >
        <div className="md:col-span-5">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Reminder or Task
          </label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Call Amma at 7 PM"
            className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>
        <div className="md:col-span-2">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Due Date
          </label>
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>
        <div className="md:col-span-2">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Priority
          </label>
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as 'high' | 'medium' | 'low')}
            className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>
        <div className="md:col-span-2">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Related Contact
          </label>
          <select
            value={friendId}
            onChange={(e) => setFriendId(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            <option value="">None</option>
            {friends.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
        <div className="md:col-span-1">
          <button
            type="submit"
            disabled={saving}
            className="w-full px-3 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
          >
            Add
          </button>
        </div>
      </form>

      <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg w-fit">
        {(['all', 'open', 'done'] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setStatusFilter(key)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
              statusFilter === key
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {key}
          </button>
        ))}
      </div>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              <th className="py-3 px-4 font-medium w-10">Done</th>
              <th className="py-3 px-4 font-medium">Task</th>
              <th className="py-3 px-4 font-medium">Priority</th>
              <th className="py-3 px-4 font-medium">Source</th>
              <th className="py-3 px-4 font-medium text-right">Due Date</th>
              <th className="py-3 px-4 font-medium w-12 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {filtered.map((task) => {
              const dateStatus = formatDueDateStatus(task.dueDate, todayIso);
              return (
                <tr
                  key={task.id}
                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                >
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => onToggleTask(task.id)}
                      aria-label={`Toggle "${task.title}"`}
                      className="text-slate-400 hover:text-blue-600 dark:hover:text-blue-400"
                    >
                      {task.completed ? (
                        <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Circle className="h-4 w-4" />
                      )}
                    </button>
                  </td>
                  <td
                    className={`py-3 px-4 font-medium ${
                      task.completed
                        ? 'line-through text-slate-400 dark:text-slate-500'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    <span>{task.title}</span>
                    {task.isReminder && (
                      <span className="ml-2 text-xs font-normal text-amber-700 dark:text-amber-400">
                        · Reminder
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-xs">
                    <span
                      className={
                        task.priority === 'high'
                          ? 'text-red-600 dark:text-red-400 font-semibold'
                          : task.priority === 'medium'
                            ? 'text-amber-700 dark:text-amber-400 font-medium'
                            : 'text-slate-500 dark:text-slate-400'
                      }
                    >
                      {task.priority.charAt(0).toUpperCase() + task.priority.slice(1)}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400">
                    {task.source}
                  </td>
                  <td className="py-3 px-4 text-xs text-right whitespace-nowrap">
                    {!task.completed && dateStatus.label && (
                      <span
                        className={
                          dateStatus.isOverdue
                            ? 'font-semibold text-red-600 dark:text-red-400 mr-2'
                            : dateStatus.isToday || dateStatus.isTomorrow
                              ? 'font-medium text-blue-600 dark:text-blue-400 mr-2'
                              : 'font-medium text-slate-700 dark:text-slate-300 mr-2'
                        }
                      >
                        {dateStatus.label}
                      </span>
                    )}
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {task.dueDate}
                      {task.dueTime ? ` · ${task.dueTime}` : ''}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => onDeleteTask(task.id)}
                      aria-label={`Delete "${task.title}"`}
                      className="text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}

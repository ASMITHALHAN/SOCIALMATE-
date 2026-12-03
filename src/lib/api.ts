import type {
  AgentStep,
  DailySocialReport,
  DashboardSnapshot,
  Friend,
  FriendCircle,
  FriendQAResponse,
  HandleItResult,
  LearningHabit,
  LearningPlatform,
  MediaItem,
  MemoryCategory,
  MemoryItem,
  Message,
  MessageLanguage,
  PendingApprovalAction,
  Platform,
  ProactiveBriefing,
  ReplySuggestionsResponse,
  TaskItem,
  UserStyleProfile,
} from '../types/socialmate';

import { getLocalDateIso, isGeneralGoalText } from './dateUtils';

const LOCAL_STORAGE_KEY = 'socialmate_store_v1';
const AI_CACHE_KEY = 'socialmate_ai_cache_v1';
const MAX_CACHE_ENTRIES = 30;

export interface AiRuntimeStatus {
  mode: 'online' | 'offline';
  model: string;
  reason: string | null;
  availableModels: { id: string; label: string }[];
}

interface AiCacheRecord {
  key: string;
  savedAt: string;
  result: HandleItResult;
}

export function syncSnapshotToLocalStorage(snapshot: DashboardSnapshot): void {
  try {
    localStorage.setItem(
      LOCAL_STORAGE_KEY,
      JSON.stringify({
        updatedAt: new Date().toISOString(),
        ...snapshot,
      })
    );
  } catch {
    // Ignore quota/storage errors in restricted contexts
  }
}

function readAiCache(): AiCacheRecord[] {
  try {
    const raw = localStorage.getItem(AI_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AiCacheRecord[]) : [];
  } catch {
    return [];
  }
}

function writeAiCache(entries: AiCacheRecord[]): void {
  try {
    localStorage.setItem(AI_CACHE_KEY, JSON.stringify(entries.slice(0, MAX_CACHE_ENTRIES)));
  } catch {
    // Ignore quota errors
  }
}

function makeHandleCacheKey(params: {
  text: string;
  friendName?: string;
  platform?: Platform;
  model?: string;
  forceOffline?: boolean;
}): string {
  return JSON.stringify({
    d: getLocalDateIso(new Date()),
    t: params.text.trim().toLowerCase().replace(/\s+/g, ' '),
    f: (params.friendName ?? '').trim().toLowerCase(),
    p: params.platform ?? 'WhatsApp',
    m: params.model ?? '',
    o: Boolean(params.forceOffline),
  });
}

export function getAiCacheCount(): number {
  return readAiCache().length;
}

export function clearAiCache(): void {
  try {
    localStorage.removeItem(AI_CACHE_KEY);
  } catch {
    // Ignore storage errors
  }
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Client-Today': getLocalDateIso(new Date()),
      ...(options?.headers ?? {}),
    },
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      typeof data?.error === 'string' && data.error.trim()
        ? data.error
        : `Request failed with status ${response.status}`;
    throw new Error(message);
  }
  return data as T;
}

export interface AgentStreamCallbacks {
  onStep: (step: AgentStep) => void;
  onPendingAction: (action: PendingApprovalAction) => void;
  onFinal: (payload: {
    finalAnswer: string;
    toolsUsedCount: number;
    snapshot: DashboardSnapshot;
  }) => void;
  onError: (message: string) => void;
}

export async function runAgentGoalStream(
  goal: string,
  history: { role: 'user' | 'assistant'; text: string }[],
  callbacks: AgentStreamCallbacks
): Promise<void> {
  const response = await fetch('/api/agent/run', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Client-Today': getLocalDateIso(new Date()),
    },
    body: JSON.stringify({ goal, history, clientToday: getLocalDateIso(new Date()) }),
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(
      typeof errData?.error === 'string' && errData.error.trim()
        ? errData.error
        : `Agent request failed (${response.status})`
    );
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('Streaming response is not available in this browser.');
  }

  const decoder = new TextDecoder();
  let buffer = '';

  const processBlock = (rawBlock: string) => {
    const lines = rawBlock.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    const rawJson = dataLines.join('\n');
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      return;
    }

    if (eventName === 'step') {
      callbacks.onStep(parsed as AgentStep);
    } else if (eventName === 'pending_action') {
      callbacks.onPendingAction(parsed as PendingApprovalAction);
    } else if (eventName === 'final') {
      const payload = parsed as {
        finalAnswer: string;
        toolsUsedCount: number;
        snapshot: DashboardSnapshot;
      };
      if (payload.snapshot) {
        syncSnapshotToLocalStorage(payload.snapshot);
      }
      callbacks.onFinal(payload);
    } else if (eventName === 'error') {
      const errObj = parsed as { error?: string };
      callbacks.onError(errObj.error || 'The agent encountered an error.');
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sepIdx = buffer.indexOf('\n\n');
    while (sepIdx !== -1) {
      const block = buffer.slice(0, sepIdx).trim();
      buffer = buffer.slice(sepIdx + 2);
      if (block) processBlock(block);
      sepIdx = buffer.indexOf('\n\n');
    }
  }

  if (buffer.trim()) {
    processBlock(buffer.trim());
  }
}

export const api = {
  getDashboard: async () => {
    const snapshot = await requestJson<DashboardSnapshot>('/api/dashboard');
    syncSnapshotToLocalStorage(snapshot);
    return snapshot;
  },

  getAiStatus: () => requestJson<AiRuntimeStatus>('/api/ai/status'),

  handleWithAgent: async (
    payload: {
      text: string;
      friendName?: string;
      platform?: Platform;
      forceOffline?: boolean;
      modelKey?: string;
    },
    options?: { bypassCache?: boolean }
  ): Promise<{ result: HandleItResult; aiStatus: AiRuntimeStatus | null }> => {
    const isDynamicGoal = isGeneralGoalText(payload.text);
    const cacheKey = makeHandleCacheKey({
      text: payload.text,
      friendName: payload.friendName,
      platform: payload.platform,
      model: payload.modelKey,
      forceOffline: payload.forceOffline,
    });

    // Only reuse cache for identical incoming-chat analyses (never for dynamic DB queries/commands)
    if (!options?.bypassCache && !isDynamicGoal) {
      const cache = readAiCache();
      const hit = cache.find((entry) => entry.key === cacheKey);
      if (hit) {
        return {
          result: {
            ...hit.result,
            fromCache: true,
            geminiCallsUsed: 0,
          },
          aiStatus: null,
        };
      }
    }

    const response = await requestJson<{
      result: HandleItResult;
      aiStatus: AiRuntimeStatus;
    }>('/api/agent/handle', {
      method: 'POST',
      body: JSON.stringify({
        text: payload.text,
        friendName: payload.friendName,
        platform: payload.platform,
        forceOffline: payload.forceOffline,
      }),
    });

    if (response.result.snapshot) {
      syncSnapshotToLocalStorage(response.result.snapshot);
    }

    // Cache only incoming-chat results so repeated identical pastes don't call Gemini again
    if (!isDynamicGoal && response.result.kind === 'chat') {
      const existing = readAiCache().filter((entry) => entry.key !== cacheKey);
      writeAiCache([
        {
          key: cacheKey,
          savedAt: new Date().toISOString(),
          result: { ...response.result, fromCache: false },
        },
        ...existing,
      ]);
    }

    return response;
  },

  loadDemoData: async () => {
    clearAiCache();
    const res = await requestJson<{ snapshot: DashboardSnapshot }>('/api/demo/load', {
      method: 'POST',
    });
    syncSnapshotToLocalStorage(res.snapshot);
    return res;
  },

  runProactiveCheck: () =>
    requestJson<{ briefing: ProactiveBriefing }>('/api/agent/proactive', {
      method: 'POST',
    }),

  approveAgentReply: async (payload: {
    messageId?: number | null;
    friendId?: number | null;
    friendName?: string;
    platform?: Platform;
    replyText: string;
  }) => {
    clearAiCache();
    return requestJson<{ original?: Message | null; outgoing: Message }>('/api/agent/approve-reply', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  createFriend: (payload: {
    name: string;
    handle: string;
    platform: Platform;
    circle: FriendCircle;
    priorityScore: number;
    communicationStyle: string;
    topics: string[];
    notes: string;
  }) =>
    requestJson<{ friend: Friend }>('/api/friends', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateFriend: (
    id: number,
    payload: Partial<{
      circle: FriendCircle;
      priorityScore: number;
      communicationStyle: string;
      topics: string[];
      notes: string;
    }>
  ) =>
    requestJson<{ friend: Friend }>(`/api/friends/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  createMessage: (payload: {
    friendId: number;
    platform: Platform;
    content: string;
    autoAnalyze?: boolean;
  }) =>
    requestJson<{
      message: Message;
      createdMemory: MemoryItem | null;
      createdTask: TaskItem | null;
    }>('/api/messages', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  reanalyzeMessage: (id: number) =>
    requestJson<{ message: Message }>(`/api/messages/${id}/analyze`, {
      method: 'POST',
    }),

  approveReply: (messageId: number, replyText: string) =>
    requestJson<{ original: Message; outgoing: Message }>(
      `/api/messages/${messageId}/reply`,
      {
        method: 'POST',
        body: JSON.stringify({ replyText }),
      }
    ),

  generateReplies: (messageId: number, targetLanguage?: MessageLanguage) =>
    requestJson<ReplySuggestionsResponse>('/api/ai/replies', {
      method: 'POST',
      body: JSON.stringify({ messageId, targetLanguage }),
    }),

  askFriendIntelligence: (friendId: number, question: string) =>
    requestJson<FriendQAResponse>('/api/ai/friend-qa', {
      method: 'POST',
      body: JSON.stringify({ friendId, question }),
    }),

  analyzeMedia: (payload: {
    platform: Platform;
    mediaType: 'Reel' | 'Story' | 'Post' | 'Note';
    title: string;
    caption: string;
    friendId: number | null;
  }) =>
    requestJson<{ mediaItem: MediaItem }>('/api/media', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  toggleMediaReviewed: (id: number) =>
    requestJson<{ mediaItem: MediaItem }>(`/api/media/${id}/toggle`, {
      method: 'PATCH',
    }),

  generateDailyReport: () =>
    requestJson<{ report: DailySocialReport }>('/api/ai/daily-report', {
      method: 'POST',
    }),

  createMemory: (payload: {
    friendId: number | null;
    category: MemoryCategory;
    title: string;
    details: string;
    dueDate: string | null;
  }) =>
    requestJson<{ memory: MemoryItem }>('/api/memories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  toggleMemory: (id: number) =>
    requestJson<{ memory: MemoryItem }>(`/api/memories/${id}/toggle`, {
      method: 'PATCH',
    }),

  deleteMemory: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/memories/${id}`, {
      method: 'DELETE',
    }),

  createTask: (payload: {
    friendId: number | null;
    title: string;
    dueDate: string;
    dueTime?: string;
    isReminder?: boolean;
    priority: 'high' | 'medium' | 'low';
  }) =>
    requestJson<{ task: TaskItem }>('/api/tasks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  toggleTask: (id: number) =>
    requestJson<{ task: TaskItem }>(`/api/tasks/${id}/toggle`, {
      method: 'PATCH',
    }),

  deleteTask: (id: number) =>
    requestJson<{ ok: boolean }>(`/api/tasks/${id}`, {
      method: 'DELETE',
    }),

  createLearningHabit: (payload: {
    platform: LearningPlatform;
    title: string;
    dailyGoal: string;
    deadline: string | null;
    notes: string;
  }) =>
    requestJson<{ habit: LearningHabit }>('/api/learning', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  toggleLearningHabit: (id: number) =>
    requestJson<{ habit: LearningHabit }>(`/api/learning/${id}/toggle`, {
      method: 'PATCH',
    }),

  saveStyleProfile: (payload: UserStyleProfile) =>
    requestJson<{ styleProfile: UserStyleProfile; aiStatus?: AiRuntimeStatus }>(
      '/api/settings/style',
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),
};

export function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const diffMs = Date.now() - date.getTime();
  const diffMins = Math.max(0, Math.floor(diffMs / 60_000));
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';
  return `${diffDays}d ago`;
}

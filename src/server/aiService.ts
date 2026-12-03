import { GoogleGenAI } from '@google/genai';
import { getStyleProfile } from './db.ts';

/**
 * Single source of truth for the Gemini Flash-class model used across SOCIALMATE.
 */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.1-flash-lite';

export const AVAILABLE_GEMINI_MODELS = [
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash-Lite (Recommended · Highest Free Quota)',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Flash (Hydrogen)',
  },
] as const;

const ALLOWED_MODEL_IDS = new Set<string>(AVAILABLE_GEMINI_MODELS.map((m) => m.id));

let runtimeOfflineReason: string | null = null;

export function getActiveModel(): string {
  const profile = getStyleProfile();
  if (profile.activeAiModel && ALLOWED_MODEL_IDS.has(profile.activeAiModel)) {
    return profile.activeAiModel;
  }
  return DEFAULT_GEMINI_MODEL;
}

export function isManualOfflineEnabled(): boolean {
  const profile = getStyleProfile();
  return Boolean(profile.offlineMode);
}

export function markRuntimeQuotaFallback(reason: string): void {
  runtimeOfflineReason = reason;
}

export function clearRuntimeQuotaFallback(): void {
  runtimeOfflineReason = null;
}

export function getAiRuntimeStatus(): {
  mode: 'online' | 'offline';
  model: string;
  reason: string | null;
} {
  const model = getActiveModel();
  if (isManualOfflineEnabled()) {
    return { mode: 'offline', model, reason: 'Offline mode enabled in Settings' };
  }
  const key = process.env.GEMINI_API_KEY;
  if (!key || key.trim() === '' || key === 'MY_GEMINI_API_KEY') {
    return { mode: 'offline', model, reason: 'No server Gemini key detected' };
  }
  if (runtimeOfflineReason) {
    return { mode: 'offline', model, reason: runtimeOfflineReason };
  }
  return { mode: 'online', model, reason: null };
}

export function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim() === '' || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

/**
 * Detects HTTP 429 / RESOURCE_EXHAUSTED / quota or rate-limit errors cleanly.
 */
export function isQuotaOrRateLimitError(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  const status =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : 0;
  return (
    status === 429 ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('gemini_api_key_missing')
  );
}

import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  createFriend,
  createLearningHabit,
  createMediaItem,
  createMemory,
  createMessage,
  createTask,
  deleteMemory,
  deleteTask,
  findFriendByName,
  getDashboardSnapshot,
  getFriendById,
  getFriends,
  getMemories,
  getMessageById,
  getMessagesByFriendId,
  getStyleProfile,
  markMediaReviewed,
  markMessageReplied,
  resetAndLoadDemoData,
  saveStyleProfile,
  toggleLearningHabit,
  toggleMemoryStatus,
  toggleTaskCompleted,
  updateFriend,
  updateMessageAnalysis,
} from './src/server/db.ts';
import {
  analyzeIncomingMessage,
  analyzeSharedMedia,
  answerFriendQuestion,
  generateDailySocialReport,
  generatePersonalizedReplies,
} from './src/server/ai.ts';
import {
  handleWithAgent,
  runProactiveAgentCheck,
  runSocialMateAgent,
} from './src/server/agent.ts';
import {
  AVAILABLE_GEMINI_MODELS,
  clearRuntimeQuotaFallback,
  getAiRuntimeStatus,
} from './src/server/aiService.ts';
import { extractDueDateInfo } from './src/server/offlineEngine.ts';
import { normalizeTodayIso } from './src/lib/dateUtils.ts';
import type {
  FriendCircle,
  LearningPlatform,
  MemoryCategory,
  MessageLanguage,
  Platform,
} from './src/types/socialmate.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PLATFORMS = new Set<Platform>(['WhatsApp', 'Instagram', 'Snapchat', 'LinkedIn']);
const CIRCLES = new Set<FriendCircle>([
  'Family',
  'Close Friend',
  'College Teammate',
  'Classmate',
  'Professional',
]);
const LANGUAGES = new Set<MessageLanguage>(['English', 'Tamil', 'Tanglish']);
const MEMORY_CATEGORIES = new Set<MemoryCategory>([
  'Promise',
  'Birthday',
  'Plan',
  'Important Date',
  'Friend Request',
  'Note',
]);
const LEARNING_PLATFORMS = new Set<LearningPlatform>([
  'LeetCode',
  'Duolingo',
  'GitHub',
  'LinkedIn',
  'College',
  'Personal',
]);
const MEDIA_TYPES = new Set(['Reel', 'Story', 'Post', 'Note'] as const);

function cleanString(value: unknown, maxLength = 1000): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function parsePositiveInt(value: unknown): number | null {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return 'An unexpected server error occurred.';
}

function getClientToday(req: express.Request): string {
  const headerVal = req.headers['x-client-today'];
  const fromHeader = Array.isArray(headerVal) ? headerVal[0] : headerVal;
  const fromBody = typeof req.body?.clientToday === 'string' ? req.body.clientToday : undefined;
  return normalizeTodayIso(fromBody ?? fromHeader);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Health & full snapshot
  app.get('/api/dashboard', (_req, res) => {
    try {
      res.json(getDashboardSnapshot());
    } catch (err) {
      res.status(500).json({ error: extractErrorMessage(err) });
    }
  });

  // Runtime AI status (AI online / Offline mode + model options)
  app.get('/api/ai/status', (_req, res) => {
    res.json({
      ...getAiRuntimeStatus(),
      availableModels: AVAILABLE_GEMINI_MODELS,
    });
  });

  // Friends CRUD
  app.get('/api/friends', (_req, res) => {
    res.json({ friends: getFriends() });
  });

  app.post('/api/friends', (req, res) => {
    const name = cleanString(req.body?.name, 80);
    const handle = cleanString(req.body?.handle, 100);
    const platform = req.body?.platform as Platform;
    const circle = req.body?.circle as FriendCircle;
    const priorityScore = Math.max(1, Math.min(5, Number(req.body?.priorityScore) || 3));
    const communicationStyle = cleanString(req.body?.communicationStyle, 240);
    const notes = cleanString(req.body?.notes, 500);
    const rawTopics = Array.isArray(req.body?.topics) ? req.body.topics : [];
    const topics = rawTopics
      .map((t: unknown) => cleanString(t, 40))
      .filter(Boolean)
      .slice(0, 10);

    if (!name) {
      return res.status(400).json({ error: 'Friend name is required.' });
    }
    if (!PLATFORMS.has(platform)) {
      return res.status(400).json({ error: 'Valid platform is required.' });
    }
    if (!CIRCLES.has(circle)) {
      return res.status(400).json({ error: 'Valid relationship circle is required.' });
    }

    const friend = createFriend({
      name,
      handle,
      platform,
      circle,
      priorityScore,
      communicationStyle,
      topics,
      notes,
    });
    return res.status(201).json({ friend });
  });

  app.patch('/api/friends/:id', (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid friend ID.' });

    const updates: Parameters<typeof updateFriend>[1] = {};
    if (req.body?.circle !== undefined) {
      if (!CIRCLES.has(req.body.circle)) {
        return res.status(400).json({ error: 'Invalid circle value.' });
      }
      updates.circle = req.body.circle;
    }
    if (req.body?.priorityScore !== undefined) {
      updates.priorityScore = Math.max(1, Math.min(5, Number(req.body.priorityScore) || 3));
    }
    if (req.body?.communicationStyle !== undefined) {
      updates.communicationStyle = cleanString(req.body.communicationStyle, 240);
    }
    if (req.body?.notes !== undefined) {
      updates.notes = cleanString(req.body.notes, 500);
    }
    if (Array.isArray(req.body?.topics)) {
      updates.topics = req.body.topics
        .map((t: unknown) => cleanString(t, 40))
        .filter(Boolean)
        .slice(0, 12);
    }

    const friend = updateFriend(id, updates);
    if (!friend) return res.status(404).json({ error: 'Friend not found.' });
    return res.json({ friend });
  });

  // Messages + Smart Message Intelligence
  app.post('/api/messages', async (req, res) => {
    const friendId = parsePositiveInt(req.body?.friendId);
    const platform = req.body?.platform as Platform;
    const content = cleanString(req.body?.content, 1500);
    const autoAnalyze = req.body?.autoAnalyze !== false;

    if (!friendId) return res.status(400).json({ error: 'Valid friendId is required.' });
    if (!PLATFORMS.has(platform)) return res.status(400).json({ error: 'Valid platform is required.' });
    if (!content) return res.status(400).json({ error: 'Message content cannot be empty.' });

    const friend = getFriendById(friendId);
    if (!friend) return res.status(404).json({ error: 'Friend not found.' });

    try {
      let analysis: {
        urgency: 'urgent' | 'important' | 'casual';
        needsReply: boolean;
        language: MessageLanguage;
        aiSummary: string;
        suggestedAction: string;
        detectedCommitment: string | null;
      } = {
        urgency: 'casual',
        needsReply: true,
        language: 'English',
        aiSummary: '',
        suggestedAction: '',
        detectedCommitment: null,
      };

      if (autoAnalyze) {
        analysis = await analyzeIncomingMessage({ content, platform, friend });
      }

      const message = createMessage({
        friendId,
        platform,
        direction: 'incoming',
        content,
        urgency: analysis.urgency,
        needsReply: analysis.needsReply,
        replied: false,
        language: analysis.language,
        aiSummary: analysis.aiSummary,
        suggestedAction: analysis.suggestedAction,
        detectedCommitment: analysis.detectedCommitment,
      });

      // Automatically record detected promise/request into Personal Memory & Tasks
      let createdMemory = null;
      let createdTask = null;
      if (analysis.detectedCommitment) {
        const clientToday = getClientToday(req);
        const { dueDate } = extractDueDateInfo(content, clientToday);
        createdMemory = createMemory({
          friendId,
          category: 'Friend Request',
          title: analysis.detectedCommitment,
          details: `Detected automatically from ${friend.name}'s ${platform} message: "${content.slice(0, 180)}"`,
          dueDate,
          source: `${platform} · Smart Analysis`,
        });
        createdTask = createTask({
          friendId,
          title: analysis.detectedCommitment,
          dueDate,
          priority: analysis.urgency === 'urgent' ? 'high' : 'medium',
          source: `${platform} from ${friend.name}`,
        });
      }

      return res.status(201).json({ message, createdMemory, createdTask });
    } catch (err) {
      return res.status(502).json({ error: extractErrorMessage(err) });
    }
  });

  app.post('/api/messages/:id/analyze', async (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid message ID.' });

    const msg = getMessageById(id);
    if (!msg) return res.status(404).json({ error: 'Message not found.' });
    const friend = getFriendById(msg.friendId);
    if (!friend) return res.status(404).json({ error: 'Friend not found.' });

    try {
      const analysis = await analyzeIncomingMessage({
        content: msg.content,
        platform: msg.platform,
        friend,
      });
      const updated = updateMessageAnalysis(id, analysis);
      return res.json({ message: updated });
    } catch (err) {
      return res.status(502).json({ error: extractErrorMessage(err) });
    }
  });

  // Approve & send reply (logs outgoing reply & marks original message replied)
  app.post('/api/messages/:id/reply', (req, res) => {
    const id = parsePositiveInt(req.params.id);
    const replyText = cleanString(req.body?.replyText, 1500);
    if (!id) return res.status(400).json({ error: 'Invalid message ID.' });
    if (!replyText) return res.status(400).json({ error: 'Reply text cannot be empty.' });

    const original = getMessageById(id);
    if (!original) return res.status(404).json({ error: 'Message not found.' });

    const updatedOriginal = markMessageReplied(id);
    const outgoing = createMessage({
      friendId: original.friendId,
      platform: original.platform,
      direction: 'outgoing',
      content: replyText,
      urgency: 'casual',
      needsReply: false,
      replied: true,
      language: original.language,
      aiSummary: 'Approved and logged reply.',
      suggestedAction: 'No further action needed.',
      detectedCommitment: null,
    });

    return res.status(201).json({ original: updatedOriginal, outgoing });
  });

  // AI Personalized Reply Suggestions
  app.post('/api/ai/replies', async (req, res) => {
    const messageId = parsePositiveInt(req.body?.messageId);
    const targetLanguage = req.body?.targetLanguage as MessageLanguage | undefined;

    if (!messageId) return res.status(400).json({ error: 'Valid messageId is required.' });
    if (targetLanguage && !LANGUAGES.has(targetLanguage)) {
      return res.status(400).json({ error: 'Unsupported language option.' });
    }

    const message = getMessageById(messageId);
    if (!message) return res.status(404).json({ error: 'Message not found.' });
    const friend = getFriendById(message.friendId);
    if (!friend) return res.status(404).json({ error: 'Friend not found.' });

    try {
      const recentHistory = getMessagesByFriendId(friend.id);
      const styleProfile = getStyleProfile();
      const result = await generatePersonalizedReplies({
        message,
        friend,
        recentHistory,
        styleProfile,
        targetLanguage,
      });
      return res.json(result);
    } catch (err) {
      return res.status(502).json({ error: extractErrorMessage(err) });
    }
  });

  // AI Friend Intelligence Q&A (Strictly Evidence-Backed)
  app.post('/api/ai/friend-qa', async (req, res) => {
    const friendId = parsePositiveInt(req.body?.friendId);
    const question = cleanString(req.body?.question, 400);

    if (!friendId) return res.status(400).json({ error: 'Valid friendId is required.' });
    if (!question) return res.status(400).json({ error: 'Please enter a question.' });

    const friend = getFriendById(friendId);
    if (!friend) return res.status(404).json({ error: 'Friend not found.' });

    try {
      const messages = getMessagesByFriendId(friendId);
      const memories = getMemories().filter((m) => m.friendId === friendId);
      const qa = await answerFriendQuestion({ question, friend, messages, memories });
      return res.json(qa);
    } catch (err) {
      return res.status(502).json({ error: extractErrorMessage(err) });
    }
  });

  // AI Reels / Stories / Posts Analyzer
  app.post('/api/media', async (req, res) => {
    const platform = req.body?.platform as Platform;
    const mediaType = req.body?.mediaType as 'Reel' | 'Story' | 'Post' | 'Note';
    const title = cleanString(req.body?.title, 160);
    const caption = cleanString(req.body?.caption, 1200);
    const friendId = req.body?.friendId ? parsePositiveInt(req.body.friendId) : null;

    if (!PLATFORMS.has(platform)) return res.status(400).json({ error: 'Valid platform is required.' });
    if (!MEDIA_TYPES.has(mediaType)) return res.status(400).json({ error: 'Valid media type is required.' });
    if (!title || !caption) {
      return res.status(400).json({ error: 'Title and description/caption are required.' });
    }

    const friend = friendId ? getFriendById(friendId) : null;

    try {
      const styleProfile = getStyleProfile();
      const analysis = await analyzeSharedMedia({
        platform,
        mediaType,
        title,
        caption,
        friendName: friend?.name ?? null,
        styleProfile,
      });

      const mediaItem = createMediaItem({
        friendId: friend?.id ?? null,
        platform,
        mediaType,
        title,
        caption,
        ...analysis,
      });

      return res.status(201).json({ mediaItem });
    } catch (err) {
      return res.status(502).json({ error: extractErrorMessage(err) });
    }
  });

  app.patch('/api/media/:id/toggle', (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid media ID.' });
    const mediaItem = markMediaReviewed(id);
    if (!mediaItem) return res.status(404).json({ error: 'Media item not found.' });
    return res.json({ mediaItem });
  });

  // AI Daily Social Report
  app.post('/api/ai/daily-report', async (req, res) => {
    try {
      const snapshot = getDashboardSnapshot();
      const report = await generateDailySocialReport(snapshot, getClientToday(req));
      return res.json({ report });
    } catch (err) {
      return res.status(502).json({ error: extractErrorMessage(err) });
    }
  });

  // Personal Memory CRUD
  app.post('/api/memories', (req, res) => {
    const category = req.body?.category as MemoryCategory;
    const title = cleanString(req.body?.title, 180);
    const details = cleanString(req.body?.details, 600);
    const dueDate = req.body?.dueDate ? cleanString(req.body.dueDate, 30) : null;
    const friendId = req.body?.friendId ? parsePositiveInt(req.body.friendId) : null;

    if (!MEMORY_CATEGORIES.has(category)) {
      return res.status(400).json({ error: 'Valid memory category is required.' });
    }
    if (!title) return res.status(400).json({ error: 'Title is required.' });

    const memory = createMemory({
      friendId,
      category,
      title,
      details,
      dueDate,
      source: 'Manual Entry',
    });
    return res.status(201).json({ memory });
  });

  app.patch('/api/memories/:id/toggle', (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid memory ID.' });
    const memory = toggleMemoryStatus(id);
    if (!memory) return res.status(404).json({ error: 'Memory item not found.' });
    return res.json({ memory });
  });

  app.delete('/api/memories/:id', (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid memory ID.' });
    const deleted = deleteMemory(id);
    if (!deleted) return res.status(404).json({ error: 'Memory item not found.' });
    return res.json({ ok: true });
  });

  // Tasks & Reminders CRUD
  app.post('/api/tasks', (req, res) => {
    const title = cleanString(req.body?.title, 200);
    const dueDate = cleanString(req.body?.dueDate, 30) || getClientToday(req);
    const dueTime = cleanString(req.body?.dueTime, 40);
    const isReminder = Boolean(req.body?.isReminder);
    const priority =
      req.body?.priority === 'high' || req.body?.priority === 'low' ? req.body.priority : 'medium';
    const friendId = req.body?.friendId ? parsePositiveInt(req.body.friendId) : null;

    if (!title) return res.status(400).json({ error: 'Task title is required.' });

    const task = createTask({
      friendId,
      title,
      dueDate,
      dueTime,
      isReminder,
      priority,
      source: isReminder ? 'Manual Reminder' : 'Manual Task',
    });
    return res.status(201).json({ task });
  });

  app.patch('/api/tasks/:id/toggle', (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid task ID.' });
    const task = toggleTaskCompleted(id);
    if (!task) return res.status(404).json({ error: 'Task not found.' });
    return res.json({ task });
  });

  app.delete('/api/tasks/:id', (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid task ID.' });
    const deleted = deleteTask(id);
    if (!deleted) return res.status(404).json({ error: 'Task not found.' });
    return res.json({ ok: true });
  });

  // Learning Guardian CRUD
  app.post('/api/learning', (req, res) => {
    const platform = req.body?.platform as LearningPlatform;
    const title = cleanString(req.body?.title, 120);
    const dailyGoal = cleanString(req.body?.dailyGoal, 200);
    const deadline = req.body?.deadline ? cleanString(req.body.deadline, 30) : null;
    const notes = cleanString(req.body?.notes, 400);

    if (!LEARNING_PLATFORMS.has(platform)) {
      return res.status(400).json({ error: 'Valid learning platform is required.' });
    }
    if (!title || !dailyGoal) {
      return res.status(400).json({ error: 'Title and daily goal are required.' });
    }

    const habit = createLearningHabit({ platform, title, dailyGoal, deadline, notes });
    return res.status(201).json({ habit });
  });

  app.patch('/api/learning/:id/toggle', (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid habit ID.' });
    const habit = toggleLearningHabit(id);
    if (!habit) return res.status(404).json({ error: 'Learning goal not found.' });
    return res.json({ habit });
  });

  // Style & Settings
  app.put('/api/settings/style', (req, res) => {
    const current = getStyleProfile();
    const displayName = cleanString(req.body?.displayName, 60) || current.displayName;
    const preferredLanguage = LANGUAGES.has(req.body?.preferredLanguage)
      ? (req.body.preferredLanguage as MessageLanguage)
      : current.preferredLanguage;
    const usualSlang = cleanString(req.body?.usualSlang, 240);
    const defaultTone = cleanString(req.body?.defaultTone, 240);
    const approvalRequiredBeforeSend =
      typeof req.body?.approvalRequiredBeforeSend === 'boolean'
        ? req.body.approvalRequiredBeforeSend
        : current.approvalRequiredBeforeSend;
    const allowedModels = new Set<string>(AVAILABLE_GEMINI_MODELS.map((m) => m.id));
    const requestedModel = cleanString(req.body?.activeAiModel, 80);
    const activeAiModel = allowedModels.has(requestedModel)
      ? requestedModel
      : current.activeAiModel;
    const offlineMode =
      typeof req.body?.offlineMode === 'boolean'
        ? req.body.offlineMode
        : Boolean(current.offlineMode);
    const dailyFocusGoalMinutes = Math.max(
      10,
      Math.min(180, Number(req.body?.dailyFocusGoalMinutes) || current.dailyFocusGoalMinutes)
    );

    const updated = saveStyleProfile({
      displayName,
      preferredLanguage,
      usualSlang,
      defaultTone,
      approvalRequiredBeforeSend,
      activeAiModel,
      offlineMode,
      dailyFocusGoalMinutes,
    });

    if (!offlineMode || activeAiModel !== current.activeAiModel) {
      clearRuntimeQuotaFallback();
    }

    return res.json({
      styleProfile: updated,
      aiStatus: {
        ...getAiRuntimeStatus(),
        availableModels: AVAILABLE_GEMINI_MODELS,
      },
    });
  });

  // Unified "Handle it" Agent endpoint (max 2 Gemini calls + automatic 429 offline fallback)
  app.post('/api/agent/handle', async (req, res) => {
    const text = cleanString(req.body?.text, 3000);
    const friendName = cleanString(req.body?.friendName, 80);
    const platformRaw = req.body?.platform as Platform;
    const platform: Platform = PLATFORMS.has(platformRaw) ? platformRaw : 'WhatsApp';
    const forceOffline = Boolean(req.body?.forceOffline);

    if (!text) {
      return res.status(400).json({ error: 'Please paste a message or enter a goal first.' });
    }

    try {
      const result = await handleWithAgent({
        text,
        friendName,
        platform,
        forceOffline,
        clientToday: getClientToday(req),
      });
      return res.json({
        result,
        aiStatus: {
          ...getAiRuntimeStatus(),
          availableModels: AVAILABLE_GEMINI_MODELS,
        },
      });
    } catch (err) {
      return res.status(500).json({ error: extractErrorMessage(err) });
    }
  });

  // =========================================================================
  // SOCIALMATE TRUE AI AGENT ROUTES (Function Calling Loop + Proactive Mode)
  // =========================================================================

  // Streaming SSE endpoint for the autonomous multi-step agent loop
  app.post('/api/agent/run', async (req, res) => {
    const goal = cleanString(req.body?.goal, 2500);
    if (!goal) {
      return res.status(400).json({ error: 'Please enter a goal for SOCIALMATE.' });
    }

    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
    const history: { role: 'user' | 'assistant'; text: string }[] = rawHistory
      .filter(
        (item: unknown): item is { role: 'user' | 'assistant'; text: string } =>
          typeof item === 'object' &&
          item !== null &&
          ((item as { role?: string }).role === 'user' ||
            (item as { role?: string }).role === 'assistant') &&
          typeof (item as { text?: unknown }).text === 'string'
      )
      .slice(-6)
      .map((item: { role: 'user' | 'assistant'; text: string }) => ({
        role: item.role,
        text: cleanString(item.text, 1200),
      }));

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (eventName: string, payload: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const result = await runSocialMateAgent(
        goal,
        history,
        {
          onStep: (step) => sendEvent('step', step),
          onPendingAction: (action) => sendEvent('pending_action', action),
        },
        getClientToday(req)
      );

      sendEvent('final', {
        finalAnswer: result.finalAnswer,
        toolsUsedCount: result.toolsUsedCount,
        snapshot: getDashboardSnapshot(),
      });
      sendEvent('done', { ok: true });
      res.end();
    } catch (err) {
      sendEvent('error', { error: extractErrorMessage(err) });
      res.end();
    }
  });

  // Proactive Mode briefing endpoint
  app.post('/api/agent/proactive', async (req, res) => {
    try {
      const briefing = await runProactiveAgentCheck(getClientToday(req));
      return res.json({ briefing });
    } catch (err) {
      return res.status(502).json({ error: extractErrorMessage(err) });
    }
  });

  // Human-in-the-loop approval endpoint for drafted agent replies or reminders
  app.post('/api/agent/approve-reply', (req, res) => {
    const replyText = cleanString(req.body?.replyText, 1500);
    const messageId = req.body?.messageId ? parsePositiveInt(req.body.messageId) : null;
    const friendIdRaw = req.body?.friendId ? parsePositiveInt(req.body.friendId) : null;
    const friendName = cleanString(req.body?.friendName, 80);
    const platformRaw = req.body?.platform as Platform;
    const platform: Platform = PLATFORMS.has(platformRaw) ? platformRaw : 'WhatsApp';

    if (!replyText) {
      return res.status(400).json({ error: 'Approved reply text cannot be empty.' });
    }

    if (messageId) {
      const original = getMessageById(messageId);
      if (original) {
        const updatedOriginal = markMessageReplied(messageId);
        const outgoing = createMessage({
          friendId: original.friendId,
          platform: original.platform,
          direction: 'outgoing',
          content: replyText,
          urgency: 'casual',
          needsReply: false,
          replied: true,
          language: original.language,
          aiSummary: 'Approved by user in SOCIALMATE Agent.',
          suggestedAction: 'No further action needed.',
          detectedCommitment: null,
        });
        return res.status(201).json({ original: updatedOriginal, outgoing });
      }
    }

    const friend =
      (friendIdRaw ? getFriendById(friendIdRaw) : null) ??
      (friendName ? findFriendByName(friendName) : null);

    if (!friend) {
      return res.status(404).json({ error: 'Could not find contact to log this approved reply.' });
    }

    const outgoing = createMessage({
      friendId: friend.id,
      platform,
      direction: 'outgoing',
      content: replyText,
      urgency: 'casual',
      needsReply: false,
      replied: true,
      language: 'English',
      aiSummary: 'Approved by user in SOCIALMATE Agent.',
      suggestedAction: 'No further action needed.',
      detectedCommitment: null,
    });
    return res.status(201).json({ outgoing });
  });

  // Load rich judge-ready Demo Data
  app.post('/api/demo/load', (req, res) => {
    try {
      const snapshot = resetAndLoadDemoData(getClientToday(req));
      return res.json({ snapshot });
    } catch (err) {
      return res.status(500).json({ error: extractErrorMessage(err) });
    }
  });

  // Vite dev middleware or static production serving
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SOCIALMATE server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SOCIALMATE server:', err);
  process.exit(1);
});

import Database from 'better-sqlite3';
import path from 'path';
import {
  addDaysToIso,
  getLocalDateIso,
  isOverdueDate,
  normalizeTodayIso,
} from '../lib/dateUtils.ts';
import type {
  DashboardSnapshot,
  Friend,
  FriendCircle,
  LearningHabit,
  LearningPlatform,
  MediaCategory,
  MediaItem,
  MemoryCategory,
  MemoryItem,
  Message,
  MessageLanguage,
  MessageUrgency,
  Platform,
  TaskItem,
  UserStyleProfile,
} from '../types/socialmate.ts';

const DB_PATH = path.resolve(process.cwd(), 'socialmate.db');
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function initializeSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS friends (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      handle TEXT NOT NULL DEFAULT '',
      platform TEXT NOT NULL,
      circle TEXT NOT NULL,
      priority_score INTEGER NOT NULL DEFAULT 3,
      avatar_url TEXT NOT NULL DEFAULT '',
      communication_style TEXT NOT NULL DEFAULT '',
      topics_json TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      friend_id INTEGER NOT NULL,
      platform TEXT NOT NULL,
      direction TEXT NOT NULL DEFAULT 'incoming',
      content TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      urgency TEXT NOT NULL DEFAULT 'casual',
      needs_reply INTEGER NOT NULL DEFAULT 1,
      replied INTEGER NOT NULL DEFAULT 0,
      language TEXT NOT NULL DEFAULT 'English',
      ai_summary TEXT NOT NULL DEFAULT '',
      suggested_action TEXT NOT NULL DEFAULT '',
      detected_commitment TEXT,
      FOREIGN KEY (friend_id) REFERENCES friends(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS memories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      friend_id INTEGER,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      due_date TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      source TEXT NOT NULL DEFAULT 'Manual',
      created_at TEXT NOT NULL,
      FOREIGN KEY (friend_id) REFERENCES friends(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      friend_id INTEGER,
      title TEXT NOT NULL,
      due_date TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'medium',
      completed INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'Manual',
      created_at TEXT NOT NULL,
      FOREIGN KEY (friend_id) REFERENCES friends(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS media_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      friend_id INTEGER,
      platform TEXT NOT NULL,
      media_type TEXT NOT NULL,
      title TEXT NOT NULL,
      caption TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'casual',
      worth_watching INTEGER NOT NULL DEFAULT 0,
      time_saved_minutes INTEGER NOT NULL DEFAULT 5,
      suggested_emojis_json TEXT NOT NULL DEFAULT '[]',
      suggested_comment TEXT NOT NULL DEFAULT '',
      suggested_story_reply TEXT NOT NULL DEFAULT '',
      ai_note TEXT NOT NULL DEFAULT '',
      reviewed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (friend_id) REFERENCES friends(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS learning_habits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      platform TEXT NOT NULL,
      title TEXT NOT NULL,
      daily_goal TEXT NOT NULL,
      streak_days INTEGER NOT NULL DEFAULT 0,
      completed_today INTEGER NOT NULL DEFAULT 0,
      deadline TEXT,
      notes TEXT NOT NULL DEFAULT '',
      last_checked_at TEXT
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  // Non-destructive column migrations for existing databases
  const taskCols = db.prepare('PRAGMA table_info(tasks)').all() as { name: string }[];
  const colNames = new Set(taskCols.map((c) => c.name));
  if (!colNames.has('due_time')) {
    db.exec("ALTER TABLE tasks ADD COLUMN due_time TEXT NOT NULL DEFAULT ''");
  }
  if (!colNames.has('is_reminder')) {
    db.exec('ALTER TABLE tasks ADD COLUMN is_reminder INTEGER NOT NULL DEFAULT 0');
  }
}

function seedInitialData(): void {
  const friendCount = (db.prepare('SELECT COUNT(*) as count FROM friends').get() as { count: number }).count;
  if (friendCount > 0) return;

  const now = new Date();
  const isoOffset = (minutesAgo: number) =>
    new Date(now.getTime() - minutesAgo * 60_000).toISOString();

  const todayDate = getLocalDateIso(now);
  const tomorrowDate = addDaysToIso(todayDate, 1);
  const nextWeekDate = addDaysToIso(todayDate, 5);

  const insertFriend = db.prepare(`
    INSERT INTO friends (name, handle, platform, circle, priority_score, avatar_url, communication_style, topics_json, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const ammaId = Number(
    insertFriend.run(
      'Amma',
      '+91 98401 ••••',
      'WhatsApp',
      'Family',
      5,
      '/src/assets/images/avatar_amma_1795712158387.jpg',
      'Warm Tamil & Tanglish, short check-ins and family errands',
      JSON.stringify(['Home groceries', 'Health', 'Weekend dinner']),
      'Always reply promptly to family messages.',
      isoOffset(10000)
    ).lastInsertRowid
  );

  const karthikId = Number(
    insertFriend.run(
      'Karthik',
      '@karthik.dev',
      'WhatsApp',
      'Close Friend',
      4,
      '/src/assets/images/avatar_karthik_1795712156515.jpg',
      'Casual Tanglish with words like macha, da, bro; sends lab updates and tech reels',
      JSON.stringify(['DBMS Lab', 'Cricket', 'Placement prep', 'SQL reels']),
      'College lab partner and close friend from CSE B section.',
      isoOffset(9000)
    ).lastInsertRowid
  );

  const priyaId = Number(
    insertFriend.run(
      'Priya',
      '@priya.codes',
      'Instagram',
      'College Teammate',
      4,
      '/src/assets/images/avatar_priya_1795712158128.jpg',
      'Friendly concise English; coordinates mini-project sprints and study sessions',
      JSON.stringify(['Mini-project backend', 'FastAPI & Git', 'Semester review']),
      'Team lead for the final-year software engineering project.',
      isoOffset(8500)
    ).lastInsertRowid
  );

  const ananyaId = Number(
    insertFriend.run(
      'Ananya Krishnan',
      'linkedin.com/in/ananya-k',
      'LinkedIn',
      'Professional',
      5,
      '/src/assets/images/avatar_arjun_1795712159612.jpg',
      'Polite, encouraging professional English',
      JSON.stringify(['Portfolio review', 'AI Engineering', 'Internship advice']),
      'Senior Software Engineer & alumni mentor met at campus tech talk.',
      isoOffset(7200)
    ).lastInsertRowid
  );

  const insertMessage = db.prepare(`
    INSERT INTO messages (friend_id, platform, direction, content, timestamp, urgency, needs_reply, replied, language, ai_summary, suggested_action, detected_commitment)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertMessage.run(
    ammaId,
    'WhatsApp',
    'incoming',
    'Thambi evening college mudinjitu varumbothu 1L milk and apples vaangitu vaa, marakkatha.',
    isoOffset(28),
    'urgent',
    1,
    0,
    'Tanglish',
    'Amma asked you to pick up 1L milk and apples on your way home this evening.',
    'Confirm right away and add grocery stop to evening reminder.',
    'Buy 1L milk and apples on the way home this evening'
  );

  insertMessage.run(
    karthikId,
    'WhatsApp',
    'incoming',
    'Macha naalaiku morning 9 AM DBMS lab record submit pannanum. Nee print edutha extra sheet kondu varriya please?',
    isoOffset(52),
    'urgent',
    1,
    0,
    'Tanglish',
    'Karthik needs the extra printed DBMS lab record sheet tomorrow before 9 AM.',
    'Reply to confirm and pack the printed lab sheets tonight.',
    'Bring extra printed DBMS lab record sheet for Karthik tomorrow at 9 AM'
  );

  insertMessage.run(
    priyaId,
    'Instagram',
    'incoming',
    'Hey! Did you push the updated auth endpoints to GitHub? Our mentor review is at 4 PM today.',
    isoOffset(95),
    'important',
    1,
    0,
    'English',
    'Priya is checking if the auth endpoints are pushed before the 4 PM project review.',
    'Share Git push status and ETA before 3:30 PM.',
    'Push auth endpoints to GitHub before 4 PM review'
  );

  insertMessage.run(
    ananyaId,
    'LinkedIn',
    'incoming',
    'Hi! I checked out your SOCIALMATE repository progress. Would you like to hop on a quick 15-minute portfolio feedback call this Friday evening?',
    isoOffset(180),
    'important',
    1,
    0,
    'English',
    'Ananya offered a 15-minute portfolio review call this Friday evening.',
    'Send a polite professional reply confirming your Friday availability.',
    'Confirm 15-minute Friday portfolio feedback call with Ananya'
  );

  insertMessage.run(
    priyaId,
    'Snapchat',
    'incoming',
    'Canteen cold coffee after lab today?',
    isoOffset(240),
    'casual',
    1,
    0,
    'English',
    'Casual invite from Priya for coffee after lab.',
    'Quick short reply when free.',
    null
  );

  insertMessage.run(
    karthikId,
    'WhatsApp',
    'outgoing',
    'Done macha, naan evening notes share panren.',
    isoOffset(1440),
    'casual',
    0,
    1,
    'Tanglish',
    'You promised Karthik to share study notes.',
    'No reply needed.',
    null
  );

  const insertMemory = db.prepare(`
    INSERT INTO memories (friend_id, category, title, details, due_date, status, source, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertMemory.run(
    karthikId,
    'Friend Request',
    'Bring extra printed DBMS lab sheet',
    'Karthik asked on WhatsApp to bring the spare printed sheet before 9:00 AM submission.',
    tomorrowDate,
    'pending',
    'WhatsApp · Smart Analysis',
    isoOffset(50)
  );

  insertMemory.run(
    ammaId,
    'Promise',
    'Pick up 1L milk and apples on the way home',
    'Requested by Amma for evening groceries after college.',
    todayDate,
    'pending',
    'WhatsApp · Smart Analysis',
    isoOffset(25)
  );

  insertMemory.run(
    ananyaId,
    'Plan',
    '15-min portfolio feedback call',
    'Ananya offered feedback on GitHub repos and resume this Friday evening.',
    nextWeekDate,
    'pending',
    'LinkedIn · Smart Analysis',
    isoOffset(175)
  );

  insertMemory.run(
    priyaId,
    'Birthday',
    'Priya birthday coming up',
    'Mentioned last month during team lunch — remember to send an early wish.',
    nextWeekDate,
    'pending',
    'Personal Note',
    isoOffset(4000)
  );

  const insertTask = db.prepare(`
    INSERT INTO tasks (friend_id, title, due_date, priority, completed, source, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  insertTask.run(
    ammaId,
    'Buy 1L milk and apples before heading home',
    todayDate,
    'high',
    0,
    'WhatsApp from Amma',
    isoOffset(25)
  );

  insertTask.run(
    priyaId,
    'Push auth branch to GitHub before 4 PM review',
    todayDate,
    'high',
    0,
    'Instagram from Priya',
    isoOffset(90)
  );

  insertTask.run(
    karthikId,
    'Pack printed DBMS lab record sheet for Karthik',
    tomorrowDate,
    'high',
    0,
    'WhatsApp from Karthik',
    isoOffset(48)
  );

  insertTask.run(
    ananyaId,
    'Reply to Ananya on LinkedIn with Friday call slots',
    tomorrowDate,
    'medium',
    0,
    'LinkedIn from Ananya',
    isoOffset(170)
  );

  const insertMedia = db.prepare(`
    INSERT INTO media_items (friend_id, platform, media_type, title, caption, category, worth_watching, time_saved_minutes, suggested_emojis_json, suggested_comment, suggested_story_reply, ai_note, reviewed, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertMedia.run(
    karthikId,
    'Instagram',
    'Reel',
    'SQL Indexing Explained in 45 Seconds',
    'Visual comparison of full table scan vs B-Tree index lookup with real query timings.',
    'educational',
    1,
    12,
    JSON.stringify(['🔥', '💡', '🙌']),
    'Super clear breakdown — actually helpful right before our DBMS lab!',
    'Semma reel macha, saving this for viva prep!',
    'High educational value aligned with tomorrow’s DBMS lab; worth a quick watch without opening the explore feed.',
    0,
    isoOffset(120)
  );

  insertMedia.run(
    priyaId,
    'Instagram',
    'Story',
    'Late-night Hackathon Prototype Demo',
    'Quick clip of our team testing the dashboard layout on a projector.',
    'important',
    1,
    8,
    JSON.stringify(['🚀', '👏', '🔥']),
    'Looking super clean on the big screen!',
    'Layout looks sharp! Pushing the API update shortly.',
    'Teammate milestone story; a quick encouraging reply strengthens team momentum.',
    0,
    isoOffset(200)
  );

  insertMedia.run(
    karthikId,
    'Snapchat',
    'Post',
    'Random 3-minute comedy skit compilation',
    'Trending meme clips from hostel life.',
    'funny',
    0,
    15,
    JSON.stringify(['😂', '💀', '🤣']),
    'Hostel accuracy is 100% 😂',
    'Haha accurate da, will watch properly after lab submission!',
    'Light entertainment — safe to react with a laugh without getting pulled into a scrolling rabbit hole.',
    0,
    isoOffset(300)
  );

  const insertHabit = db.prepare(`
    INSERT INTO learning_habits (platform, title, daily_goal, streak_days, completed_today, deadline, notes, last_checked_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertHabit.run('LeetCode', 'Daily DSA Problem', 'Solve 1 Medium or 2 Easy problems', 9, 0, todayDate, 'Focus on Arrays & HashMaps this week.', isoOffset(1400));
  insertHabit.run('Duolingo', 'Daily Language Lesson', 'Complete 1 focused 5-minute lesson', 18, 1, todayDate, 'Streak protected for today.', isoOffset(180));
  insertHabit.run('GitHub', 'SOCIALMATE Commit Streak', 'Push at least 1 clean feature commit', 6, 0, todayDate, 'Build Phase 1 & 2 MVP endpoints.', isoOffset(1500));
  insertHabit.run('LinkedIn', 'Career & Network Check-in', 'Reply to mentor messages & share 1 learning note', 4, 0, tomorrowDate, 'Respond to Ananya’s portfolio review invite.', isoOffset(2000));
  insertHabit.run('College', 'DBMS Lab Record & Viva Prep', 'Finalize normalization queries & print sheets', 3, 0, tomorrowDate, 'Submission at 9:00 AM sharp.', isoOffset(1600));

  const defaultStyle: UserStyleProfile = {
    displayName: 'Alex',
    preferredLanguage: 'Tanglish',
    usualSlang: 'macha, da, bro, sure pa, done!',
    defaultTone: 'Warm, concise, respectful with family/mentors and playful Tanglish with close friends',
    approvalRequiredBeforeSend: true,
    activeAiModel: 'gemini-3.1-flash-lite',
    offlineMode: false,
    dailyFocusGoalMinutes: 30,
  };

  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(
    'style_profile',
    JSON.stringify(defaultStyle)
  );
}

initializeSchema();
seedInitialData();

function mapFriend(row: Record<string, unknown>): Friend {
  let topics: string[] = [];
  try {
    topics = JSON.parse(String(row.topics_json || '[]'));
  } catch {
    topics = [];
  }
  return {
    id: Number(row.id),
    name: String(row.name),
    handle: String(row.handle || ''),
    platform: row.platform as Platform,
    circle: row.circle as FriendCircle,
    priorityScore: Number(row.priority_score),
    avatarUrl: String(row.avatar_url || ''),
    communicationStyle: String(row.communication_style || ''),
    topics,
    notes: String(row.notes || ''),
    createdAt: String(row.created_at),
  };
}

function mapMessage(row: Record<string, unknown>): Message {
  return {
    id: Number(row.id),
    friendId: Number(row.friend_id),
    friendName: row.friend_name ? String(row.friend_name) : undefined,
    friendCircle: row.friend_circle ? (row.friend_circle as FriendCircle) : undefined,
    friendAvatarUrl: row.friend_avatar_url ? String(row.friend_avatar_url) : undefined,
    platform: row.platform as Platform,
    direction: (row.direction === 'outgoing' ? 'outgoing' : 'incoming'),
    content: String(row.content),
    timestamp: String(row.timestamp),
    urgency: row.urgency as MessageUrgency,
    needsReply: Boolean(row.needs_reply),
    replied: Boolean(row.replied),
    language: row.language as MessageLanguage,
    aiSummary: String(row.ai_summary || ''),
    suggestedAction: String(row.suggested_action || ''),
    detectedCommitment: row.detected_commitment ? String(row.detected_commitment) : null,
  };
}

function mapMemory(row: Record<string, unknown>): MemoryItem {
  return {
    id: Number(row.id),
    friendId: row.friend_id !== null && row.friend_id !== undefined ? Number(row.friend_id) : null,
    friendName: row.friend_name ? String(row.friend_name) : null,
    category: row.category as MemoryCategory,
    title: String(row.title),
    details: String(row.details || ''),
    dueDate: row.due_date ? String(row.due_date) : null,
    status: row.status === 'completed' ? 'completed' : 'pending',
    source: String(row.source || 'Manual'),
    createdAt: String(row.created_at),
  };
}

function mapTask(row: Record<string, unknown>): TaskItem {
  return {
    id: Number(row.id),
    friendId: row.friend_id !== null && row.friend_id !== undefined ? Number(row.friend_id) : null,
    friendName: row.friend_name ? String(row.friend_name) : null,
    title: String(row.title),
    dueDate: String(row.due_date),
    dueTime: row.due_time ? String(row.due_time) : '',
    isReminder: Boolean(row.is_reminder),
    priority: (row.priority === 'high' || row.priority === 'low' ? row.priority : 'medium'),
    completed: Boolean(row.completed),
    source: String(row.source || 'Manual'),
    createdAt: String(row.created_at),
  };
}

function mapMedia(row: Record<string, unknown>): MediaItem {
  let suggestedEmojis: string[] = [];
  try {
    suggestedEmojis = JSON.parse(String(row.suggested_emojis_json || '[]'));
  } catch {
    suggestedEmojis = [];
  }
  return {
    id: Number(row.id),
    friendId: row.friend_id !== null && row.friend_id !== undefined ? Number(row.friend_id) : null,
    friendName: row.friend_name ? String(row.friend_name) : null,
    platform: row.platform as Platform,
    mediaType: row.media_type as MediaItem['mediaType'],
    title: String(row.title),
    caption: String(row.caption),
    category: row.category as MediaCategory,
    worthWatching: Boolean(row.worth_watching),
    timeSavedMinutes: Number(row.time_saved_minutes || 0),
    suggestedEmojis,
    suggestedComment: String(row.suggested_comment || ''),
    suggestedStoryReply: String(row.suggested_story_reply || ''),
    aiNote: String(row.ai_note || ''),
    reviewed: Boolean(row.reviewed),
    createdAt: String(row.created_at),
  };
}

function mapHabit(row: Record<string, unknown>): LearningHabit {
  return {
    id: Number(row.id),
    platform: row.platform as LearningPlatform,
    title: String(row.title),
    dailyGoal: String(row.daily_goal),
    streakDays: Number(row.streak_days || 0),
    completedToday: Boolean(row.completed_today),
    deadline: row.deadline ? String(row.deadline) : null,
    notes: String(row.notes || ''),
    lastCheckedAt: row.last_checked_at ? String(row.last_checked_at) : null,
  };
}

export function getFriends(): Friend[] {
  const rows = db
    .prepare('SELECT * FROM friends ORDER BY priority_score DESC, name ASC')
    .all() as Record<string, unknown>[];
  return rows.map(mapFriend);
}

export function getFriendById(id: number): Friend | null {
  const row = db.prepare('SELECT * FROM friends WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? mapFriend(row) : null;
}

export function createFriend(input: {
  name: string;
  handle: string;
  platform: Platform;
  circle: FriendCircle;
  priorityScore: number;
  communicationStyle: string;
  topics: string[];
  notes: string;
}): Friend {
  const now = new Date().toISOString();
  const result = db
    .prepare(`
      INSERT INTO friends (name, handle, platform, circle, priority_score, avatar_url, communication_style, topics_json, notes, created_at)
      VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, ?)
    `)
    .run(
      input.name,
      input.handle,
      input.platform,
      input.circle,
      input.priorityScore,
      input.communicationStyle,
      JSON.stringify(input.topics),
      input.notes,
      now
    );
  return getFriendById(Number(result.lastInsertRowid))!;
}

export function updateFriend(
  id: number,
  updates: Partial<{
    circle: FriendCircle;
    priorityScore: number;
    communicationStyle: string;
    topics: string[];
    notes: string;
  }>
): Friend | null {
  const existing = getFriendById(id);
  if (!existing) return null;

  db.prepare(`
    UPDATE friends
    SET circle = ?, priority_score = ?, communication_style = ?, topics_json = ?, notes = ?
    WHERE id = ?
  `).run(
    updates.circle ?? existing.circle,
    updates.priorityScore ?? existing.priorityScore,
    updates.communicationStyle ?? existing.communicationStyle,
    JSON.stringify(updates.topics ?? existing.topics),
    updates.notes ?? existing.notes,
    id
  );
  return getFriendById(id);
}

export function getMessages(): Message[] {
  const rows = db
    .prepare(`
      SELECT m.*, f.name AS friend_name, f.circle AS friend_circle, f.avatar_url AS friend_avatar_url
      FROM messages m
      JOIN friends f ON f.id = m.friend_id
      ORDER BY m.timestamp DESC, m.id DESC
    `)
    .all() as Record<string, unknown>[];
  return rows.map(mapMessage);
}

export function getMessageById(id: number): Message | null {
  const row = db
    .prepare(`
      SELECT m.*, f.name AS friend_name, f.circle AS friend_circle, f.avatar_url AS friend_avatar_url
      FROM messages m
      JOIN friends f ON f.id = m.friend_id
      WHERE m.id = ?
    `)
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapMessage(row) : null;
}

export function getMessagesByFriendId(friendId: number): Message[] {
  const rows = db
    .prepare(`
      SELECT m.*, f.name AS friend_name, f.circle AS friend_circle, f.avatar_url AS friend_avatar_url
      FROM messages m
      JOIN friends f ON f.id = m.friend_id
      WHERE m.friend_id = ?
      ORDER BY m.timestamp DESC, m.id DESC
    `)
    .all(friendId) as Record<string, unknown>[];
  return rows.map(mapMessage);
}

export function createMessage(input: {
  friendId: number;
  platform: Platform;
  direction: 'incoming' | 'outgoing';
  content: string;
  urgency: MessageUrgency;
  needsReply: boolean;
  replied: boolean;
  language: MessageLanguage;
  aiSummary: string;
  suggestedAction: string;
  detectedCommitment: string | null;
}): Message {
  const now = new Date().toISOString();
  const result = db
    .prepare(`
      INSERT INTO messages (friend_id, platform, direction, content, timestamp, urgency, needs_reply, replied, language, ai_summary, suggested_action, detected_commitment)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      input.friendId,
      input.platform,
      input.direction,
      input.content,
      now,
      input.urgency,
      input.needsReply ? 1 : 0,
      input.replied ? 1 : 0,
      input.language,
      input.aiSummary,
      input.suggestedAction,
      input.detectedCommitment
    );
  return getMessageById(Number(result.lastInsertRowid))!;
}

export function updateMessageAnalysis(
  id: number,
  analysis: {
    urgency: MessageUrgency;
    needsReply: boolean;
    language: MessageLanguage;
    aiSummary: string;
    suggestedAction: string;
    detectedCommitment: string | null;
  }
): Message | null {
  const existing = getMessageById(id);
  if (!existing) return null;
  db.prepare(`
    UPDATE messages
    SET urgency = ?, needs_reply = ?, language = ?, ai_summary = ?, suggested_action = ?, detected_commitment = ?
    WHERE id = ?
  `).run(
    analysis.urgency,
    analysis.needsReply ? 1 : 0,
    analysis.language,
    analysis.aiSummary,
    analysis.suggestedAction,
    analysis.detectedCommitment,
    id
  );
  return getMessageById(id);
}

export function markMessageReplied(id: number): Message | null {
  const existing = getMessageById(id);
  if (!existing) return null;
  db.prepare('UPDATE messages SET replied = 1, needs_reply = 0 WHERE id = ?').run(id);
  return getMessageById(id);
}

export function getMemories(): MemoryItem[] {
  const rows = db
    .prepare(`
      SELECT mem.*, f.name AS friend_name
      FROM memories mem
      LEFT JOIN friends f ON f.id = mem.friend_id
      ORDER BY CASE WHEN mem.status = 'pending' THEN 0 ELSE 1 END, mem.due_date ASC, mem.id DESC
    `)
    .all() as Record<string, unknown>[];
  return rows.map(mapMemory);
}

export function createMemory(input: {
  friendId: number | null;
  category: MemoryCategory;
  title: string;
  details: string;
  dueDate: string | null;
  source: string;
}): MemoryItem {
  const now = new Date().toISOString();
  const result = db
    .prepare(`
      INSERT INTO memories (friend_id, category, title, details, due_date, status, source, created_at)
      VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
    `)
    .run(input.friendId, input.category, input.title, input.details, input.dueDate, input.source, now);
  const row = db
    .prepare(`
      SELECT mem.*, f.name AS friend_name
      FROM memories mem
      LEFT JOIN friends f ON f.id = mem.friend_id
      WHERE mem.id = ?
    `)
    .get(Number(result.lastInsertRowid)) as Record<string, unknown>;
  return mapMemory(row);
}

export function toggleMemoryStatus(id: number): MemoryItem | null {
  const existing = db.prepare('SELECT * FROM memories WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) return null;
  const nextStatus = existing.status === 'completed' ? 'pending' : 'completed';
  db.prepare('UPDATE memories SET status = ? WHERE id = ?').run(nextStatus, id);
  const row = db
    .prepare(`
      SELECT mem.*, f.name AS friend_name
      FROM memories mem
      LEFT JOIN friends f ON f.id = mem.friend_id
      WHERE mem.id = ?
    `)
    .get(id) as Record<string, unknown>;
  return mapMemory(row);
}

export function deleteMemory(id: number): boolean {
  const res = db.prepare('DELETE FROM memories WHERE id = ?').run(id);
  return res.changes > 0;
}

export function getTasks(): TaskItem[] {
  const rows = db
    .prepare(`
      SELECT t.*, f.name AS friend_name
      FROM tasks t
      LEFT JOIN friends f ON f.id = t.friend_id
      ORDER BY t.completed ASC, CASE t.priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, t.due_date ASC
    `)
    .all() as Record<string, unknown>[];
  return rows.map(mapTask);
}

export function createTask(input: {
  friendId: number | null;
  title: string;
  dueDate: string;
  dueTime?: string;
  isReminder?: boolean;
  priority: 'high' | 'medium' | 'low';
  source: string;
}): TaskItem {
  const now = new Date().toISOString();
  const result = db
    .prepare(`
      INSERT INTO tasks (friend_id, title, due_date, due_time, is_reminder, priority, completed, source, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
    `)
    .run(
      input.friendId,
      input.title,
      input.dueDate,
      input.dueTime ?? '',
      input.isReminder ? 1 : 0,
      input.priority,
      input.source,
      now
    );
  const row = db
    .prepare(`
      SELECT t.*, f.name AS friend_name
      FROM tasks t
      LEFT JOIN friends f ON f.id = t.friend_id
      WHERE t.id = ?
    `)
    .get(Number(result.lastInsertRowid)) as Record<string, unknown>;
  return mapTask(row);
}

export function toggleTaskCompleted(id: number): TaskItem | null {
  const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) return null;
  const nextCompleted = existing.completed ? 0 : 1;
  db.prepare('UPDATE tasks SET completed = ? WHERE id = ?').run(nextCompleted, id);
  const row = db
    .prepare(`
      SELECT t.*, f.name AS friend_name
      FROM tasks t
      LEFT JOIN friends f ON f.id = t.friend_id
      WHERE t.id = ?
    `)
    .get(id) as Record<string, unknown>;
  return mapTask(row);
}

export function deleteTask(id: number): boolean {
  const res = db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
  return res.changes > 0;
}

export function getMediaItems(): MediaItem[] {
  const rows = db
    .prepare(`
      SELECT mi.*, f.name AS friend_name
      FROM media_items mi
      LEFT JOIN friends f ON f.id = mi.friend_id
      ORDER BY mi.reviewed ASC, mi.created_at DESC
    `)
    .all() as Record<string, unknown>[];
  return rows.map(mapMedia);
}

export function createMediaItem(input: {
  friendId: number | null;
  platform: Platform;
  mediaType: MediaItem['mediaType'];
  title: string;
  caption: string;
  category: MediaCategory;
  worthWatching: boolean;
  timeSavedMinutes: number;
  suggestedEmojis: string[];
  suggestedComment: string;
  suggestedStoryReply: string;
  aiNote: string;
}): MediaItem {
  const now = new Date().toISOString();
  const result = db
    .prepare(`
      INSERT INTO media_items (friend_id, platform, media_type, title, caption, category, worth_watching, time_saved_minutes, suggested_emojis_json, suggested_comment, suggested_story_reply, ai_note, reviewed, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `)
    .run(
      input.friendId,
      input.platform,
      input.mediaType,
      input.title,
      input.caption,
      input.category,
      input.worthWatching ? 1 : 0,
      input.timeSavedMinutes,
      JSON.stringify(input.suggestedEmojis),
      input.suggestedComment,
      input.suggestedStoryReply,
      input.aiNote,
      now
    );
  const row = db
    .prepare(`
      SELECT mi.*, f.name AS friend_name
      FROM media_items mi
      LEFT JOIN friends f ON f.id = mi.friend_id
      WHERE mi.id = ?
    `)
    .get(Number(result.lastInsertRowid)) as Record<string, unknown>;
  return mapMedia(row);
}

export function markMediaReviewed(id: number): MediaItem | null {
  const existing = db.prepare('SELECT * FROM media_items WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) return null;
  const nextVal = existing.reviewed ? 0 : 1;
  db.prepare('UPDATE media_items SET reviewed = ? WHERE id = ?').run(nextVal, id);
  const row = db
    .prepare(`
      SELECT mi.*, f.name AS friend_name
      FROM media_items mi
      LEFT JOIN friends f ON f.id = mi.friend_id
      WHERE mi.id = ?
    `)
    .get(id) as Record<string, unknown>;
  return mapMedia(row);
}

export function getLearningHabits(): LearningHabit[] {
  const rows = db
    .prepare('SELECT * FROM learning_habits ORDER BY completed_today ASC, streak_days DESC')
    .all() as Record<string, unknown>[];
  return rows.map(mapHabit);
}

export function createLearningHabit(input: {
  platform: LearningPlatform;
  title: string;
  dailyGoal: string;
  deadline: string | null;
  notes: string;
}): LearningHabit {
  const result = db
    .prepare(`
      INSERT INTO learning_habits (platform, title, daily_goal, streak_days, completed_today, deadline, notes, last_checked_at)
      VALUES (?, ?, ?, 0, 0, ?, ?, NULL)
    `)
    .run(input.platform, input.title, input.dailyGoal, input.deadline, input.notes);
  const row = db
    .prepare('SELECT * FROM learning_habits WHERE id = ?')
    .get(Number(result.lastInsertRowid)) as Record<string, unknown>;
  return mapHabit(row);
}

export function toggleLearningHabit(id: number): LearningHabit | null {
  const existing = db.prepare('SELECT * FROM learning_habits WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) return null;
  const nowCompleted = existing.completed_today ? 0 : 1;
  const currentStreak = Number(existing.streak_days || 0);
  const nextStreak = nowCompleted ? currentStreak + 1 : Math.max(0, currentStreak - 1);
  const checkedAt = nowCompleted ? new Date().toISOString() : existing.last_checked_at;
  db.prepare('UPDATE learning_habits SET completed_today = ?, streak_days = ?, last_checked_at = ? WHERE id = ?').run(
    nowCompleted,
    nextStreak,
    checkedAt,
    id
  );
  const row = db.prepare('SELECT * FROM learning_habits WHERE id = ?').get(id) as Record<string, unknown>;
  return mapHabit(row);
}

export function getStyleProfile(): UserStyleProfile {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'style_profile'").get() as
    | { value: string }
    | undefined;
  if (row) {
    try {
      const parsed = JSON.parse(row.value) as Partial<UserStyleProfile>;
      return {
        displayName: parsed.displayName || 'Alex',
        preferredLanguage: parsed.preferredLanguage || 'Tanglish',
        usualSlang: parsed.usualSlang || 'macha, da, bro, sure pa, done!',
        defaultTone:
          parsed.defaultTone ||
          'Warm, concise, respectful with family/mentors and playful Tanglish with close friends',
        approvalRequiredBeforeSend:
          typeof parsed.approvalRequiredBeforeSend === 'boolean'
            ? parsed.approvalRequiredBeforeSend
            : true,
        activeAiModel: parsed.activeAiModel || 'gemini-3.1-flash-lite',
        offlineMode: Boolean(parsed.offlineMode),
        dailyFocusGoalMinutes: Number(parsed.dailyFocusGoalMinutes) || 30,
      };
    } catch {
      // fall through
    }
  }
  return {
    displayName: 'Alex',
    preferredLanguage: 'Tanglish',
    usualSlang: 'macha, da, bro, sure pa, done!',
    defaultTone:
      'Warm, concise, respectful with family/mentors and playful Tanglish with close friends',
    approvalRequiredBeforeSend: true,
    activeAiModel: 'gemini-3.1-flash-lite',
    offlineMode: false,
    dailyFocusGoalMinutes: 30,
  };
}

export function saveStyleProfile(profile: UserStyleProfile): UserStyleProfile {
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(
    'style_profile',
    JSON.stringify(profile)
  );
  return profile;
}

export function getDashboardSnapshot(): DashboardSnapshot {
  return {
    friends: getFriends(),
    messages: getMessages(),
    memories: getMemories(),
    tasks: getTasks(),
    mediaItems: getMediaItems(),
    learningHabits: getLearningHabits(),
    styleProfile: getStyleProfile(),
  };
}

export function findFriendByName(name: string): Friend | null {
  const cleaned = name.trim().toLowerCase();
  if (!cleaned) return null;
  const all = getFriends();
  const exact = all.find((f) => f.name.toLowerCase() === cleaned);
  if (exact) return exact;
  const partial = all.find(
    (f) => f.name.toLowerCase().includes(cleaned) || cleaned.includes(f.name.toLowerCase())
  );
  return partial ?? null;
}

export function searchAllStoredData(query: string, friendName?: string) {
  const q = query.trim().toLowerCase();
  const fName = friendName?.trim().toLowerCase() || '';

  const allFriends = getFriends();
  const matchedFriends = allFriends.filter((f) => {
    const matchName = fName ? f.name.toLowerCase().includes(fName) : false;
    const matchQuery = q
      ? `${f.name} ${f.circle} ${f.platform} ${f.communicationStyle} ${f.notes} ${f.topics.join(' ')}`
          .toLowerCase()
          .includes(q)
      : false;
    return fName && q ? matchName || matchQuery : fName ? matchName : matchQuery;
  });

  const matchedFriendIds = new Set(matchedFriends.map((f) => f.id));

  const matchedMessages = getMessages().filter((m) => {
    if (fName && m.friendName?.toLowerCase().includes(fName)) return true;
    if (matchedFriendIds.has(m.friendId) && !q) return true;
    if (!q) return false;
    return `${m.friendName ?? ''} ${m.content} ${m.aiSummary} ${m.detectedCommitment ?? ''} ${m.platform}`
      .toLowerCase()
      .includes(q);
  });

  const matchedMemories = getMemories().filter((mem) => {
    if (fName && mem.friendName?.toLowerCase().includes(fName)) return true;
    if (mem.friendId && matchedFriendIds.has(mem.friendId) && !q) return true;
    if (!q) return false;
    return `${mem.friendName ?? ''} ${mem.category} ${mem.title} ${mem.details} ${mem.dueDate ?? ''}`
      .toLowerCase()
      .includes(q);
  });

  const matchedTasks = getTasks().filter((t) => {
    if (fName && t.friendName?.toLowerCase().includes(fName)) return true;
    if (t.friendId && matchedFriendIds.has(t.friendId) && !q) return true;
    if (!q) return false;
    return `${t.friendName ?? ''} ${t.title} ${t.source} ${t.dueDate}`.toLowerCase().includes(q);
  });

  const matchedHabits = getLearningHabits().filter((h) => {
    if (!q) return false;
    return `${h.platform} ${h.title} ${h.dailyGoal} ${h.notes}`.toLowerCase().includes(q);
  });

  return {
    friends: matchedFriends,
    messages: matchedMessages.slice(0, 15),
    memories: matchedMemories.slice(0, 15),
    tasks: matchedTasks.slice(0, 15),
    learningHabits: matchedHabits.slice(0, 10),
    totalMatches:
      matchedFriends.length +
      matchedMessages.length +
      matchedMemories.length +
      matchedTasks.length +
      matchedHabits.length,
  };
}

export function getPendingOverview(includeOverdueOnly = false, clientToday?: string) {
  const today = normalizeTodayIso(clientToday);
  const tomorrow = addDaysToIso(today, 1);
  const sevenDaysOut = addDaysToIso(today, 7);

  const openTasks = getTasks().filter((t) => !t.completed);
  const overdueTasks = openTasks.filter((t) => isOverdueDate(t.dueDate, today));
  const upcomingTasks = openTasks.filter((t) => !isOverdueDate(t.dueDate, today));

  const unrepliedMessages = getMessages().filter(
    (m) => m.direction === 'incoming' && m.needsReply && !m.replied
  );
  const urgentMessages = unrepliedMessages.filter((m) => m.urgency === 'urgent');

  const pendingMemories = getMemories().filter((m) => m.status === 'pending');
  const overdueMemories = pendingMemories.filter((m) => isOverdueDate(m.dueDate, today));
  const upcomingDates = pendingMemories.filter(
    (m) =>
      !isOverdueDate(m.dueDate, today) &&
      (m.category === 'Birthday' ||
        m.category === 'Important Date' ||
        (m.dueDate !== null && m.dueDate <= sevenDaysOut))
  );

  const habits = getLearningHabits();
  const incompleteHabits = habits.filter((h) => !h.completedToday);

  return {
    today,
    tomorrow,
    overdueTasks,
    upcomingTasks: includeOverdueOnly ? [] : upcomingTasks,
    urgentMessages,
    unrepliedMessages: includeOverdueOnly ? urgentMessages : unrepliedMessages,
    overdueMemories,
    pendingMemories: includeOverdueOnly ? [...overdueMemories, ...upcomingDates] : pendingMemories,
    upcomingDates,
    incompleteHabits,
  };
}

export function resetAndLoadDemoData(clientToday?: string): DashboardSnapshot {
  const tx = db.transaction(() => {
    db.exec(`
      DELETE FROM messages;
      DELETE FROM memories;
      DELETE FROM tasks;
      DELETE FROM media_items;
      DELETE FROM learning_habits;
      DELETE FROM friends;
    `);

    const now = new Date();
    const isoOffset = (minutesAgo: number) =>
      new Date(now.getTime() - minutesAgo * 60_000).toISOString();

    const todayDate = normalizeTodayIso(clientToday);
    const yesterdayDate = addDaysToIso(todayDate, -1);
    const tomorrowDate = addDaysToIso(todayDate, 1);
    const inThreeDaysDate = addDaysToIso(todayDate, 3);

    const insertFriend = db.prepare(`
      INSERT INTO friends (name, handle, platform, circle, priority_score, avatar_url, communication_style, topics_json, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const ammaId = Number(
      insertFriend.run(
        'Amma',
        '+91 98401 ••••',
        'WhatsApp',
        'Family',
        5,
        '/src/assets/images/avatar_amma_1795712158387.jpg',
        'Warm Tamil & Tanglish, short check-ins and family errands',
        JSON.stringify(['Home groceries', 'Health', 'Weekend dinner']),
        'Always reply promptly to family messages.',
        isoOffset(10000)
      ).lastInsertRowid
    );

    const raviId = Number(
      insertFriend.run(
        'Ravi',
        '@ravi.cse',
        'WhatsApp',
        'Close Friend',
        4,
        '/src/assets/images/avatar_karthik_1795712156515.jpg',
        'Casual Tanglish with words like macha, bro, da; college hostel friend',
        JSON.stringify(['Hackathon demo', 'Laptop hardware', 'Cricket']),
        'Classmate and close hostel friend preparing for tomorrow’s hackathon demo.',
        isoOffset(9200)
      ).lastInsertRowid
    );

    const priyaId = Number(
      insertFriend.run(
        'Priya',
        '@priya.codes',
        'Instagram',
        'College Teammate',
        4,
        '/src/assets/images/avatar_priya_1795712158128.jpg',
        'Friendly concise English; coordinates mini-project sprints and study sessions',
        JSON.stringify(['Mini-project backend', 'FastAPI & Git', 'Semester review']),
        'Team lead for the final-year software engineering project.',
        isoOffset(8500)
      ).lastInsertRowid
    );

    const ananyaId = Number(
      insertFriend.run(
        'Ananya Krishnan',
        'linkedin.com/in/ananya-k',
        'LinkedIn',
        'Professional',
        5,
        '/src/assets/images/avatar_arjun_1795712159612.jpg',
        'Polite, encouraging professional English',
        JSON.stringify(['Portfolio review', 'AI Engineering', 'Internship advice']),
        'Senior Software Engineer & alumni mentor met at campus tech talk.',
        isoOffset(7200)
      ).lastInsertRowid
    );

    const insertMessage = db.prepare(`
      INSERT INTO messages (friend_id, platform, direction, content, timestamp, urgency, needs_reply, replied, language, ai_summary, suggested_action, detected_commitment)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertMessage.run(
      ammaId,
      'WhatsApp',
      'incoming',
      'Thambi evening college mudinjitu varumbothu 1L milk and apples vaangitu vaa, marakkatha.',
      isoOffset(22),
      'urgent',
      1,
      0,
      'Tanglish',
      'Amma asked you to pick up 1L milk and apples on your way home this evening.',
      'Confirm right away and add grocery stop to evening reminder.',
      'Buy 1L milk and apples on the way home this evening'
    );

    insertMessage.run(
      priyaId,
      'Instagram',
      'incoming',
      'Hey! Did you push the updated auth endpoints to GitHub? Our mentor review is at 4 PM today and I need to pull your branch.',
      isoOffset(45),
      'urgent',
      1,
      0,
      'English',
      'Priya needs to know if the auth endpoints are pushed before the 4 PM mentor review.',
      'Draft a quick friendly status reply with ETA.',
      'Push auth endpoints to GitHub before 4 PM review'
    );

    insertMessage.run(
      ananyaId,
      'LinkedIn',
      'incoming',
      'Hi! I checked out your SOCIALMATE repository progress. Would you like to hop on a quick 15-minute portfolio feedback call tomorrow evening?',
      isoOffset(120),
      'important',
      1,
      0,
      'English',
      'Ananya offered a 15-minute portfolio feedback call tomorrow evening.',
      'Send a polite professional reply confirming tomorrow evening availability.',
      'Confirm 15-minute portfolio feedback call with Ananya tomorrow'
    );

    insertMessage.run(
      raviId,
      'WhatsApp',
      'outgoing',
      'Sure macha, hackathon slides naan tonight finish panren.',
      isoOffset(1300),
      'casual',
      0,
      1,
      'Tanglish',
      'You told Ravi you would finish the hackathon slides tonight.',
      'No reply needed.',
      null
    );

    const insertMemory = db.prepare(`
      INSERT INTO memories (friend_id, category, title, details, due_date, status, source, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertMemory.run(
      ammaId,
      'Promise',
      'Pick up 1L milk and apples on the way home',
      'Requested by Amma on WhatsApp for evening groceries.',
      todayDate,
      'pending',
      'WhatsApp · Smart Analysis',
      isoOffset(20)
    );

    insertMemory.run(
      priyaId,
      'Birthday',
      'Priya’s birthday',
      'Remember to send an early wish and team card.',
      inThreeDaysDate,
      'pending',
      'Personal Note',
      isoOffset(4000)
    );

    insertMemory.run(
      ananyaId,
      'Plan',
      '15-min portfolio feedback call with Ananya',
      'LinkedIn mentor session to review SOCIALMATE repo and resume.',
      tomorrowDate,
      'pending',
      'LinkedIn · Smart Analysis',
      isoOffset(115)
    );

    const insertTask = db.prepare(`
      INSERT INTO tasks (friend_id, title, due_date, due_time, is_reminder, priority, completed, source, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertTask.run(
      priyaId,
      'Submit DBMS lab normalization worksheet',
      yesterdayDate,
      '5:00 PM',
      0,
      'high',
      0,
      'College Assignment',
      isoOffset(2400)
    );

    insertTask.run(
      ammaId,
      'Buy 1L milk and apples before heading home',
      todayDate,
      '6:30 PM today',
      1,
      'high',
      0,
      'WhatsApp from Amma',
      isoOffset(20)
    );

    insertTask.run(
      priyaId,
      'Push auth branch to GitHub before 4 PM review',
      todayDate,
      '3:30 PM today',
      1,
      'high',
      0,
      'Instagram from Priya',
      isoOffset(42)
    );

    insertTask.run(
      ananyaId,
      'Reply to Ananya on LinkedIn with tomorrow evening call slot',
      tomorrowDate,
      '5:00 PM',
      0,
      'medium',
      0,
      'LinkedIn from Ananya',
      isoOffset(115)
    );

    const insertMedia = db.prepare(`
      INSERT INTO media_items (friend_id, platform, media_type, title, caption, category, worth_watching, time_saved_minutes, suggested_emojis_json, suggested_comment, suggested_story_reply, ai_note, reviewed, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertMedia.run(
      raviId,
      'Instagram',
      'Reel',
      'Gemini Function Calling Explained in 45 Seconds',
      'Visual diagram of LLM tool loops vs static chatbots.',
      'educational',
      1,
      12,
      JSON.stringify(['🔥', '💡', '🙌']),
      'Super clean walkthrough of agent loops!',
      'Semma reel macha, super useful for our demo!',
      'Directly relevant to your AI agent build; worth watching quickly without scrolling.',
      0,
      isoOffset(100)
    );

    insertMedia.run(
      priyaId,
      'Instagram',
      'Story',
      'Late-night Hackathon Prototype Demo',
      'Quick clip of our team testing the dashboard layout on a projector.',
      'important',
      1,
      8,
      JSON.stringify(['🚀', '👏', '🔥']),
      'Looking super clean on the big screen!',
      'Layout looks sharp! Pushing the API update shortly.',
      'Teammate milestone story; quick encouraging reply builds momentum.',
      0,
      isoOffset(190)
    );

    const insertHabit = db.prepare(`
      INSERT INTO learning_habits (platform, title, daily_goal, streak_days, completed_today, deadline, notes, last_checked_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertHabit.run('LeetCode', 'Daily DSA Problem', 'Solve 1 Medium or 2 Easy problems', 0, 0, todayDate, 'Streak broke yesterday — restart today!', isoOffset(2900));
    insertHabit.run('Duolingo', 'Daily Language Lesson', 'Complete 1 focused 5-minute lesson', 18, 1, todayDate, 'Streak protected for today.', isoOffset(180));
    insertHabit.run('GitHub', 'SOCIALMATE Commit Streak', 'Push at least 1 clean feature commit', 6, 0, todayDate, 'Ship the autonomous Agent loop.', isoOffset(1500));
    insertHabit.run('College', 'DBMS Lab Record & Viva Prep', 'Finalize normalization queries & print sheets', 3, 0, tomorrowDate, 'Submission tomorrow morning at 9:00 AM.', isoOffset(1600));
  });

  tx();
  return getDashboardSnapshot();
}


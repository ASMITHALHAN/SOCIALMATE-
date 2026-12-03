export type Platform = 'WhatsApp' | 'Instagram' | 'Snapchat' | 'LinkedIn';

export type FriendCircle =
  | 'Family'
  | 'Close Friend'
  | 'College Teammate'
  | 'Classmate'
  | 'Professional';

export type MessageUrgency = 'urgent' | 'important' | 'casual';

export type MessageLanguage = 'English' | 'Tamil' | 'Tanglish';

export type MemoryCategory =
  | 'Promise'
  | 'Birthday'
  | 'Plan'
  | 'Important Date'
  | 'Friend Request'
  | 'Note';

export type MediaCategory = 'funny' | 'educational' | 'important' | 'casual';

export type LearningPlatform =
  | 'LeetCode'
  | 'Duolingo'
  | 'GitHub'
  | 'LinkedIn'
  | 'College'
  | 'Personal';

export interface Friend {
  id: number;
  name: string;
  handle: string;
  platform: Platform;
  circle: FriendCircle;
  priorityScore: number; // 1 to 5
  avatarUrl: string;
  communicationStyle: string;
  topics: string[];
  notes: string;
  createdAt: string;
}

export interface Message {
  id: number;
  friendId: number;
  friendName?: string;
  friendCircle?: FriendCircle;
  friendAvatarUrl?: string;
  platform: Platform;
  direction: 'incoming' | 'outgoing';
  content: string;
  timestamp: string;
  urgency: MessageUrgency;
  needsReply: boolean;
  replied: boolean;
  language: MessageLanguage;
  aiSummary: string;
  suggestedAction: string;
  detectedCommitment: string | null;
}

export interface MemoryItem {
  id: number;
  friendId: number | null;
  friendName?: string | null;
  category: MemoryCategory;
  title: string;
  details: string;
  dueDate: string | null;
  status: 'pending' | 'completed';
  source: string;
  createdAt: string;
}

export interface TaskItem {
  id: number;
  friendId: number | null;
  friendName?: string | null;
  title: string;
  dueDate: string;
  dueTime?: string;
  isReminder?: boolean;
  priority: 'high' | 'medium' | 'low';
  completed: boolean;
  source: string;
  createdAt: string;
}

export interface MediaItem {
  id: number;
  friendId: number | null;
  friendName?: string | null;
  platform: Platform;
  mediaType: 'Reel' | 'Story' | 'Post' | 'Note';
  title: string;
  caption: string;
  category: MediaCategory;
  worthWatching: boolean;
  timeSavedMinutes: number;
  suggestedEmojis: string[];
  suggestedComment: string;
  suggestedStoryReply: string;
  aiNote: string;
  reviewed: boolean;
  createdAt: string;
}

export interface LearningHabit {
  id: number;
  platform: LearningPlatform;
  title: string;
  dailyGoal: string;
  streakDays: number;
  completedToday: boolean;
  deadline: string | null;
  notes: string;
  lastCheckedAt: string | null;
}

export interface UserStyleProfile {
  displayName: string;
  preferredLanguage: MessageLanguage;
  usualSlang: string;
  defaultTone: string;
  approvalRequiredBeforeSend: boolean;
  activeAiModel: string;
  offlineMode?: boolean;
  dailyFocusGoalMinutes: number;
}

export interface ReplySuggestionsResponse {
  languageDetected: MessageLanguage;
  contextNote: string;
  drafts: {
    tone: 'Short' | 'Friendly' | 'Funny' | 'Professional';
    text: string;
    whyItFits: string;
  }[];
}

export interface FriendQAResponse {
  answer: string;
  evidenceUsed: string[];
  missingInformation: string | null;
}

export interface DailySocialReport {
  generatedAt: string;
  whoMessaged: string[];
  whatTheySaid: { sender: string; platform: string; summary: string }[];
  messagesNeedingReplies: { sender: string; urgency: string; reason: string }[];
  requestsMade: string[];
  pendingPromisesAndTasks: string[];
  importantConversations: string[];
  tomorrowActionPlan: string[];
}

export interface DashboardSnapshot {
  friends: Friend[];
  messages: Message[];
  memories: MemoryItem[];
  tasks: TaskItem[];
  mediaItems: MediaItem[];
  learningHabits: LearningHabit[];
  styleProfile: UserStyleProfile;
}

export type AgentToolName =
  | 'analyze_chat'
  | 'save_task'
  | 'save_memory'
  | 'update_friend_profile'
  | 'search_memory'
  | 'get_pending_tasks'
  | 'draft_replies'
  | 'generate_daily_report'
  | 'set_reminder';

export interface AgentStep {
  id: string;
  stepNumber: number;
  kind: 'thinking' | 'tool_call' | 'retry' | 'error';
  label: string;
  toolName?: AgentToolName;
  input?: Record<string, unknown>;
  output?: Record<string, unknown>;
  status: 'running' | 'completed' | 'error';
  retried?: boolean;
  durationMs?: number;
  timestamp: string;
}

export interface ReplyApprovalDraft {
  tone: 'Short' | 'Friendly' | 'Funny' | 'Professional';
  text: string;
  whyItFits: string;
}

export interface PendingApprovalAction {
  id: string;
  kind: 'reply_approval' | 'sensitive_action';
  title: string;
  description: string;
  friendId?: number | null;
  friendName?: string;
  platform?: Platform;
  messageId?: number | null;
  originalMessage?: string;
  language?: MessageLanguage;
  drafts?: ReplyApprovalDraft[];
  selectedText?: string;
  status: 'pending' | 'approved' | 'rejected';
  resolvedAt?: string;
}

export interface AgentTurn {
  id: string;
  goal: string;
  createdAt: string;
  status: 'running' | 'completed' | 'error';
  steps: AgentStep[];
  finalAnswer: string;
  error?: string;
  pendingActions: PendingApprovalAction[];
  toolsUsedCount: number;
}

export interface ProactiveAlert {
  category: 'overdue_task' | 'urgent_message' | 'upcoming_date' | 'learning_streak';
  severity: 'high' | 'medium' | 'low';
  title: string;
  detail: string;
}

export interface ProactiveSuggestedAction {
  id: string;
  label: string;
  description: string;
  actionType: 'agent_goal' | 'navigate' | 'toggle_habit';
  goalPrompt?: string;
  targetTab?: string;
  habitId?: number;
}

export interface ProactiveBriefing {
  checkedAt: string;
  summary: string;
  counts: {
    overdueTasks: number;
    unrepliedUrgent: number;
    upcomingDates: number;
    incompleteHabits: number;
  };
  alerts: ProactiveAlert[];
  suggestedActions: ProactiveSuggestedAction[];
  inspectionSteps: AgentStep[];
}

export interface HandleItAnalysis {
  priority: MessageUrgency;
  needsReply: boolean;
  summary: string;
  mood: string;
  language: MessageLanguage;
}

export interface HandleItFriendUpdate {
  friendId: number;
  friendName: string;
  created: boolean;
  addedTopics: string[];
  updatedStyle: string | null;
  addedNote: string | null;
}

export interface HandleItResult {
  id: string;
  createdAt: string;
  mode: 'online' | 'offline';
  notice: string | null;
  modelUsed: string;
  geminiCallsUsed: number;
  fromCache?: boolean;
  kind: 'chat' | 'goal';
  inputText: string;
  friendId: number | null;
  friendName: string;
  platform: Platform;
  messageId: number | null;
  analysis: HandleItAnalysis;
  replies: ReplyApprovalDraft[];
  tomorrowsWork: TaskItem[];
  reminders: TaskItem[];
  friendUpdate: HandleItFriendUpdate | null;
  briefingText: string;
  steps: AgentStep[];
  snapshot: DashboardSnapshot;
}



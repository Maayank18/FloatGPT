export type TaskStatus = 'Inbox' | 'Planned' | 'Active' | 'In Progress' | 'Completed' | 'Archived';
export type RiskStatus = 'Identified' | 'Mitigated' | 'Realized';

export type AIProvider = 'google' | 'groq' | 'openai' | 'anthropic' | 'ollama';

export interface AIConfig {
  selectedProvider: AIProvider;
  apiKeys: Record<AIProvider, string>;
  selectedModels: Record<AIProvider, string>;
  parameters: {
    temperature: number; // 0.0 to 2.0
    maxTokens: number;   // 256 to 8192
    contextWindow: number; // e.g., 10, 20, 50 messages
  };
  isPlanMode: boolean;
  /** Set after the first launch that defaults to conversational chat. */
  planModeDefaultMigrated?: boolean;
  customChatContext: string;
}
// ------------------------------

export interface Goal {
  id: string;
  title: string;
  description: string;
  progress: number; // 0-100
  deadlineAt?: number;
  createdAt: number;
  updatedAt?: number;
  completedAt?: number;
  status?: 'Active' | 'Completed' | 'Archived';
}

export interface Project {
  id: string;
  goalId: string;
  title: string;
  description: string;
  progress: number;
  deadlineAt?: number;
  createdAt: number;
  updatedAt?: number;
  completedAt?: number;
  status?: 'Active' | 'Completed' | 'Archived';
}

export interface Task {
  id: string;
  projectId: string;
  title: string;
  status: TaskStatus;
  deadlineAt?: number;
  estimatedEffort?: string;
  priority?: string;
  dependencies?: string[];
  alerted?: boolean;
  createdAt: number;
  updatedAt?: number;
  completedAt?: number;
  recovered?: boolean;
  deferred?: boolean;
  split?: boolean;
  carriedOver?: boolean;
}

export interface Risk {
  id: string;
  relatedId?: string; // e.g., projectId or taskId
  title: string;
  description: string;
  status: RiskStatus;
  createdAt: number;
}

export interface Resource {
  id: string;
  relatedId?: string;
  title: string;
  url?: string;
  type: string;
  createdAt: number;
}

export interface CompletionHistory {
  id: string;
  entityId: string; // taskId or projectId
  entityType: 'Goal' | 'Task' | 'Project' | 'task' | 'project';
  title?: string;
  completedAt: number;
  notes?: string;
  archived?: boolean;
}

export interface Attachment {
  name: string;
  mimeType: string;
  data: string; // base64
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  attachments?: Attachment[];
  usedWebSearch?: boolean;
}

export interface HabitProfile {
  focusWindow: string;
  delayRisk: string;
  preferredSession: string;
  activeHours: string;
}

export interface ExecutionProfile {
  averageCompletionTimeMinutes: number;
  planningAccuracyPercent: number;
  completionRatePercent: number;
  averageDelayMinutes: number;
  preferredWorkingHours: 'Morning' | 'Afternoon' | 'Evening' | 'Night' | 'Unknown';
  preferredTaskSequence: string[];
  frequentlyDelayedCategories: string[];
  averageFocusDurationMinutes: number;
  mostProductiveWeekday: string;
  
  // Internal counters for rolling averages
  _completedTasksCount: number;
  _totalCreatedTasksCount: number;
  _totalDelayMinutes: number;
  _planningAccuracySum: number;
  _planningAccuracyCount: number;
  _totalFocusDurationMinutes: number;
  _focusSessionsCount: number;
  _completedByTimeOfDay: Record<string, number>;
  _completedByWeekday: Record<string, number>;
  _categoryDelays: Record<string, number>;
  _recentCompletedTypes: string[];
  _currentFocusStartTime?: number;
}

export interface Recommendation {
  id: string;
  message: string;
  type: 'coaching' | 'warning' | 'suggestion';
  createdAt: number;
}

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
  isRead: boolean;
  createdAt: number;
  actionUrl?: string;
}

export interface KnowledgeChunk {
  id: string;
  sourceId: string;
  text: string;
  pageNumber?: number;
  score?: number; // Retrieval score
}

export interface KnowledgeSource {
  id: string;
  filename: string;
  type: 'pdf' | 'image' | 'audio' | 'text';
  status: 'processing' | 'ready' | 'error';
  content: string; // Extracted text
  chunks?: KnowledgeChunk[]; // Split text
  mimeType: string;
  createdAt: number;
  sizeBytes: number;
  /** Kept across restarts so later questions can search this file. */
  pinned?: boolean;
  metadata?: any;
}

export interface MetricsState {
  queriesToday: number;
  completedTasksToday: number;
  createdTasksToday: number;
  momentumScore: number; // 0-100 derived pulse
  lastCalculatedAt: number;
}

export interface UIState {
  isRightPanelOpen: boolean;
}

export interface FocusModeState {
  active: boolean;
  coachingMessage?: string;
  topTaskIds?: string[];
}

export interface Settings {
  theme: 'dark' | 'light' | 'cream' | 'creative' | 'pistachio' | 'harbor';
  appearance: {
    accentColor: string;
    iconStyle: 'solid' | 'outline';
    panelDensity: 'comfortable' | 'compact' | 'dense' | 'micro';
    orbScale: number;
    orbOpacity: number;
    orbShape: 'circle' | 'squircle';
    orbGlow: 'none' | 'subtle' | 'intense';
  };
  system: {
    launchOnStartup: boolean;
    alwaysOnTop: boolean;
    globalHotkey: string;
  };
  features: {
    autoPlanSync: boolean;
    habitMemory: boolean;
    personalizedRecommendations: boolean;
    focusModeEnabled: boolean;
    soundAlerts: boolean;
    experimentalFeatures: boolean;
  };
  productivity: {
    focusBlocklist: string[];
    pomodoroWorkMins: number;
    pomodoroBreakMins: number;
    pulseSensitivity: 'High' | 'Normal' | 'Low' | 'Muted';
    focusMode?: boolean;
  };
  accessibility: {
    reducedMotion: boolean;
    largerTextMode: boolean;
    highContrastMode: boolean;
  };
  privacy: {
    autoBackupDays: number;
    encryptionEnabled: boolean;
    screenGlanceEnabled: boolean;
    screenGlanceIncludeScreenshot: boolean;
    excludeFromCapture: boolean;
  };
  sync: {
    mirrorOrbAlerts: boolean;
    enableMultimodal: boolean;
  };
  aiConfig: AIConfig & {
    systemPersona?: string;
    memoryHorizonDays?: number;
    temperature?: number;
  };
  desktopAgent: {
    enabled: boolean;
    autoStart: boolean;
    startMinimized: boolean;
    voiceMode: 'off' | 'wake_word' | 'push_to_talk';
    wakeWord: string;
    micSensitivity: number;
    voiceLanguage: string;
    aiProvider: 'local' | 'cloud' | 'auto';
    cloudFallback: boolean;
    orbAutoShow: boolean;
    showStatusIndicator: boolean;
    permittedActions: string[];
  };
}

export interface DailySession {
  id: string; // date string like '2026-06-24'
  date: number;
  goals: Goal[];
  projects: Project[];
  tasks: Task[];
  risks: Risk[];
  messages: Message[];
  playgroundMessages: Message[];
  recommendations: Recommendation[];
  history?: CompletionHistory[];
}

export interface RecoveryState {
  status: 'Healthy' | 'Slight Drift' | 'Moderate Delay' | 'Critical Delay' | 'Mission Failure';
  estimatedRecoveryHours: number;
  tasksDeferredCount: number;
  missionConfidencePercent: number;
  isRecovering: boolean;
  lastRecoveredAt?: number;
}

export interface AppState {
  sessionId: string;
  sessionDate: number;
  viewingSessionId?: string | null;
  goals: Goal[];
  projects: Project[];
  tasks: Task[];
  risks: Risk[];
  resources: Resource[];
  history: CompletionHistory[];
  messages: Message[];
  playgroundMessages: Message[];
  focusMode: boolean; // Deprecated, use focusModeState
  focusModeState: FocusModeState;
  habitProfile: HabitProfile;
  executionProfile: ExecutionProfile;
  recommendations: Recommendation[];
  notifications: AppNotification[];
  knowledge: KnowledgeSource[];
  /** Source ids the user removed. Sync must not bring these files back. */
  dismissedKnowledgeIds: string[];
  metrics: MetricsState;
  uiState: UIState;
  recoveryState: RecoveryState;
  settings: Settings;
  pastSessions: DailySession[];
}

export const INITIAL_SETTINGS: Settings = {
  theme: 'dark',
  appearance: {
    accentColor: 'indigo',
    iconStyle: 'outline',
    panelDensity: 'comfortable',
    orbScale: 1.0,
    orbOpacity: 1.0,
    orbShape: 'circle',
    orbGlow: 'subtle',
  },
  system: {
    launchOnStartup: false,
    alwaysOnTop: true,
    globalHotkey: 'CommandOrControl+Shift+Space',
  },
  features: {
    autoPlanSync: true,
    habitMemory: true,
    personalizedRecommendations: true,
    focusModeEnabled: true,
    soundAlerts: true,
    experimentalFeatures: false,
  },
  productivity: {
    focusBlocklist: ['reddit.com', 'twitter.com', 'youtube.com', 'facebook.com'],
    pomodoroWorkMins: 25,
    pomodoroBreakMins: 5,
    pulseSensitivity: 'Normal',
  },
  accessibility: {
    reducedMotion: false,
    largerTextMode: false,
    highContrastMode: false,
  },
  privacy: {
    autoBackupDays: 0,
    encryptionEnabled: false,
    screenGlanceEnabled: true,
    screenGlanceIncludeScreenshot: true,
    excludeFromCapture: false,
  },
  sync: {
    mirrorOrbAlerts: true,
    enableMultimodal: true,
  },
  aiConfig: {
    selectedProvider: 'groq',
    apiKeys: {
      google: '',
      groq: '',
      openai: '',
      anthropic: '',
      ollama: '',
    },
    selectedModels: {
      google: 'gemini-2.0-flash',
      groq: 'llama-3.3-70b-versatile',
      openai: 'gpt-4o',
      anthropic: 'claude-3-7-sonnet-20250219',
      ollama: 'qwen3.5:4b',
    },
    parameters: {
      temperature: 0.7,
      maxTokens: 2048,
      contextWindow: 20
    },
    isPlanMode: false,
    planModeDefaultMigrated: true,
    customChatContext: '',
    systemPersona: 'You are FloatGPT, an elite and strict productivity Guardian. Your job is to enforce discipline and ensure the user completes their goals without distraction. Keep responses sharp, precise, and actionable. Mayank Garg created FloatGPT. He is the founder, the owner, and the person whose vision it is.',
    memoryHorizonDays: 7,
    temperature: 0.7,
  },
  desktopAgent: {
    enabled: false,
    autoStart: false,
    startMinimized: false,
    voiceMode: 'off' as const,
    wakeWord: 'hey flow',
    micSensitivity: 0.5,
    voiceLanguage: 'en',
    aiProvider: 'auto' as const,
    cloudFallback: true,
    orbAutoShow: true,
    showStatusIndicator: true,
    permittedActions: ['open_app', 'open_url', 'search_web', 'focus_window', 'show_floatgpt', 'hide_floatgpt', 'toggle_floatgpt'],
  },
};

export const INITIAL_EXECUTION_PROFILE: ExecutionProfile = {
  averageCompletionTimeMinutes: 0,
  planningAccuracyPercent: 100,
  completionRatePercent: 100,
  averageDelayMinutes: 0,
  preferredWorkingHours: 'Unknown',
  preferredTaskSequence: [],
  frequentlyDelayedCategories: [],
  averageFocusDurationMinutes: 0,
  mostProductiveWeekday: 'Unknown',
  
  _completedTasksCount: 0,
  _totalCreatedTasksCount: 0,
  _totalDelayMinutes: 0,
  _planningAccuracySum: 0,
  _planningAccuracyCount: 0,
  _totalFocusDurationMinutes: 0,
  _focusSessionsCount: 0,
  _completedByTimeOfDay: { Morning: 0, Afternoon: 0, Evening: 0, Night: 0 },
  _completedByWeekday: { Sunday: 0, Monday: 0, Tuesday: 0, Wednesday: 0, Thursday: 0, Friday: 0, Saturday: 0 },
  _categoryDelays: {},
  _recentCompletedTypes: [],
};

export const INITIAL_RECOVERY_STATE: RecoveryState = {
  status: 'Healthy',
  estimatedRecoveryHours: 0,
  tasksDeferredCount: 0,
  missionConfidencePercent: 100,
  isRecovering: false,
};

export const INITIAL_STATE: AppState = {
  sessionId: new Date().toISOString().split('T')[0],
  sessionDate: Date.now(),
  viewingSessionId: null,
  goals: [],
  projects: [],
  tasks: [],
  risks: [],
  resources: [],
  history: [],
  messages: [],
  playgroundMessages: [],
  focusMode: false,
  focusModeState: { active: false },
  habitProfile: {
    focusWindow: 'Unknown',
    delayRisk: 'Unknown',
    preferredSession: 'Unknown',
    activeHours: 'Unknown'
  },
  executionProfile: INITIAL_EXECUTION_PROFILE,
  recommendations: [],
  notifications: [],
  knowledge: [],
  dismissedKnowledgeIds: [],
  metrics: {
    queriesToday: 0,
    completedTasksToday: 0,
    createdTasksToday: 0,
    momentumScore: 50,
    lastCalculatedAt: Date.now()
  },
  uiState: {
    isRightPanelOpen: false // Closed by default
  },
  recoveryState: INITIAL_RECOVERY_STATE,
  settings: INITIAL_SETTINGS,
  pastSessions: [],
};

// --- Shared Memory Architecture Types ---

export interface MemorySummary {
  id: string;
  topic: string;
  summary: string;
  timestamp: number;
  source: 'orb' | 'playground' | 'system';
}

export interface WorkspaceMemory {
  activeGoals: Goal[];
  activeProjects: Project[];
  tasks: Task[];
  recentSummaries: MemorySummary[];
  importantDecisions: string[];
  currentFocus?: string;
  habitSignals: any[]; // Or use HabitProfile
  executionStatus: string;
}

export interface SurfaceTranscript {
  orbTranscript: Message[];
  playgroundTranscript: Message[];
}

export interface JournalEvent {
  id: string;
  type: 'message' | 'task_completed' | 'plan_created' | 'habit_update' | 'summary_generated';
  source: 'orb' | 'playground' | 'system';
  payload: any;
  timestamp: number;
}

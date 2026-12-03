import type { AgentRow, RuntimeInfo } from "./agents";
import type { DeliveryRecord, RecentJob } from "./jobs";
import type { QueueStats } from "./queue";

export interface TeamMember {
  name?: string;
  studentId?: string;
  idNumber?: string;
  phone?: string;
  major?: string;
}

export interface UserProfile {
  school?: string;
  college?: string;
  major?: string;
  identity?: string;
  grade?: string;
  className?: string;
  studentId?: string;
  idNumber?: string;
  name?: string;
  phone?: string;
  email?: string;
  qq?: string;
  advisor?: string;
  advisorPhone?: string;
  advisorEmail?: string;
  advisorDepartment?: string;
  advisorTitle?: string;
  teamName?: string;
  members?: TeamMember[];
}

export interface SearchSettings {
  provider: "brave" | "searxng" | "sources";
  url?: string;
  pages: number;
  timeRange: "any" | "day" | "week" | "month" | "year";
  language: string;
  perHost: number;
  queriesPerRun: number;
  queries: string[];
  screen: boolean;
  socialPlatforms: boolean;
}

export interface ExecutionSettings {
  productionRounds: number;
  plannerRounds: number;
  researchRounds: number;
  requestTimeoutSeconds: number;
  requestAttempts: number;
  maxOutputTokens: number;
}

export interface QualitySettings {
  rubricScoring: boolean;
  minScore: number;
  polishRounds: number;
  simulation: boolean;
  interactiveGates: boolean;
}

export interface BrowserSettings {
  enabled: boolean;
  autoFallback: boolean;
  downloadAttachments: boolean;
  headless: boolean;
  useVision: boolean;
  maxSteps: number;
}

export interface DeliverySettings {
  defaultChannel: "auto" | "email" | "browser";
  confirmBeforeSubmit: boolean;
  email: {
    host?: string;
    port: number;
    secure: boolean;
    user?: string;
    from?: string;
    passwordEnv: string;
    maxAttachmentMb: number;
  };
}

export interface ConfigGetData {
  configFile: string;
  dataDir: string;
  profile: UserProfile;
  search: SearchSettings;
  sources: string[];
  execution: ExecutionSettings;
  maxCalls: number;
  quality: QualitySettings;
  browser: BrowserSettings;
  delivery: DeliverySettings;
  hasBraveKey: boolean;
  hasSmtpPass: boolean;
  smtpEnvName: string;
  timeRanges: string[];
  nextQueries: string[];
}

export interface BrowserSessionItem {
  name: string;
  storagePath: string;
  sizeBytes: number;
  updatedAt: string;
}

export interface DashboardData {
  dataDir: string;
  configFile: string;
  stats: QueueStats;
  credentials: {
    writer: boolean;
    reviewer: boolean;
    coder: boolean;
    image: boolean;
    search: boolean;
  };
  agents: AgentRow[];
  problems: string[];
  warnings: string[];
  search: SearchSettings;
  sourcesCount: number;
  nextQueries: string[];
  searchScope: string;
  execution: ExecutionSettings;
  maxCalls: number;
  quality: QualitySettings;
  browser: {
    availability: Record<string, unknown>;
    settings: BrowserSettings;
    sessionsCount: number;
  };
  delivery: {
    emailReady: boolean;
    emailUser: string | null;
    defaultChannel: string;
    confirmBeforeSubmit: boolean;
    totalCount: number;
  };
  runtimes: RuntimeInfo[];
  recentJobs: RecentJob[];
  recentDeliveries: DeliveryRecord[];
}

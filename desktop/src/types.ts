export interface AppContext {
  engineDir: string;
  bridgeScript: string;
  configPath: string | null;
  dataDir: string | null;
  engineExists: boolean;
  cliBuilt: boolean;
  bridgeExists: boolean;
  nodeVersion: string | null;
}

export interface ActiveRun {
  runId: string;
  label: string;
  command: string;
  pid: number;
  startedAt: string;
}

export interface CliOutputLine {
  stream: "stdout" | "stderr" | "system";
  line: string;
  at: string;
}

export interface CliRunSession {
  runId: string;
  label: string;
  command: string;
  status: "running" | "success" | "failed" | "stopped";
  code: number | null;
  startedAt: string;
  finishedAt: string | null;
  lines: CliOutputLine[];
}

export interface FilePreview {
  path: string;
  kind: "image" | "text" | "binary";
  mime: string;
  sizeBytes: number;
  truncated: boolean;
  content: string | null;
  dataUrl: string | null;
}

export interface QueueStats {
  candidate: number;
  queued: number;
  processing: number;
  completed: number;
  failed: number;
  paused: number;
  stopped: number;
  unreviewed: number;
  valid: number;
  needs_review: number;
  invalid: number;
}

export interface QueueEntry {
  competitionId: string;
  title: string;
  url: string;
  state: string;
  jobId: string | null;
  error: string | null;
  reviewStatus: string;
  reviewReason: string | null;
  reviewUrl: string | null;
  reviewQuote: string | null;
  reviewDeadline: string | null;
  reviewedBy: string | null;
  addedAt?: string;
  updatedAt?: string;
}

export interface AgentRow {
  agent: string;
  label: string;
  provider?: string;
  protocol?: "gemini" | "anthropic" | "openai";
  model?: string;
  inherited?: boolean;
  runtime?: string | null;
  runtimeReady?: boolean | null;
  runtimeState?: string | null;
  keyConfigured?: boolean;
  enabled?: boolean;
  maxTurns?: number;
  maxBudgetUsd?: number;
  timeoutSeconds?: number;
  error?: string;
}

export interface ProviderItem {
  id: string;
  label: string;
  protocol: "gemini" | "anthropic" | "openai";
  baseURL?: string;
  apiKeyEnv?: string;
  builtin?: boolean;
  keyConfigured?: boolean;
}

export interface AgentSetting {
  provider?: string;
  model?: string;
  runtime?: "claude-code" | "codex" | "opencode";
  enabled?: boolean;
  maxTurns?: number;
  maxBudgetUsd?: number;
  timeoutSeconds?: number;
}

export interface RuntimeInfo {
  name: "claude-code" | "codex" | "opencode";
  label: string;
  pkg: string;
  size: string;
  sdkSize: string | null;
  note: string;
  mode: "bundled" | "system" | "needs-sdk" | "missing";
  ready: boolean;
  version: string | null;
  path: string | null;
  stateText: string;
  sdkDownloaded: boolean;
  protocols: string[];
}

export interface PromptInfo {
  agent: string;
  label: string;
  custom: boolean;
  prompt: string;
  defaultPrompt: string;
  inheritsReviewer: boolean;
}

export interface RecentJob {
  id: string;
  competitionId: string;
  competitionTitle: string;
  competitionUrl: string;
  kind: string;
  state: string;
  createdAt: string;
  updatedAt: string;
  error: string | null;
  calls: number;
  maxCalls: number;
  outputsCount: number;
  control: { action: "pause" | "stop"; requestedAt: string; priorState: string } | null;
  progress: {
    stage: string;
    action: string;
    taskId?: string;
    round?: number;
    maxRounds?: number;
    at: string;
    elapsedSeconds?: number;
    budget?: { used: number; limit: number };
  } | null;
}

export interface DeliveryRecord {
  id: string;
  jobId: string;
  competitionId: string;
  channel: string;
  status: string;
  target: string;
  files: string[];
  summary: string;
  receipt?: Record<string, unknown>;
  createdAt: string;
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

export interface CompetitionBrief {
  title: string;
  edition?: string | null;
  eligibility?: string | null;
  deadline?: string | null;
  ai_rules?: string | null;
  scoring?: string | null;
  requires_idea?: boolean | null;
  deliverables?: Array<{
    type: string;
    quantity?: string | null;
    formats?: string[];
    limits?: string[];
    naming?: string | null;
    attachments?: string[];
    submission?: string | null;
    official_template?: string | null;
  }>;
  missing?: string[];
  citations?: Array<{ field: string; url: string; quote: string }>;
  research?: {
    past_winners?: Array<{ url: string; quote: string; title: string }>;
    past_works?: Array<{ url: string; quote: string; title: string }>;
    judging?: Array<{ url: string; quote: string; title: string }>;
    missing?: string[];
    benchmark?: {
      winning_patterns?: string[];
      judge_preferences?: string[];
      overused_topics?: string[];
      differentiator_angles?: string[];
    };
  };
}

export interface CompetitionDetailData {
  competition: {
    id: string;
    url: string;
    title: string;
    created_at: string;
    brief: CompetitionBrief | null;
  };
  queueItem: QueueEntry | null;
  evidence: Array<{
    id: string;
    url: string;
    title: string;
    kind: string;
    fetchedAt: string;
    chars: number;
    excerpt: string;
  }>;
  searches: Array<{
    query: string;
    results: unknown;
    searched_at: string;
    error: string | null;
  }>;
  sourceAttempts: Array<{
    url: string;
    kind: string;
    attempted_at: string;
    error: string | null;
  }>;
  reviewHistory: Array<{
    id: string;
    decision: string;
    reason: string;
    sourceUrl?: string | null;
    quote?: string | null;
    deadline?: string | null;
    reviewer: string;
    reviewedAt: string;
  }>;
  jobs: Array<{
    id: string;
    kind: string;
    state: string;
    createdAt: string;
    updatedAt: string;
    error: string | null;
    calls: number;
    maxCalls: number;
  }>;
  detectedTargets: Array<{
    channel: "email" | "browser";
    target: string;
    reason: string;
  }>;
  auditEvents: Array<{
    id: string;
    stage: string;
    event: string;
    actor: string | null;
    status: string;
    detail: unknown;
    createdAt: string;
  }>;
  dataDir: string;
}

export interface JobCheckItem {
  id: string;
  status: "passed" | "failed" | "unverified";
  details: string[];
  requirement?: string;
  actual?: number;
  unit?: string;
}

export interface JobDetailData {
  job: {
    id: string;
    competitionId: string;
    kind: string;
    state: string;
    createdAt: string;
    updatedAt: string;
    input: Record<string, unknown>;
    result: Record<string, unknown> | null;
    error: string | null;
    calls: number;
    maxCalls: number;
  };
  competition: {
    id: string;
    title: string;
    url: string;
    brief: CompetitionBrief | null;
  };
  control: { action: "pause" | "stop"; requestedAt: string; priorState: string } | null;
  view: {
    jobId: string;
    folder: string;
    manifest: "final" | "partial" | "missing";
    deliverables: Array<{
      id?: string;
      title?: string;
      type: string;
      status: "submission" | "draft" | "supporting_material" | "blocked";
      rounds?: number;
      artifactPaths: string[];
      gaps: string[];
      checks: JobCheckItem[];
    }>;
    requirements: Array<{
      deliverable: number;
      type: string;
      paths: string[];
      checks: JobCheckItem[];
      sources: Array<{ url: string; quote: string }>;
    }>;
    candidates: Array<{
      candidate: number;
      title: string;
      query: string;
      searchStatus: string;
      sources: Array<{ url: string; title: string; excerpt: string }>;
      failures: Array<{ url: string; error: string }>;
      gaps: string[];
    }>;
    resume: Array<{ id: string; reused: boolean; reason?: string }>;
    reuse: Array<{
      taskId: string;
      round: number;
      paths: string[];
      checkedAt: string;
      report: {
        status: string;
        reason: string;
        referenceCount: number;
        comparedCharacters: number;
        matchedCharacters: number;
        coverage: number;
        matches: Array<{
          title: string;
          kind: string;
          quote: string;
          sourceQuote: string;
        }>;
      };
    }>;
    rounds: Array<{
      taskId: string;
      round: number;
      artifactPaths: string[];
      review: "passed" | "failed" | "pending";
      issues: string[];
      browser?: {
        status: string;
        screenshots?: string[];
        consoleErrors?: string[];
        pageErrors?: string[];
        issues?: string[];
        summary?: string;
      };
      layout?: {
        issues: string[];
        suggestions: string[];
        totalPages: number | null;
        checkedPages: number[];
        failedPages: number[];
        complete: boolean;
        textCoverage: string;
        textCoverageDetails: string;
      };
      layoutPath?: string;
    }>;
    progress: RecentJob["progress"];
    modelMetrics: {
      calls: number;
      attempts: number;
      success: number;
      failure: number;
      pending: number;
      durationMs: number;
      usageKnownAttempts: number;
      usageUnknownAttempts: number;
      inputTokens?: number;
      outputTokens?: number;
      runtime?: { attempts: number };
    } | null;
    quality: {
      deliverables: number;
      passed: number;
      acceptanceRate: number | null;
      savedAttempts: number;
      reworkAttempts: number;
      passedChecks: number;
      failedChecks: number;
      unverifiedChecks: number;
    };
    counts: Record<string, number>;
    warnings: string[];
    reports: Array<{ name: string; path: string; available: boolean }>;
  };
  summaryLines: string[];
  artifacts: Array<{
    id: string;
    kind: string;
    path: string;
    model: string | null;
    createdAt?: string;
    created_at?: string;
  }>;
  deliveries: DeliveryRecord[];
  deliverableFiles: {
    files: string[];
    bundleZipPath?: string;
  };
  detectedTargets: Array<{
    channel: "email" | "browser";
    target: string;
    reason: string;
  }>;
  auditEvents: CompetitionDetailData["auditEvents"];
}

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

export interface AgentsOverviewData {
  agents: AgentRow[];
  explicitAgents: Record<string, AgentSetting>;
  providers: ProviderItem[];
  problems: string[];
  warnings: string[];
  runtimes: RuntimeInfo[];
  prompts: PromptInfo[];
  protocolLabels: Record<string, string>;
  agentRuntimes: Record<string, string[]>;
  runtimeProtocols: Record<string, string[]>;
}

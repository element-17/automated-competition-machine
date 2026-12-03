import type { CompetitionBrief, CompetitionDetailData } from "./queue";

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

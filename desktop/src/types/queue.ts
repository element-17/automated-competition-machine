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

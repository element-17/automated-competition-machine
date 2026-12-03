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

export interface FetchedModelOption {
  id: string;
  label: string;
  ownedBy?: string;
  supportsChat?: boolean;
}

export interface ProviderModelsResult {
  providerId: string;
  protocol: "gemini" | "anthropic" | "openai";
  models: FetchedModelOption[];
  endpoint: string;
  latencyMs: number;
}

export interface ModelTestResult {
  reachable: boolean;
  providerId: string;
  model: string;
  protocol: "gemini" | "anthropic" | "openai";
  latencyMs: number;
  replyPreview: string | null;
  error: string | null;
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

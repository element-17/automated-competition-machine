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

export type NavPage =
  | "dashboard"
  | "queue"
  | "jobs"
  | "delivery"
  | "agents"
  | "settings";

export interface ToastItem {
  id: number;
  message: string;
  tone: "info" | "success" | "error";
}

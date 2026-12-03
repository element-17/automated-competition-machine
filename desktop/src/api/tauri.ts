import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  DEMO_CONTEXT,
  demoBridgeResponse,
  isDemoMode,
} from "../data/demoFixture";
import type { ActiveRun, AppContext, FilePreview } from "../types";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function isAppReady(): boolean {
  return isTauriRuntime() || isDemoMode();
}

function assertTauri() {
  if (!isTauriRuntime()) {
    throw new Error(
      "当前页面不在 Tauri 桌面环境中运行，请通过 `pnpm tauri dev` 或构建后的桌面客户端启动。",
    );
  }
}

export async function getAppContext(): Promise<AppContext> {
  if (!isTauriRuntime() && isDemoMode()) return DEMO_CONTEXT;
  assertTauri();
  return invoke<AppContext>("get_app_context");
}

export async function setEnginePaths(params: {
  engineDir: string;
  configPath?: string | null;
  dataDir?: string | null;
}): Promise<AppContext> {
  if (!isTauriRuntime() && isDemoMode()) {
    return {
      ...DEMO_CONTEXT,
      engineDir: params.engineDir,
      configPath: params.configPath || null,
      dataDir: params.dataDir || null,
    };
  }
  assertTauri();
  return invoke<AppContext>("set_engine_paths", {
    engineDir: params.engineDir,
    configPath: params.configPath || null,
    dataDir: params.dataDir || null,
  });
}

export async function bridgeCall<T = unknown>(
  action: string,
  payload?: Record<string, unknown>,
): Promise<T> {
  if (!isTauriRuntime() && isDemoMode()) {
    return demoBridgeResponse(action, payload) as T;
  }
  assertTauri();
  return invoke<T>("bridge_call", {
    action,
    payload: payload ?? null,
  });
}

export async function startCliRun(params: {
  runId: string;
  label: string;
  args: string[];
  verbose?: boolean;
}): Promise<ActiveRun> {
  assertTauri();
  return invoke<ActiveRun>("start_cli_run", {
    runId: params.runId,
    label: params.label,
    args: params.args,
    verbose: params.verbose ?? false,
  });
}

export async function stopCliRun(runId: string): Promise<boolean> {
  assertTauri();
  return invoke<boolean>("stop_cli_run", { runId });
}

export async function listActiveRuns(): Promise<ActiveRun[]> {
  assertTauri();
  return invoke<ActiveRun[]>("list_active_runs");
}

export async function openPathInShell(path: string): Promise<void> {
  assertTauri();
  await invoke("open_path_in_shell", { path });
}

export async function revealInExplorer(path: string): Promise<void> {
  assertTauri();
  await invoke("reveal_in_explorer", { path });
}

export async function openExternalUrl(url: string): Promise<void> {
  assertTauri();
  await invoke("open_external_url", { url });
}

export async function readLocalFilePreview(
  path: string,
  maxBytes?: number,
): Promise<FilePreview> {
  assertTauri();
  return invoke<FilePreview>("read_local_file_preview", {
    path,
    maxBytes: maxBytes ?? null,
  });
}

export async function pickFiles(options?: {
  multiple?: boolean;
  title?: string;
  filters?: Array<{ name: string; extensions: string[] }>;
}): Promise<string[]> {
  assertTauri();
  const res = await openDialog({
    directory: false,
    multiple: options?.multiple ?? true,
    title: options?.title ?? "选择文件",
    filters: options?.filters,
  });
  if (!res) return [];
  return Array.isArray(res) ? res : [res];
}

export async function pickDirectory(title = "选择目录"): Promise<string | null> {
  assertTauri();
  const res = await openDialog({
    directory: true,
    multiple: false,
    title,
  });
  return typeof res === "string" ? res : null;
}

export async function onCliOutput(
  handler: (event: { runId: string; stream: "stdout" | "stderr"; line: string }) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<{ runId: string; stream: "stdout" | "stderr"; line: string }>(
    "cli:output",
    (e) => handler(e.payload),
  );
}

export async function onCliExit(
  handler: (event: { runId: string; code: number; success: boolean }) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<{ runId: string; code: number; success: boolean }>(
    "cli:exit",
    (e) => handler(e.payload),
  );
}

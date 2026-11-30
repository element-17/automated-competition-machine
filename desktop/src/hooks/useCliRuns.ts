import { useCallback, useEffect, useRef, useState } from "react";
import { onCliExit, onCliOutput, startCliRun, stopCliRun } from "../api/tauri";
import type { CliRunSession } from "../types";

const MAX_LINES_PER_RUN = 1500;

function nowTime() {
  return new Date().toLocaleTimeString("zh-CN", { hour12: false });
}

export function useCliRuns(onRunCompleted?: (run: { runId: string; success: boolean }) => void) {
  const [runs, setRuns] = useState<CliRunSession[]>([]);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [verbose, setVerbose] = useState(false);
  const completedCbRef = useRef(onRunCompleted);
  completedCbRef.current = onRunCompleted;

  useEffect(() => {
    let unlistenOut: (() => void) | undefined;
    let unlistenExit: (() => void) | undefined;

    onCliOutput(({ runId, stream, line }) => {
      setRuns((prev) =>
        prev.map((run) => {
          if (run.runId !== runId) return run;
          const nextLines = [
            ...run.lines,
            { stream, line, at: nowTime() },
          ];
          if (nextLines.length > MAX_LINES_PER_RUN) {
            nextLines.splice(0, nextLines.length - MAX_LINES_PER_RUN);
          }
          return { ...run, lines: nextLines };
        }),
      );
    }).then((fn) => {
      unlistenOut = fn;
    });

    onCliExit(({ runId, code, success }) => {
      setRuns((prev) =>
        prev.map((run) => {
          if (run.runId !== runId) return run;
          const nextStatus =
            run.status === "stopped"
              ? "stopped"
              : success
                ? "success"
                : "failed";
          return {
            ...run,
            status: nextStatus,
            code,
            finishedAt: nowTime(),
            lines: [
              ...run.lines,
              {
                stream: "system",
                line:
                  nextStatus === "stopped"
                    ? `任务已手动终止（退出码 ${code}）`
                    : success
                      ? "命令执行完成（退出码 0）"
                      : `命令执行结束，退出码 ${code}`,
                at: nowTime(),
              },
            ],
          };
        }),
      );
      completedCbRef.current?.({ runId, success });
    }).then((fn) => {
      unlistenExit = fn;
    });

    return () => {
      unlistenOut?.();
      unlistenExit?.();
    };
  }, []);

  const launchRun = useCallback(
    async (label: string, args: string[], options?: { verbose?: boolean }) => {
      const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const commandText = `compete ${args.join(" ")}`;
      const session: CliRunSession = {
        runId,
        label,
        command: commandText,
        status: "running",
        code: null,
        startedAt: nowTime(),
        finishedAt: null,
        lines: [
          {
            stream: "system",
            line: `启动任务：${commandText}`,
            at: nowTime(),
          },
        ],
      };
      setRuns((prev) => [session, ...prev].slice(0, 20));
      setActiveRunId(runId);
      setDrawerOpen(true);

      try {
        await startCliRun({
          runId,
          label,
          args,
          verbose: options?.verbose ?? verbose,
        });
        return runId;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setRuns((prev) =>
          prev.map((r) =>
            r.runId === runId
              ? {
                  ...r,
                  status: "failed",
                  code: -1,
                  finishedAt: nowTime(),
                  lines: [
                    ...r.lines,
                    { stream: "stderr", line: message, at: nowTime() },
                  ],
                }
              : r,
          ),
        );
        throw err;
      }
    },
    [verbose],
  );

  const stopRun = useCallback(async (runId: string) => {
    setRuns((prev) =>
      prev.map((r) =>
        r.runId === runId && r.status === "running"
          ? {
              ...r,
              status: "stopped",
              lines: [
                ...r.lines,
                { stream: "system", line: "正在终止子进程树…", at: nowTime() },
              ],
            }
          : r,
      ),
    );
    await stopCliRun(runId);
  }, []);

  const clearFinished = useCallback(() => {
    setRuns((prev) => {
      const running = prev.filter((r) => r.status === "running");
      if (running.length === 0) setActiveRunId(null);
      else if (!running.some((r) => r.runId === activeRunId)) {
        setActiveRunId(running[0]!.runId);
      }
      return running;
    });
  }, [activeRunId]);

  const runningCount = runs.filter((r) => r.status === "running").length;

  return {
    runs,
    activeRunId,
    setActiveRunId,
    drawerOpen,
    setDrawerOpen,
    verbose,
    setVerbose,
    runningCount,
    launchRun,
    stopRun,
    clearFinished,
  };
}

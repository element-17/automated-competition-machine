import { useEffect, useRef } from "react";
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Square,
  Terminal,
  Trash2,
} from "lucide-react";
import type { CliRunSession } from "../types";
import { StatusBadge } from "./StatusBadge";

interface LiveTerminalDrawerProps {
  runs: CliRunSession[];
  activeRunId: string | null;
  onSelectRun: (runId: string) => void;
  open: boolean;
  onToggleOpen: () => void;
  verbose: boolean;
  onToggleVerbose: (next: boolean) => void;
  onStopRun: (runId: string) => void;
  onClearFinished: () => void;
  onNotify: (msg: string) => void;
}

export function LiveTerminalDrawer({
  runs,
  activeRunId,
  onSelectRun,
  open,
  onToggleOpen,
  verbose,
  onToggleVerbose,
  onStopRun,
  onClearFinished,
  onNotify,
}: LiveTerminalDrawerProps) {
  const activeRun =
    runs.find((r) => r.runId === activeRunId) || runs[0] || null;
  const runningCount = runs.filter((r) => r.status === "running").length;
  const logEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      logEndRef.current?.scrollIntoView({ behavior: "instant" });
    }
  }, [open, activeRun?.lines.length, activeRun?.runId]);

  const copyLogs = async () => {
    if (!activeRun) return;
    const text = activeRun.lines
      .map((l) => `[${l.at}] [${l.stream}] ${l.line}`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      onNotify("已复制当前运行日志到剪贴板");
    } catch {
      onNotify("复制失败，请手动选中日志内容");
    }
  };

  return (
    <section
      className={`terminal-drawer ${open ? "is-open" : "is-collapsed"}`}
      aria-label="后台命令执行与实时日志"
    >
      <div className="terminal-bar">
        <button
          type="button"
          className="terminal-toggle"
          onClick={onToggleOpen}
        >
          <Terminal size={15} />
          <span>实时执行终端</span>
          {runningCount > 0 ? (
            <span className="pill-running">{runningCount} 项运行中</span>
          ) : (
            <span className="pill-muted">{runs.length} 条记录</span>
          )}
          {open ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
        </button>

        <div className="terminal-bar-actions">
          <label className="checkbox-inline" title="开启后将在日志输出模型原始返回（COMPETE_VERBOSE=1）">
            <input
              type="checkbox"
              checked={verbose}
              onChange={(e) => onToggleVerbose(e.target.checked)}
            />
            <span>原始返回 (Verbose)</span>
          </label>
          {activeRun && (
            <>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={copyLogs}
                title="复制当前日志"
              >
                <Copy size={13} />
                复制日志
              </button>
              {activeRun.status === "running" && (
                <button
                  type="button"
                  className="btn btn-danger btn-xs"
                  onClick={() => onStopRun(activeRun.runId)}
                >
                  <Square size={12} />
                  终止进程
                </button>
              )}
            </>
          )}
          {runs.some((r) => r.status !== "running") && (
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={onClearFinished}
              title="清理已结束记录"
            >
              <Trash2 size={13} />
              清理已结束
            </button>
          )}
        </div>
      </div>

      {open && (
        <div className="terminal-body">
          {runs.length === 0 ? (
            <div className="terminal-empty">
              暂无执行中的后台 CLI 命令。点击任意「发现赛事」「审核队列」「启动制作」「测试 Agent」或「执行交付」操作，实时输出将在此流式展示。
            </div>
          ) : (
            <div className="terminal-split">
              <aside className="terminal-sessions scroller">
                {runs.map((run) => (
                  <button
                    key={run.runId}
                    type="button"
                    className={`terminal-session-item ${
                      activeRun?.runId === run.runId ? "is-active" : ""
                    }`}
                    onClick={() => onSelectRun(run.runId)}
                  >
                    <div className="terminal-session-top">
                      <span className="terminal-session-label">{run.label}</span>
                      <StatusBadge value={run.status} />
                    </div>
                    <div className="terminal-session-meta">
                      <span>{run.startedAt}</span>
                      <span>{run.lines.length} 行</span>
                    </div>
                  </button>
                ))}
              </aside>
              <div className="terminal-output scroller">
                {activeRun && (
                  <>
                    <div className="terminal-cmd-header">
                      <code>{activeRun.command}</code>
                      {activeRun.finishedAt && (
                        <span>
                          结束于 {activeRun.finishedAt}（退出码 {activeRun.code}）
                        </span>
                      )}
                    </div>
                    <div className="terminal-lines">
                      {activeRun.lines.map((item, idx) => (
                        <div
                          key={idx}
                          className={`terminal-line line-${item.stream}`}
                        >
                          <span className="line-time">{item.at}</span>
                          <span className="line-text">{item.line}</span>
                        </div>
                      ))}
                      <div ref={logEndRef} />
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

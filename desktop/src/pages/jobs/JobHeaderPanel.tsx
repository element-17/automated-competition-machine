import { useRef } from "react";
import { Coins, FolderOpen, Pause, Play, Send, Square } from "lucide-react";
import { openPathInShell } from "../../api/tauri";
import { LiquidGlassSurface } from "../../components/LiquidGlassSurface";
import {
  MetricTile,
  buildRatioTicks,
  buildSegmentedTicks,
} from "../../components/MetricTile";
import { StatusBadge } from "../../components/StatusBadge";
import { AlertBanner } from "../../components/ui";
import type { JobDetailData } from "../../types";

interface JobHeaderPanelProps {
  detail: JobDetailData;
  onControl: (action: "job_pause" | "job_stop") => void;
  onResume: () => void;
  onOpenBudget: () => void;
  onDeliverJob: (jobId: string) => void;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
}

export function JobHeaderPanel({
  detail,
  onControl,
  onResume,
  onOpenBudget,
  onDeliverJob,
  onNotify,
}: JobHeaderPanelProps) {
  const headerActionsRef = useRef<HTMLDivElement | null>(null);
  const budgetRatio = detail.job.calls / Math.max(1, detail.job.maxCalls);

  return (
    <div className="panel">
      <div className="panel-header">
        <div style={{ minWidth: 0 }}>
          <div className="btn-group" style={{ marginBlockEnd: 4 }}>
            <StatusBadge value={detail.job.state} />
            <span className="chip mono">{detail.job.id}</span>
            <span className="chip">{detail.job.kind}</span>
          </div>
          <h2 className="panel-title">{detail.competition.title}</h2>
        </div>

        <div ref={headerActionsRef} className="btn-group">
          {!["completed", "stopped"].includes(detail.job.state) && (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onControl("job_pause")}
              >
                <Pause size={14} />
                暂停
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => onControl("job_stop")}
              >
                <Square size={14} />
                停止
              </button>
            </>
          )}
          {["paused", "failed", "pending"].includes(detail.job.state) && (
            <button
              type="button"
              className="btn btn-success btn-sm"
              onClick={onResume}
            >
              <Play size={14} />
              恢复继续
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onOpenBudget}
          >
            <Coins size={14} />
            调整预算
          </button>
          <LiquidGlassSurface
            variant="accent"
            padding="6px 14px"
            cornerRadius={999}
            elasticity={0.18}
            mouseContainer={headerActionsRef}
            onClick={() => onDeliverJob(detail.job.id)}
          >
            <Send size={14} strokeWidth={1.6} />
            <span>交付作品</span>
          </LiquidGlassSurface>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() =>
              openPathInShell(detail.view.folder).catch((e) =>
                onNotify(e instanceof Error ? e.message : String(e), "error"),
              )
            }
          >
            <FolderOpen size={14} />
            打开目录
          </button>
        </div>
      </div>

      {detail.control && (
        <AlertBanner tone="warn">
          待生效控制指令：<strong>{detail.control.action}</strong>（提交于{" "}
          {detail.control.requestedAt.slice(0, 19).replace("T", " ")}）
        </AlertBanner>
      )}

      {detail.job.error && (
        <AlertBanner tone="danger" title="任务中断原因：">
          {detail.job.error}
        </AlertBanner>
      )}

      {detail.view.progress && (
        <AlertBanner tone="info" title="最近进度记录：">
          {detail.view.progress.stage} · {detail.view.progress.action}
          {detail.view.progress.round !== undefined
            ? ` | 第 ${detail.view.progress.round}/${detail.view.progress.maxRounds ?? "?"} 轮`
            : ""}
          {detail.view.progress.elapsedSeconds !== undefined
            ? ` | 已耗时 ${detail.view.progress.elapsedSeconds}s`
            : ""}
          <span className="muted-text" style={{ marginInlineStart: 8 }}>
            ({detail.view.progress.at.slice(0, 19).replace("T", " ")})
          </span>
        </AlertBanner>
      )}

      <div className="tiles-grid" style={{ marginBlockEnd: 0 }}>
        <MetricTile
          label="预算消耗"
          meta={`${Math.round(budgetRatio * 100)}%`}
          value={detail.job.calls}
          suffix={`/ ${detail.job.maxCalls}`}
          ticks={buildRatioTicks(
            budgetRatio,
            budgetRatio > 0.85 ? "var(--warn)" : "var(--accent)",
            18,
            0.85,
          )}
          footLeft="模型单位"
          footRight={
            <b>{Math.max(0, detail.job.maxCalls - detail.job.calls)} 剩余</b>
          }
        />
        <MetricTile
          label="投稿候选"
          meta={detail.view.manifest}
          value={detail.view.quality.passed}
          suffix={`/ ${detail.view.quality.deliverables}`}
          ticks={buildRatioTicks(
            detail.view.quality.deliverables > 0
              ? detail.view.quality.passed / detail.view.quality.deliverables
              : 0,
            "var(--up)",
            18,
          )}
          footLeft="交付物清单"
          footRight={
            <b>
              {detail.view.quality.acceptanceRate !== null
                ? `${Math.round(detail.view.quality.acceptanceRate * 100)}%`
                : "—"}
            </b>
          }
        />
        <MetricTile
          label="规则实测"
          meta={`返工 ${detail.view.quality.reworkAttempts}`}
          value={detail.view.quality.passedChecks}
          suffix="通过"
          ticks={buildSegmentedTicks(
            [
              { count: detail.view.quality.passedChecks, color: "var(--up)" },
              {
                count: detail.view.quality.unverifiedChecks,
                color: "var(--warn)",
              },
              {
                count: detail.view.quality.failedChecks,
                color: "var(--down)",
              },
            ],
            18,
          )}
          footLeft={`待核 ${detail.view.quality.unverifiedChecks}`}
          footRight={
            <span
              style={{
                color:
                  detail.view.quality.failedChecks > 0
                    ? "var(--down)"
                    : "var(--muted)",
              }}
            >
              失败 {detail.view.quality.failedChecks}
            </span>
          }
        />
        <MetricTile
          label="模型调用"
          meta={
            detail.view.modelMetrics
              ? `${(detail.view.modelMetrics.durationMs / 1000).toFixed(0)}s`
              : "—"
          }
          value={
            detail.view.modelMetrics ? detail.view.modelMetrics.calls : "—"
          }
          suffix="次"
          ticks={buildSegmentedTicks(
            detail.view.modelMetrics
              ? [
                  {
                    count: detail.view.modelMetrics.success,
                    color: "var(--up)",
                  },
                  {
                    count: detail.view.modelMetrics.failure,
                    color: "var(--down)",
                  },
                ]
              : [],
            18,
          )}
          footLeft={
            detail.view.modelMetrics
              ? `成功 ${detail.view.modelMetrics.success}`
              : "无调用日志"
          }
          footRight={
            detail.view.modelMetrics
              ? `失败 ${detail.view.modelMetrics.failure}`
              : "—"
          }
        />
      </div>
    </div>
  );
}

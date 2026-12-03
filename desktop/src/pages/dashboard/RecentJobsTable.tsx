import { ArrowUpRight } from "lucide-react";
import { TickBar, buildRatioTicks } from "../../components/MetricTile";
import { StatusBadge } from "../../components/StatusBadge";
import { EmptyState, Panel } from "../../components/ui";
import type { RecentJob } from "../../types";

interface RecentJobsTableProps {
  jobs: RecentJob[];
  onNavigate: (page: string, opts?: { jobId?: string }) => void;
}

export function RecentJobsTable({ jobs, onNavigate }: RecentJobsTableProps) {
  return (
    <Panel
      flushBottom
      title="最近任务"
      meta={`${jobs.length} 条`}
      actions={
        <button
          type="button"
          className="btn btn-ghost btn-xs"
          onClick={() => onNavigate("jobs")}
        >
          全部任务
          <ArrowUpRight size={13} strokeWidth={1.5} />
        </button>
      }
    >
      {jobs.length === 0 ? (
        <EmptyState>
          <p>暂无任务记录。</p>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => onNavigate("queue")}
          >
            前往发现赛事
          </button>
        </EmptyState>
      ) : (
        <div className="table-wrap is-embedded">
          <table className="data-table">
            <thead>
              <tr>
                <th>赛事名称</th>
                <th>状态</th>
                <th>阶段</th>
                <th style={{ width: 170 }}>预算消耗</th>
                <th className="num">更新时间</th>
                <th className="num">操作</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((job) => {
                const ratio = job.calls / Math.max(1, job.maxCalls);
                const barColor =
                  job.state === "failed"
                    ? "var(--down)"
                    : ratio > 0.85
                      ? "var(--warn)"
                      : "var(--accent)";
                return (
                  <tr key={job.id}>
                    <td>
                      <div className="cell-title">{job.competitionTitle}</div>
                      <div className="cell-sub mono">
                        {job.kind} · {job.id.slice(0, 10)}
                      </div>
                    </td>
                    <td>
                      <StatusBadge value={job.state} />
                    </td>
                    <td className="muted-text">
                      {job.progress
                        ? `${job.progress.stage} · ${job.progress.action}`
                        : job.error
                          ? job.error.slice(0, 38)
                          : "—"}
                    </td>
                    <td>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                        }}
                      >
                        <div style={{ flex: 1 }}>
                          <TickBar
                            compact
                            segments={buildRatioTicks(ratio, barColor, 16)}
                          />
                        </div>
                        <span
                          className="muted-text tabular"
                          style={{ fontSize: 12 }}
                        >
                          {job.calls}/{job.maxCalls}
                        </span>
                      </div>
                    </td>
                    <td className="num muted-text tabular">
                      {job.updatedAt.slice(5, 16).replace("T", " ")}
                    </td>
                    <td className="num">
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => onNavigate("jobs", { jobId: job.id })}
                      >
                        验收
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

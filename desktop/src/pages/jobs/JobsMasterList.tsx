import { RefreshCw } from "lucide-react";
import { TickBar, buildRatioTicks } from "../../components/MetricTile";
import { StatusBadge } from "../../components/StatusBadge";
import { EmptyState } from "../../components/ui";
import type { RecentJob } from "../../types";

interface JobsMasterListProps {
  jobs: RecentJob[];
  selectedJobId: string | null;
  loading: boolean;
  onSelect: (jobId: string) => void;
  onRefresh: () => void;
}

export function JobsMasterList({
  jobs,
  selectedJobId,
  loading,
  onSelect,
  onRefresh,
}: JobsMasterListProps) {
  return (
    <aside
      className="list-stack scroller"
      style={{ maxHeight: "calc(100vh - 150px)", overflowY: "auto" }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 4px 4px",
        }}
      >
        <span className="muted-text">任务列表 · {jobs.length}</span>
        <button
          type="button"
          className="icon-btn"
          aria-label="刷新任务"
          title="刷新任务"
          onClick={onRefresh}
          disabled={loading}
        >
          <RefreshCw size={14} strokeWidth={1.5} />
        </button>
      </div>
      {jobs.length === 0 ? (
        <EmptyState>暂无任务记录。</EmptyState>
      ) : (
        jobs.map((job) => {
          const ratio = job.calls / Math.max(1, job.maxCalls);
          const barColor =
            job.state === "failed"
              ? "var(--down)"
              : ratio > 0.85
                ? "var(--warn)"
                : "var(--accent)";
          return (
            <button
              key={job.id}
              type="button"
              className={`list-card ${
                selectedJobId === job.id ? "is-selected" : ""
              }`}
              onClick={() => onSelect(job.id)}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 8,
                  alignItems: "center",
                }}
              >
                <StatusBadge value={job.state} />
                <span className="muted-text tabular" style={{ fontSize: 11.5 }}>
                  {job.updatedAt.slice(5, 16).replace("T", " ")}
                </span>
              </div>
              <div className="cell-title">{job.competitionTitle}</div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: 11.5,
                  color: "var(--muted)",
                }}
              >
                <span className="mono">
                  {job.kind} · {job.id.slice(0, 8)}
                </span>
                <span className="tabular">
                  {job.calls}/{job.maxCalls}
                </span>
              </div>
              <TickBar compact segments={buildRatioTicks(ratio, barColor, 24)} />
            </button>
          );
        })
      )}
    </aside>
  );
}

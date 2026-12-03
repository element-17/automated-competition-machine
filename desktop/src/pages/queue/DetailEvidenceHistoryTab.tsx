import { StatusBadge } from "../../components/StatusBadge";
import { EmptyState } from "../../components/ui";
import type { CompetitionDetailData } from "../../types";

export function DetailEvidenceTab({
  evidence,
}: {
  evidence: CompetitionDetailData["evidence"];
}) {
  return (
    <div className="list-stack">
      {evidence.length === 0 ? (
        <EmptyState>暂未保存证据正文。</EmptyState>
      ) : (
        evidence.map((ev) => (
          <div key={ev.id} className="panel" style={{ marginBlockEnd: 0 }}>
            <div className="panel-header" style={{ marginBlockEnd: 6 }}>
              <div>
                <strong>{ev.title}</strong>
                <span className="chip" style={{ marginInlineStart: 8 }}>
                  {ev.kind} · {ev.chars} 字
                </span>
              </div>
              <span className="muted-text tabular">
                {ev.fetchedAt.slice(0, 19).replace("T", " ")}
              </span>
            </div>
            <div className="cell-sub" style={{ marginBlockEnd: 6 }}>
              {ev.url}
            </div>
            <div className="muted-text" style={{ whiteSpace: "pre-wrap" }}>
              {ev.excerpt}
              {ev.chars > 800 ? "…" : ""}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

export function DetailHistoryTab({
  detail,
  onOpenJob,
}: {
  detail: CompetitionDetailData;
  onOpenJob: (jobId: string) => void;
}) {
  return (
    <div className="grid-2">
      <div className="panel">
        <h3 className="panel-title" style={{ marginBlockEnd: 10 }}>
          关联任务 ({detail.jobs.length})
        </h3>
        {detail.jobs.length === 0 ? (
          <div className="muted-text">尚无关联任务。</div>
        ) : (
          <div className="list-stack">
            {detail.jobs.map((j) => (
              <div key={j.id} className="file-row">
                <div>
                  <div className="btn-group">
                    <StatusBadge value={j.state} />
                    <strong>{j.kind}</strong>
                    <span className="muted-text tabular">
                      预算 {j.calls}/{j.maxCalls}
                    </span>
                  </div>
                  <div className="cell-sub mono">{j.id}</div>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => onOpenJob(j.id)}
                >
                  打开验收
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="panel">
        <h3 className="panel-title" style={{ marginBlockEnd: 10 }}>
          审核历史 ({detail.reviewHistory.length})
        </h3>
        {detail.reviewHistory.length === 0 ? (
          <div className="muted-text">尚无审核历史记录。</div>
        ) : (
          <div className="list-stack">
            {detail.reviewHistory.map((h) => (
              <div key={h.id} className="file-row">
                <div>
                  <div className="btn-group">
                    <StatusBadge value={h.decision} />
                    <span className="muted-text">{h.reviewer}</span>
                    <span className="muted-text tabular">
                      {String(h.reviewedAt || "")
                        .slice(0, 19)
                        .replace("T", " ")}
                    </span>
                  </div>
                  <div style={{ marginBlockStart: 4 }}>{h.reason}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {detail.auditEvents.length > 0 && (
        <div className="panel field-full">
          <h3 className="panel-title" style={{ marginBlockEnd: 10 }}>
            审计与血缘事件 ({detail.auditEvents.length})
          </h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>时间</th>
                  <th>阶段</th>
                  <th>事件</th>
                  <th>状态</th>
                  <th>执行者</th>
                </tr>
              </thead>
              <tbody>
                {detail.auditEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td className="tabular muted-text">
                      {ev.createdAt.slice(0, 19).replace("T", " ")}
                    </td>
                    <td>{ev.stage}</td>
                    <td>{ev.event}</td>
                    <td>
                      <StatusBadge value={ev.status} />
                    </td>
                    <td>{ev.actor || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

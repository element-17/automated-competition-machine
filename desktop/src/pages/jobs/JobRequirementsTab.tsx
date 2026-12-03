import { StatusBadge } from "../../components/StatusBadge";
import { EmptyState } from "../../components/ui";
import type { JobDetailData } from "../../types";

export function JobRequirementsTab({
  requirements,
}: {
  requirements: JobDetailData["view"]["requirements"];
}) {
  return (
    <div className="list-stack">
      {requirements.length === 0 ? (
        <EmptyState>尚无规则实测记录（requirements.json）。</EmptyState>
      ) : (
        requirements.map((req, idx) => (
          <div key={idx} className="panel" style={{ marginBlockEnd: 0 }}>
            <h3 className="panel-title" style={{ marginBlockEnd: 10 }}>
              交付物 #{req.deliverable} · {req.type}
            </h3>
            <div className="list-stack">
              {req.checks.map((c, ci) => (
                <div key={ci} className="file-row">
                  <div style={{ minWidth: 0 }}>
                    <div className="btn-group">
                      <StatusBadge value={c.status} />
                      <strong>{c.id}</strong>
                      {c.requirement && (
                        <span className="muted-text">
                          要求：{c.requirement}
                        </span>
                      )}
                      {c.actual !== undefined && (
                        <span className="chip tabular">
                          实测：{c.actual} {c.unit || ""}
                        </span>
                      )}
                    </div>
                    {c.details.length > 0 && (
                      <div className="cell-sub" style={{ marginBlockStart: 4 }}>
                        {c.details.join("；")}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

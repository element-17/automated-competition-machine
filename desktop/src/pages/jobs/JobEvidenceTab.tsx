import { StatusBadge } from "../../components/StatusBadge";
import type { JobDetailData } from "../../types";

export function JobEvidenceTab({ detail }: { detail: JobDetailData }) {
  return (
    <div className="list-stack">
      <div className="panel" style={{ marginBlockEnd: 0 }}>
        <h3 className="panel-title" style={{ marginBlockEnd: 8 }}>
          验收视图摘要
        </h3>
        <ul style={{ margin: 0, paddingInlineStart: 18 }}>
          {detail.summaryLines.map((line, i) => (
            <li key={i} style={{ marginBlockEnd: 4 }}>
              {line}
            </li>
          ))}
        </ul>
      </div>

      {detail.view.candidates.length > 0 && (
        <div className="panel" style={{ marginBlockEnd: 0 }}>
          <h3 className="panel-title" style={{ marginBlockEnd: 8 }}>
            自主选题候选与检索证据 ({detail.view.candidates.length})
          </h3>
          <div className="list-stack">
            {detail.view.candidates.map((c) => (
              <div key={c.candidate} className="file-row">
                <div>
                  <strong>
                    候选 #{c.candidate}：{c.title}
                  </strong>
                  <div className="cell-sub">
                    检索词：{c.query} · 状态：{c.searchStatus} · 关联来源{" "}
                    {c.sources.length} 条
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {detail.view.reuse.length > 0 && (
        <div className="panel" style={{ marginBlockEnd: 0 }}>
          <h3 className="panel-title" style={{ marginBlockEnd: 8 }}>
            文本相似线索 (text-reuse.json)
          </h3>
          <div className="list-stack">
            {detail.view.reuse.map((ru, idx) => (
              <div key={idx} className="file-row">
                <div>
                  <div className="btn-group">
                    <strong>
                      {ru.taskId} 第 {ru.round} 轮
                    </strong>
                    <StatusBadge value={ru.report.status} />
                    <span className="chip tabular">
                      覆盖率 {(ru.report.coverage * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="cell-sub">{ru.report.reason}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {detail.view.resume.length > 0 && (
        <div className="panel" style={{ marginBlockEnd: 0 }}>
          <h3 className="panel-title" style={{ marginBlockEnd: 8 }}>
            断点恢复核验记录 (resume-checks.json)
          </h3>
          <div className="list-stack">
            {detail.view.resume.map((rs, idx) => (
              <div key={idx} className="file-row">
                <span className="mono">{rs.id}</span>
                <span className="muted-text">
                  {rs.reused ? "复用已验收成果" : "重新执行"}
                  {rs.reason ? ` · ${rs.reason}` : ""}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

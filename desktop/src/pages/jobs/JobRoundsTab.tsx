import { Eye, Image as ImageIcon } from "lucide-react";
import { StatusBadge } from "../../components/StatusBadge";
import { AlertBanner, EmptyState, FileRow, KvItem } from "../../components/ui";
import type { JobDetailData } from "../../types";

interface JobRoundsTabProps {
  rounds: JobDetailData["view"]["rounds"];
  onPreviewFile: (path: string) => void;
}

export function JobRoundsTab({ rounds, onPreviewFile }: JobRoundsTabProps) {
  return (
    <div className="list-stack">
      {rounds.length === 0 ? (
        <EmptyState>尚无逐轮制作与评审记录。</EmptyState>
      ) : (
        rounds.map((r, idx) => (
          <div key={idx} className="panel" style={{ marginBlockEnd: 0 }}>
            <div className="panel-header" style={{ marginBlockEnd: 8 }}>
              <div className="btn-group">
                <strong>
                  任务 {r.taskId} · 第 {r.round} 轮
                </strong>
                <StatusBadge value={r.review} />
              </div>
            </div>

            {r.issues.length > 0 && (
              <AlertBanner tone="warn" title="评审 / 排版指出问题：">
                <ul style={{ margin: "4px 0 0", paddingInlineStart: 18 }}>
                  {r.issues.map((iss, ii) => (
                    <li key={ii}>{iss}</li>
                  ))}
                </ul>
              </AlertBanner>
            )}

            {r.layout && (
              <div className="kv-grid" style={{ marginBlockEnd: 10 }}>
                <KvItem
                  label="渲染页数"
                  tabular
                  value={`共 ${r.layout.totalPages ?? "未知"} 页 · 已检 ${r.layout.checkedPages.length} 页 · 失败 ${r.layout.failedPages.length} 页`}
                />
                <KvItem
                  label="检查完整性"
                  value={`${r.layout.complete ? "完整" : "不完整"} · 文字覆盖：${r.layout.textCoverage}`}
                />
              </div>
            )}

            {r.browser && (
              <div style={{ marginBlockEnd: 10 }}>
                <div className="btn-group" style={{ marginBlockEnd: 6 }}>
                  <span className="kv-label">隔离浏览器交互验收：</span>
                  <StatusBadge value={r.browser.status} />
                </div>
                {r.browser.screenshots && r.browser.screenshots.length > 0 && (
                  <div className="screenshot-grid">
                    {r.browser.screenshots.map((shot, si) => (
                      <div key={si} className="screenshot-card">
                        <div className="file-path">
                          {shot.split(/[\\/]/).pop()}
                        </div>
                        <button
                          type="button"
                          className="btn btn-secondary btn-xs"
                          onClick={() => onPreviewFile(shot)}
                        >
                          <ImageIcon size={13} />
                          查看截图
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {r.artifactPaths.length > 0 && (
              <div className="list-stack" style={{ marginBlockStart: 8 }}>
                {r.artifactPaths.map((p, pi) => (
                  <FileRow
                    key={pi}
                    path={p}
                    actions={
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => onPreviewFile(p)}
                      >
                        <Eye size={13} />
                        预览
                      </button>
                    }
                  />
                ))}
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}

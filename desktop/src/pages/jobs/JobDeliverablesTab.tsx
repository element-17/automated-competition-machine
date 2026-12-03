import { Eye, FolderOpen } from "lucide-react";
import { openPathInShell, revealInExplorer } from "../../api/tauri";
import { StatusBadge } from "../../components/StatusBadge";
import { AlertBanner, EmptyState, FileRow } from "../../components/ui";
import type { JobDetailData } from "../../types";

interface JobDeliverablesTabProps {
  detail: JobDetailData;
  onPreviewFile: (path: string) => void;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
}

export function JobDeliverablesTab({
  detail,
  onPreviewFile,
  onNotify,
}: JobDeliverablesTabProps) {
  const safeReveal = (filePath: string) => {
    revealInExplorer(filePath).catch((e) =>
      onNotify(e instanceof Error ? e.message : String(e), "error"),
    );
  };

  const safeOpen = (filePath: string) => {
    openPathInShell(filePath).catch((e) =>
      onNotify(e instanceof Error ? e.message : String(e), "error"),
    );
  };

  return (
    <div className="list-stack">
      {detail.deliverableFiles.bundleZipPath && (
        <div className="panel" style={{ marginBlockEnd: 0 }}>
          <div className="panel-header" style={{ marginBlockEnd: 8 }}>
            <h3 className="panel-title">最终提交包 (Final Bundle)</h3>
          </div>
          <FileRow
            path={detail.deliverableFiles.bundleZipPath}
            actions={
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() =>
                    safeReveal(detail.deliverableFiles.bundleZipPath!)
                  }
                >
                  <FolderOpen size={13} />
                  定位
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  onClick={() =>
                    safeOpen(detail.deliverableFiles.bundleZipPath!)
                  }
                >
                  打开
                </button>
              </>
            }
          />
        </div>
      )}

      {detail.view.deliverables.length === 0 ? (
        <EmptyState>
          尚未产生正式交付物清单（manifest：{detail.view.manifest}）。
        </EmptyState>
      ) : (
        detail.view.deliverables.map((d, idx) => (
          <div
            key={d.id || idx}
            className="panel"
            style={{ marginBlockEnd: 0 }}
          >
            <div className="panel-header" style={{ marginBlockEnd: 8 }}>
              <div className="btn-group">
                <strong>{d.title || d.type}</strong>
                <StatusBadge value={d.status} />
                {d.rounds !== undefined && (
                  <span className="chip">共 {d.rounds} 轮</span>
                )}
              </div>
            </div>
            {d.gaps.length > 0 && (
              <AlertBanner tone="warn" title="待补资料 / 风险提示：">
                <ul style={{ margin: "4px 0 0", paddingInlineStart: 18 }}>
                  {d.gaps.map((g, gi) => (
                    <li key={gi}>{g}</li>
                  ))}
                </ul>
              </AlertBanner>
            )}
            <div className="list-stack">
              {d.artifactPaths.map((fp, fi) => (
                <FileRow
                  key={fi}
                  path={fp}
                  actions={
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => onPreviewFile(fp)}
                      >
                        <Eye size={13} />
                        预览
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => safeReveal(fp)}
                      >
                        <FolderOpen size={13} />
                      </button>
                    </>
                  }
                />
              ))}
            </div>
          </div>
        ))
      )}

      {detail.artifacts.length > 0 && (
        <div className="panel" style={{ marginBlockEnd: 0 }}>
          <h3 className="panel-title" style={{ marginBlockEnd: 10 }}>
            登记的全部产物文件 ({detail.artifacts.length})
          </h3>
          <div className="list-stack">
            {detail.artifacts.map((a) => (
              <FileRow
                key={a.id}
                actions={
                  <>
                    <button
                      type="button"
                      className="btn btn-secondary btn-xs"
                      onClick={() => onPreviewFile(a.path)}
                    >
                      预览
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => safeReveal(a.path)}
                    >
                      定位
                    </button>
                  </>
                }
              >
                <div style={{ minWidth: 0 }}>
                  <span className="chip" style={{ marginInlineEnd: 8 }}>
                    {a.kind}
                  </span>
                  <span className="file-path">{a.path}</span>
                </div>
              </FileRow>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

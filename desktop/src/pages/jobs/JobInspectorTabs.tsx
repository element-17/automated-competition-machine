import type React from "react";
import { Eye, FolderOpen, Image as ImageIcon } from "lucide-react";
import { openPathInShell, revealInExplorer } from "../../api/tauri";
import { StatusBadge } from "../../components/StatusBadge";
import type { JobDetailData } from "../../types";

export type InspectorTab = "deliverables" | "requirements" | "rounds" | "evidence";

interface JobInspectorTabsProps {
  tab: InspectorTab;
  detail: JobDetailData;
  onPreviewFile: (path: string) => void;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
}

export function JobInspectorTabs({
  tab,
  detail,
  onPreviewFile,
  onNotify,
}: JobInspectorTabsProps) {
  if (tab === "deliverables") {
    return (
      <div className="list-stack">
        {detail.deliverableFiles.bundleZipPath && (
          <div className="panel" style={{ marginBlockEnd: 0 }}>
            <div className="panel-header" style={{ marginBlockEnd: 8 }}>
              <h3 className="panel-title">最终提交包 (Final Bundle)</h3>
            </div>
            <div className="file-row">
              <span className="file-path">
                {detail.deliverableFiles.bundleZipPath}
              </span>
              <div className="btn-group">
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() =>
                    revealInExplorer(
                      detail.deliverableFiles.bundleZipPath!,
                    ).catch((e) =>
                      onNotify(
                        e instanceof Error ? e.message : String(e),
                        "error",
                      ),
                    )
                  }
                >
                  <FolderOpen size={13} />
                  定位
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  onClick={() =>
                    openPathInShell(
                      detail.deliverableFiles.bundleZipPath!,
                    ).catch((e) =>
                      onNotify(
                        e instanceof Error ? e.message : String(e),
                        "error",
                      ),
                    )
                  }
                >
                  打开
                </button>
              </div>
            </div>
          </div>
        )}

        {detail.view.deliverables.length === 0 ? (
          <div className="empty-state">
            尚未产生正式交付物清单（manifest：{detail.view.manifest}）。
          </div>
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
                <div className="alert alert-warn">
                  <strong>待补资料 / 风险提示：</strong>
                  <ul style={{ margin: "4px 0 0", paddingInlineStart: 18 }}>
                    {d.gaps.map((g, gi) => (
                      <li key={gi}>{g}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="list-stack">
                {d.artifactPaths.map((fp, fi) => (
                  <div key={fi} className="file-row">
                    <span className="file-path">{fp}</span>
                    <div className="btn-group">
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
                        onClick={() =>
                          revealInExplorer(fp).catch((e) =>
                            onNotify(
                              e instanceof Error ? e.message : String(e),
                              "error",
                            ),
                          )
                        }
                      >
                        <FolderOpen size={13} />
                      </button>
                    </div>
                  </div>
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
                <div key={a.id} className="file-row">
                  <div style={{ minWidth: 0 }}>
                    <span className="chip" style={{ marginInlineEnd: 8 }}>
                      {a.kind}
                    </span>
                    <span className="file-path">{a.path}</span>
                  </div>
                  <div className="btn-group">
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
                      onClick={() =>
                        revealInExplorer(a.path).catch((e) =>
                          onNotify(
                            e instanceof Error ? e.message : String(e),
                            "error",
                          ),
                        )
                      }
                    >
                      定位
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (tab === "requirements") {
    return (
      <div className="list-stack">
        {detail.view.requirements.length === 0 ? (
          <div className="empty-state">尚无规则实测记录（requirements.json）。</div>
        ) : (
          detail.view.requirements.map((req, idx) => (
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

  if (tab === "rounds") {
    return (
      <div className="list-stack">
        {detail.view.rounds.length === 0 ? (
          <div className="empty-state">尚无逐轮制作与评审记录。</div>
        ) : (
          detail.view.rounds.map((r, idx) => (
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
                <div className="alert alert-warn">
                  <strong>评审 / 排版指出问题：</strong>
                  <ul style={{ margin: "4px 0 0", paddingInlineStart: 18 }}>
                    {r.issues.map((iss, ii) => (
                      <li key={ii}>{iss}</li>
                    ))}
                  </ul>
                </div>
              )}

              {r.layout && (
                <div className="kv-grid" style={{ marginBlockEnd: 10 }}>
                  <div className="kv-item">
                    <span className="kv-label">渲染页数</span>
                    <span className="kv-value tabular">
                      共 {r.layout.totalPages ?? "未知"} 页 · 已检{" "}
                      {r.layout.checkedPages.length} 页 · 失败{" "}
                      {r.layout.failedPages.length} 页
                    </span>
                  </div>
                  <div className="kv-item">
                    <span className="kv-label">检查完整性</span>
                    <span className="kv-value">
                      {r.layout.complete ? "完整" : "不完整"} · 文字覆盖：
                      {r.layout.textCoverage}
                    </span>
                  </div>
                </div>
              )}

              {r.browser && (
                <div style={{ marginBlockEnd: 10 } as React.CSSProperties}>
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
                    <div key={pi} className="file-row">
                      <span className="file-path">{p}</span>
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => onPreviewFile(p)}
                      >
                        <Eye size={13} />
                        预览
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    );
  }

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

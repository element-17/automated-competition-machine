import { useEffect, useState } from "react";
import { CheckCircle, FileUp } from "lucide-react";
import { bridgeCall, pickFiles } from "../../api/tauri";
import { ModalDialog } from "../../components/ModalDialog";
import { StatusBadge } from "../../components/StatusBadge";
import type { CompetitionDetailData } from "../../types";

type DetailTab = "overview" | "brief" | "evidence" | "history";

interface CompetitionDetailModalProps {
  selectedId: string | null;
  detail: CompetitionDetailData | null;
  detailLoading: boolean;
  onClose: () => void;
  onReload: (id: string) => Promise<void>;
  onLaunchCli: (label: string, args: string[]) => Promise<unknown>;
  onOpenProduce: () => void;
  onOpenJob: (jobId: string) => void;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
}

export function CompetitionDetailModal({
  selectedId,
  detail,
  detailLoading,
  onClose,
  onReload,
  onLaunchCli,
  onOpenProduce,
  onOpenJob,
  onNotify,
}: CompetitionDetailModalProps) {
  const [detailTab, setDetailTab] = useState<DetailTab>("overview");
  const [decision, setDecision] = useState<"valid" | "needs_review" | "invalid">("valid");
  const [decisionReason, setDecisionReason] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const [editUrl, setEditUrl] = useState("");

  useEffect(() => {
    setDetailTab("overview");
  }, [selectedId]);

  useEffect(() => {
    if (!detail) return;
    setEditTitle(detail.competition.title || "");
    setEditUrl(detail.competition.url || "");
    setDecision(
      detail.queueItem?.reviewStatus === "invalid"
        ? "invalid"
        : detail.queueItem?.reviewStatus === "needs_review"
          ? "needs_review"
          : "valid",
    );
    setDecisionReason(detail.queueItem?.reviewReason || "");
  }, [detail]);

  const handleManualDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    try {
      await bridgeCall("queue_decision", {
        id: selectedId,
        decision,
        reason: decisionReason.trim() || "人工核实通过",
      });
      onNotify("人工审核结论已保存", "success");
      await onReload(selectedId);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleEditSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    try {
      await bridgeCall("queue_edit", {
        id: selectedId,
        title: editTitle,
        url: editUrl,
      });
      onNotify("已更新赛事名称与网址（审核状态已重置为未审核）", "success");
      await onReload(selectedId);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleImportMaterials = async () => {
    if (!selectedId) return;
    try {
      const files = await pickFiles({
        multiple: true,
        title: "选择补充资料文件（txt / md / docx / pdf）",
        filters: [{ name: "支持文档", extensions: ["txt", "md", "docx", "pdf"] }],
      });
      if (!files.length) return;
      const res = await bridgeCall<{
        imported: Array<{ name: string; chars: number }>;
      }>("import_materials", {
        competitionId: selectedId,
        files,
      });
      onNotify(
        `已导入 ${res.imported.length} 份用户资料（共 ${res.imported.reduce((a, b) => a + b.chars, 0)} 字）`,
        "success",
      );
      await onReload(selectedId);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleReEnqueue = async (id: string, redo: boolean) => {
    try {
      await bridgeCall("queue_enqueue", { id, redo });
      onNotify(redo ? "已重新加入队列（重做模式）" : "已加入队列", "success");
      await onReload(id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  return (
    <ModalDialog
      open={Boolean(selectedId)}
      onClose={onClose}
      title={detail?.competition.title || "赛事详情"}
      subtitle={detail?.competition.url}
      size="xl"
    >
      {detailLoading && !detail && (
        <div className="empty-state">正在读取赛事档案与证据…</div>
      )}
      {detail && (
        <>
          <div className="toolbar" style={{ marginBlockEnd: 10 }}>
            <div className="btn-group">
              {detail.queueItem && (
                <>
                  <StatusBadge value={detail.queueItem.state} />
                  <StatusBadge value={detail.queueItem.reviewStatus} />
                </>
              )}
            </div>
            <div className="btn-group">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleImportMaterials}
              >
                <FileUp size={14} />
                导入补充资料 (materials)
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  onLaunchCli(`研究：${detail.competition.title.slice(0, 18)}`, [
                    "research",
                    detail.competition.id,
                  ])
                }
              >
                单独研究 (research)
              </button>
              {detail.competition.brief && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={onOpenProduce}
                >
                  手动制作 (produce)
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => handleReEnqueue(detail.competition.id, true)}
              >
                重新入队 (--redo)
              </button>
            </div>
          </div>

          <div className="tablist" role="tablist" aria-label="赛事详情视图">
            <button
              type="button"
              role="tab"
              className="tab-btn"
              aria-selected={detailTab === "overview"}
              onClick={() => setDetailTab("overview")}
            >
              人工审核与编辑
            </button>
            <button
              type="button"
              role="tab"
              className="tab-btn"
              aria-selected={detailTab === "brief"}
              onClick={() => setDetailTab("brief")}
            >
              规则与交付档案
            </button>
            <button
              type="button"
              role="tab"
              className="tab-btn"
              aria-selected={detailTab === "evidence"}
              onClick={() => setDetailTab("evidence")}
            >
              已存证据 ({detail.evidence.length})
            </button>
            <button
              type="button"
              role="tab"
              className="tab-btn"
              aria-selected={detailTab === "history"}
              onClick={() => setDetailTab("history")}
            >
              审核历史与任务 ({detail.jobs.length})
            </button>
          </div>

          {detailTab === "overview" && (
            <div className="grid-2">
              <form className="panel" onSubmit={handleManualDecision}>
                <h3 className="panel-title" style={{ marginBlockEnd: 12 }}>
                  <CheckCircle size={15} />
                  人工资格审核裁决
                </h3>
                {detail.queueItem?.reviewQuote && (
                  <div className="alert alert-info">
                    <strong>公告原文摘录：</strong>
                    {detail.queueItem.reviewQuote}
                  </div>
                )}
                <div className="form-grid">
                  <div className="field field-full">
                    <label htmlFor="decision-select">审核结论</label>
                    <select
                      id="decision-select"
                      className="select"
                      value={decision}
                      onChange={(e) =>
                        setDecision(
                          e.target.value as "valid" | "needs_review" | "invalid",
                        )
                      }
                    >
                      <option value="valid">通过 (valid) — 进入处理队列</option>
                      <option value="needs_review">待确认 (needs_review)</option>
                      <option value="invalid">无效 (invalid) — 移出处理队列</option>
                    </select>
                  </div>
                  <div className="field field-full">
                    <label htmlFor="decision-reason">判断理由</label>
                    <textarea
                      id="decision-reason"
                      required
                      className="textarea"
                      value={decisionReason}
                      onChange={(e) => setDecisionReason(e.target.value)}
                      placeholder="说明是否当届有效、本科生资格、截止日期核对依据…"
                    />
                  </div>
                </div>
                <div style={{ marginBlockStart: 12 }}>
                  <button type="submit" className="btn btn-primary btn-sm">
                    保存人工审核结论
                  </button>
                </div>
              </form>

              <form className="panel" onSubmit={handleEditSave}>
                <h3 className="panel-title" style={{ marginBlockEnd: 12 }}>
                  修改赛事名称与公告地址
                </h3>
                <div className="form-grid">
                  <div className="field field-full">
                    <label htmlFor="edit-title">赛事名称</label>
                    <input
                      id="edit-title"
                      required
                      className="input"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                    />
                  </div>
                  <div className="field field-full">
                    <label htmlFor="edit-url">公告网址</label>
                    <input
                      id="edit-url"
                      type="url"
                      required
                      className="input"
                      value={editUrl}
                      onChange={(e) => setEditUrl(e.target.value)}
                    />
                  </div>
                </div>
                {detail.detectedTargets.length > 0 && (
                  <div style={{ marginBlockStart: 12 }}>
                    <div className="kv-label">自动识别的投稿目标</div>
                    <div className="chip-list" style={{ marginBlockStart: 6 }}>
                      {detail.detectedTargets.map((t, i) => (
                        <span key={i} className="chip">
                          [{t.channel}] {t.target}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <div style={{ marginBlockStart: 12 }}>
                  <button type="submit" className="btn btn-secondary btn-sm">
                    保存修改
                  </button>
                </div>
              </form>
            </div>
          )}

          {detailTab === "brief" && (
            <div>
              {!detail.competition.brief ? (
                <div className="empty-state">
                  尚未完成赛事规则提取。可点击上方「单独研究 (research)」或在队列审核通过后启动制作。
                </div>
              ) : (
                <>
                  <div className="panel">
                    <div className="kv-grid">
                      <div className="kv-item">
                        <span className="kv-label">届次</span>
                        <span className="kv-value">
                          {detail.competition.brief.edition || "未注明"}
                        </span>
                      </div>
                      <div className="kv-item">
                        <span className="kv-label">截止时间</span>
                        <span className="kv-value">
                          {detail.competition.brief.deadline || "未注明"}
                        </span>
                      </div>
                      <div className="kv-item">
                        <span className="kv-label">是否需自主选题</span>
                        <span className="kv-value">
                          {detail.competition.brief.requires_idea === null ||
                          detail.competition.brief.requires_idea === undefined
                            ? "待确认"
                            : detail.competition.brief.requires_idea
                              ? "需要自主选题"
                              : "官方指定赛题/材料"}
                        </span>
                      </div>
                      <div className="kv-item">
                        <span className="kv-label">参赛资格</span>
                        <span className="kv-value">
                          {detail.competition.brief.eligibility || "—"}
                        </span>
                      </div>
                      <div className="kv-item">
                        <span className="kv-label">AI 使用规定</span>
                        <span className="kv-value">
                          {detail.competition.brief.ai_rules || "公告未明确提及"}
                        </span>
                      </div>
                      <div className="kv-item">
                        <span className="kv-label">评分要点</span>
                        <span className="kv-value">
                          {detail.competition.brief.scoring || "—"}
                        </span>
                      </div>
                    </div>
                  </div>

                  {detail.competition.brief.deliverables &&
                    detail.competition.brief.deliverables.length > 0 && (
                      <div className="panel">
                        <h3 className="panel-title" style={{ marginBlockEnd: 10 }}>
                          官方交付物要求
                        </h3>
                        <div className="table-wrap">
                          <table className="data-table">
                            <thead>
                              <tr>
                                <th>交付物类型</th>
                                <th>格式</th>
                                <th>数量 / 限制</th>
                                <th>命名与提交方式</th>
                              </tr>
                            </thead>
                            <tbody>
                              {detail.competition.brief.deliverables.map((d, idx) => (
                                <tr key={idx}>
                                  <td className="cell-title">{d.type}</td>
                                  <td>{(d.formats || []).join(" / ") || "未明确"}</td>
                                  <td>
                                    <div>{d.quantity || "—"}</div>
                                    <div className="cell-sub">
                                      {(d.limits || []).join("；")}
                                    </div>
                                  </td>
                                  <td>
                                    <div>{d.naming || "—"}</div>
                                    <div className="cell-sub">{d.submission || ""}</div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                  {detail.competition.brief.research?.benchmark && (
                    <div className="panel">
                      <h3 className="panel-title" style={{ marginBlockEnd: 10 }}>
                        往届标杆解构与评委偏好
                      </h3>
                      <div className="grid-2">
                        <div>
                          <div className="kv-label">获奖共性模式</div>
                          <ul>
                            {(
                              detail.competition.brief.research.benchmark
                                .winning_patterns || []
                            ).map((x, i) => (
                              <li key={i}>{x}</li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <div className="kv-label">饱和雷同题材（规避）</div>
                          <ul>
                            {(
                              detail.competition.brief.research.benchmark
                                .overused_topics || []
                            ).map((x, i) => (
                              <li key={i}>{x}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {detailTab === "evidence" && (
            <div className="list-stack">
              {detail.evidence.length === 0 ? (
                <div className="empty-state">暂未保存证据正文。</div>
              ) : (
                detail.evidence.map((ev) => (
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
          )}

          {detailTab === "history" && (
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
                          onClick={() => {
                            onClose();
                            onOpenJob(j.id);
                          }}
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
                              {String(h.reviewedAt || "").slice(0, 19).replace("T", " ")}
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
          )}
        </>
      )}
    </ModalDialog>
  );
}

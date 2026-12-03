import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle } from "lucide-react";
import { AlertBanner } from "../../components/ui";
import type { CompetitionDetailData } from "../../types";

interface DetailOverviewTabProps {
  detail: CompetitionDetailData;
  onSaveDecision: (
    decision: "valid" | "needs_review" | "invalid",
    reason: string,
  ) => Promise<void>;
  onSaveEdit: (title: string, url: string) => Promise<void>;
}

export function DetailOverviewTab({
  detail,
  onSaveDecision,
  onSaveEdit,
}: DetailOverviewTabProps) {
  const [decision, setDecision] = useState<
    "valid" | "needs_review" | "invalid"
  >("valid");
  const [decisionReason, setDecisionReason] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const [editUrl, setEditUrl] = useState("");

  useEffect(() => {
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

  const handleDecisionSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await onSaveDecision(decision, decisionReason.trim() || "人工核实通过");
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await onSaveEdit(editTitle, editUrl);
  };

  return (
    <div className="grid-2">
      <form className="panel" onSubmit={handleDecisionSubmit}>
        <h3 className="panel-title" style={{ marginBlockEnd: 12 }}>
          <CheckCircle size={15} />
          人工资格审核裁决
        </h3>
        {detail.queueItem?.reviewQuote && (
          <AlertBanner tone="info" title="公告原文摘录：">
            {detail.queueItem.reviewQuote}
          </AlertBanner>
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

      <form className="panel" onSubmit={handleEditSubmit}>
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
  );
}

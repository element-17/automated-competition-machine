import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle,
  ExternalLink,
  FileUp,
  Globe,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  bridgeCall,
  openExternalUrl,
  pickFiles,
} from "../api/tauri";
import { ModalDialog } from "../components/ModalDialog";
import { StatusBadge } from "../components/StatusBadge";
import type {
  CompetitionDetailData,
  QueueEntry,
  QueueStats,
} from "../types";

interface QueuePageProps {
  onLaunchCli: (label: string, args: string[]) => Promise<unknown>;
  onOpenJob: (jobId: string) => void;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
  refreshSignal: number;
}

type PipelineTab = "review" | "active" | "done" | "all";
type DetailTab = "overview" | "brief" | "evidence" | "history";

export function QueuePage({
  onLaunchCli,
  onOpenJob,
  onNotify,
  refreshSignal,
}: QueuePageProps) {
  const [items, setItems] = useState<QueueEntry[]>([]);
  const [stats, setStats] = useState<QueueStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<PipelineTab>("review");
  const [searchText, setSearchText] = useState("");

  // Scan / Import Modal
  const [importOpen, setImportOpen] = useState(false);
  const [importMode, setImportMode] = useState<"query" | "url" | "manual">("query");
  const [scanQuery, setScanQuery] = useState("");
  const [scanUrl, setScanUrl] = useState("");
  const [scanUseBrowser, setScanUseBrowser] = useState(false);
  const [scanProfile, setScanProfile] = useState("");
  const [manualTitle, setManualTitle] = useState("");
  const [submittingImport, setSubmittingImport] = useState(false);

  // Detail Modal
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CompetitionDetailData | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState<DetailTab>("overview");
  const [decision, setDecision] = useState<"valid" | "needs_review" | "invalid">("valid");
  const [decisionReason, setDecisionReason] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const [editUrl, setEditUrl] = useState("");

  // Produce modal inside detail
  const [produceOpen, setProduceOpen] = useState(false);
  const [produceType, setProduceType] = useState<"auto" | "report" | "translation">("auto");
  const [produceSource, setProduceSource] = useState("");
  const [produceFormat, setProduceFormat] = useState<"docx" | "md" | "txt">("docx");
  const [produceTargetLang, setProduceTargetLang] = useState("");
  const [produceInstructions, setProduceInstructions] = useState("");

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const res = await bridgeCall<{ items: QueueEntry[]; stats: QueueStats }>(
        "queue_list",
      );
      setItems(res.items || []);
      setStats(res.stats || null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue, refreshSignal]);

  const loadDetail = useCallback(
    async (id: string) => {
      setDetailLoading(true);
      try {
        const res = await bridgeCall<CompetitionDetailData>(
          "competition_detail",
          { id },
        );
        setDetail(res);
        setEditTitle(res.competition.title || "");
        setEditUrl(res.competition.url || "");
        setDecision(
          res.queueItem?.reviewStatus === "invalid"
            ? "invalid"
            : res.queueItem?.reviewStatus === "needs_review"
              ? "needs_review"
              : "valid",
        );
        setDecisionReason(res.queueItem?.reviewReason || "");
      } catch (err) {
        onNotify(err instanceof Error ? err.message : String(err), "error");
      } finally {
        setDetailLoading(false);
      }
    },
    [onNotify],
  );

  const openDetail = (id: string) => {
    setSelectedId(id);
    setDetailTab("overview");
    loadDetail(id);
  };

  const counts = useMemo(() => {
    const review = items.filter(
      (i) =>
        i.state === "candidate" ||
        i.reviewStatus === "unreviewed" ||
        i.reviewStatus === "needs_review",
    ).length;
    const active = items.filter(
      (i) => i.state === "queued" || i.state === "processing",
    ).length;
    const done = items.filter((i) =>
      ["completed", "failed", "paused", "stopped"].includes(i.state),
    ).length;
    return { review, active, done, all: items.length };
  }, [items]);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return items.filter((item) => {
      if (tab === "review") {
        if (
          !(
            item.state === "candidate" ||
            item.reviewStatus === "unreviewed" ||
            item.reviewStatus === "needs_review"
          )
        )
          return false;
      } else if (tab === "active") {
        if (!(item.state === "queued" || item.state === "processing"))
          return false;
      } else if (tab === "done") {
        if (!["completed", "failed", "paused", "stopped"].includes(item.state))
          return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.url.toLowerCase().includes(q) ||
        (item.reviewReason || "").toLowerCase().includes(q)
      );
    });
  }, [items, tab, searchText]);

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingImport(true);
    try {
      if (importMode === "query") {
        const args = ["scan"];
        if (scanQuery.trim()) args.push("--query", scanQuery.trim());
        setImportOpen(false);
        await onLaunchCli(
          scanQuery.trim() ? `搜索赛事：${scanQuery.trim()}` : "发现赛事 (scan)",
          args,
        );
      } else if (importMode === "url") {
        const url = scanUrl.trim();
        if (!url) return;
        const args = ["scan", "--url", url];
        if (scanUseBrowser) {
          args.push("--browser");
          if (scanProfile.trim()) args.push("--profile", scanProfile.trim());
        }
        setImportOpen(false);
        await onLaunchCli(
          scanUseBrowser ? "浏览器抓取公告与附件" : "导入赛事公告 URL",
          args,
        );
      } else {
        const res = await bridgeCall<{ title: string; enqueued: boolean }>(
          "queue_add",
          {
            url: scanUrl.trim(),
            title: manualTitle.trim(),
          },
        );
        setImportOpen(false);
        setScanUrl("");
        setManualTitle("");
        onNotify(`已加入队列：${res.title}`, "success");
        await loadQueue();
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setSubmittingImport(false);
    }
  };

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
      await Promise.all([loadQueue(), loadDetail(selectedId)]);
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
      await Promise.all([loadQueue(), loadDetail(selectedId)]);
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
        filters: [
          { name: "支持文档", extensions: ["txt", "md", "docx", "pdf"] },
        ],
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
      await loadDetail(selectedId);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleRemoveFromQueue = async (id: string, title: string) => {
    if (!window.confirm(`确认从队列移除「${title}」？赛事档案与历史作品会保留。`)) {
      return;
    }
    try {
      await bridgeCall("queue_delete", { id });
      onNotify("已从队列移除", "success");
      if (selectedId === id) setSelectedId(null);
      await loadQueue();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleRetryAll = async () => {
    try {
      const res = await bridgeCall<{ requeued: number }>("queue_retry", {});
      onNotify(`已重新入队 ${res.requeued} 项失败赛事`, "success");
      await loadQueue();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleReEnqueue = async (id: string, redo: boolean) => {
    try {
      await bridgeCall("queue_enqueue", { id, redo });
      onNotify(redo ? "已重新加入队列（重做模式）" : "已加入队列", "success");
      await Promise.all([loadQueue(), selectedId ? loadDetail(selectedId) : Promise.resolve()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleLaunchProduce = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !produceSource.trim()) return;
    const args = [
      "produce",
      selectedId,
      "--source",
      produceSource.trim(),
      "--format",
      produceFormat,
    ];
    if (produceType !== "auto") args.push("--type", produceType);
    if (produceTargetLang.trim()) args.push("--target", produceTargetLang.trim());
    if (produceInstructions.trim())
      args.push("--instructions", produceInstructions.trim());
    setProduceOpen(false);
    try {
      await onLaunchCli("手动制作作品 (produce)", args);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  return (
    <div>
      <div className="toolbar">
        <div className="search-box">
          <Search size={15} />
          <input
            className="input"
            placeholder="筛选赛事名称、网址或审核理由…"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </div>

        <div className="btn-group">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setImportOpen(true)}
          >
            <Plus size={15} />
            发现 / 导入赛事
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() =>
              onLaunchCli("AI 审核队列", ["queue-review", "--limit", "10"])
            }
          >
            <ShieldCheck size={15} />
            AI 批量审核
          </button>
          <button
            type="button"
            className="btn btn-success"
            onClick={() => onLaunchCli("处理赛事队列", ["work", "--limit", "3"])}
          >
            <Play size={15} />
            开始制作队列
          </button>
          {(stats?.failed ?? 0) > 0 && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleRetryAll}
            >
              <RotateCcw size={14} />
              重试失败 ({stats?.failed})
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost"
            onClick={loadQueue}
            disabled={loading}
          >
            <RefreshCw size={14} />
            刷新
          </button>
        </div>
      </div>

      <div className="tablist" role="tablist" aria-label="赛事三段流水线筛选">
        <button
          type="button"
          role="tab"
          className="tab-btn"
          aria-selected={tab === "review"}
          onClick={() => setTab("review")}
        >
          待审核 / 人工确认
          <span className="tab-count">{counts.review}</span>
        </button>
        <button
          type="button"
          role="tab"
          className="tab-btn"
          aria-selected={tab === "active"}
          onClick={() => setTab("active")}
        >
          处理队列
          <span className="tab-count">{counts.active}</span>
        </button>
        <button
          type="button"
          role="tab"
          className="tab-btn"
          aria-selected={tab === "done"}
          onClick={() => setTab("done")}
        >
          已结束 / 中断
          <span className="tab-count">{counts.done}</span>
        </button>
        <button
          type="button"
          role="tab"
          className="tab-btn"
          aria-selected={tab === "all"}
          onClick={() => setTab("all")}
        >
          全部队列
          <span className="tab-count">{counts.all}</span>
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state">
          {loading
            ? "正在加载赛事队列…"
            : "当前分组下没有匹配的赛事记录。点击「发现 / 导入赛事」搜索全网公告或导入官网链接。"}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>赛事名称与公告地址</th>
                <th>队列状态</th>
                <th>资格审核</th>
                <th>截止信息 / 理由</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => (
                <tr key={item.competitionId}>
                  <td style={{ maxWidth: 380 }}>
                    <div className="cell-title">{item.title}</div>
                    <div className="cell-sub">
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        style={{ padding: "1px 4px", marginInlineStart: -4 }}
                        onClick={() =>
                          openExternalUrl(item.url).catch((e) =>
                            onNotify(
                              e instanceof Error ? e.message : String(e),
                              "error",
                            ),
                          )
                        }
                      >
                        <ExternalLink size={11} />
                        {item.url.length > 62
                          ? `${item.url.slice(0, 62)}…`
                          : item.url}
                      </button>
                    </div>
                  </td>
                  <td>
                    <StatusBadge value={item.state} />
                    {item.jobId && (
                      <div style={{ marginBlockStart: 5 }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs"
                          onClick={() => onOpenJob(item.jobId!)}
                        >
                          查看任务 →
                        </button>
                      </div>
                    )}
                  </td>
                  <td>
                    <StatusBadge value={item.reviewStatus} />
                    {item.reviewedBy && (
                      <div className="cell-sub">审核方：{item.reviewedBy}</div>
                    )}
                  </td>
                  <td style={{ maxWidth: 280 }}>
                    {item.reviewDeadline && (
                      <div className="cell-title" style={{ fontSize: 12 }}>
                        截止：{item.reviewDeadline}
                      </div>
                    )}
                    <div className="cell-sub">
                      {item.reviewReason || item.error || "—"}
                    </div>
                  </td>
                  <td>
                    <div className="btn-group">
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => openDetail(item.competitionId)}
                      >
                        详情与审核
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        title="用 AI 审核该场赛事"
                        onClick={() =>
                          onLaunchCli(`审核：${item.title.slice(0, 18)}`, [
                            "queue-review",
                            item.competitionId,
                            "--force",
                          ])
                        }
                      >
                        <ShieldCheck size={13} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        title="从队列移除"
                        onClick={() =>
                          handleRemoveFromQueue(item.competitionId, item.title)
                        }
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Discover / Import Modal */}
      <ModalDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="发现或导入公开赛事公告"
        subtitle="支持全网关键词检索、静态/无头浏览器解析公告及自动下载附件，或直接手动入队。"
        size="md"
      >
        <div className="tablist" role="tablist" aria-label="导入方式">
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={importMode === "query"}
            onClick={() => setImportMode("query")}
          >
            关键词搜索 (scan)
          </button>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={importMode === "url"}
            onClick={() => setImportMode("url")}
          >
            导入公告网址 (scan --url)
          </button>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={importMode === "manual"}
            onClick={() => setImportMode("manual")}
          >
            快速手动添加 (queue-add)
          </button>
        </div>

        <form onSubmit={handleImportSubmit}>
          {importMode === "query" && (
            <div className="form-grid">
              <div className="field field-full">
                <label htmlFor="scan-query">搜索关键词（留空将自动从内置高校赛事方向轮换搜索）</label>
                <input
                  id="scan-query"
                  className="input"
                  value={scanQuery}
                  onChange={(e) => setScanQuery(e.target.value)}
                  placeholder="例如：全国大学生 设计大赛 2026 作品征集"
                />
              </div>
            </div>
          )}

          {importMode === "url" && (
            <div className="form-grid">
              <div className="field field-full">
                <label htmlFor="scan-url">赛事公告网址</label>
                <span className="field-hint">必须以 http:// 或 https:// 开头</span>
                <input
                  id="scan-url"
                  type="url"
                  required
                  className="input"
                  value={scanUrl}
                  onChange={(e) => setScanUrl(e.target.value)}
                  placeholder="https://..."
                />
                <span className="error-msg">请输入合法的 http:// 或 https:// 网址</span>
              </div>
              <div className="field field-full">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={scanUseBrowser}
                    onChange={(e) => setScanUseBrowser(e.target.checked)}
                  />
                  <span>
                    <Globe size={13} /> 使用内置无头浏览器渲染动态页面并自动下载比赛附件（--browser）
                  </span>
                </label>
              </div>
              {scanUseBrowser && (
                <div className="field field-full">
                  <label htmlFor="scan-profile">复用已保存浏览器登录会话（可选）</label>
                  <input
                    id="scan-profile"
                    className="input"
                    value={scanProfile}
                    onChange={(e) => setScanProfile(e.target.value)}
                    placeholder="留空则按域名自动匹配已存 Cookie"
                  />
                </div>
              )}
            </div>
          )}

          {importMode === "manual" && (
            <div className="form-grid">
              <div className="field field-full">
                <label htmlFor="manual-url">公告网址</label>
                <input
                  id="manual-url"
                  type="url"
                  required
                  className="input"
                  value={scanUrl}
                  onChange={(e) => setScanUrl(e.target.value)}
                  placeholder="https://..."
                />
                <span className="error-msg">请输入合法网址</span>
              </div>
              <div className="field field-full">
                <label htmlFor="manual-title">赛事名称（留空则自动从公告网页抓取标题）</label>
                <input
                  id="manual-title"
                  className="input"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="例如：第十七届全国大学生节能减排社会实践与科技竞赛"
                />
              </div>
            </div>
          )}

          <div className="modal-actions-row" style={{ marginBlockStart: 18 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setImportOpen(false)}
            >
              取消
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submittingImport}
            >
              {submittingImport ? "处理中…" : "确认执行"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Competition Detail Modal */}
      <ModalDialog
        open={Boolean(selectedId)}
        onClose={() => setSelectedId(null)}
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
                    onClick={() => setProduceOpen(true)}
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
                                      <div className="cell-sub">
                                        {d.submission || ""}
                                      </div>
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
                              setSelectedId(null);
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

      {/* Manual Produce Modal */}
      <ModalDialog
        open={produceOpen}
        onClose={() => setProduceOpen(false)}
        title="手动制作翻译或报告作品 (produce)"
        subtitle="基于指定原文或素材文件运行手动制作图。"
        size="sm"
      >
        <form onSubmit={handleLaunchProduce}>
          <div className="form-grid">
            <div className="field field-full">
              <label htmlFor="prod-source">原文 / 素材文件路径</label>
              <div className="btn-group" style={{ width: "100%" }}>
                <input
                  id="prod-source"
                  required
                  className="input"
                  style={{ flex: 1 }}
                  value={produceSource}
                  onChange={(e) => setProduceSource(e.target.value)}
                  placeholder="选择本地文件…"
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={async () => {
                    const files = await pickFiles({ multiple: false });
                    if (files[0]) setProduceSource(files[0]);
                  }}
                >
                  浏览
                </button>
              </div>
            </div>
            <div className="field">
              <label htmlFor="prod-type">作品类型</label>
              <select
                id="prod-type"
                className="select"
                value={produceType}
                onChange={(e) =>
                  setProduceType(e.target.value as "auto" | "report" | "translation")
                }
              >
                <option value="auto">自动识别</option>
                <option value="report">报告 (report)</option>
                <option value="translation">翻译 (translation)</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="prod-format">输出格式</label>
              <select
                id="prod-format"
                className="select"
                value={produceFormat}
                onChange={(e) =>
                  setProduceFormat(e.target.value as "docx" | "md" | "txt")
                }
              >
                <option value="docx">DOCX</option>
                <option value="md">Markdown (.md)</option>
                <option value="txt">纯文本 (.txt)</option>
              </select>
            </div>
            <div className="field field-full">
              <label htmlFor="prod-target">翻译目标语言（仅翻译需要）</label>
              <input
                id="prod-target"
                className="input"
                value={produceTargetLang}
                onChange={(e) => setProduceTargetLang(e.target.value)}
                placeholder="例如：English / 简体中文"
              />
            </div>
            <div className="field field-full">
              <label htmlFor="prod-inst">撰写补充要求（可选）</label>
              <textarea
                id="prod-inst"
                className="textarea"
                value={produceInstructions}
                onChange={(e) => setProduceInstructions(e.target.value)}
              />
            </div>
          </div>
          <div className="modal-actions-row" style={{ marginBlockStart: 16 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setProduceOpen(false)}
            >
              取消
            </button>
            <button type="submit" className="btn btn-primary">
              开始制作
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

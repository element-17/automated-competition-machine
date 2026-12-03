import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ExternalLink,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { bridgeCall, openExternalUrl } from "../api/tauri";
import { StatusBadge } from "../components/StatusBadge";
import type {
  CompetitionDetailData,
  QueueEntry,
  QueueStats,
} from "../types";
import { CompetitionDetailModal } from "./queue/CompetitionDetailModal";
import { ImportModal } from "./queue/ImportModal";
import { ProduceModal } from "./queue/ProduceModal";

interface QueuePageProps {
  onLaunchCli: (label: string, args: string[]) => Promise<unknown>;
  onOpenJob: (jobId: string) => void;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
  refreshSignal: number;
}

type PipelineTab = "review" | "active" | "done" | "all";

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

  const [importOpen, setImportOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CompetitionDetailData | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [produceOpen, setProduceOpen] = useState(false);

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

      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onLaunchCli={onLaunchCli}
        onNotify={onNotify}
        onAdded={loadQueue}
      />

      <CompetitionDetailModal
        selectedId={selectedId}
        detail={detail}
        detailLoading={detailLoading}
        onClose={() => setSelectedId(null)}
        onReload={async (id) => {
          await Promise.all([loadQueue(), loadDetail(id)]);
        }}
        onLaunchCli={onLaunchCli}
        onOpenProduce={() => setProduceOpen(true)}
        onOpenJob={onOpenJob}
        onNotify={onNotify}
      />

      <ProduceModal
        open={produceOpen}
        competitionId={selectedId}
        onClose={() => setProduceOpen(false)}
        onLaunchCli={onLaunchCli}
        onNotify={onNotify}
      />
    </div>
  );
}

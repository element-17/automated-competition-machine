import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { bridgeCall, pickFiles } from "../api/tauri";
import { LiquidGlassSurface } from "../components/LiquidGlassSurface";
import { EmptyState, TabBar } from "../components/ui";
import type {
  CompetitionDetailData,
  QueueEntry,
  QueueStats,
} from "../types";
import {
  CompetitionDetailModal,
  type DetailTab,
} from "./queue/CompetitionDetailModal";
import { ImportModal } from "./queue/ImportModal";
import { ProduceModal } from "./queue/ProduceModal";
import { QueueTable } from "./queue/QueueTable";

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
  const toolbarActionsRef = useRef<HTMLDivElement | null>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CompetitionDetailData | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState<DetailTab>("overview");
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
        ) {
          return false;
        }
      } else if (tab === "active") {
        if (!(item.state === "queued" || item.state === "processing")) {
          return false;
        }
      } else if (tab === "done") {
        if (!["completed", "failed", "paused", "stopped"].includes(item.state)) {
          return false;
        }
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.url.toLowerCase().includes(q) ||
        (item.reviewReason || "").toLowerCase().includes(q)
      );
    });
  }, [items, tab, searchText]);

  const handleSaveDecision = async (
    decision: "valid" | "needs_review" | "invalid",
    reason: string,
  ) => {
    if (!selectedId) return;
    try {
      await bridgeCall("queue_decision", { id: selectedId, decision, reason });
      onNotify("人工审核结论已保存", "success");
      await Promise.all([loadQueue(), loadDetail(selectedId)]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleSaveEdit = async (title: string, url: string) => {
    if (!selectedId) return;
    try {
      await bridgeCall("queue_edit", { id: selectedId, title, url });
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
    if (
      !window.confirm(
        `确认从队列移除「${title}」？赛事档案与历史作品会保留。`,
      )
    ) {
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
      await Promise.all([
        loadQueue(),
        selectedId ? loadDetail(selectedId) : Promise.resolve(),
      ]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  return (
    <div>
      <div className="toolbar">
        <TabBar
          ariaLabel="赛事三段流水线筛选"
          value={tab}
          onChange={setTab}
          items={[
            { id: "review", label: "待审核", count: counts.review },
            { id: "active", label: "处理队列", count: counts.active },
            { id: "done", label: "已结束", count: counts.done },
            { id: "all", label: "全部", count: counts.all },
          ]}
        />

        <div ref={toolbarActionsRef} className="btn-group">
          <div className="search-box" style={{ minWidth: 210, maxWidth: 260 }}>
            <Search size={14} strokeWidth={1.5} />
            <input
              className="input"
              placeholder="筛选名称或网址…"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() =>
              onLaunchCli("AI 审核队列", ["queue-review", "--limit", "10"])
            }
          >
            <ShieldCheck size={14} strokeWidth={1.5} />
            AI 审核
          </button>
          <button
            type="button"
            className="btn btn-success btn-sm"
            onClick={() =>
              onLaunchCli("处理赛事队列", ["work", "--limit", "3"])
            }
          >
            <Play size={14} strokeWidth={1.5} />
            制作队列
          </button>
          {(stats?.failed ?? 0) > 0 && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleRetryAll}
            >
              <RotateCcw size={13} strokeWidth={1.5} />
              重试 ({stats?.failed})
            </button>
          )}
          <LiquidGlassSurface
            variant="accent"
            padding="6px 14px"
            cornerRadius={999}
            elasticity={0.18}
            mouseContainer={toolbarActionsRef}
            onClick={() => setImportOpen(true)}
          >
            <Plus size={14} strokeWidth={1.75} />
            <span>发现 / 导入</span>
          </LiquidGlassSurface>
          <button
            type="button"
            className="icon-btn"
            onClick={loadQueue}
            disabled={loading}
            aria-label="刷新队列"
            title="刷新队列"
          >
            <RefreshCw size={14} strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState>
          {loading
            ? "正在加载赛事队列…"
            : "当前分组下没有匹配的赛事记录。点击「发现 / 导入赛事」搜索全网公告或导入官网链接。"}
        </EmptyState>
      ) : (
        <QueueTable
          items={filtered}
          onOpenDetail={openDetail}
          onOpenJob={onOpenJob}
          onReviewItem={(item) =>
            onLaunchCli(`审核：${item.title.slice(0, 18)}`, [
              "queue-review",
              item.competitionId,
              "--force",
            ])
          }
          onRemoveItem={handleRemoveFromQueue}
          onNotify={onNotify}
        />
      )}

      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onLaunchCli={onLaunchCli}
        onNotify={onNotify}
        onQueueChanged={loadQueue}
      />

      <CompetitionDetailModal
        open={Boolean(selectedId)}
        detail={detail}
        loading={detailLoading}
        activeTab={detailTab}
        onTabChange={setDetailTab}
        onClose={() => setSelectedId(null)}
        onImportMaterials={handleImportMaterials}
        onLaunchResearch={(competitionId, title) =>
          onLaunchCli(`研究：${title.slice(0, 18)}`, [
            "research",
            competitionId,
          ])
        }
        onOpenProduce={() => setProduceOpen(true)}
        onReEnqueue={handleReEnqueue}
        onSaveDecision={handleSaveDecision}
        onSaveEdit={handleSaveEdit}
        onOpenJob={onOpenJob}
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

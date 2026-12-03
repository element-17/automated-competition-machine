import {
  MetricTile,
  buildRatioTicks,
  buildSegmentedTicks,
} from "../../components/MetricTile";
import type { DashboardData } from "../../types";

interface DashboardKpiGridProps {
  data: DashboardData;
  readyCount: number;
  capabilityTotal: number;
  onNavigate: (page: string, opts?: { jobId?: string }) => void;
  onOpenWorkModal: () => void;
  onRunDoctor: () => void;
}

export function DashboardKpiGrid({
  data,
  readyCount,
  capabilityTotal,
  onNavigate,
  onOpenWorkModal,
  onRunDoctor,
}: DashboardKpiGridProps) {
  const { stats } = data;
  const pendingReview = stats.candidate + stats.needs_review;
  const activeWork = stats.queued + stats.processing;
  const interrupted = stats.failed + stats.paused;
  const totalPipeline =
    stats.candidate + activeWork + stats.completed + interrupted + stats.stopped;
  const readyPct = Math.round((readyCount / Math.max(1, capabilityTotal)) * 100);

  return (
    <section className="tiles-grid" aria-label="核心运行指标">
      <MetricTile
        label="待审队列"
        meta={`未审 ${stats.unreviewed}`}
        value={pendingReview}
        suffix="场"
        tooltip={`候选 ${stats.candidate} 场 · 待人工确认 ${stats.needs_review} 场`}
        ticks={buildRatioTicks(
          totalPipeline > 0 ? pendingReview / totalPipeline : 0,
          pendingReview > 0 ? "var(--warn)" : "var(--up)",
          34,
        )}
        footLeft={
          <>
            人工确认 <b>{stats.needs_review}</b>
          </>
        }
        footRight={
          <button
            type="button"
            className="tile-foot-link"
            onClick={() => onNavigate("queue")}
          >
            进入队列
          </button>
        }
      />

      <MetricTile
        label="制作与产出"
        meta={`完成 ${stats.completed}`}
        value={activeWork}
        suffix={`进行中 · 共 ${totalPipeline}`}
        tooltip={`排队 ${stats.queued} · 处理中 ${stats.processing} · 完成 ${stats.completed} · 中断 ${stats.failed}`}
        ticks={buildSegmentedTicks(
          [
            { count: stats.completed, color: "var(--up)" },
            { count: activeWork, color: "var(--accent)" },
            { count: stats.candidate, color: "var(--warn)", opacity: 0.65 },
            { count: interrupted, color: "var(--down)" },
          ],
          34,
        )}
        footLeft={
          <>
            等待 <b>{stats.queued}</b> · 中断 <b>{stats.failed}</b>
          </>
        }
        footRight={
          <button
            type="button"
            className="tile-foot-link"
            onClick={onOpenWorkModal}
          >
            启动制作
          </button>
        }
      />

      <MetricTile
        label="能力就绪"
        meta={`${readyCount}/${capabilityTotal} 项`}
        value={`${readyPct}%`}
        suffix="可用"
        tooltip="核心模型密钥、检索源、内置浏览器与 SMTP 发件状态综合"
        ticks={buildRatioTicks(
          readyCount / Math.max(1, capabilityTotal),
          readyCount === capabilityTotal ? "var(--up)" : "var(--warn)",
          34,
        )}
        footLeft={
          readyCount === capabilityTotal ? (
            <span style={{ color: "var(--up)" }}>全部就绪</span>
          ) : (
            <>
              待配置 <b>{capabilityTotal - readyCount}</b> 项
            </>
          )
        }
        footRight={
          <button type="button" className="tile-foot-link" onClick={onRunDoctor}>
            运行体检
          </button>
        }
      />

      <MetricTile
        label="作品交付"
        meta={`会话 ${data.browser.sessionsCount}`}
        value={data.delivery.totalCount}
        suffix="条回执"
        tooltip={`SMTP ${data.delivery.emailReady ? "已就绪" : "未配置"} · 默认通道 ${data.delivery.defaultChannel}`}
        ticks={buildRatioTicks(
          (data.delivery.emailReady ? 0.5 : 0) +
            (data.browser.sessionsCount > 0 ? 0.5 : 0),
          "var(--accent)",
          34,
        )}
        footLeft={data.delivery.emailReady ? "SMTP 已就绪" : "SMTP 未配置"}
        footRight={
          <button
            type="button"
            className="tile-foot-link"
            onClick={() => onNavigate("delivery")}
          >
            交付中心
          </button>
        }
      />
    </section>
  );
}

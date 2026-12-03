import { useState } from "react";
import { Bot, Globe, Mail, Search, ShieldCheck, Sparkles } from "lucide-react";
import { EmptyState } from "../components/ui";
import type { DashboardData } from "../types";
import {
  CapabilityStatusCard,
  type CapabilityRow,
} from "./dashboard/CapabilityStatusCard";
import { DashboardKpiGrid } from "./dashboard/DashboardKpiGrid";
import {
  PipelineMonitorCard,
  type AttentionItem,
  type PipelinePart,
} from "./dashboard/PipelineMonitorCard";
import { RecentJobsTable } from "./dashboard/RecentJobsTable";
import { RunPipelineModal } from "./dashboard/RunPipelineModal";

interface DashboardPageProps {
  data: DashboardData | null;
  loading: boolean;
  overLight: boolean;
  onRefresh: () => void;
  onNavigate: (page: string, opts?: { jobId?: string }) => void;
  onLaunchCli: (label: string, args: string[]) => Promise<unknown>;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
}

export function DashboardPage({
  data,
  loading,
  overLight,
  onRefresh,
  onNavigate,
  onLaunchCli,
  onNotify,
}: DashboardPageProps) {
  const [workModalOpen, setWorkModalOpen] = useState(false);
  const [workMode, setWorkMode] = useState<"work" | "auto">("work");

  const openRunModal = (mode: "work" | "auto") => {
    setWorkMode(mode);
    setWorkModalOpen(true);
  };

  if (!data && loading) {
    return <EmptyState>正在同步队列与运行状态…</EmptyState>;
  }

  if (!data) {
    return (
      <EmptyState>
        <p>尚未连接到核心引擎数据目录。</p>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={onRefresh}
        >
          重新连接
        </button>
      </EmptyState>
    );
  }

  const { stats, credentials } = data;
  const activeWork = stats.queued + stats.processing;
  const interrupted = stats.failed + stats.paused;
  const totalPipeline =
    stats.candidate + activeWork + stats.completed + interrupted + stats.stopped;

  const capabilityRows: CapabilityRow[] = [
    {
      key: "writer",
      label: "主笔写作",
      detail: data.agents.find((a) => a.agent === "writer")?.model || "未指定模型",
      ready: credentials.writer,
      target: "agents",
      icon: <Bot size={15} strokeWidth={1.5} />,
    },
    {
      key: "reviewer",
      label: "评审与审核",
      detail: data.agents.find((a) => a.agent === "reviewer")?.model || "未指定模型",
      ready: credentials.reviewer,
      target: "agents",
      icon: <ShieldCheck size={15} strokeWidth={1.5} />,
    },
    {
      key: "coder",
      label: "软件编码",
      detail: data.agents.find((a) => a.agent === "coder")?.model || "未指定模型",
      ready: credentials.coder,
      target: "agents",
      icon: <Bot size={15} strokeWidth={1.5} />,
    },
    {
      key: "image",
      label: "图片生成",
      detail: data.agents.find((a) => a.agent === "image")?.model || "未指定模型",
      ready: credentials.image,
      target: "agents",
      icon: <Sparkles size={15} strokeWidth={1.5} />,
    },
    {
      key: "search",
      label: "赛事检索",
      detail: data.searchScope,
      ready: credentials.search,
      target: "settings",
      icon: <Search size={15} strokeWidth={1.5} />,
    },
    {
      key: "browser",
      label: "内置浏览器",
      detail: `会话 ${data.browser.sessionsCount} 个 · ${data.browser.settings.headless ? "无头" : "有界面"}`,
      ready: data.browser.settings.enabled,
      target: "delivery",
      icon: <Globe size={15} strokeWidth={1.5} />,
    },
    {
      key: "smtp",
      label: "SMTP 交付",
      detail: data.delivery.emailUser || "未配置发件账号",
      ready: data.delivery.emailReady,
      target: "delivery",
      icon: <Mail size={15} strokeWidth={1.5} />,
    },
  ];

  const readyCount = capabilityRows.filter((c) => c.ready).length;

  const attentionItems: AttentionItem[] = [];
  if (data.problems.length > 0) {
    attentionItems.push({
      id: "problems",
      title: "配置冲突",
      count: `${data.problems.length} 项阻塞`,
      color: "var(--down)",
      actionLabel: "去修复",
      onAction: () => onNavigate("agents"),
    });
  }
  if (stats.needs_review > 0) {
    attentionItems.push({
      id: "manual",
      title: "待人工确认资格",
      count: `${stats.needs_review} 场`,
      color: "var(--warn)",
      actionLabel: "去裁决",
      onAction: () => onNavigate("queue"),
    });
  }
  if (stats.failed > 0) {
    attentionItems.push({
      id: "failed",
      title: "执行中断任务",
      count: `${stats.failed} 场`,
      color: "var(--down)",
      actionLabel: "查看原因",
      onAction: () => onNavigate("jobs"),
    });
  }
  if (stats.unreviewed > 0) {
    attentionItems.push({
      id: "unreviewed",
      title: "未初审候选",
      count: `${stats.unreviewed} 场`,
      color: "var(--accent)",
      actionLabel: "AI 审核",
      onAction: () =>
        onLaunchCli("AI 批量审核", ["queue-review", "--limit", "10"]),
    });
  }

  const pipelineParts: PipelinePart[] = [
    { key: "candidate", label: "待审核", count: stats.candidate, color: "var(--warn)" },
    { key: "active", label: "排队 / 制作", count: activeWork, color: "var(--accent)" },
    { key: "completed", label: "已完成", count: stats.completed, color: "var(--up)" },
    { key: "interrupted", label: "中断 / 暂停", count: interrupted, color: "var(--down)" },
  ];

  const runDoctor = () => onLaunchCli("环境体检 (doctor)", ["doctor"]);

  return (
    <div>
      <DashboardKpiGrid
        data={data}
        readyCount={readyCount}
        capabilityTotal={capabilityRows.length}
        onNavigate={onNavigate}
        onOpenWorkModal={() => openRunModal("work")}
        onRunDoctor={runDoctor}
      />

      <section className="grid-12" style={{ marginBlockEnd: 16 }}>
        <PipelineMonitorCard
          dataDir={data.dataDir}
          overLight={overLight}
          totalPipeline={totalPipeline}
          pipelineParts={pipelineParts}
          attentionItems={attentionItems}
          onScan={() => onLaunchCli("全网发现赛事", ["scan"])}
          onOpenRunModal={openRunModal}
          onNavigate={onNavigate}
          onNotify={onNotify}
        />
        <CapabilityStatusCard
          rows={capabilityRows}
          runtimes={data.runtimes}
          onRunDoctor={runDoctor}
          onNavigate={onNavigate}
        />
      </section>

      <RecentJobsTable jobs={data.recentJobs} onNavigate={onNavigate} />

      <RunPipelineModal
        open={workModalOpen}
        mode={workMode}
        defaultBudget={data.maxCalls ?? 80}
        defaultInteractiveGates={Boolean(data.quality?.interactiveGates)}
        onClose={() => setWorkModalOpen(false)}
        onLaunchCli={onLaunchCli}
        onNotify={onNotify}
      />
    </div>
  );
}

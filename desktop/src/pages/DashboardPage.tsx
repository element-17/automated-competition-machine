import { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  FolderOpen,
  Globe,
  Mail,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  XCircle,
} from "lucide-react";
import { openPathInShell } from "../api/tauri";
import { ModalDialog } from "../components/ModalDialog";
import { StatusBadge } from "../components/StatusBadge";
import type { DashboardData } from "../types";

interface DashboardPageProps {
  data: DashboardData | null;
  loading: boolean;
  onRefresh: () => void;
  onNavigate: (page: string, opts?: { jobId?: string }) => void;
  onLaunchCli: (label: string, args: string[]) => Promise<unknown>;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
}

export function DashboardPage({
  data,
  loading,
  onRefresh,
  onNavigate,
  onLaunchCli,
  onNotify,
}: DashboardPageProps) {
  const [workModalOpen, setWorkModalOpen] = useState(false);
  const [workMode, setWorkMode] = useState<"work" | "auto">("work");
  const [workLimit, setWorkLimit] = useState("3");
  const [workBudget, setWorkBudget] = useState("");
  const [workQuery, setWorkQuery] = useState("");
  const [interactiveGates, setInteractiveGates] = useState(false);

  const openRunModal = (mode: "work" | "auto") => {
    setWorkMode(mode);
    setWorkBudget(String(data?.maxCalls ?? 80));
    setInteractiveGates(Boolean(data?.quality?.interactiveGates));
    setWorkModalOpen(true);
  };

  const handleStartPipeline = async (e: React.FormEvent) => {
    e.preventDefault();
    const limit = Math.max(1, Number(workLimit) || 3);
    const budget = Math.max(1, Number(workBudget) || data?.maxCalls || 80);
    const args =
      workMode === "work"
        ? ["work", "--limit", String(limit), "--budget", String(budget)]
        : ["auto", "--limit", String(limit), "--budget", String(budget)];
    if (workMode === "auto" && workQuery.trim()) {
      args.push("--query", workQuery.trim());
    }
    if (interactiveGates) {
      args.push("--interactive-gates");
    }
    setWorkModalOpen(false);
    try {
      await onLaunchCli(
        workMode === "work" ? `处理队列 (${limit} 场)` : `全自动流水线 (${limit} 场)`,
        args,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  if (!data && loading) {
    return <div className="empty-state">正在读取赛事队列与环境状态…</div>;
  }

  if (!data) {
    return (
      <div className="empty-state">
        <p>未能读取到引擎数据，请先在「系统设置」检查引擎目录或确认核心仓库已完成构建。</p>
        <button type="button" className="btn btn-primary" onClick={onRefresh}>
          重试加载
        </button>
      </div>
    );
  }

  const { stats, credentials } = data;
  const pendingReview = stats.candidate + stats.needs_review;

  return (
    <div>
      {data.problems.length > 0 && (
        <div className="alert alert-danger">
          <strong>配置阻塞问题（需修复后才能运行相关 Agent）：</strong>
          <ul style={{ margin: "6px 0 0", paddingInlineStart: 20 }}>
            {data.problems.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      {data.warnings.length > 0 && (
        <div className="alert alert-warn">
          <strong>质量配置建议：</strong>
          <ul style={{ margin: "6px 0 0", paddingInlineStart: 20 }}>
            {data.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">
            <span>待审核候选</span>
            <ShieldCheck size={15} />
          </div>
          <div className="kpi-value tabular">{pendingReview}</div>
          <div className="kpi-meta">
            候选 {stats.candidate} · 待人工确认 {stats.needs_review} · 未审 {stats.unreviewed}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>处理队列中</span>
            <Play size={15} />
          </div>
          <div className="kpi-value tabular">
            {stats.queued + stats.processing}
          </div>
          <div className="kpi-meta">
            等待 {stats.queued} · 处理中 {stats.processing} · 审核通过 {stats.valid}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>已完成流程</span>
            <CheckCircle2 size={15} />
          </div>
          <div className="kpi-value tabular">{stats.completed}</div>
          <div className="kpi-meta">
            无效丢弃 {stats.invalid} · 需人工终审后交付
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>中断 / 暂停</span>
            <AlertTriangle size={15} />
          </div>
          <div className="kpi-value tabular">
            {stats.failed + stats.paused}
          </div>
          <div className="kpi-meta">
            中断 {stats.failed} · 暂停 {stats.paused} · 停止 {stats.stopped}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>作品交付回执</span>
            <Mail size={15} />
          </div>
          <div className="kpi-value tabular">{data.delivery.totalCount}</div>
          <div className="kpi-meta">
            邮箱 {data.delivery.emailReady ? "已就绪" : "未配置"} · 浏览器会话{" "}
            {data.browser.sessionsCount} 个
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Sparkles size={16} />
              快捷流水线控制台
            </h2>
            <p className="panel-subtitle">
              所有耗时任务通过后台子进程流式执行，输出实时显示在底部终端抽屉，不会阻塞界面。
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() =>
              openPathInShell(data.dataDir).catch((e) =>
                onNotify(e instanceof Error ? e.message : String(e), "error"),
              )
            }
          >
            <FolderOpen size={14} />
            打开数据目录
          </button>
        </div>

        <div className="btn-group">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onLaunchCli("全网发现赛事", ["scan"])}
          >
            <Search size={15} />
            发现新赛事 (scan)
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() =>
              onLaunchCli("AI 批量审核队列", ["queue-review", "--limit", "10"])
            }
          >
            <ShieldCheck size={15} />
            AI 审核待审队列 (最多 10 场)
          </button>
          <button
            type="button"
            className="btn btn-success"
            onClick={() => openRunModal("work")}
          >
            <Play size={15} />
            启动队列制作 (work)
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => openRunModal("auto")}
          >
            <Sparkles size={15} />
            全自动发现+制作 (auto)
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => onLaunchCli("环境体检 (doctor)", ["doctor"])}
          >
            <Stethoscope size={15} />
            运行体检 (doctor)
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onRefresh}
            disabled={loading}
          >
            <RefreshCw size={14} />
            刷新状态
          </button>
        </div>
      </div>

      <div className="grid-2">
        <div className="panel">
          <div className="panel-header">
            <h2 className="panel-title">
              <Bot size={16} />
              凭据与能力就绪度
            </h2>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => onNavigate("agents")}
            >
              管理 Agent
              <ArrowRight size={13} />
            </button>
          </div>
          <div className="kv-grid">
            <div className="kv-item">
              <span className="kv-label">主笔写作 Agent</span>
              <span className="kv-value">
                {credentials.writer ? (
                  <span style={{ color: "var(--emerald)" }}>
                    <CheckCircle2 size={13} /> 密钥已配置
                  </span>
                ) : (
                  <span style={{ color: "var(--amber)" }}>
                    <XCircle size={13} /> 未配置密钥
                  </span>
                )}
              </span>
            </div>
            <div className="kv-item">
              <span className="kv-label">评审与审核 Agent</span>
              <span className="kv-value">
                {credentials.reviewer ? (
                  <span style={{ color: "var(--emerald)" }}>
                    <CheckCircle2 size={13} /> 密钥已配置
                  </span>
                ) : (
                  <span style={{ color: "var(--amber)" }}>
                    <XCircle size={13} /> 未配置密钥
                  </span>
                )}
              </span>
            </div>
            <div className="kv-item">
              <span className="kv-label">软件编码 Agent</span>
              <span className="kv-value">
                {credentials.coder ? "已配置" : "未配置"}
              </span>
            </div>
            <div className="kv-item">
              <span className="kv-label">图片生成 Agent</span>
              <span className="kv-value">
                {credentials.image ? "已配置" : "未配置"}
              </span>
            </div>
            <div className="kv-item">
              <span className="kv-label">赛事搜索源</span>
              <span className="kv-value">
                {data.searchScope}（{credentials.search ? "已就绪" : "待配置"}）
              </span>
            </div>
            <div className="kv-item">
              <span className="kv-label">高校通知监测页</span>
              <span className="kv-value tabular">{data.sourcesCount} 个来源</span>
            </div>
          </div>

          <div style={{ marginBlockStart: 14 }}>
            <div className="kv-label" style={{ marginBlockEnd: 6 }}>
              可选 Agent 运行时状态
            </div>
            <div className="chip-list">
              {data.runtimes.map((rt) => (
                <span key={rt.name} className="chip">
                  <strong>{rt.label}</strong>
                  <StatusBadge value={rt.mode} label={rt.stateText} />
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <h2 className="panel-title">
              <Globe size={16} />
              内置浏览器与交付通道
            </h2>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => onNavigate("delivery")}
            >
              进入交付中心
              <ArrowRight size={13} />
            </button>
          </div>
          <div className="kv-grid">
            <div className="kv-item">
              <span className="kv-label">内置无头浏览器</span>
              <span className="kv-value">
                {data.browser.settings.enabled ? "已启用" : "已关闭"} ·{" "}
                {data.browser.settings.autoFallback ? "SPA 自动回退开" : "仅手动"}
              </span>
            </div>
            <div className="kv-item">
              <span className="kv-label">已保存登录会话</span>
              <span className="kv-value tabular">
                {data.browser.sessionsCount} 个站点 Cookie
              </span>
            </div>
            <div className="kv-item">
              <span className="kv-label">SMTP 发件邮箱</span>
              <span className="kv-value">
                {data.delivery.emailReady
                  ? data.delivery.emailUser
                  : "未配置（前往交付中心设置）"}
              </span>
            </div>
            <div className="kv-item">
              <span className="kv-label">提交前安全闸门</span>
              <span className="kv-value">
                {data.delivery.confirmBeforeSubmit
                  ? "开启（提交前截图暂停确认）"
                  : "关闭"}
              </span>
            </div>
            <div className="kv-item">
              <span className="kv-label">默认任务预算 / 制作轮数</span>
              <span className="kv-value tabular">
                {data.maxCalls} 预算单位 · 最多 {data.execution.productionRounds} 轮
              </span>
            </div>
            <div className="kv-item">
              <span className="kv-label">冲奖质量控制</span>
              <span className="kv-value tabular">
                打分卡 {data.quality.rubricScoring ? `≥${data.quality.minScore}` : "关"} · 精修{" "}
                {data.quality.polishRounds} 轮 · 仿真 {data.quality.simulation ? "开" : "关"}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <h2 className="panel-title">最近任务记录</h2>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={() => onNavigate("jobs")}
          >
            查看全部任务
            <ArrowRight size={13} />
          </button>
        </div>

        {data.recentJobs.length === 0 ? (
          <div className="empty-state">
            暂无任务记录。先发现或导入赛事，通过审核后即可启动制作。
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>赛事名称</th>
                  <th>类型</th>
                  <th>状态</th>
                  <th>当前进度</th>
                  <th>预算消耗</th>
                  <th>更新时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {data.recentJobs.map((job) => (
                  <tr key={job.id}>
                    <td>
                      <div className="cell-title">{job.competitionTitle}</div>
                      <div className="cell-sub mono">{job.id.slice(0, 12)}</div>
                    </td>
                    <td>{job.kind}</td>
                    <td>
                      <StatusBadge value={job.state} />
                    </td>
                    <td className="muted-text">
                      {job.progress
                        ? `${job.progress.stage} · ${job.progress.action}`
                        : job.error
                          ? job.error.slice(0, 48)
                          : "—"}
                    </td>
                    <td className="tabular">
                      {job.calls} / {job.maxCalls}
                    </td>
                    <td className="tabular muted-text">
                      {job.updatedAt.slice(0, 19).replace("T", " ")}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => onNavigate("jobs", { jobId: job.id })}
                      >
                        验收详情
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ModalDialog
        open={workModalOpen}
        onClose={() => setWorkModalOpen(false)}
        title={workMode === "work" ? "启动队列制作 (work)" : "启动全自动流水线 (auto)"}
        subtitle={
          workMode === "work"
            ? "按顺序审核待审赛事并领取已通过审核的赛事进行研究与作品制作。"
            : "自动发现赛事、审核筛选并依次进行研究、选题与作品制作。"
        }
        size="sm"
      >
        <form onSubmit={handleStartPipeline}>
          <div className="form-grid">
            {workMode === "auto" && (
              <div className="field field-full">
                <label htmlFor="auto-query">限定搜索方向（留空则按轮换策略覆盖多类赛事）</label>
                <input
                  id="auto-query"
                  className="input"
                  value={workQuery}
                  onChange={(e) => setWorkQuery(e.target.value)}
                  placeholder="例如：大学生 人工智能 创新大赛 作品征集"
                />
              </div>
            )}
            <div className="field">
              <label htmlFor="work-limit">本次最多处理赛事数</label>
              <input
                id="work-limit"
                type="number"
                min={1}
                max={30}
                required
                className="input"
                value={workLimit}
                onChange={(e) => setWorkLimit(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="work-budget">每场赛事预算单位</label>
              <input
                id="work-budget"
                type="number"
                min={1}
                max={500}
                required
                className="input"
                value={workBudget}
                onChange={(e) => setWorkBudget(e.target.value)}
              />
            </div>
            <div className="field field-full">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={interactiveGates}
                  onChange={(e) => setInteractiveGates(e.target.checked)}
                />
                <span>启用人机协同确认卡点（--interactive-gates）</span>
              </label>
            </div>
          </div>
          <div className="modal-actions-row" style={{ marginBlockStart: 18 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setWorkModalOpen(false)}
            >
              取消
            </button>
            <button type="submit" className="btn btn-primary">
              <Play size={14} />
              立即启动
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

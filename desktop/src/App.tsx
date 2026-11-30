import { useCallback, useEffect, useState } from "react";
import {
  Bot,
  CheckSquare,
  Compass,
  LayoutDashboard,
  ListChecks,
  RefreshCw,
  Send,
  Settings,
  Terminal,
  Trophy,
  X,
} from "lucide-react";
import { bridgeCall, getAppContext, isTauriRuntime } from "./api/tauri";
import { FilePreviewModal } from "./components/FilePreviewModal";
import { LiveTerminalDrawer } from "./components/LiveTerminalDrawer";
import { useCliRuns } from "./hooks/useCliRuns";
import { useTheme } from "./hooks/useTheme";
import { AgentsPage } from "./pages/AgentsPage";
import { DashboardPage } from "./pages/DashboardPage";
import { DeliveryBrowserPage } from "./pages/DeliveryBrowserPage";
import { JobsPage } from "./pages/JobsPage";
import { QueuePage } from "./pages/QueuePage";
import { SettingsPage } from "./pages/SettingsPage";
import type { AppContext, DashboardData } from "./types";

type NavPage =
  | "dashboard"
  | "queue"
  | "jobs"
  | "delivery"
  | "agents"
  | "settings";

interface ToastItem {
  id: number;
  message: string;
  tone: "info" | "success" | "error";
}

const PAGE_META: Record<NavPage, { title: string; subtitle: string }> = {
  dashboard: {
    title: "总览仪表盘",
    subtitle: "高校学科竞赛发现、审核、制作与多通道交付一站式桌面工作台",
  },
  queue: {
    title: "赛事发现与三段队列",
    subtitle: "寻找候选 → 资格审核 → 排队制作，支持人工裁决与补充资料导入",
  },
  jobs: {
    title: "任务进度与验收中心",
    subtitle: "查看交付物清单、规则实测、逐轮视觉/浏览器验收截图与预算控制",
  },
  delivery: {
    title: "作品交付与内置浏览器",
    subtitle: "SMTP 邮件投递、后台无头浏览器填表上传、登录态与 Computer-Use 代理",
  },
  agents: {
    title: "Agent、供应商与运行时",
    subtitle: "管理八大内置角色模型路由、.env 密钥安全存储、可选 SDK 与系统提示词",
  },
  settings: {
    title: "参赛资料与系统设置",
    subtitle: "维护报名表个人信息/队员、搜索监测源、长任务冲奖参数与引擎隔离路径",
  },
};

export function App() {
  const [page, setPage] = useState<NavPage>("dashboard");
  const [context, setContext] = useState<AppContext | null>(null);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [loadingDash, setLoadingDash] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);

  const [focusedJobId, setFocusedJobId] = useState<string | null>(null);
  const [deliverJobId, setDeliverJobId] = useState<string | null>(null);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const { preference, systemDark, setPreference } = useTheme();

  const notify = useCallback(
    (message: string, tone: "info" | "success" | "error" = "info") => {
      const id = Date.now() + Math.random();
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 5200);
    },
    [],
  );

  const loadDashboard = useCallback(async () => {
    if (!isTauriRuntime()) return;
    setLoadingDash(true);
    try {
      const [ctx, dash] = await Promise.all([
        getAppContext(),
        bridgeCall<DashboardData>("dashboard"),
      ]);
      setContext(ctx);
      setDashboard(dash);
    } catch (err) {
      try {
        const ctx = await getAppContext();
        setContext(ctx);
      } catch {
        /* ignore */
      }
      notify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setLoadingDash(false);
    }
  }, [notify]);

  const cliRuns = useCliRuns(({ success }) => {
    setRefreshSignal((s) => s + 1);
    loadDashboard();
    notify(
      success ? "后台命令执行完成，已自动刷新数据" : "后台命令已结束（请查看底部终端输出）",
      success ? "success" : "info",
    );
  });

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleGlobalRefresh = () => {
    setRefreshSignal((s) => s + 1);
    loadDashboard();
  };

  const handleNavigate = (target: string, opts?: { jobId?: string }) => {
    if (opts?.jobId) setFocusedJobId(opts.jobId);
    setPage(target as NavPage);
  };

  const pendingReviewCount = dashboard
    ? dashboard.stats.candidate + dashboard.stats.needs_review
    : 0;
  const activeQueueCount = dashboard
    ? dashboard.stats.queued + dashboard.stats.processing
    : 0;

  const meta = PAGE_META[page];
  const engineReady = Boolean(
    context?.engineExists && context?.cliBuilt && context?.bridgeExists,
  );

  return (
    <div className="app-shell">
      {/* Left Navigation Rail */}
      <aside className="nav-rail">
        <div className="brand-header">
          <div className="brand-mark" aria-hidden="true">
            <Trophy size={18} />
          </div>
          <div>
            <div className="brand-title">高校竞赛工作台</div>
            <div className="brand-sub">Competition Studio · Tauri</div>
          </div>
        </div>

        <nav className="nav-list scroller" aria-label="主功能导航">
          <button
            type="button"
            className={`nav-item ${page === "dashboard" ? "is-active" : ""}`}
            onClick={() => setPage("dashboard")}
          >
            <LayoutDashboard size={17} />
            <span>总览仪表盘</span>
          </button>

          <button
            type="button"
            className={`nav-item ${page === "queue" ? "is-active" : ""}`}
            onClick={() => setPage("queue")}
          >
            <Compass size={17} />
            <span>赛事发现与队列</span>
            {pendingReviewCount > 0 && (
              <span className="nav-item-count is-alert" title="待审核/人工确认">
                {pendingReviewCount}
              </span>
            )}
          </button>

          <button
            type="button"
            className={`nav-item ${page === "jobs" ? "is-active" : ""}`}
            onClick={() => setPage("jobs")}
          >
            <CheckSquare size={17} />
            <span>任务与验收</span>
            {activeQueueCount > 0 && (
              <span className="nav-item-count" title="排队或处理中">
                {activeQueueCount}
              </span>
            )}
          </button>

          <button
            type="button"
            className={`nav-item ${page === "delivery" ? "is-active" : ""}`}
            onClick={() => setPage("delivery")}
          >
            <Send size={17} />
            <span>交付与浏览器</span>
          </button>

          <button
            type="button"
            className={`nav-item ${page === "agents" ? "is-active" : ""}`}
            onClick={() => setPage("agents")}
          >
            <Bot size={17} />
            <span>Agent 与模型</span>
          </button>

          <button
            type="button"
            className={`nav-item ${page === "settings" ? "is-active" : ""}`}
            onClick={() => setPage("settings")}
          >
            <Settings size={17} />
            <span>资料与系统设置</span>
          </button>
        </nav>

        <div className="nav-footer">
          <div className="engine-pill">
            <span
              className={`status-led ${
                !isTauriRuntime() ? "warn" : engineReady ? "ok" : "err"
              }`}
            />
            <span>
              {!isTauriRuntime()
                ? "浏览器预览模式"
                : engineReady
                  ? `引擎已连接 (${context?.nodeVersion || "Node"})`
                  : "等待核心引擎构建"}
            </span>
          </div>
          {context?.dataDir && (
            <div className="mono" style={{ fontSize: 11, color: "#60a5fa" }}>
              独立数据目录模式
            </div>
          )}
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <ListChecks size={13} />
            <span>核心零改动隔离架构</span>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="main-column">
        <header className="topbar">
          <div className="topbar-title-group">
            <h1 className="topbar-title">{meta.title}</h1>
            <span className="topbar-sub">{meta.subtitle}</span>
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => cliRuns.setDrawerOpen((o) => !o)}
            >
              <Terminal size={14} />
              运行终端
              {cliRuns.runningCount > 0 && (
                <span className="pill-running">{cliRuns.runningCount}</span>
              )}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleGlobalRefresh}
              disabled={loadingDash}
              title="刷新全部视图"
            >
              <RefreshCw size={14} />
              刷新
            </button>
          </div>
        </header>

        <main className="workspace-body scroller">
          {!isTauriRuntime() && (
            <div className="alert alert-warn">
              当前在普通浏览器中打开了开发预览。请通过 Tauri 桌面端（<code>pnpm tauri dev</code> 或构建出的 <code>competition-desktop.exe</code>）运行，以启用本地引擎桥接、实时 CLI 流、原生文件选择框和资源管理器集成。
            </div>
          )}

          {page === "dashboard" && (
            <DashboardPage
              data={dashboard}
              loading={loadingDash}
              onRefresh={handleGlobalRefresh}
              onNavigate={handleNavigate}
              onLaunchCli={cliRuns.launchRun}
              onNotify={notify}
            />
          )}

          {page === "queue" && (
            <QueuePage
              onLaunchCli={cliRuns.launchRun}
              onOpenJob={(jobId) => {
                setFocusedJobId(jobId);
                setPage("jobs");
              }}
              onNotify={notify}
              refreshSignal={refreshSignal}
            />
          )}

          {page === "jobs" && (
            <JobsPage
              initialJobId={focusedJobId}
              onLaunchCli={cliRuns.launchRun}
              onPreviewFile={(path) => setPreviewPath(path)}
              onDeliverJob={(jobId) => {
                setDeliverJobId(jobId);
                setPage("delivery");
              }}
              onNotify={notify}
              refreshSignal={refreshSignal}
            />
          )}

          {page === "delivery" && (
            <DeliveryBrowserPage
              initialJobId={deliverJobId}
              onLaunchCli={cliRuns.launchRun}
              onPreviewFile={(path) => setPreviewPath(path)}
              onNotify={notify}
              refreshSignal={refreshSignal}
            />
          )}

          {page === "agents" && (
            <AgentsPage
              onLaunchCli={cliRuns.launchRun}
              onNotify={notify}
              refreshSignal={refreshSignal}
            />
          )}

          {page === "settings" && (
            <SettingsPage
              context={context}
              onContextChanged={(next) => {
                setContext(next);
                setRefreshSignal((s) => s + 1);
                loadDashboard();
              }}
              themePreference={preference}
              systemDark={systemDark}
              onThemeChange={setPreference}
              onNotify={notify}
              refreshSignal={refreshSignal}
            />
          )}
        </main>

        <LiveTerminalDrawer
          runs={cliRuns.runs}
          activeRunId={cliRuns.activeRunId}
          onSelectRun={cliRuns.setActiveRunId}
          open={cliRuns.drawerOpen}
          onToggleOpen={() => cliRuns.setDrawerOpen((o) => !o)}
          verbose={cliRuns.verbose}
          onToggleVerbose={cliRuns.setVerbose}
          onStopRun={cliRuns.stopRun}
          onClearFinished={cliRuns.clearFinished}
          onNotify={(m) => notify(m, "info")}
        />
      </div>

      <FilePreviewModal
        path={previewPath}
        onClose={() => setPreviewPath(null)}
        onError={(m) => notify(m, "error")}
      />

      {/* Toast stack */}
      {toasts.length > 0 && (
        <div className="toast-stack" role="status" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`toast toast-${t.tone}`}>
              <span>{t.message}</span>
              <button
                type="button"
                className="icon-btn"
                aria-label="关闭通知"
                onClick={() =>
                  setToasts((prev) => prev.filter((x) => x.id !== t.id))
                }
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
export default App;

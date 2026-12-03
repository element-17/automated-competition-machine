import { useCallback, useEffect, useState } from "react";
import { bridgeCall, getAppContext, isAppReady } from "./api/tauri";
import { FilePreviewModal } from "./components/FilePreviewModal";
import { LiveTerminalDrawer } from "./components/LiveTerminalDrawer";
import { AmbientBackdrop } from "./components/layout/AmbientBackdrop";
import { AppSidebar } from "./components/layout/AppSidebar";
import { AppTopbar } from "./components/layout/AppTopbar";
import { AlertBanner, ToastStack } from "./components/ui";
import { useCliRuns } from "./hooks/useCliRuns";
import { useTheme } from "./hooks/useTheme";
import { useToasts } from "./hooks/useToasts";
import { AgentsPage } from "./pages/AgentsPage";
import { DashboardPage } from "./pages/DashboardPage";
import { DeliveryBrowserPage } from "./pages/DeliveryBrowserPage";
import { JobsPage } from "./pages/JobsPage";
import { QueuePage } from "./pages/QueuePage";
import { SettingsPage } from "./pages/SettingsPage";
import type { AppContext, DashboardData, NavPage } from "./types";

const PAGE_TITLES: Record<NavPage, string> = {
  dashboard: "总览",
  queue: "赛事队列",
  jobs: "任务与验收",
  delivery: "交付与浏览器",
  agents: "Agent 与模型",
  settings: "资料与设置",
};

const NARROW_PAGES = new Set<NavPage>(["settings"]);

export function App() {
  const [page, setPage] = useState<NavPage>("dashboard");
  const [context, setContext] = useState<AppContext | null>(null);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [loadingDash, setLoadingDash] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);

  const [focusedJobId, setFocusedJobId] = useState<string | null>(null);
  const [deliverJobId, setDeliverJobId] = useState<string | null>(null);
  const [previewPath, setPreviewPath] = useState<string | null>(null);

  const { preference, systemDark, resolved, setPreference } = useTheme();
  const { toasts, notify, dismiss, pause, resume } = useToasts();
  const overLight = resolved === "light";

  const loadDashboard = useCallback(async () => {
    if (!isAppReady()) return;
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
        setContext(await getAppContext());
      } catch {
        /* 仅用于尽量展示路径状态 */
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
      success ? "后台任务完成，已刷新数据" : "后台任务结束，请查看终端输出",
      success ? "success" : "info",
    );
  });

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  // Allow URL ?tab=queue|jobs|delivery|agents|settings for deep links & visual QA
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    if (
      t &&
      ["dashboard", "queue", "jobs", "delivery", "agents", "settings"].includes(t)
    ) {
      setPage(t as NavPage);
    }
  }, []);

  const handleGlobalRefresh = () => {
    setRefreshSignal((s) => s + 1);
    loadDashboard();
  };

  const handleNavigate = (target: string, opts?: { jobId?: string }) => {
    if (opts?.jobId) setFocusedJobId(opts.jobId);
    setPage(target as NavPage);
  };

  const toggleThemeQuick = () => {
    const target = resolved === "dark" ? "light" : "dark";
    const sys = systemDark ? "dark" : "light";
    setPreference(target === sys ? "system" : target);
  };

  const pendingReviewCount = dashboard
    ? dashboard.stats.candidate + dashboard.stats.needs_review
    : 0;
  const activeQueueCount = dashboard
    ? dashboard.stats.queued + dashboard.stats.processing
    : 0;
  const engineReady = Boolean(
    context?.engineExists && context?.cliBuilt && context?.bridgeExists,
  );

  return (
    <>
      <AmbientBackdrop />
      <div className="app-shell">
        <AppSidebar
          page={page}
          onSelectPage={setPage}
          pendingReviewCount={pendingReviewCount}
          activeQueueCount={activeQueueCount}
          context={context}
          engineReady={engineReady}
          resolvedTheme={resolved}
          onToggleTheme={toggleThemeQuick}
        />

        <div className="main-column">
          <AppTopbar
            title={PAGE_TITLES[page]}
            synced={Boolean(dashboard)}
            runningCount={cliRuns.runningCount}
            loading={loadingDash}
            overLight={overLight}
            onToggleTerminal={() => cliRuns.setDrawerOpen((o) => !o)}
            onRefresh={handleGlobalRefresh}
          />

          <main className="workspace-body scroller">
            <div
              className={`page-wrap ${NARROW_PAGES.has(page) ? "is-narrow" : ""}`}
            >
              {!isAppReady() && (
                <AlertBanner tone="warn">
                  当前在普通浏览器中运行，请通过 <code>pnpm tauri dev</code> 或桌面端{" "}
                  <code>competition-desktop.exe</code> 启动以连接本地引擎。
                </AlertBanner>
              )}

              {page === "dashboard" && (
                <DashboardPage
                  data={dashboard}
                  loading={loadingDash}
                  overLight={overLight}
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
            </div>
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

        <ToastStack
          toasts={toasts}
          onDismiss={dismiss}
          onPause={pause}
          onResume={resume}
        />
      </div>
    </>
  );
}
export default App;

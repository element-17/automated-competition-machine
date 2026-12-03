import {
  Bot,
  CheckSquare,
  Compass,
  LayoutDashboard,
  Moon,
  Send,
  Settings,
  Sun,
} from "lucide-react";
import { isAppReady } from "../../api/tauri";
import type { AppContext, NavPage } from "../../types";

interface AppSidebarProps {
  page: NavPage;
  onSelectPage: (page: NavPage) => void;
  pendingReviewCount: number;
  activeQueueCount: number;
  context: AppContext | null;
  engineReady: boolean;
  resolvedTheme: "light" | "dark";
  onToggleTheme: () => void;
}

export function AppSidebar({
  page,
  onSelectPage,
  pendingReviewCount,
  activeQueueCount,
  context,
  engineReady,
  resolvedTheme,
  onToggleTheme,
}: AppSidebarProps) {
  return (
    <aside className="nav-rail">
      <nav className="nav-list scroller" aria-label="主导航">
        <div className="nav-group-label">工作流</div>
        <button
          type="button"
          className={`nav-item ${page === "dashboard" ? "is-active" : ""}`}
          aria-current={page === "dashboard" ? "page" : undefined}
          onClick={() => onSelectPage("dashboard")}
        >
          <LayoutDashboard size={16} strokeWidth={1.45} />
          <span>总览</span>
        </button>

        <button
          type="button"
          className={`nav-item ${page === "queue" ? "is-active" : ""}`}
          aria-current={page === "queue" ? "page" : undefined}
          onClick={() => onSelectPage("queue")}
        >
          <Compass size={16} strokeWidth={1.45} />
          <span>赛事队列</span>
          {pendingReviewCount > 0 && (
            <span
              className="nav-item-count is-alert"
              title={`待审核/待确认 ${pendingReviewCount} 场`}
            >
              {pendingReviewCount}
            </span>
          )}
        </button>

        <button
          type="button"
          className={`nav-item ${page === "jobs" ? "is-active" : ""}`}
          aria-current={page === "jobs" ? "page" : undefined}
          onClick={() => onSelectPage("jobs")}
        >
          <CheckSquare size={16} strokeWidth={1.45} />
          <span>任务与验收</span>
          {activeQueueCount > 0 && (
            <span
              className="nav-item-count"
              title={`排队/处理中 ${activeQueueCount} 场`}
            >
              {activeQueueCount}
            </span>
          )}
        </button>

        <button
          type="button"
          className={`nav-item ${page === "delivery" ? "is-active" : ""}`}
          aria-current={page === "delivery" ? "page" : undefined}
          onClick={() => onSelectPage("delivery")}
        >
          <Send size={16} strokeWidth={1.45} />
          <span>交付与浏览器</span>
        </button>

        <div className="nav-group-label">系统</div>
        <button
          type="button"
          className={`nav-item ${page === "agents" ? "is-active" : ""}`}
          aria-current={page === "agents" ? "page" : undefined}
          onClick={() => onSelectPage("agents")}
        >
          <Bot size={16} strokeWidth={1.45} />
          <span>Agent 与模型</span>
        </button>

        <button
          type="button"
          className={`nav-item ${page === "settings" ? "is-active" : ""}`}
          aria-current={page === "settings" ? "page" : undefined}
          onClick={() => onSelectPage("settings")}
        >
          <Settings size={16} strokeWidth={1.45} />
          <span>资料与设置</span>
        </button>
      </nav>

      <div className="nav-footer">
        <div
          className="engine-pill"
          title={context?.engineDir || "未检测到核心引擎"}
        >
          <span
            className={`status-led ${
              !isAppReady() ? "warn" : engineReady ? "ok" : "err"
            }`}
          />
          <span>
            {!isAppReady()
              ? "浏览器预览"
              : engineReady
                ? `引擎就绪 · ${context?.nodeVersion || "Node"}`
                : "待构建 dist"}
          </span>
        </div>
        <div className="nav-footer-row">
          <span className="muted-text" style={{ fontSize: 11.5 }}>
            {context?.dataDir ? "隔离数据目录" : "默认工作区"}
          </span>
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleTheme}
            aria-label={
              resolvedTheme === "dark" ? "切换到浅色模式" : "切换到深色模式"
            }
            title={resolvedTheme === "dark" ? "切换浅色模式" : "切换深色模式"}
          >
            {resolvedTheme === "dark" ? (
              <Sun size={15} strokeWidth={1.5} />
            ) : (
              <Moon size={15} strokeWidth={1.5} />
            )}
          </button>
        </div>
      </div>
    </aside>
  );
}

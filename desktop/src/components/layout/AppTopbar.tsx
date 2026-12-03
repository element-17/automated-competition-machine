import { useRef } from "react";
import { RefreshCw, Terminal } from "lucide-react";
import { isAppReady, isTauriRuntime } from "../../api/tauri";
import { LiquidGlassSurface } from "../LiquidGlassSurface";

interface AppTopbarProps {
  title: string;
  synced: boolean;
  runningCount: number;
  loading: boolean;
  overLight: boolean;
  onToggleTerminal: () => void;
  onRefresh: () => void;
}

export function AppTopbar({
  title,
  synced,
  runningCount,
  loading,
  overLight,
  onToggleTerminal,
  onRefresh,
}: AppTopbarProps) {
  const topbarRef = useRef<HTMLElement | null>(null);

  return (
    <header ref={topbarRef} className="topbar-glass">
      <div className="topbar-title-group">
        <h1 className="topbar-title">{title}</h1>
        {!isTauriRuntime() && isAppReady() && (
          <span className="topbar-pill">Liquid Glass 预览</span>
        )}
        {runningCount > 0 ? (
          <span className="topbar-pill is-live">
            <span className="status-led ok" />
            {runningCount} 项运行中
          </span>
        ) : (
          synced && (
            <span className="topbar-pill">
              <span className="status-led ok" />
              已同步
            </span>
          )
        )}
      </div>

      <div className="topbar-actions">
        <LiquidGlassSurface
          padding="6px 14px"
          cornerRadius={999}
          elasticity={0.18}
          overLight={overLight}
          mouseContainer={topbarRef}
          onClick={onToggleTerminal}
          title="展开或收起实时 CLI 执行终端"
        >
          <Terminal size={14} strokeWidth={1.5} />
          <span>终端</span>
          {runningCount > 0 && (
            <span className="pill-running">{runningCount}</span>
          )}
        </LiquidGlassSurface>
        <button
          type="button"
          className="icon-btn"
          onClick={onRefresh}
          disabled={loading}
          aria-label="刷新数据"
          title="刷新数据"
        >
          <RefreshCw size={15} strokeWidth={1.5} />
        </button>
      </div>
    </header>
  );
}

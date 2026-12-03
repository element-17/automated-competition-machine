import type { FormEvent } from "react";
import { Trash2 } from "lucide-react";
import { AlertBanner, EmptyState, Panel } from "../../components/ui";
import type { BrowserSessionItem, BrowserSettings } from "../../types";

interface BrowserSessionsPanelProps {
  availability: Record<string, unknown> | null;
  sessions: BrowserSessionItem[];
  browserCfg: BrowserSettings | null;
  onChangeBrowserCfg: (next: BrowserSettings) => void;
  onSaveBrowserCfg: (e: FormEvent) => void;
  onDeleteSession: (name: string) => void;
  onCheckStatus: () => void;
}

export function BrowserSessionsPanel({
  availability,
  sessions,
  browserCfg,
  onChangeBrowserCfg,
  onSaveBrowserCfg,
  onDeleteSession,
  onCheckStatus,
}: BrowserSessionsPanelProps) {
  return (
    <div>
      <Panel
        title={`已保存登录会话 (${sessions.length})`}
        actions={
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={onCheckStatus}
          >
            环境检测
          </button>
        }
      >
        {availability && (
          <AlertBanner tone="info">
            Playwright 状态：
            {String(
              availability.available ??
                availability.ready ??
                JSON.stringify(availability).slice(0, 120),
            )}
          </AlertBanner>
        )}
        {sessions.length === 0 ? (
          <EmptyState>尚未保存任何站点登录态。</EmptyState>
        ) : (
          <div className="list-stack">
            {sessions.map((s) => (
              <div key={s.name} className="file-row">
                <div>
                  <strong>{s.name}</strong>
                  <div className="cell-sub">
                    {(s.sizeBytes / 1024).toFixed(1)} KB · 更新于{" "}
                    {s.updatedAt.slice(0, 19).replace("T", " ")}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-danger btn-xs"
                  onClick={() => onDeleteSession(s.name)}
                >
                  <Trash2 size={13} />
                  删除
                </button>
              </div>
            ))}
          </div>
        )}
      </Panel>

      {browserCfg && (
        <form className="panel" onSubmit={onSaveBrowserCfg}>
          <h2 className="panel-title" style={{ marginBlockEnd: 12 }}>
            内置浏览器开关设置
          </h2>
          <div className="list-stack">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={browserCfg.enabled}
                onChange={(e) =>
                  onChangeBrowserCfg({
                    ...browserCfg,
                    enabled: e.target.checked,
                  })
                }
              />
              <span>启用内置后台浏览器</span>
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={browserCfg.autoFallback}
                onChange={(e) =>
                  onChangeBrowserCfg({
                    ...browserCfg,
                    autoFallback: e.target.checked,
                  })
                }
              />
              <span>静态抓包失败或遇到动态 SPA 官网时自动回退无头浏览器</span>
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={browserCfg.downloadAttachments}
                onChange={(e) =>
                  onChangeBrowserCfg({
                    ...browserCfg,
                    downloadAttachments: e.target.checked,
                  })
                }
              />
              <span>研究赛事时自动用浏览器下载附件并入库</span>
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={browserCfg.headless}
                onChange={(e) =>
                  onChangeBrowserCfg({
                    ...browserCfg,
                    headless: e.target.checked,
                  })
                }
              />
              <span>后台无头模式运行（不弹出窗口，不抢焦点）</span>
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={browserCfg.useVision}
                onChange={(e) =>
                  onChangeBrowserCfg({
                    ...browserCfg,
                    useVision: e.target.checked,
                  })
                }
              />
              <span>优先使用视觉截图 + @e 元素标注决策</span>
            </label>
            <div className="field" style={{ maxWidth: 220 }}>
              <label htmlFor="br-steps">最大交互步数 (3–40)</label>
              <input
                id="br-steps"
                type="number"
                min={3}
                max={40}
                className="input"
                value={browserCfg.maxSteps}
                onChange={(e) =>
                  onChangeBrowserCfg({
                    ...browserCfg,
                    maxSteps: Number(e.target.value) || 14,
                  })
                }
              />
            </div>
          </div>
          <div style={{ marginBlockStart: 14 }}>
            <button type="submit" className="btn btn-primary btn-sm">
              保存浏览器配置
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

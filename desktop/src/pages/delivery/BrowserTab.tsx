import { useState } from "react";
import { Bot, KeyRound, Play, Trash2 } from "lucide-react";
import { bridgeCall } from "../../api/tauri";
import type { BrowserSessionItem, BrowserSettings } from "../../types";

interface BrowserTabProps {
  browserAvail: Record<string, unknown> | null;
  browserCfg: BrowserSettings | null;
  setBrowserCfg: (next: BrowserSettings) => void;
  sessions: BrowserSessionItem[];
  onLaunchCli: (label: string, args: string[]) => Promise<unknown>;
  onReload: () => Promise<void>;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
}

export function BrowserTab({
  browserAvail,
  browserCfg,
  setBrowserCfg,
  sessions,
  onLaunchCli,
  onReload,
  onNotify,
}: BrowserTabProps) {
  const [loginUrl, setLoginUrl] = useState("");
  const [loginProfile, setLoginProfile] = useState("");
  const [agentUrl, setAgentUrl] = useState("");
  const [agentGoal, setAgentGoal] = useState("");
  const [agentProfile, setAgentProfile] = useState("");
  const [agentNoVision, setAgentNoVision] = useState(false);

  const handleSaveBrowserCfg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!browserCfg) return;
    try {
      await bridgeCall("save_browser", { browser: browserCfg });
      onNotify("内置浏览器设置已保存", "success");
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleDeleteSession = async (name: string) => {
    if (!window.confirm(`确认删除已保存的登录会话「${name}」？`)) return;
    try {
      await bridgeCall("browser_session_remove", { name });
      onNotify(`已删除登录会话 ${name}`, "success");
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  return (
    <div className="grid-2">
      <div>
        <form
          className="panel"
          onSubmit={(e) => {
            e.preventDefault();
            if (!loginUrl.trim()) return;
            const args = ["browser-login", loginUrl.trim()];
            if (loginProfile.trim()) args.push("--profile", loginProfile.trim());
            onLaunchCli("交互式登录保存 Cookie", args);
          }}
        >
          <h2 className="panel-title" style={{ marginBlockEnd: 6 }}>
            <KeyRound size={15} />
            人工登录赛事官网并保存持久会话 (browser-login)
          </h2>
          <p className="panel-subtitle" style={{ marginBlockEnd: 12 }}>
            弹出独立浏览器窗口供人工扫码/密码登录，保存 Cookie 后后台无头代理即可复用，不占用鼠标。
          </p>
          <div className="form-grid">
            <div className="field field-full">
              <label htmlFor="login-url">需要登录的官网地址</label>
              <input
                id="login-url"
                type="url"
                required
                className="input"
                value={loginUrl}
                onChange={(e) => setLoginUrl(e.target.value)}
                placeholder="https://www.saikr.com/..."
              />
            </div>
            <div className="field field-full">
              <label htmlFor="login-profile">会话名称（留空按域名自动命名）</label>
              <input
                id="login-profile"
                className="input"
                value={loginProfile}
                onChange={(e) => setLoginProfile(e.target.value)}
                placeholder="例如：saikr.com"
              />
            </div>
          </div>
          <div style={{ marginBlockStart: 12 }}>
            <button type="submit" className="btn btn-primary btn-sm">
              弹出登录窗口
            </button>
          </div>
        </form>

        <form
          className="panel"
          onSubmit={(e) => {
            e.preventDefault();
            if (!agentUrl.trim() || !agentGoal.trim()) return;
            const args = [
              "browser-agent",
              agentUrl.trim(),
              "--goal",
              agentGoal.trim(),
            ];
            if (agentProfile.trim()) args.push("--profile", agentProfile.trim());
            if (agentNoVision) args.push("--no-vision");
            onLaunchCli("后台浏览器代理 (browser-agent)", args);
          }}
        >
          <h2 className="panel-title" style={{ marginBlockEnd: 6 }}>
            <Bot size={15} />
            运行后台 Computer-Use 浏览器代理 (browser-agent)
          </h2>
          <p className="panel-subtitle" style={{ marginBlockEnd: 12 }}>
            在无头浏览器中自主点击、翻页、查找公告或下载比赛附件，不影响你正常使用电脑。
          </p>
          <div className="form-grid">
            <div className="field field-full">
              <label htmlFor="agent-url">起始网址</label>
              <input
                id="agent-url"
                type="url"
                required
                className="input"
                value={agentUrl}
                onChange={(e) => setAgentUrl(e.target.value)}
                placeholder="https://..."
              />
            </div>
            <div className="field field-full">
              <label htmlFor="agent-goal">交互目标</label>
              <textarea
                id="agent-goal"
                required
                className="textarea"
                value={agentGoal}
                onChange={(e) => setAgentGoal(e.target.value)}
                placeholder="例如：找到 2026 届竞赛通知与评审细则，并下载所有附件模板"
              />
            </div>
            <div className="field">
              <label htmlFor="agent-prof">复用登录会话（可选）</label>
              <input
                id="agent-prof"
                className="input"
                value={agentProfile}
                onChange={(e) => setAgentProfile(e.target.value)}
              />
            </div>
            <div className="field" style={{ justifyContent: "flex-end" }}>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={agentNoVision}
                  onChange={(e) => setAgentNoVision(e.target.checked)}
                />
                <span>纯 DOM 模式（--no-vision）</span>
              </label>
            </div>
          </div>
          <div style={{ marginBlockStart: 12 }}>
            <button type="submit" className="btn btn-primary btn-sm">
              <Play size={14} />
              启动后台浏览器代理
            </button>
          </div>
        </form>
      </div>

      <div>
        <div className="panel">
          <div className="panel-header">
            <h2 className="panel-title">已保存登录会话 ({sessions.length})</h2>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => onLaunchCli("检查浏览器环境", ["browser-status"])}
            >
              环境检测
            </button>
          </div>
          {browserAvail && (
            <div className="alert alert-info">
              Playwright 状态：
              {String(
                browserAvail.available ??
                  browserAvail.ready ??
                  JSON.stringify(browserAvail).slice(0, 120),
              )}
            </div>
          )}
          {sessions.length === 0 ? (
            <div className="empty-state">尚未保存任何站点登录态。</div>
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
                    onClick={() => handleDeleteSession(s.name)}
                  >
                    <Trash2 size={13} />
                    删除
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {browserCfg && (
          <form className="panel" onSubmit={handleSaveBrowserCfg}>
            <h2 className="panel-title" style={{ marginBlockEnd: 12 }}>
              内置浏览器开关设置
            </h2>
            <div className="list-stack">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={browserCfg.enabled}
                  onChange={(e) =>
                    setBrowserCfg({ ...browserCfg, enabled: e.target.checked })
                  }
                />
                <span>启用内置后台浏览器</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={browserCfg.autoFallback}
                  onChange={(e) =>
                    setBrowserCfg({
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
                    setBrowserCfg({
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
                    setBrowserCfg({ ...browserCfg, headless: e.target.checked })
                  }
                />
                <span>后台无头模式运行（不弹出窗口，不抢焦点）</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={browserCfg.useVision}
                  onChange={(e) =>
                    setBrowserCfg({ ...browserCfg, useVision: e.target.checked })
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
                    setBrowserCfg({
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
    </div>
  );
}

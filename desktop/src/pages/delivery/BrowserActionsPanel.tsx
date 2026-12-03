import { useState } from "react";
import { Bot, KeyRound, Play } from "lucide-react";

interface BrowserActionsPanelProps {
  onLaunchCli: (label: string, args: string[]) => Promise<unknown>;
}

export function BrowserActionsPanel({ onLaunchCli }: BrowserActionsPanelProps) {
  const [loginUrl, setLoginUrl] = useState("");
  const [loginProfile, setLoginProfile] = useState("");
  const [agentUrl, setAgentUrl] = useState("");
  const [agentGoal, setAgentGoal] = useState("");
  const [agentProfile, setAgentProfile] = useState("");
  const [agentNoVision, setAgentNoVision] = useState(false);

  return (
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
          弹出独立浏览器窗口供人工扫码/密码登录，保存 Cookie
          后后台无头代理即可复用，不占用鼠标。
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
  );
}

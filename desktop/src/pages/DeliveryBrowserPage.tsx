import { useCallback, useEffect, useState } from "react";
import {
  Bot,
  Eye,
  FolderOpen,
  Globe,
  KeyRound,
  Mail,
  Play,
  RefreshCw,
  Send,
  Trash2,
} from "lucide-react";
import { bridgeCall, revealInExplorer } from "../api/tauri";
import { StatusBadge } from "../components/StatusBadge";
import type {
  BrowserSessionItem,
  BrowserSettings,
  DeliveryRecord,
  DeliverySettings,
  RecentJob,
} from "../types";

interface DeliveryBrowserPageProps {
  initialJobId?: string | null;
  onLaunchCli: (label: string, args: string[]) => Promise<unknown>;
  onPreviewFile: (path: string) => void;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
  refreshSignal: number;
}

type SubTab = "deliver" | "browser" | "smtp";

interface TargetInfo {
  jobId: string;
  competitionTitle: string;
  jobDir: string;
  files: string[];
  bundleZipPath: string | null;
  detectedTargets: Array<{
    channel: "email" | "browser";
    target: string;
    reason: string;
  }>;
}

export function DeliveryBrowserPage({
  initialJobId,
  onLaunchCli,
  onPreviewFile,
  onNotify,
  refreshSignal,
}: DeliveryBrowserPageProps) {
  const [subTab, setSubTab] = useState<SubTab>("deliver");
  const [loading, setLoading] = useState(false);

  // Deliveries state
  const [deliveries, setDeliveries] = useState<DeliveryRecord[]>([]);
  const [jobs, setJobs] = useState<RecentJob[]>([]);
  const [deliveryCfg, setDeliveryCfg] = useState<DeliverySettings | null>(null);
  const [emailReady, setEmailReady] = useState(false);
  const [hasSmtpPass, setHasSmtpPass] = useState(false);
  const [smtpPassword, setSmtpPassword] = useState("");

  // Delivery form
  const [selectedJobId, setSelectedJobId] = useState<string>(initialJobId || "");
  const [targetInfo, setTargetInfo] = useState<TargetInfo | null>(null);
  const [channel, setChannel] = useState<"auto" | "email" | "browser">("auto");
  const [targetAddr, setTargetAddr] = useState("");
  const [subject, setSubject] = useState("");
  const [browserProfile, setBrowserProfile] = useState("");
  const [instructions, setInstructions] = useState("");
  const [execMode, setExecMode] = useState<"dry_run" | "fill_only" | "live">(
    "dry_run",
  );

  // Browser state
  const [browserAvail, setBrowserAvail] = useState<Record<string, unknown> | null>(null);
  const [browserCfg, setBrowserCfg] = useState<BrowserSettings | null>(null);
  const [sessions, setSessions] = useState<BrowserSessionItem[]>([]);
  const [loginUrl, setLoginUrl] = useState("");
  const [loginProfile, setLoginProfile] = useState("");
  const [agentUrl, setAgentUrl] = useState("");
  const [agentGoal, setAgentGoal] = useState("");
  const [agentProfile, setAgentProfile] = useState("");
  const [agentNoVision, setAgentNoVision] = useState(false);

  useEffect(() => {
    if (initialJobId) {
      setSelectedJobId(initialJobId);
      setSubTab("deliver");
    }
  }, [initialJobId]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [delRes, brRes] = await Promise.all([
        bridgeCall<{
          deliveries: DeliveryRecord[];
          recentJobs: RecentJob[];
          delivery: DeliverySettings;
          emailReady: boolean;
          hasSmtpPass: boolean;
        }>("deliveries_overview"),
        bridgeCall<{
          availability: Record<string, unknown>;
          settings: BrowserSettings;
          sessions: BrowserSessionItem[];
        }>("browser_overview"),
      ]);
      setDeliveries(delRes.deliveries || []);
      setJobs(delRes.recentJobs || []);
      setDeliveryCfg(delRes.delivery);
      setEmailReady(delRes.emailReady);
      setHasSmtpPass(delRes.hasSmtpPass);
      if (!selectedJobId && delRes.recentJobs?.length) {
        setSelectedJobId(delRes.recentJobs[0]!.id);
      }

      setBrowserAvail(brRes.availability || null);
      setBrowserCfg(brRes.settings);
      setSessions(brRes.sessions || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setLoading(false);
    }
  }, [onNotify, selectedJobId]);

  useEffect(() => {
    loadAll();
  }, [loadAll, refreshSignal]);

  useEffect(() => {
    if (!selectedJobId) {
      setTargetInfo(null);
      return;
    }
    bridgeCall<TargetInfo>("delivery_targets", { jobId: selectedJobId })
      .then((info) => {
        setTargetInfo(info);
        if (info.detectedTargets.length > 0) {
          setChannel(info.detectedTargets[0]!.channel);
          setTargetAddr(info.detectedTargets[0]!.target);
        } else {
          setTargetAddr("");
        }
      })
      .catch(() => setTargetInfo(null));
  }, [selectedJobId]);

  const handleRunDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedJobId) {
      onNotify("请先选择要交付的任务", "error");
      return;
    }
    if (
      execMode === "live" &&
      !window.confirm(
        "确认执行正式对外交付？此操作将真正发送邮件或在官网点击最终提交按钮。",
      )
    ) {
      return;
    }

    const args = ["deliver", selectedJobId, "--channel", channel];
    if (targetAddr.trim()) args.push("--to", targetAddr.trim());
    if (subject.trim()) args.push("--subject", subject.trim());
    if (browserProfile.trim()) args.push("--profile", browserProfile.trim());
    if (instructions.trim()) args.push("--instructions", instructions.trim());
    if (execMode === "fill_only") {
      args.push("--send");
    } else if (execMode === "live") {
      args.push("--send");
      if (channel !== "email") args.push("--submit");
    }

    try {
      await onLaunchCli(
        execMode === "dry_run"
          ? "演练交付预览"
          : execMode === "fill_only"
            ? "浏览器填表上传（提交前暂停）"
            : "正式执行作品交付",
        args,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleSaveBrowserCfg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!browserCfg) return;
    try {
      await bridgeCall("save_browser", { browser: browserCfg });
      onNotify("内置浏览器设置已保存", "success");
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleSaveSmtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliveryCfg) return;
    try {
      await bridgeCall("save_delivery", {
        delivery: deliveryCfg,
        smtpPassword: smtpPassword.trim() || undefined,
      });
      setSmtpPassword("");
      onNotify("邮箱 SMTP 与交付设置已保存（授权码已安全写入 .env）", "success");
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleDeleteSession = async (name: string) => {
    if (!window.confirm(`确认删除已保存的登录会话「${name}」？`)) return;
    try {
      await bridgeCall("browser_session_remove", { name });
      onNotify(`已删除登录会话 ${name}`, "success");
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  return (
    <div>
      <div className="toolbar">
        <div className="tablist" role="tablist" aria-label="交付与浏览器分区" style={{ marginBlockEnd: 0 }}>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={subTab === "deliver"}
            onClick={() => setSubTab("deliver")}
          >
            <Send size={14} />
            作品交付工作台
          </button>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={subTab === "browser"}
            onClick={() => setSubTab("browser")}
          >
            <Globe size={14} />
            内置浏览器与登录态 ({sessions.length})
          </button>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={subTab === "smtp"}
            onClick={() => setSubTab("smtp")}
          >
            <Mail size={14} />
            发件邮箱 SMTP 与策略
          </button>
        </div>

        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={loadAll}
          disabled={loading}
        >
          <RefreshCw size={14} />
          刷新
        </button>
      </div>

      {subTab === "deliver" && (
        <div className="grid-2">
          <form className="panel" onSubmit={handleRunDelivery}>
            <div className="panel-header">
              <div>
                <h2 className="panel-title">执行作品交付 (deliver)</h2>
                <p className="panel-subtitle">
                  默认采用安全演练模式：邮箱生成 .eml 预览，浏览器无头打开并截图不提交。
                </p>
              </div>
              <StatusBadge
                value={emailReady ? "passed" : "unverified"}
                label={emailReady ? "SMTP 已就绪" : "SMTP 未配置"}
              />
            </div>

            <div className="form-grid">
              <div className="field field-full">
                <label htmlFor="del-job">选择要交付的任务</label>
                <select
                  id="del-job"
                  className="select"
                  value={selectedJobId}
                  onChange={(e) => setSelectedJobId(e.target.value)}
                >
                  <option value="">-- 请选择任务 --</option>
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>
                      [{j.state}] {j.competitionTitle} ({j.id.slice(0, 8)})
                    </option>
                  ))}
                </select>
              </div>

              {targetInfo && (
                <div className="field field-full">
                  <div className="alert alert-info" style={{ marginBlockEnd: 0 }}>
                    <div>
                      <strong>可交付文件：</strong>
                      {targetInfo.files.length} 个
                      {targetInfo.bundleZipPath ? "（含 最终提交包.zip）" : ""}
                    </div>
                    {targetInfo.detectedTargets.length > 0 && (
                      <div style={{ marginBlockStart: 6 }}>
                        <strong>自动识别通道：</strong>
                        <div className="chip-list" style={{ marginBlockStart: 4 }}>
                          {targetInfo.detectedTargets.map((t, i) => (
                            <button
                              key={i}
                              type="button"
                              className="chip"
                              style={{ cursor: "pointer" }}
                              onClick={() => {
                                setChannel(t.channel);
                                setTargetAddr(t.target);
                              }}
                            >
                              [{t.channel}] {t.target}（{t.reason}）
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="field">
                <label htmlFor="del-channel">交付通道</label>
                <select
                  id="del-channel"
                  className="select"
                  value={channel}
                  onChange={(e) =>
                    setChannel(e.target.value as "auto" | "email" | "browser")
                  }
                >
                  <option value="auto">自动识别 (auto)</option>
                  <option value="email">邮箱附件投递 (SMTP)</option>
                  <option value="browser">内置无头浏览器填表上传</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="del-mode">安全执行模式</label>
                <select
                  id="del-mode"
                  className="select"
                  value={execMode}
                  onChange={(e) =>
                    setExecMode(
                      e.target.value as "dry_run" | "fill_only" | "live",
                    )
                  }
                >
                  <option value="dry_run">演练预览（推荐，不对外发送）</option>
                  <option value="fill_only">
                    正式填表/发信（浏览器提交前截图暂停）
                  </option>
                  <option value="live">正式发送 / 允许浏览器直接提交</option>
                </select>
              </div>

              <div className="field field-full">
                <label htmlFor="del-target">
                  收件邮箱或在线提交网址（留空则自动识别）
                </label>
                <input
                  id="del-target"
                  className="input"
                  value={targetAddr}
                  onChange={(e) => setTargetAddr(e.target.value)}
                  placeholder="submit@example.edu.cn 或 https://..."
                />
              </div>

              {channel !== "browser" && (
                <div className="field field-full">
                  <label htmlFor="del-subject">邮件主题（可选，留空自动按命名规则生成）</label>
                  <input
                    id="del-subject"
                    className="input"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                  />
                </div>
              )}

              {channel !== "email" && (
                <>
                  <div className="field">
                    <label htmlFor="del-profile">复用浏览器登录会话（可选）</label>
                    <input
                      id="del-profile"
                      className="input"
                      list="saved-browser-profiles"
                      value={browserProfile}
                      onChange={(e) => setBrowserProfile(e.target.value)}
                      placeholder="留空按域名自动匹配"
                    />
                    <datalist id="saved-browser-profiles">
                      {sessions.map((s) => (
                        <option key={s.name} value={s.name} />
                      ))}
                    </datalist>
                  </div>
                  <div className="field field-full">
                    <label htmlFor="del-inst">给浏览器填表代理的补充说明（如所选赛道）</label>
                    <textarea
                      id="del-inst"
                      className="textarea"
                      value={instructions}
                      onChange={(e) => setInstructions(e.target.value)}
                      placeholder="例如：选择高教主赛道-创意组，确认勾选承诺书…"
                    />
                  </div>
                </>
              )}
            </div>

            <div style={{ marginBlockStart: 16 }}>
              <button
                type="submit"
                className={
                  execMode === "live" ? "btn btn-danger" : "btn btn-primary"
                }
                disabled={!selectedJobId}
              >
                <Send size={14} />
                {execMode === "dry_run"
                  ? "运行演练预览"
                  : execMode === "fill_only"
                    ? "执行交付（提交前暂停确认）"
                    : "正式对外交付"}
              </button>
            </div>
          </form>

          <div className="panel">
            <div className="panel-header">
              <h2 className="panel-title">
                历史交付回执 ({deliveries.length})
              </h2>
            </div>
            {deliveries.length === 0 ? (
              <div className="empty-state">尚无交付记录。</div>
            ) : (
              <div className="list-stack scroller" style={{ maxHeight: 540, overflowY: "auto" }}>
                {deliveries.map((d) => {
                  const rec = (d.receipt || {}) as Record<string, unknown>;
                  const previewPath =
                    typeof rec.previewPath === "string" ? rec.previewPath : null;
                  const screenshots = Array.isArray(rec.screenshots)
                    ? (rec.screenshots as string[])
                    : [];
                  return (
                    <div
                      key={d.id}
                      className="panel"
                      style={{ marginBlockEnd: 0, padding: "12px 14px" }}
                    >
                      <div className="panel-header" style={{ marginBlockEnd: 6 }}>
                        <div className="btn-group">
                          <StatusBadge value={d.status} />
                          <span className="chip">{d.channel}</span>
                        </div>
                        <span className="muted-text tabular" style={{ fontSize: 11.5 }}>
                          {String(d.createdAt || "").slice(0, 19).replace("T", " ")}
                        </span>
                      </div>
                      <div className="cell-title" style={{ fontSize: 13 }}>
                        {d.target}
                      </div>
                      <div className="cell-sub" style={{ marginBlockEnd: 8 }}>
                        {d.summary}
                      </div>
                      <div className="btn-group">
                        {previewPath && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-xs"
                            onClick={() => onPreviewFile(previewPath)}
                          >
                            <Eye size={12} />
                            预览回执/邮件
                          </button>
                        )}
                        {screenshots.map((shot, idx) => (
                          <button
                            key={idx}
                            type="button"
                            className="btn btn-secondary btn-xs"
                            onClick={() => onPreviewFile(shot)}
                          >
                            截图 #{idx + 1}
                          </button>
                        ))}
                        {previewPath && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs"
                            onClick={() =>
                              revealInExplorer(previewPath).catch((e) =>
                                onNotify(
                                  e instanceof Error ? e.message : String(e),
                                  "error",
                                ),
                              )
                            }
                          >
                            <FolderOpen size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === "browser" && (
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
                  onClick={() =>
                    onLaunchCli("检查浏览器环境", ["browser-status"])
                  }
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
      )}

      {subTab === "smtp" && deliveryCfg && (
        <form className="panel" style={{ maxWidth: 760 }} onSubmit={handleSaveSmtp}>
          <div className="panel-header">
            <div>
              <h2 className="panel-title">发件邮箱 (SMTP) 与默认交付策略</h2>
              <p className="panel-subtitle">
                授权码/密码只会安全写入核心项目的 .env 文件，绝不会明文写入 config.json。
              </p>
            </div>
            <StatusBadge
              value={hasSmtpPass ? "passed" : "unverified"}
              label={
                hasSmtpPass
                  ? `已配置 ${deliveryCfg.email.passwordEnv}`
                  : `未设置 ${deliveryCfg.email.passwordEnv}`
              }
            />
          </div>

          <div className="form-grid">
            <div className="field">
              <label htmlFor="smtp-host">SMTP 服务器地址</label>
              <input
                id="smtp-host"
                className="input"
                value={deliveryCfg.email.host || ""}
                onChange={(e) =>
                  setDeliveryCfg({
                    ...deliveryCfg,
                    email: { ...deliveryCfg.email, host: e.target.value },
                  })
                }
                placeholder="smtp.qq.com / smtp.163.com"
              />
            </div>
            <div className="field">
              <label htmlFor="smtp-port">SMTP 端口</label>
              <input
                id="smtp-port"
                type="number"
                min={1}
                max={65535}
                className="input"
                value={deliveryCfg.email.port}
                onChange={(e) => {
                  const port = Number(e.target.value) || 465;
                  setDeliveryCfg({
                    ...deliveryCfg,
                    email: {
                      ...deliveryCfg.email,
                      port,
                      secure: port === 465,
                    },
                  });
                }}
              />
            </div>
            <div className="field">
              <label htmlFor="smtp-user">发件邮箱账号</label>
              <input
                id="smtp-user"
                type="email"
                className="input"
                value={deliveryCfg.email.user || ""}
                onChange={(e) =>
                  setDeliveryCfg({
                    ...deliveryCfg,
                    email: { ...deliveryCfg.email, user: e.target.value },
                  })
                }
                placeholder="you@example.com"
              />
            </div>
            <div className="field">
              <label htmlFor="smtp-from">发件人显示地址（留空同账号）</label>
              <input
                id="smtp-from"
                className="input"
                value={deliveryCfg.email.from || ""}
                onChange={(e) =>
                  setDeliveryCfg({
                    ...deliveryCfg,
                    email: { ...deliveryCfg.email, from: e.target.value },
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="smtp-env">密码环境变量名</label>
              <input
                id="smtp-env"
                className="input mono"
                value={deliveryCfg.email.passwordEnv}
                onChange={(e) =>
                  setDeliveryCfg({
                    ...deliveryCfg,
                    email: { ...deliveryCfg.email, passwordEnv: e.target.value },
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="smtp-pass">
                SMTP 授权码 / 密码（留空保持现有值不变）
              </label>
              <input
                id="smtp-pass"
                type="password"
                className="input"
                value={smtpPassword}
                onChange={(e) => setSmtpPassword(e.target.value)}
                placeholder={hasSmtpPass ? "••••••••（已配置，留空不修改）" : "输入授权码"}
              />
            </div>
            <div className="field">
              <label htmlFor="smtp-maxmb">附件上限 (MB)</label>
              <input
                id="smtp-maxmb"
                type="number"
                min={1}
                max={100}
                className="input"
                value={deliveryCfg.email.maxAttachmentMb}
                onChange={(e) =>
                  setDeliveryCfg({
                    ...deliveryCfg,
                    email: {
                      ...deliveryCfg.email,
                      maxAttachmentMb: Number(e.target.value) || 25,
                    },
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="del-default-ch">默认交付通道</label>
              <select
                id="del-default-ch"
                className="select"
                value={deliveryCfg.defaultChannel}
                onChange={(e) =>
                  setDeliveryCfg({
                    ...deliveryCfg,
                    defaultChannel: e.target.value as "auto" | "email" | "browser",
                  })
                }
              >
                <option value="auto">自动识别 (auto)</option>
                <option value="email">优先邮箱 (email)</option>
                <option value="browser">优先浏览器 (browser)</option>
              </select>
            </div>
            <div className="field field-full">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={deliveryCfg.email.secure}
                  onChange={(e) =>
                    setDeliveryCfg({
                      ...deliveryCfg,
                      email: { ...deliveryCfg.email, secure: e.target.checked },
                    })
                  }
                />
                <span>启用 SSL/TLS 直连（465 端口勾选，587 STARTTLS 不勾选）</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={deliveryCfg.confirmBeforeSubmit}
                  onChange={(e) =>
                    setDeliveryCfg({
                      ...deliveryCfg,
                      confirmBeforeSubmit: e.target.checked,
                    })
                  }
                />
                <span>浏览器填表后默认在点击最终提交按钮前截图暂停确认</span>
              </label>
            </div>
          </div>

          <div style={{ marginBlockStart: 16 }}>
            <button type="submit" className="btn btn-primary">
              保存发件邮箱与交付配置
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

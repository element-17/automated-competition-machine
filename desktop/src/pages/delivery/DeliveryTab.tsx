import { useEffect, useState } from "react";
import { Eye, FolderOpen, Send } from "lucide-react";
import { bridgeCall, revealInExplorer } from "../../api/tauri";
import { StatusBadge } from "../../components/StatusBadge";
import type {
  BrowserSessionItem,
  DeliveryRecord,
  RecentJob,
} from "../../types";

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

interface DeliveryTabProps {
  selectedJobId: string;
  onSelectJob: (jobId: string) => void;
  jobs: RecentJob[];
  deliveries: DeliveryRecord[];
  sessions: BrowserSessionItem[];
  emailReady: boolean;
  onLaunchCli: (label: string, args: string[]) => Promise<unknown>;
  onPreviewFile: (path: string) => void;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
}

export function DeliveryTab({
  selectedJobId,
  onSelectJob,
  jobs,
  deliveries,
  sessions,
  emailReady,
  onLaunchCli,
  onPreviewFile,
  onNotify,
}: DeliveryTabProps) {
  const [targetInfo, setTargetInfo] = useState<TargetInfo | null>(null);
  const [channel, setChannel] = useState<"auto" | "email" | "browser">("auto");
  const [targetAddr, setTargetAddr] = useState("");
  const [subject, setSubject] = useState("");
  const [browserProfile, setBrowserProfile] = useState("");
  const [instructions, setInstructions] = useState("");
  const [execMode, setExecMode] = useState<"dry_run" | "fill_only" | "live">(
    "dry_run",
  );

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

  return (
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
              onChange={(e) => onSelectJob(e.target.value)}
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
              <label htmlFor="del-subject">
                邮件主题（可选，留空自动按命名规则生成）
              </label>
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
                <label htmlFor="del-inst">
                  给浏览器填表代理的补充说明（如所选赛道）
                </label>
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
            className={execMode === "live" ? "btn btn-danger" : "btn btn-primary"}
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
          <h2 className="panel-title">历史交付回执 ({deliveries.length})</h2>
        </div>
        {deliveries.length === 0 ? (
          <div className="empty-state">尚无交付记录。</div>
        ) : (
          <div
            className="list-stack scroller"
            style={{ maxHeight: 540, overflowY: "auto" }}
          >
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
  );
}

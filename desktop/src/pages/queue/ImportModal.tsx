import { useState } from "react";
import { Globe } from "lucide-react";
import { bridgeCall } from "../../api/tauri";
import { ModalDialog } from "../../components/ModalDialog";

interface ImportModalProps {
  open: boolean;
  onClose: () => void;
  onLaunchCli: (label: string, args: string[]) => Promise<unknown>;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
  onAdded: () => Promise<void>;
}

export function ImportModal({
  open,
  onClose,
  onLaunchCli,
  onNotify,
  onAdded,
}: ImportModalProps) {
  const [importMode, setImportMode] = useState<"query" | "url" | "manual">("query");
  const [scanQuery, setScanQuery] = useState("");
  const [scanUrl, setScanUrl] = useState("");
  const [scanUseBrowser, setScanUseBrowser] = useState(false);
  const [scanProfile, setScanProfile] = useState("");
  const [manualTitle, setManualTitle] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (importMode === "query") {
        const args = ["scan"];
        if (scanQuery.trim()) args.push("--query", scanQuery.trim());
        onClose();
        await onLaunchCli(
          scanQuery.trim() ? `搜索赛事：${scanQuery.trim()}` : "发现赛事 (scan)",
          args,
        );
      } else if (importMode === "url") {
        const url = scanUrl.trim();
        if (!url) return;
        const args = ["scan", "--url", url];
        if (scanUseBrowser) {
          args.push("--browser");
          if (scanProfile.trim()) args.push("--profile", scanProfile.trim());
        }
        onClose();
        await onLaunchCli(
          scanUseBrowser ? "浏览器抓取公告与附件" : "导入赛事公告 URL",
          args,
        );
      } else {
        const res = await bridgeCall<{ title: string; enqueued: boolean }>(
          "queue_add",
          {
            url: scanUrl.trim(),
            title: manualTitle.trim(),
          },
        );
        onClose();
        setScanUrl("");
        setManualTitle("");
        onNotify(`已加入队列：${res.title}`, "success");
        await onAdded();
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="发现或导入公开赛事公告"
      subtitle="支持全网关键词检索、静态/无头浏览器解析公告及自动下载附件，或直接手动入队。"
      size="md"
    >
      <div className="tablist" role="tablist" aria-label="导入方式">
        <button
          type="button"
          role="tab"
          className="tab-btn"
          aria-selected={importMode === "query"}
          onClick={() => setImportMode("query")}
        >
          关键词搜索 (scan)
        </button>
        <button
          type="button"
          role="tab"
          className="tab-btn"
          aria-selected={importMode === "url"}
          onClick={() => setImportMode("url")}
        >
          导入公告网址 (scan --url)
        </button>
        <button
          type="button"
          role="tab"
          className="tab-btn"
          aria-selected={importMode === "manual"}
          onClick={() => setImportMode("manual")}
        >
          快速手动添加 (queue-add)
        </button>
      </div>

      <form onSubmit={handleSubmit}>
        {importMode === "query" && (
          <div className="form-grid">
            <div className="field field-full">
              <label htmlFor="scan-query">
                搜索关键词（留空将自动从内置高校赛事方向轮换搜索）
              </label>
              <input
                id="scan-query"
                className="input"
                value={scanQuery}
                onChange={(e) => setScanQuery(e.target.value)}
                placeholder="例如：全国大学生 设计大赛 2026 作品征集"
              />
            </div>
          </div>
        )}

        {importMode === "url" && (
          <div className="form-grid">
            <div className="field field-full">
              <label htmlFor="scan-url">赛事公告网址</label>
              <span className="field-hint">必须以 http:// 或 https:// 开头</span>
              <input
                id="scan-url"
                type="url"
                required
                className="input"
                value={scanUrl}
                onChange={(e) => setScanUrl(e.target.value)}
                placeholder="https://..."
              />
              <span className="error-msg">请输入合法的 http:// 或 https:// 网址</span>
            </div>
            <div className="field field-full">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={scanUseBrowser}
                  onChange={(e) => setScanUseBrowser(e.target.checked)}
                />
                <span>
                  <Globe size={13} /> 使用内置无头浏览器渲染动态页面并自动下载比赛附件（--browser）
                </span>
              </label>
            </div>
            {scanUseBrowser && (
              <div className="field field-full">
                <label htmlFor="scan-profile">复用已保存浏览器登录会话（可选）</label>
                <input
                  id="scan-profile"
                  className="input"
                  value={scanProfile}
                  onChange={(e) => setScanProfile(e.target.value)}
                  placeholder="留空则按域名自动匹配已存 Cookie"
                />
              </div>
            )}
          </div>
        )}

        {importMode === "manual" && (
          <div className="form-grid">
            <div className="field field-full">
              <label htmlFor="manual-url">公告网址</label>
              <input
                id="manual-url"
                type="url"
                required
                className="input"
                value={scanUrl}
                onChange={(e) => setScanUrl(e.target.value)}
                placeholder="https://..."
              />
              <span className="error-msg">请输入合法网址</span>
            </div>
            <div className="field field-full">
              <label htmlFor="manual-title">
                赛事名称（留空则自动从公告网页抓取标题）
              </label>
              <input
                id="manual-title"
                className="input"
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
                placeholder="例如：第十七届全国大学生节能减排社会实践与科技竞赛"
              />
            </div>
          </div>
        )}

        <div className="modal-actions-row" style={{ marginBlockStart: 18 }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? "处理中…" : "确认执行"}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}

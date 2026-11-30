import { useEffect, useState } from "react";
import { ExternalLink, FolderOpen } from "lucide-react";
import {
  openPathInShell,
  readLocalFilePreview,
  revealInExplorer,
} from "../api/tauri";
import type { FilePreview } from "../types";
import { ModalDialog } from "./ModalDialog";

interface FilePreviewModalProps {
  path: string | null;
  onClose: () => void;
  onError: (msg: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function FilePreviewModal({
  path,
  onClose,
  onError,
}: FilePreviewModalProps) {
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<FilePreview | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  useEffect(() => {
    if (!path) {
      setPreview(null);
      setLoadErr(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadErr(null);
    readLocalFilePreview(path)
      .then((res) => {
        if (!cancelled) setPreview(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadErr(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [path]);

  const fileName = path ? path.split(/[\\/]/).pop() || path : "";

  return (
    <ModalDialog
      open={Boolean(path)}
      onClose={onClose}
      title={fileName || "文件预览"}
      subtitle={path || undefined}
      size="xl"
      footer={
        path ? (
          <div className="modal-actions-row">
            <span className="muted-text">
              {preview ? `${preview.mime} · ${formatBytes(preview.sizeBytes)}` : ""}
              {preview?.truncated ? "（已截断展示前部）" : ""}
            </span>
            <div className="btn-group">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() =>
                  revealInExplorer(path).catch((e) =>
                    onError(e instanceof Error ? e.message : String(e)),
                  )
                }
              >
                <FolderOpen size={15} />
                在资源管理器定位
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() =>
                  openPathInShell(path).catch((e) =>
                    onError(e instanceof Error ? e.message : String(e)),
                  )
                }
              >
                <ExternalLink size={15} />
                使用默认应用打开
              </button>
            </div>
          </div>
        ) : undefined
      }
    >
      {loading && <div className="empty-state">正在读取文件预览…</div>}
      {loadErr && <div className="alert alert-danger">{loadErr}</div>}
      {!loading && !loadErr && preview && (
        <>
          {preview.kind === "image" && preview.dataUrl && (
            <div className="preview-image-wrap">
              <img src={preview.dataUrl} alt={fileName} className="preview-image" />
            </div>
          )}
          {preview.kind === "text" && (
            <pre className="preview-code scroller">{preview.content || "(空文件)"}</pre>
          )}
          {preview.kind === "binary" && (
            <div className="empty-state">
              <p>该文件类型（{preview.mime}，{formatBytes(preview.sizeBytes)}）不支持内置文本预览。</p>
              <p className="muted-text">
                点击下方「使用默认应用打开」可通过 WPS / Office / 浏览器 / PDF 阅读器直接查看。
              </p>
            </div>
          )}
        </>
      )}
    </ModalDialog>
  );
}

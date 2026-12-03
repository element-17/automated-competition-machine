import { Eye, FolderOpen } from "lucide-react";
import { revealInExplorer } from "../../api/tauri";
import { StatusBadge } from "../../components/StatusBadge";
import { EmptyState, Panel } from "../../components/ui";
import type { DeliveryRecord } from "../../types";

interface DeliveryReceiptsListProps {
  deliveries: DeliveryRecord[];
  onPreviewFile: (path: string) => void;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
}

export function DeliveryReceiptsList({
  deliveries,
  onPreviewFile,
  onNotify,
}: DeliveryReceiptsListProps) {
  return (
    <Panel title={`历史交付回执 (${deliveries.length})`}>
      {deliveries.length === 0 ? (
        <EmptyState>尚无交付记录。</EmptyState>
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
    </Panel>
  );
}

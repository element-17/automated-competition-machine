import { ExternalLink, ShieldCheck, Trash2 } from "lucide-react";
import { openExternalUrl } from "../../api/tauri";
import { StatusBadge } from "../../components/StatusBadge";
import type { QueueEntry } from "../../types";

interface QueueTableProps {
  items: QueueEntry[];
  onOpenDetail: (competitionId: string) => void;
  onOpenJob: (jobId: string) => void;
  onReviewItem: (item: QueueEntry) => void;
  onRemoveItem: (competitionId: string, title: string) => void;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
}

export function QueueTable({
  items,
  onOpenDetail,
  onOpenJob,
  onReviewItem,
  onRemoveItem,
  onNotify,
}: QueueTableProps) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>赛事名称与公告地址</th>
            <th>队列状态</th>
            <th>资格审核</th>
            <th>截止信息 / 理由</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.competitionId}>
              <td style={{ maxWidth: 380 }}>
                <div className="cell-title">{item.title}</div>
                <div className="cell-sub">
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    style={{ padding: "1px 4px", marginInlineStart: -4 }}
                    onClick={() =>
                      openExternalUrl(item.url).catch((e) =>
                        onNotify(
                          e instanceof Error ? e.message : String(e),
                          "error",
                        ),
                      )
                    }
                  >
                    <ExternalLink size={11} />
                    {item.url.length > 62
                      ? `${item.url.slice(0, 62)}…`
                      : item.url}
                  </button>
                </div>
              </td>
              <td>
                <StatusBadge value={item.state} />
                {item.jobId && (
                  <div style={{ marginBlockStart: 5 }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => onOpenJob(item.jobId!)}
                    >
                      查看任务 →
                    </button>
                  </div>
                )}
              </td>
              <td>
                <StatusBadge value={item.reviewStatus} />
                {item.reviewedBy && (
                  <div className="cell-sub">审核方：{item.reviewedBy}</div>
                )}
              </td>
              <td style={{ maxWidth: 280 }}>
                {item.reviewDeadline && (
                  <div className="cell-title" style={{ fontSize: 12 }}>
                    截止：{item.reviewDeadline}
                  </div>
                )}
                <div className="cell-sub">
                  {item.reviewReason || item.error || "—"}
                </div>
              </td>
              <td>
                <div className="btn-group">
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    onClick={() => onOpenDetail(item.competitionId)}
                  >
                    详情与审核
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    title="用 AI 审核该场赛事"
                    onClick={() => onReviewItem(item)}
                  >
                    <ShieldCheck size={13} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    title="从队列移除"
                    onClick={() =>
                      onRemoveItem(item.competitionId, item.title)
                    }
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

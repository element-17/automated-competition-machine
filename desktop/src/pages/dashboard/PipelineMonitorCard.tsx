import { useRef, type CSSProperties } from "react";
import { CheckCircle2, FolderOpen, Play, Search, Sparkles } from "lucide-react";
import { openPathInShell } from "../../api/tauri";
import { LiquidGlassSurface } from "../../components/LiquidGlassSurface";
import { Panel } from "../../components/ui";

export interface PipelinePart {
  key: string;
  label: string;
  count: number;
  color: string;
}

export interface AttentionItem {
  id: string;
  title: string;
  count: string;
  color: string;
  actionLabel: string;
  onAction: () => void;
}

interface PipelineMonitorCardProps {
  dataDir: string;
  overLight: boolean;
  totalPipeline: number;
  pipelineParts: PipelinePart[];
  attentionItems: AttentionItem[];
  onScan: () => void;
  onOpenRunModal: (mode: "work" | "auto") => void;
  onNavigate: (page: string) => void;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
}

export function PipelineMonitorCard({
  dataDir,
  overLight,
  totalPipeline,
  pipelineParts,
  attentionItems,
  onScan,
  onOpenRunModal,
  onNavigate,
  onNotify,
}: PipelineMonitorCardProps) {
  const actionClusterRef = useRef<HTMLDivElement | null>(null);
  const shareTotal = Math.max(
    1,
    pipelineParts.reduce((s, p) => s + p.count, 0),
  );

  return (
    <Panel
      stretch
      className="col-7"
      title="流水线分布与关注项"
      actions={
        <div ref={actionClusterRef} className="lg-action-cluster">
          <LiquidGlassSurface
            variant="accent"
            padding="6px 14px"
            cornerRadius={999}
            elasticity={0.22}
            mouseContainer={actionClusterRef}
            onClick={onScan}
          >
            <Search size={13} strokeWidth={1.6} />
            <span>发现赛事</span>
          </LiquidGlassSurface>
          <LiquidGlassSurface
            padding="6px 13px"
            cornerRadius={999}
            elasticity={0.2}
            overLight={overLight}
            mouseContainer={actionClusterRef}
            onClick={() => onOpenRunModal("work")}
          >
            <Play size={13} strokeWidth={1.6} />
            <span>队列制作</span>
          </LiquidGlassSurface>
          <LiquidGlassSurface
            padding="6px 13px"
            cornerRadius={999}
            elasticity={0.2}
            overLight={overLight}
            mouseContainer={actionClusterRef}
            onClick={() => onOpenRunModal("auto")}
          >
            <Sparkles size={13} strokeWidth={1.6} />
            <span>全自动</span>
          </LiquidGlassSurface>
          <button
            type="button"
            className="icon-btn"
            title="打开数据目录"
            aria-label="打开数据目录"
            onClick={() =>
              openPathInShell(dataDir).catch((e) =>
                onNotify(e instanceof Error ? e.message : String(e), "error"),
              )
            }
          >
            <FolderOpen size={15} strokeWidth={1.5} />
          </button>
        </div>
      }
    >
      <div className="share-bar" role="img" aria-label="赛事阶段分布">
        {pipelineParts
          .filter((p) => p.count > 0)
          .map((p) => (
            <div
              key={p.key}
              className="share-seg"
              title={`${p.label}: ${p.count} 场 (${Math.round((p.count / shareTotal) * 100)}%)`}
              style={{
                flexGrow: p.count,
                background: p.color,
              }}
            />
          ))}
        {totalPipeline === 0 && (
          <div
            className="share-seg"
            style={{ flexGrow: 1, background: "var(--line2)" }}
          />
        )}
      </div>

      <div className="ranked-list" style={{ marginBlockEnd: 14 }}>
        {pipelineParts.map((p) => {
          const pct =
            totalPipeline > 0 ? Math.round((p.count / shareTotal) * 100) : 0;
          return (
            <button
              key={p.key}
              type="button"
              className="ranked-row is-clickable"
              style={
                {
                  "--share": shareTotal > 0 ? p.count / shareTotal : 0,
                  "--bar-c": p.color,
                } as CSSProperties
              }
              onClick={() =>
                onNavigate(p.key === "interrupted" ? "jobs" : "queue")
              }
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <span className="legend-dot" style={{ background: p.color }} />
                <span>{p.label}</span>
              </span>
              <span className="ranked-row-val tabular">{p.count} 场</span>
              <span className="ranked-row-pct tabular">{pct}%</span>
            </button>
          );
        })}
      </div>

      <div style={{ marginTop: "auto" }}>
        {attentionItems.length === 0 ? (
          <div className="quiet-ok">
            <CheckCircle2
              size={15}
              strokeWidth={1.5}
              style={{ color: "var(--up)" }}
            />
            <span>当前无阻塞或待人工处理事项</span>
          </div>
        ) : (
          <div className="attention-stack">
            {attentionItems.slice(0, 3).map((item) => (
              <div
                key={item.id}
                className="attention-item"
                style={{ "--att-c": item.color } as CSSProperties}
              >
                <div className="attention-left">
                  <span className="attention-dot" />
                  <span className="attention-title">{item.title}</span>
                  <span className="attention-count tabular">{item.count}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={item.onAction}
                >
                  {item.actionLabel}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}

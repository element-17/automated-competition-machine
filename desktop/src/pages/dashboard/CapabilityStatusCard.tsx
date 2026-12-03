import type { ReactNode } from "react";
import { ArrowUpRight, Stethoscope } from "lucide-react";
import { StatusBadge } from "../../components/StatusBadge";
import { Panel } from "../../components/ui";
import type { RuntimeInfo } from "../../types";

export interface CapabilityRow {
  key: string;
  label: string;
  detail: string;
  ready: boolean;
  target: string;
  icon: ReactNode;
}

interface CapabilityStatusCardProps {
  rows: CapabilityRow[];
  runtimes: RuntimeInfo[];
  onRunDoctor: () => void;
  onNavigate: (page: string) => void;
}

export function CapabilityStatusCard({
  rows,
  runtimes,
  onRunDoctor,
  onNavigate,
}: CapabilityStatusCardProps) {
  return (
    <Panel
      stretch
      className="col-5"
      title="核心能力与运行时"
      actions={
        <button
          type="button"
          className="btn btn-ghost btn-xs"
          onClick={onRunDoctor}
        >
          <Stethoscope size={13} strokeWidth={1.5} />
          体检
        </button>
      }
    >
      <div className="ops-list">
        {rows.map((row) => (
          <div key={row.key} className="ops-row">
            <span className="ops-icon">{row.icon}</span>
            <div className="ops-name">
              <span>{row.label}</span>
              <span className="ops-detail mono">{row.detail}</span>
            </div>
            <StatusBadge
              value={row.ready ? "passed" : "needs_review"}
              label={row.ready ? "就绪" : "待配置"}
            />
            {!row.ready ? (
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => onNavigate(row.target)}
              >
                配置
              </button>
            ) : (
              <button
                type="button"
                className="icon-btn"
                title={`查看 ${row.label}`}
                aria-label={`查看 ${row.label}`}
                onClick={() => onNavigate(row.target)}
              >
                <ArrowUpRight size={14} strokeWidth={1.5} />
              </button>
            )}
          </div>
        ))}
      </div>

      <div
        className="chip-list"
        style={{
          marginTop: "auto",
          paddingTop: 12,
          borderTop: "1px solid var(--line)",
        }}
      >
        {runtimes.map((rt) => (
          <span key={rt.name} className="chip" title={rt.pkg}>
            <span>{rt.label}</span>
            <span
              className={`status-led ${rt.ready ? "ok" : rt.mode === "needs-sdk" ? "warn" : ""}`}
            />
          </span>
        ))}
      </div>
    </Panel>
  );
}

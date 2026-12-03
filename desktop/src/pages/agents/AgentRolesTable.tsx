import {
  Activity,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Settings2,
  XCircle,
} from "lucide-react";
import { StatusBadge } from "../../components/StatusBadge";
import type {
  AgentRow,
  AgentSetting,
  ModelTestResult,
} from "../../types";

interface AgentRolesTableProps {
  agents: AgentRow[];
  explicitAgents: Record<string, AgentSetting>;
  rowTesting: Record<string, boolean>;
  rowProbeResults: Record<string, ModelTestResult>;
  onEditAgent: (row: AgentRow) => void;
  onTestAgent: (row: AgentRow) => Promise<void>;
  onResetAgent: (agentName: string, label: string) => Promise<void>;
}

export function AgentRolesTable({
  agents,
  explicitAgents,
  rowTesting,
  rowProbeResults,
  onEditAgent,
  onTestAgent,
  onResetAgent,
}: AgentRolesTableProps) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>Agent 角色</th>
            <th>供应商与协议</th>
            <th>模型 ID</th>
            <th>运行时</th>
            <th>状态与可用性</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          {agents.map((row) => {
            const isExplicit = Boolean(explicitAgents?.[row.agent]);
            const probe = rowProbeResults[row.agent];
            const isTesting = Boolean(rowTesting[row.agent]);
            return (
              <tr key={row.agent}>
                <td>
                  <div className="cell-title">{row.label}</div>
                  <div className="cell-sub mono">
                    {row.agent}
                    {row.inherited
                      ? " · 沿用评审"
                      : isExplicit
                        ? " · 已自定义"
                        : " · 默认"}
                  </div>
                </td>
                <td>
                  {row.error ? (
                    <span style={{ color: "var(--down)" }}>{row.error}</span>
                  ) : (
                    <>
                      <div>{row.provider}</div>
                      <div className="cell-sub">{row.protocol}</div>
                    </>
                  )}
                </td>
                <td className="mono">{row.model || "—"}</td>
                <td>
                  {row.runtime ? (
                    <div>
                      <div>{row.runtime}</div>
                      <div className="cell-sub">{row.runtimeState}</div>
                    </div>
                  ) : (
                    <span className="muted-text">直连模型 API</span>
                  )}
                </td>
                <td>
                  <div className="btn-group">
                    <StatusBadge
                      value={
                        row.enabled === false
                          ? "stopped"
                          : row.keyConfigured
                            ? "passed"
                            : "unverified"
                      }
                      label={
                        row.enabled === false
                          ? "已禁用"
                          : row.keyConfigured
                            ? "密钥就绪"
                            : "缺少密钥"
                      }
                    />
                    {probe && (
                      <span
                        className={`probe-inline-pill ${probe.reachable ? "is-ok" : "is-fail"}`}
                        title={
                          probe.reachable
                            ? `模型可用（返回：${probe.replyPreview || "OK"}）`
                            : probe.error || "连接失败"
                        }
                      >
                        {probe.reachable ? (
                          <>
                            <CheckCircle2 size={12} />
                            可用 · {probe.latencyMs}ms
                          </>
                        ) : (
                          <>
                            <XCircle size={12} />
                            不可用
                          </>
                        )}
                      </span>
                    )}
                  </div>
                </td>
                <td>
                  <div className="btn-group">
                    <button
                      type="button"
                      className="btn btn-secondary btn-xs"
                      onClick={() => onEditAgent(row)}
                    >
                      <Settings2 size={12} />
                      配置
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      disabled={isTesting}
                      onClick={() => onTestAgent(row)}
                      title="测试当前模型是否可连通并返回响应"
                    >
                      {isTesting ? (
                        <Loader2 size={12} className="is-spinning" />
                      ) : (
                        <Activity size={12} />
                      )}
                      {isTesting ? "测试中" : "测试"}
                    </button>
                    {isExplicit && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        title="恢复默认/沿用评审"
                        onClick={() => onResetAgent(row.agent, row.label)}
                      >
                        <RotateCcw size={12} />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

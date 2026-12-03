import {
  Download,
  KeyRound,
  Plus,
  RotateCcw,
  Settings2,
  Trash2,
} from "lucide-react";
import { StatusBadge } from "../../components/StatusBadge";
import type {
  AgentRow,
  AgentsOverviewData,
  ProviderItem,
} from "../../types";

export type AgentsSubTab = "agents" | "providers" | "runtimes" | "prompts";

interface AgentsTabsProps {
  subTab: AgentsSubTab;
  data: AgentsOverviewData;
  selectedPromptAgent: string;
  promptDraft: string;
  onPromptDraftChange: (text: string) => void;
  onSelectPromptAgent: (agent: string) => void;
  onSavePrompt: (reset?: boolean) => Promise<void>;
  onOpenEditAgent: (row: AgentRow) => void;
  onResetAgent: (agentName: string, label: string) => Promise<void>;
  onOpenAddProvider: () => void;
  onOpenEditProvider: (provider: ProviderItem) => void;
  onDeleteProvider: (provider: ProviderItem) => Promise<void>;
  onOpenKeyModal: (envName: string, label: string) => void;
  onLaunchCli: (label: string, args: string[]) => Promise<unknown>;
}

export function AgentsTabs({
  subTab,
  data,
  selectedPromptAgent,
  promptDraft,
  onPromptDraftChange,
  onSelectPromptAgent,
  onSavePrompt,
  onOpenEditAgent,
  onResetAgent,
  onOpenAddProvider,
  onOpenEditProvider,
  onDeleteProvider,
  onOpenKeyModal,
  onLaunchCli,
}: AgentsTabsProps) {
  if (subTab === "agents") {
    return (
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Agent 角色</th>
              <th>供应商与协议</th>
              <th>模型 ID</th>
              <th>运行时</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {data.agents.map((row) => {
              const isExplicit = Boolean(data.explicitAgents?.[row.agent]);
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
                      <span style={{ color: "var(--rose)" }}>{row.error}</span>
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
                    </div>
                  </td>
                  <td>
                    <div className="btn-group">
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => onOpenEditAgent(row)}
                      >
                        <Settings2 size={12} />
                        配置
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() =>
                          onLaunchCli(`测试 ${row.label} Agent`, [
                            "agents-test",
                            row.agent,
                          ])
                        }
                      >
                        实测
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

  if (subTab === "providers") {
    return (
      <div>
        <div className="toolbar">
          <span className="muted-text">
            所有 API 密钥只写入项目根目录 .env 文件（Git 忽略），绝不写入 config.json。
          </span>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onOpenAddProvider}
          >
            <Plus size={14} />
            新增自定义供应商
          </button>
        </div>

        <div className="grid-2">
          {data.providers.map((p) => (
            <div key={p.id} className="panel" style={{ marginBlockEnd: 0 }}>
              <div className="panel-header" style={{ marginBlockEnd: 8 }}>
                <div>
                  <div className="btn-group">
                    <strong>{p.label}</strong>
                    <span className="chip mono">{p.id}</span>
                    {p.builtin && <span className="chip">内置</span>}
                  </div>
                </div>
                <StatusBadge
                  value={p.keyConfigured ? "passed" : "unverified"}
                  label={p.keyConfigured ? "密钥已配置" : "未配置密钥"}
                />
              </div>
              <div className="kv-grid" style={{ marginBlockEnd: 12 }}>
                <div className="kv-item">
                  <span className="kv-label">接口协议</span>
                  <span className="kv-value">
                    {data.protocolLabels[p.protocol] || p.protocol}
                  </span>
                </div>
                <div className="kv-item">
                  <span className="kv-label">密钥环境变量</span>
                  <span className="kv-value mono">{p.apiKeyEnv || "无需密钥"}</span>
                </div>
                <div className="kv-item field-full">
                  <span className="kv-label">Base URL</span>
                  <span className="kv-value mono">
                    {p.baseURL || "使用官方默认接口地址"}
                  </span>
                </div>
              </div>
              <div className="btn-group">
                {p.apiKeyEnv && (
                  <button
                    type="button"
                    className="btn btn-primary btn-xs"
                    onClick={() => onOpenKeyModal(p.apiKeyEnv!, p.label)}
                  >
                    <KeyRound size={12} />
                    {p.keyConfigured ? "更新密钥" : "填写密钥"}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => onOpenEditProvider(p)}
                >
                  编辑
                </button>
                {!p.builtin && (
                  <button
                    type="button"
                    className="btn btn-danger btn-xs"
                    onClick={() => onDeleteProvider(p)}
                  >
                    <Trash2 size={12} />
                    删除
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (subTab === "runtimes") {
    return (
      <div className="grid-3">
        {data.runtimes.map((rt) => (
          <div key={rt.name} className="panel" style={{ marginBlockEnd: 0 }}>
            <div className="panel-header" style={{ marginBlockEnd: 8 }}>
              <h3 className="panel-title">{rt.label}</h3>
              <StatusBadge value={rt.mode} label={rt.stateText} />
            </div>
            <p className="muted-text" style={{ marginBlockStart: 0 }}>
              {rt.note}
            </p>
            <div className="kv-grid" style={{ marginBlockEnd: 14 }}>
              <div className="kv-item">
                <span className="kv-label">固定包版本</span>
                <span className="kv-value mono">{rt.pkg}</span>
              </div>
              <div className="kv-item">
                <span className="kv-label">预计体积</span>
                <span className="kv-value">
                  {rt.mode === "needs-sdk" && rt.sdkSize
                    ? `仅需 SDK (${rt.sdkSize})`
                    : `完整版 ${rt.size}`}
                </span>
              </div>
              <div className="kv-item">
                <span className="kv-label">兼容协议</span>
                <span className="kv-value">{rt.protocols.join(" / ")}</span>
              </div>
              {rt.path && (
                <div className="kv-item">
                  <span className="kv-label">本机路径</span>
                  <span className="kv-value mono">{rt.path}</span>
                </div>
              )}
            </div>

            <div className="btn-group">
              {!rt.ready && (
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  onClick={() =>
                    onLaunchCli(`安装 ${rt.label}`, ["runtime-install", rt.name])
                  }
                >
                  <Download size={13} />
                  {rt.mode === "needs-sdk" ? "仅下载 SDK" : "安装运行时"}
                </button>
              )}
              {rt.mode !== "bundled" && (
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() =>
                    onLaunchCli(`完整安装 ${rt.label}`, [
                      "runtime-install",
                      rt.name,
                      "--full",
                    ])
                  }
                >
                  下载完整版
                </button>
              )}
              {rt.sdkDownloaded && (
                <button
                  type="button"
                  className="btn btn-danger btn-xs"
                  onClick={() =>
                    onLaunchCli(`移除 ${rt.label}`, ["runtime-remove", rt.name])
                  }
                >
                  <Trash2 size={13} />
                  移除
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    );
  }

  const activePromptInfo = data.prompts.find(
    (p) => p.agent === selectedPromptAgent,
  );
  return (
    <div className="split-pane">
      <aside className="list-stack">
        {data.prompts.map((p) => (
          <button
            key={p.agent}
            type="button"
            className={`list-card ${
              selectedPromptAgent === p.agent ? "is-selected" : ""
            }`}
            onClick={() => onSelectPromptAgent(p.agent)}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <strong>{p.label}</strong>
              <StatusBadge
                value={p.custom ? "valid" : "pending"}
                label={p.custom ? "已自定义" : "内置默认"}
              />
            </div>
            <span className="cell-sub mono">{p.agent}</span>
          </button>
        ))}
      </aside>

      <div className="panel" style={{ marginBlockEnd: 0 }}>
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              {activePromptInfo?.label} 系统提示词
            </h2>
            <p className="panel-subtitle">
              防注入约束由系统代码强制附加，不会被这里的自定义提示词覆盖。
            </p>
          </div>
          <div className="btn-group">
            {activePromptInfo?.custom && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onSavePrompt(true)}
              >
                <RotateCcw size={14} />
                恢复默认
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onSavePrompt(false)}
            >
              保存提示词
            </button>
          </div>
        </div>
        <textarea
          className="textarea mono"
          style={{ minHeight: 380 }}
          value={promptDraft}
          onChange={(e) => onPromptDraftChange(e.target.value)}
        />
      </div>
    </div>
  );
}

import { useCallback, useEffect, useState } from "react";
import {
  Bot,
  Cpu,
  Download,
  FileCode2,
  KeyRound,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings2,
  Trash2,
} from "lucide-react";
import { bridgeCall } from "../api/tauri";
import { ModalDialog } from "../components/ModalDialog";
import { StatusBadge } from "../components/StatusBadge";
import type {
  AgentRow,
  AgentSetting,
  AgentsOverviewData,
  ProviderItem,
} from "../types";

interface AgentsPageProps {
  onLaunchCli: (label: string, args: string[]) => Promise<unknown>;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
  refreshSignal: number;
}

type SubTab = "agents" | "providers" | "runtimes" | "prompts";

export function AgentsPage({
  onLaunchCli,
  onNotify,
  refreshSignal,
}: AgentsPageProps) {
  const [data, setData] = useState<AgentsOverviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [subTab, setSubTab] = useState<SubTab>("agents");

  // Edit Agent Modal
  const [editingAgent, setEditingAgent] = useState<AgentRow | null>(null);
  const [agentForm, setAgentForm] = useState<AgentSetting>({});

  // Provider Modal
  const [providerModalOpen, setProviderModalOpen] = useState(false);
  const [editingProviderId, setEditingProviderId] = useState<string | null>(null);
  const [providerForm, setProviderForm] = useState<ProviderItem>({
    id: "",
    label: "",
    protocol: "openai",
    baseURL: "",
    apiKeyEnv: "",
  });

  // API Key Modal
  const [keyModalEnv, setKeyModalEnv] = useState<{
    envName: string;
    label: string;
  } | null>(null);
  const [keyInput, setKeyInput] = useState("");

  // Prompt Editor state
  const [selectedPromptAgent, setSelectedPromptAgent] = useState("writer");
  const [promptDraft, setPromptDraft] = useState("");

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await bridgeCall<AgentsOverviewData>("agents_overview");
      setData(res);
      const currentPrompt = res.prompts.find(
        (p) => p.agent === selectedPromptAgent,
      );
      if (currentPrompt) {
        setPromptDraft(currentPrompt.prompt);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setLoading(false);
    }
  }, [onNotify, selectedPromptAgent]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview, refreshSignal]);

  const openEditAgent = (row: AgentRow) => {
    const explicit = data?.explicitAgents?.[row.agent] || {};
    setEditingAgent(row);
    setAgentForm({
      provider: explicit.provider ?? row.provider ?? "",
      model: explicit.model ?? row.model ?? "",
      runtime: (explicit.runtime ?? row.runtime ?? undefined) as
        | "claude-code"
        | "codex"
        | "opencode"
        | undefined,
      enabled: explicit.enabled ?? row.enabled ?? true,
      maxTurns: explicit.maxTurns ?? row.maxTurns,
      maxBudgetUsd: explicit.maxBudgetUsd ?? row.maxBudgetUsd,
      timeoutSeconds: explicit.timeoutSeconds ?? row.timeoutSeconds,
    });
  };

  const buildSavableProviders = (list: ProviderItem[]) =>
    list.map(({ builtin: _b, keyConfigured: _k, ...rest }) => ({
      ...rest,
      ...(rest.baseURL?.trim() ? { baseURL: rest.baseURL.trim() } : { baseURL: undefined }),
      ...(rest.apiKeyEnv?.trim()
        ? { apiKeyEnv: rest.apiKeyEnv.trim() }
        : { apiKeyEnv: undefined }),
    }));

  const handleSaveAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data || !editingAgent) return;
    const nextAgents = { ...data.explicitAgents };
    nextAgents[editingAgent.agent] = {
      ...(agentForm.provider ? { provider: agentForm.provider } : {}),
      ...(agentForm.model?.trim() ? { model: agentForm.model.trim() } : {}),
      ...(agentForm.runtime ? { runtime: agentForm.runtime } : {}),
      enabled: agentForm.enabled ?? true,
      ...(agentForm.maxTurns ? { maxTurns: Number(agentForm.maxTurns) } : {}),
      ...(agentForm.maxBudgetUsd
        ? { maxBudgetUsd: Number(agentForm.maxBudgetUsd) }
        : {}),
      ...(agentForm.timeoutSeconds
        ? { timeoutSeconds: Number(agentForm.timeoutSeconds) }
        : {}),
    };
    try {
      await bridgeCall("save_models", {
        providers: buildSavableProviders(data.providers),
        agents: nextAgents,
      });
      setEditingAgent(null);
      onNotify(`已保存 ${editingAgent.label} 配置`, "success");
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleResetAgent = async (agentName: string, label: string) => {
    if (!data) return;
    const nextAgents = { ...data.explicitAgents };
    delete nextAgents[agentName];
    try {
      await bridgeCall("save_models", {
        providers: buildSavableProviders(data.providers),
        agents: nextAgents,
      });
      onNotify(`已将 ${label} 恢复为默认配置`, "success");
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const openAddProvider = () => {
    setEditingProviderId(null);
    setProviderForm({
      id: "",
      label: "",
      protocol: "openai",
      baseURL: "",
      apiKeyEnv: "",
    });
    setProviderModalOpen(true);
  };

  const openEditProvider = (p: ProviderItem) => {
    setEditingProviderId(p.id);
    setProviderForm({
      id: p.id,
      label: p.label,
      protocol: p.protocol,
      baseURL: p.baseURL || "",
      apiKeyEnv: p.apiKeyEnv || "",
      builtin: p.builtin,
    });
    setProviderModalOpen(true);
  };

  const handleSaveProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    const cleanId = providerForm.id.trim().toLowerCase();
    const list = [...data.providers];
    const idx = list.findIndex((x) => x.id === (editingProviderId || cleanId));
    const entry: ProviderItem = {
      id: cleanId,
      label: providerForm.label.trim(),
      protocol: providerForm.protocol,
      ...(providerForm.baseURL?.trim()
        ? { baseURL: providerForm.baseURL.trim() }
        : {}),
      ...(providerForm.apiKeyEnv?.trim()
        ? { apiKeyEnv: providerForm.apiKeyEnv.trim() }
        : {}),
    };
    if (idx >= 0) list[idx] = entry;
    else list.push(entry);

    try {
      await bridgeCall("save_models", {
        providers: buildSavableProviders(list),
        agents: data.explicitAgents,
      });
      setProviderModalOpen(false);
      onNotify(`供应商「${entry.label}」已保存`, "success");
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleDeleteProvider = async (p: ProviderItem) => {
    if (!data || p.builtin) return;
    if (!window.confirm(`确认删除自定义供应商「${p.label}」？`)) return;
    const list = data.providers.filter((x) => x.id !== p.id);
    try {
      await bridgeCall("save_models", {
        providers: buildSavableProviders(list),
        agents: data.explicitAgents,
      });
      onNotify(`已删除供应商 ${p.label}`, "success");
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyModalEnv || !keyInput.trim()) return;
    try {
      await bridgeCall("save_env_key", {
        name: keyModalEnv.envName,
        value: keyInput.trim(),
      });
      setKeyModalEnv(null);
      setKeyInput("");
      onNotify(`密钥已安全保存到 .env (${keyModalEnv.envName})`, "success");
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleSelectPromptAgent = (agent: string) => {
    setSelectedPromptAgent(agent);
    const info = data?.prompts.find((p) => p.agent === agent);
    if (info) setPromptDraft(info.prompt);
  };

  const handleSavePrompt = async (reset = false) => {
    try {
      await bridgeCall("save_prompt", {
        agent: selectedPromptAgent,
        text: reset ? "" : promptDraft,
      });
      onNotify(reset ? "已恢复默认系统提示词" : "系统提示词已保存", "success");
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const activePromptInfo = data?.prompts.find(
    (p) => p.agent === selectedPromptAgent,
  );

  const selectedProviderForAgent = data?.providers.find(
    (p) => p.id === agentForm.provider,
  );
  const allowedRuntimesForEditing =
    editingAgent && data?.agentRuntimes?.[editingAgent.agent]
      ? data.agentRuntimes[editingAgent.agent]!.filter((rt) => {
          if (!selectedProviderForAgent) return true;
          return (
            data.runtimeProtocols[rt]?.includes(
              selectedProviderForAgent.protocol,
            ) ?? true
          );
        })
      : [];

  return (
    <div>
      <div className="toolbar">
        <div className="tablist" role="tablist" aria-label="Agent 配置分区" style={{ marginBlockEnd: 0 }}>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={subTab === "agents"}
            onClick={() => setSubTab("agents")}
          >
            <Bot size={14} />
            八大 Agent 角色
          </button>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={subTab === "providers"}
            onClick={() => setSubTab("providers")}
          >
            <KeyRound size={14} />
            供应商与密钥 ({data?.providers.length ?? 0})
          </button>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={subTab === "runtimes"}
            onClick={() => setSubTab("runtimes")}
          >
            <Cpu size={14} />
            可选运行时 (SDK)
          </button>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={subTab === "prompts"}
            onClick={() => setSubTab("prompts")}
          >
            <FileCode2 size={14} />
            系统提示词
          </button>
        </div>

        <div className="btn-group">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onLaunchCli("测试全部 Agent 配置", ["agents-test"])}
          >
            <Play size={14} />
            实测全部 Agent
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={loadOverview}
            disabled={loading}
          >
            <RefreshCw size={14} />
            刷新
          </button>
        </div>
      </div>

      {data && data.problems.length > 0 && (
        <div className="alert alert-danger">
          <strong>配置冲突：</strong> {data.problems.join("；")}
        </div>
      )}
      {data && data.warnings.length > 0 && (
        <div className="alert alert-warn">
          <strong>模型搭配提醒：</strong> {data.warnings.join("；")}
        </div>
      )}

      {!data && <div className="empty-state">正在读取 Agent 与模型配置…</div>}

      {data && subTab === "agents" && (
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
                        {row.inherited ? " · 沿用评审" : isExplicit ? " · 已自定义" : " · 默认"}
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
                          value={row.enabled === false ? "stopped" : row.keyConfigured ? "passed" : "unverified"}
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
                          onClick={() => openEditAgent(row)}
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
                            onClick={() => handleResetAgent(row.agent, row.label)}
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
      )}

      {data && subTab === "providers" && (
        <div>
          <div className="toolbar">
            <span className="muted-text">
              所有 API 密钥只写入项目根目录 .env 文件（Git 忽略），绝不写入 config.json。
            </span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={openAddProvider}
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
                      onClick={() => {
                        setKeyInput("");
                        setKeyModalEnv({ envName: p.apiKeyEnv!, label: p.label });
                      }}
                    >
                      <KeyRound size={12} />
                      {p.keyConfigured ? "更新密钥" : "填写密钥"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    onClick={() => openEditProvider(p)}
                  >
                    编辑
                  </button>
                  {!p.builtin && (
                    <button
                      type="button"
                      className="btn btn-danger btn-xs"
                      onClick={() => handleDeleteProvider(p)}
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
      )}

      {data && subTab === "runtimes" && (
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
      )}

      {data && subTab === "prompts" && (
        <div className="split-pane">
          <aside className="list-stack">
            {data.prompts.map((p) => (
              <button
                key={p.agent}
                type="button"
                className={`list-card ${
                  selectedPromptAgent === p.agent ? "is-selected" : ""
                }`}
                onClick={() => handleSelectPromptAgent(p.agent)}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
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
                    onClick={() => handleSavePrompt(true)}
                  >
                    <RotateCcw size={14} />
                    恢复默认
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => handleSavePrompt(false)}
                >
                  保存提示词
                </button>
              </div>
            </div>
            <textarea
              className="textarea mono"
              style={{ minHeight: 380 }}
              value={promptDraft}
              onChange={(e) => setPromptDraft(e.target.value)}
            />
          </div>
        </div>
      )}

      {/* Edit Agent Modal */}
      <ModalDialog
        open={Boolean(editingAgent)}
        onClose={() => setEditingAgent(null)}
        title={`配置 ${editingAgent?.label || ""} Agent`}
        subtitle={editingAgent?.agent}
        size="md"
      >
        <form onSubmit={handleSaveAgent}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="ag-provider">模型供应商</label>
              <select
                id="ag-provider"
                className="select"
                value={agentForm.provider || ""}
                onChange={(e) =>
                  setAgentForm({ ...agentForm, provider: e.target.value })
                }
              >
                {data?.providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} ({p.id})
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ag-model">模型 ID</label>
              <input
                id="ag-model"
                required
                className="input mono"
                value={agentForm.model || ""}
                onChange={(e) =>
                  setAgentForm({ ...agentForm, model: e.target.value })
                }
                placeholder="例如：gemini-2.5-pro / claude-sonnet-4-5"
              />
            </div>

            {editingAgent && data?.agentRuntimes?.[editingAgent.agent] && (
              <>
                <div className="field">
                  <label htmlFor="ag-runtime">执行运行时</label>
                  <select
                    id="ag-runtime"
                    className="select"
                    value={agentForm.runtime || ""}
                    onChange={(e) =>
                      setAgentForm({
                        ...agentForm,
                        runtime: e.target.value as
                          | "claude-code"
                          | "codex"
                          | "opencode",
                      })
                    }
                  >
                    {allowedRuntimesForEditing.map((rt) => (
                      <option key={rt} value={rt}>
                        {rt}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="ag-turns">最大轮数 (maxTurns)</label>
                  <input
                    id="ag-turns"
                    type="number"
                    min={1}
                    max={100}
                    className="input"
                    value={agentForm.maxTurns ?? 8}
                    onChange={(e) =>
                      setAgentForm({
                        ...agentForm,
                        maxTurns: Number(e.target.value),
                      })
                    }
                  />
                </div>
                <div className="field">
                  <label htmlFor="ag-timeout">单次超时秒数 (30–3600)</label>
                  <input
                    id="ag-timeout"
                    type="number"
                    min={30}
                    max={3600}
                    className="input"
                    value={agentForm.timeoutSeconds ?? 1200}
                    onChange={(e) =>
                      setAgentForm({
                        ...agentForm,
                        timeoutSeconds: Number(e.target.value),
                      })
                    }
                  />
                </div>
                {agentForm.runtime === "claude-code" && (
                  <div className="field">
                    <label htmlFor="ag-budget">Claude Code 单次美元预算上限</label>
                    <input
                      id="ag-budget"
                      type="number"
                      step="0.1"
                      min={0.1}
                      className="input"
                      value={agentForm.maxBudgetUsd ?? 1}
                      onChange={(e) =>
                        setAgentForm({
                          ...agentForm,
                          maxBudgetUsd: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                )}
              </>
            )}

            {editingAgent?.agent === "research" && (
              <div className="field field-full">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={agentForm.enabled ?? true}
                    onChange={(e) =>
                      setAgentForm({ ...agentForm, enabled: e.target.checked })
                    }
                  />
                  <span>启用研究运行时（关闭后仍保留基础搜索与规则抽取）</span>
                </label>
              </div>
            )}
          </div>
          <div className="modal-actions-row" style={{ marginBlockStart: 16 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setEditingAgent(null)}
            >
              取消
            </button>
            <button type="submit" className="btn btn-primary">
              保存配置
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Provider Modal */}
      <ModalDialog
        open={providerModalOpen}
        onClose={() => setProviderModalOpen(false)}
        title={editingProviderId ? "编辑模型供应商" : "新增自定义供应商"}
        size="sm"
      >
        <form onSubmit={handleSaveProvider}>
          <div className="form-grid">
            <div className="field field-full">
              <label htmlFor="prov-id">供应商 ID（小写字母、数字、-、_）</label>
              <input
                id="prov-id"
                required
                disabled={Boolean(editingProviderId)}
                pattern="^[a-z0-9][a-z0-9_-]{0,31}$"
                className="input mono"
                value={providerForm.id}
                onChange={(e) =>
                  setProviderForm({ ...providerForm, id: e.target.value })
                }
                placeholder="例如：openrouter / siliconflow"
              />
              <span className="error-msg">仅允许小写字母、数字、连字符和下划线</span>
            </div>
            <div className="field field-full">
              <label htmlFor="prov-label">显示名称</label>
              <input
                id="prov-label"
                required
                className="input"
                value={providerForm.label}
                onChange={(e) =>
                  setProviderForm({ ...providerForm, label: e.target.value })
                }
              />
            </div>
            <div className="field field-full">
              <label htmlFor="prov-proto">接口协议</label>
              <select
                id="prov-proto"
                className="select"
                value={providerForm.protocol}
                onChange={(e) =>
                  setProviderForm({
                    ...providerForm,
                    protocol: e.target.value as "gemini" | "anthropic" | "openai",
                  })
                }
              >
                <option value="openai">OpenAI 兼容（Chat Completions）</option>
                <option value="anthropic">Anthropic Messages</option>
                <option value="gemini">Gemini API</option>
              </select>
            </div>
            <div className="field field-full">
              <label htmlFor="prov-url">Base URL（留空使用协议官方地址）</label>
              <input
                id="prov-url"
                type="url"
                className="input mono"
                value={providerForm.baseURL || ""}
                onChange={(e) =>
                  setProviderForm({ ...providerForm, baseURL: e.target.value })
                }
                placeholder="https://api.example.com/v1"
              />
            </div>
            <div className="field field-full">
              <label htmlFor="prov-env">密钥环境变量名（大写字母与下划线）</label>
              <input
                id="prov-env"
                pattern="^[A-Z][A-Z0-9_]*$"
                className="input mono"
                value={providerForm.apiKeyEnv || ""}
                onChange={(e) =>
                  setProviderForm({ ...providerForm, apiKeyEnv: e.target.value })
                }
                placeholder="例如：MY_PROVIDER_API_KEY"
              />
            </div>
          </div>
          <div className="modal-actions-row" style={{ marginBlockStart: 16 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setProviderModalOpen(false)}
            >
              取消
            </button>
            <button type="submit" className="btn btn-primary">
              保存供应商
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* API Key Modal */}
      <ModalDialog
        open={Boolean(keyModalEnv)}
        onClose={() => setKeyModalEnv(null)}
        title={`设置 ${keyModalEnv?.label || ""} 密钥`}
        subtitle={`将写入核心项目 .env 文件的 ${keyModalEnv?.envName || ""} 字段`}
        size="sm"
      >
        <form onSubmit={handleSaveKey}>
          <div className="field">
            <label htmlFor="api-key-input">{keyModalEnv?.envName}</label>
            <input
              id="api-key-input"
              type="password"
              required
              autoFocus
              className="input mono"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="粘贴 API Key…"
            />
          </div>
          <div className="modal-actions-row" style={{ marginBlockStart: 16 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setKeyModalEnv(null)}
            >
              取消
            </button>
            <button type="submit" className="btn btn-primary">
              写入 .env
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

import { useCallback, useEffect, useState } from "react";
import {
  Bot,
  Cpu,
  FileCode2,
  KeyRound,
  Play,
  RefreshCw,
} from "lucide-react";
import { bridgeCall } from "../api/tauri";
import type {
  AgentRow,
  AgentSetting,
  AgentsOverviewData,
  ProviderItem,
} from "../types";
import { AgentModals } from "./agents/AgentModals";
import { AgentsTabs, type AgentsSubTab } from "./agents/AgentsTabs";

interface AgentsPageProps {
  onLaunchCli: (label: string, args: string[]) => Promise<unknown>;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
  refreshSignal: number;
}

export function AgentsPage({
  onLaunchCli,
  onNotify,
  refreshSignal,
}: AgentsPageProps) {
  const [data, setData] = useState<AgentsOverviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [subTab, setSubTab] = useState<AgentsSubTab>("agents");

  const [editingAgent, setEditingAgent] = useState<AgentRow | null>(null);
  const [agentForm, setAgentForm] = useState<AgentSetting>({});

  const [providerModalOpen, setProviderModalOpen] = useState(false);
  const [editingProviderId, setEditingProviderId] = useState<string | null>(null);
  const [providerForm, setProviderForm] = useState<ProviderItem>({
    id: "",
    label: "",
    protocol: "openai",
    baseURL: "",
    apiKeyEnv: "",
  });

  const [keyModalEnv, setKeyModalEnv] = useState<{
    envName: string;
    label: string;
  } | null>(null);
  const [keyInput, setKeyInput] = useState("");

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

  const buildSavableProviders = (list: ProviderItem[]) =>
    list.map(({ builtin: _b, keyConfigured: _k, ...rest }) => ({
      ...rest,
      ...(rest.baseURL?.trim()
        ? { baseURL: rest.baseURL.trim() }
        : { baseURL: undefined }),
      ...(rest.apiKeyEnv?.trim()
        ? { apiKeyEnv: rest.apiKeyEnv.trim() }
        : { apiKeyEnv: undefined }),
    }));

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

  return (
    <div>
      <div className="toolbar">
        <div
          className="tablist"
          role="tablist"
          aria-label="Agent 配置分区"
          style={{ marginBlockEnd: 0 }}
        >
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

      {!data ? (
        <div className="empty-state">正在读取 Agent 与模型配置…</div>
      ) : (
        <AgentsTabs
          subTab={subTab}
          data={data}
          selectedPromptAgent={selectedPromptAgent}
          promptDraft={promptDraft}
          onPromptDraftChange={setPromptDraft}
          onSelectPromptAgent={handleSelectPromptAgent}
          onSavePrompt={handleSavePrompt}
          onOpenEditAgent={openEditAgent}
          onResetAgent={handleResetAgent}
          onOpenAddProvider={openAddProvider}
          onOpenEditProvider={openEditProvider}
          onDeleteProvider={handleDeleteProvider}
          onOpenKeyModal={(envName, label) => {
            setKeyInput("");
            setKeyModalEnv({ envName, label });
          }}
          onLaunchCli={onLaunchCli}
        />
      )}

      <AgentModals
        data={data}
        editingAgent={editingAgent}
        agentForm={agentForm}
        setAgentForm={setAgentForm}
        onCloseAgent={() => setEditingAgent(null)}
        onSaveAgent={handleSaveAgent}
        providerModalOpen={providerModalOpen}
        editingProviderId={editingProviderId}
        providerForm={providerForm}
        setProviderForm={setProviderForm}
        onCloseProvider={() => setProviderModalOpen(false)}
        onSaveProvider={handleSaveProvider}
        keyModalEnv={keyModalEnv}
        keyInput={keyInput}
        setKeyInput={setKeyInput}
        onCloseKey={() => setKeyModalEnv(null)}
        onSaveKey={handleSaveKey}
      />
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  Bot,
  Cpu,
  FileCode2,
  KeyRound,
  Loader2,
  RefreshCw,
  Terminal,
} from "lucide-react";
import { bridgeCall } from "../api/tauri";
import { LiquidGlassSurface } from "../components/LiquidGlassSurface";
import { AlertBanner, EmptyState, TabBar } from "../components/ui";
import type {
  AgentRow,
  AgentSetting,
  AgentsOverviewData,
  ProviderItem,
} from "../types";
import { AgentRolesTable } from "./agents/AgentRolesTable";
import { ApiKeyModal, type KeyModalTarget } from "./agents/ApiKeyModal";
import { EditAgentModal } from "./agents/EditAgentModal";
import { PromptsEditor } from "./agents/PromptsEditor";
import { ProviderModal } from "./agents/ProviderModal";
import { ProvidersGrid } from "./agents/ProvidersGrid";
import { RuntimesGrid } from "./agents/RuntimesGrid";
import { useModelProbing } from "./agents/useModelProbing";

interface AgentsPageProps {
  onLaunchCli: (label: string, args: string[]) => Promise<unknown>;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
  refreshSignal: number;
}

type SubTab = "agents" | "providers" | "runtimes" | "prompts";

function deriveProviderKeyEnv(providerId: string): string {
  const norm = providerId
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const safe = norm && /^[A-Z]/.test(norm) ? norm : `P_${norm || "CUSTOM"}`;
  return `${safe}_API_KEY`;
}

function buildSavableProviders(list: ProviderItem[]) {
  return list.map(({ builtin: _b, keyConfigured: _k, ...rest }) => ({
    ...rest,
    ...(rest.baseURL?.trim()
      ? { baseURL: rest.baseURL.trim() }
      : { baseURL: undefined }),
    ...(rest.apiKeyEnv?.trim()
      ? { apiKeyEnv: rest.apiKeyEnv.trim() }
      : { apiKeyEnv: undefined }),
  }));
}

export function AgentsPage({
  onLaunchCli,
  onNotify,
  refreshSignal,
}: AgentsPageProps) {
  const [data, setData] = useState<AgentsOverviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [subTab, setSubTab] = useState<SubTab>("agents");
  const toolbarActionsRef = useRef<HTMLDivElement | null>(null);

  const [editingAgent, setEditingAgent] = useState<AgentRow | null>(null);
  const [providerModalOpen, setProviderModalOpen] = useState(false);
  const [editingProvider, setEditingProvider] = useState<ProviderItem | null>(
    null,
  );
  const [keyModalTarget, setKeyModalTarget] = useState<KeyModalTarget | null>(
    null,
  );
  const [selectedPromptAgent, setSelectedPromptAgent] = useState("writer");
  const [promptDraft, setPromptDraft] = useState("");

  const probing = useModelProbing(onNotify);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await bridgeCall<AgentsOverviewData>("agents_overview");
      setData(res);
      const currentPrompt = res.prompts.find(
        (p) => p.agent === selectedPromptAgent,
      );
      if (currentPrompt) setPromptDraft(currentPrompt.prompt);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setLoading(false);
    }
  }, [onNotify, selectedPromptAgent]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview, refreshSignal]);

  const handleSaveAgent = async (
    agentName: string,
    label: string,
    agentForm: AgentSetting,
  ) => {
    if (!data) return;
    const nextAgents = { ...data.explicitAgents };
    nextAgents[agentName] = {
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
      onNotify(`已保存 ${label} 配置`, "success");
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

  const handleSaveProvider = async ({
    editingProviderId,
    form,
    noKey,
    apiKeyDraft,
  }: {
    editingProviderId: string | null;
    form: ProviderItem;
    noKey: boolean;
    apiKeyDraft: string;
  }) => {
    if (!data) return;
    const cleanId = form.id.trim().toLowerCase();
    const list = [...data.providers];
    const idx = list.findIndex((x) => x.id === (editingProviderId || cleanId));
    const existing = idx >= 0 ? list[idx] : undefined;
    const managedKeyEnv = noKey
      ? undefined
      : existing?.apiKeyEnv ||
        form.apiKeyEnv?.trim() ||
        deriveProviderKeyEnv(cleanId);

    const entry: ProviderItem = {
      id: cleanId,
      label: form.label.trim(),
      protocol: form.protocol,
      ...(form.baseURL?.trim() ? { baseURL: form.baseURL.trim() } : {}),
      ...(managedKeyEnv ? { apiKeyEnv: managedKeyEnv } : {}),
    };
    if (idx >= 0) list[idx] = entry;
    else list.push(entry);

    try {
      await bridgeCall("save_models", {
        providers: buildSavableProviders(list),
        agents: data.explicitAgents,
      });
      if (!noKey && managedKeyEnv && apiKeyDraft.trim()) {
        await bridgeCall("save_env_key", {
          name: managedKeyEnv,
          value: apiKeyDraft.trim(),
        });
      }
      setProviderModalOpen(false);
      onNotify(
        apiKeyDraft.trim() && !noKey
          ? `供应商「${entry.label}」及 API 密钥已保存`
          : `供应商「${entry.label}」已保存`,
        "success",
      );
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleDeleteProvider = async (p: ProviderItem) => {
    if (!data || p.builtin) return;
    if (!window.confirm(`确认删除自定义供应商「${p.label}」？`)) return;
    try {
      await bridgeCall("save_models", {
        providers: buildSavableProviders(
          data.providers.filter((x) => x.id !== p.id),
        ),
        agents: data.explicitAgents,
      });
      onNotify(`已删除供应商 ${p.label}`, "success");
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleSaveKey = async (target: KeyModalTarget, value: string) => {
    try {
      await bridgeCall("save_env_key", { name: target.envName, value });
      setKeyModalTarget(null);
      onNotify(`「${target.label}」API 密钥已安全保存到本机 .env`, "success");
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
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
        <TabBar<SubTab>
          ariaLabel="Agent 配置分区"
          value={subTab}
          onChange={setSubTab}
          items={[
            {
              id: "agents",
              label: "八大角色",
              icon: <Bot size={14} strokeWidth={1.5} />,
            },
            {
              id: "providers",
              label: "供应商与密钥",
              icon: <KeyRound size={14} strokeWidth={1.5} />,
              count: data?.providers.length ?? 0,
            },
            {
              id: "runtimes",
              label: "运行时",
              icon: <Cpu size={14} strokeWidth={1.5} />,
            },
            {
              id: "prompts",
              label: "系统提示词",
              icon: <FileCode2 size={14} strokeWidth={1.5} />,
            },
          ]}
        />

        <div ref={toolbarActionsRef} className="btn-group">
          <LiquidGlassSurface
            padding="6px 14px"
            cornerRadius={999}
            elasticity={0.18}
            mouseContainer={toolbarActionsRef}
            onClick={() => probing.testAllAgentsInline(data)}
            title="实时探测所有已启用角色的模型连通性与响应耗时"
          >
            {probing.testingAllRows ? (
              <Loader2 size={14} strokeWidth={1.6} className="is-spinning" />
            ) : (
              <Activity size={14} strokeWidth={1.6} />
            )}
            <span>{probing.testingAllRows ? "测试中…" : "测试全部模型"}</span>
          </LiquidGlassSurface>
          <button
            type="button"
            className="icon-btn"
            onClick={() =>
              onLaunchCli("CLI 全面测试 Agent 与运行时", ["agents-test"])
            }
            aria-label="在终端执行完整 CLI 实测"
            title="在终端执行完整 CLI 实测（含外部运行时）"
          >
            <Terminal size={14} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={loadOverview}
            disabled={loading}
            aria-label="刷新"
            title="刷新"
          >
            <RefreshCw size={14} strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {data && data.problems.length > 0 && (
        <AlertBanner tone="danger" title="配置冲突：">
          {data.problems.join("；")}
        </AlertBanner>
      )}
      {data && data.warnings.length > 0 && (
        <AlertBanner tone="warn" title="模型搭配提醒：">
          {data.warnings.join("；")}
        </AlertBanner>
      )}

      {!data ? (
        <EmptyState>正在读取 Agent 与模型配置…</EmptyState>
      ) : subTab === "agents" ? (
        <AgentRolesTable
          agents={data.agents}
          explicitAgents={data.explicitAgents}
          rowTesting={probing.rowTesting}
          rowProbeResults={probing.rowProbeResults}
          onEditAgent={setEditingAgent}
          onTestAgent={probing.testSingleAgentRow}
          onResetAgent={handleResetAgent}
        />
      ) : subTab === "providers" ? (
        <ProvidersGrid
          providers={data.providers}
          protocolLabels={data.protocolLabels}
          modelsByProvider={probing.modelsByProvider}
          loadingModelsFor={probing.loadingModelsFor}
          modelFetchErrors={probing.modelFetchErrors}
          providerCardProbeLoading={probing.providerCardProbeLoading}
          providerCardProbe={probing.providerCardProbe}
          onAddProvider={() => {
            setEditingProvider(null);
            setProviderModalOpen(true);
          }}
          onEditProvider={(p) => {
            setEditingProvider(p);
            setProviderModalOpen(true);
          }}
          onDeleteProvider={handleDeleteProvider}
          onOpenKeyModal={(p) =>
            setKeyModalTarget({
              providerId: p.id,
              envName: p.apiKeyEnv!,
              label: p.label,
              configured: Boolean(p.keyConfigured),
            })
          }
          onFetchModels={probing.fetchModelsForProvider}
          onProbeModel={probing.probeProviderCardModel}
        />
      ) : subTab === "runtimes" ? (
        <RuntimesGrid runtimes={data.runtimes} onLaunchCli={onLaunchCli} />
      ) : (
        <PromptsEditor
          prompts={data.prompts}
          selectedAgent={selectedPromptAgent}
          draft={promptDraft}
          onSelectAgent={(agent) => {
            setSelectedPromptAgent(agent);
            const info = data.prompts.find((p) => p.agent === agent);
            if (info) setPromptDraft(info.prompt);
          }}
          onDraftChange={setPromptDraft}
          onSave={handleSavePrompt}
        />
      )}

      <EditAgentModal
        data={data}
        editingAgent={editingAgent}
        modelsByProvider={probing.modelsByProvider}
        loadingModelsFor={probing.loadingModelsFor}
        modelFetchErrors={probing.modelFetchErrors}
        onClose={() => setEditingAgent(null)}
        onFetchModels={probing.fetchModelsForProvider}
        onSave={handleSaveAgent}
        onProbeResult={probing.recordAgentProbeResult}
        onNotify={onNotify}
      />

      <ProviderModal
        open={providerModalOpen}
        editingProvider={editingProvider}
        cachedModels={
          editingProvider
            ? probing.modelsByProvider[editingProvider.id] || null
            : null
        }
        onClose={() => setProviderModalOpen(false)}
        onSave={handleSaveProvider}
        onCacheModels={probing.cacheProviderModels}
        onNotify={onNotify}
      />

      <ApiKeyModal
        target={keyModalTarget}
        onClose={() => setKeyModalTarget(null)}
        onSave={handleSaveKey}
      />
    </div>
  );
}

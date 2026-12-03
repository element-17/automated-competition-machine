import { useEffect, useMemo, useState } from "react";
import { Activity, Loader2, RefreshCw } from "lucide-react";
import { bridgeCall } from "../../api/tauri";
import { ModalDialog } from "../../components/ModalDialog";
import type {
  AgentRow,
  AgentSetting,
  AgentsOverviewData,
  ModelTestResult,
  ProviderModelsResult,
} from "../../types";
import { ProbeBanner } from "./ProbeBanner";

interface EditAgentModalProps {
  data: AgentsOverviewData | null;
  editingAgent: AgentRow | null;
  modelsByProvider: Record<string, ProviderModelsResult>;
  loadingModelsFor: Record<string, boolean>;
  modelFetchErrors: Record<string, string | null>;
  onClose: () => void;
  onFetchModels: (
    providerId: string,
    opts?: { silent?: boolean },
  ) => Promise<unknown>;
  onSave: (agentName: string, label: string, setting: AgentSetting) => Promise<void>;
  onProbeResult: (agentName: string, result: ModelTestResult) => void;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
}

export function EditAgentModal({
  data,
  editingAgent,
  modelsByProvider,
  loadingModelsFor,
  modelFetchErrors,
  onClose,
  onFetchModels,
  onSave,
  onProbeResult,
  onNotify,
}: EditAgentModalProps) {
  const [form, setForm] = useState<AgentSetting>({});
  const [probeLoading, setProbeLoading] = useState(false);
  const [probeResult, setProbeResult] = useState<ModelTestResult | null>(null);

  useEffect(() => {
    if (!editingAgent || !data) return;
    const explicit = data.explicitAgents?.[editingAgent.agent] || {};
    setProbeResult(null);
    setForm({
      provider: explicit.provider ?? editingAgent.provider ?? "",
      model: explicit.model ?? editingAgent.model ?? "",
      runtime: (explicit.runtime ?? editingAgent.runtime ?? undefined) as
        | "claude-code"
        | "codex"
        | "opencode"
        | undefined,
      enabled: explicit.enabled ?? editingAgent.enabled ?? true,
      maxTurns: explicit.maxTurns ?? editingAgent.maxTurns,
      maxBudgetUsd: explicit.maxBudgetUsd ?? editingAgent.maxBudgetUsd,
      timeoutSeconds: explicit.timeoutSeconds ?? editingAgent.timeoutSeconds,
    });
  }, [editingAgent, data]);

  // Auto-fetch models when opening Edit Agent modal or switching provider
  useEffect(() => {
    if (!editingAgent || !form.provider || !data) return;
    const pid = form.provider;
    const provider = data.providers.find((p) => p.id === pid);
    if (!provider || !provider.keyConfigured) return;
    if (modelsByProvider[pid] || loadingModelsFor[pid]) return;
    void onFetchModels(pid, { silent: true });
  }, [
    editingAgent,
    form.provider,
    data,
    modelsByProvider,
    loadingModelsFor,
    onFetchModels,
  ]);

  const selectedProvider = data?.providers.find((p) => p.id === form.provider);
  const allowedRuntimes =
    editingAgent && data?.agentRuntimes?.[editingAgent.agent]
      ? data.agentRuntimes[editingAgent.agent]!.filter((rt) => {
          if (!selectedProvider) return true;
          return (
            data.runtimeProtocols[rt]?.includes(selectedProvider.protocol) ??
            true
          );
        })
      : [];

  const activeModels = form.provider
    ? modelsByProvider[form.provider]
    : undefined;
  const activeModelsLoading = form.provider
    ? Boolean(loadingModelsFor[form.provider])
    : false;
  const activeModelsError = form.provider
    ? modelFetchErrors[form.provider]
    : null;

  const filteredModels = useMemo(() => {
    const list = activeModels?.models || [];
    const q = (form.model || "").trim().toLowerCase();
    if (!q || list.some((m) => m.id.toLowerCase() === q)) {
      return list.slice(0, 40);
    }
    const matched = list.filter(
      (m) =>
        m.id.toLowerCase().includes(q) || m.label.toLowerCase().includes(q),
    );
    return (matched.length > 0 ? matched : list).slice(0, 40);
  }, [activeModels, form.model]);

  const handleTestDraft = async () => {
    const providerId = form.provider?.trim();
    const model = form.model?.trim();
    if (!providerId) {
      onNotify("请先选择模型供应商", "error");
      return;
    }
    if (!model) {
      onNotify("请先填写或选择一个模型 ID", "error");
      return;
    }
    setProbeLoading(true);
    setProbeResult(null);
    try {
      const res = await bridgeCall<ModelTestResult>("test_model", {
        providerId,
        model,
      });
      setProbeResult(res);
      if (editingAgent) onProbeResult(editingAgent.agent, res);
    } catch (err) {
      setProbeResult({
        reachable: false,
        providerId,
        model,
        protocol: "openai",
        latencyMs: 0,
        replyPreview: null,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setProbeLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAgent) return;
    await onSave(editingAgent.agent, editingAgent.label, form);
    setProbeResult(null);
  };

  return (
    <ModalDialog
      open={Boolean(editingAgent)}
      onClose={() => {
        setProbeResult(null);
        onClose();
      }}
      title={`配置 ${editingAgent?.label || ""} Agent`}
      subtitle={editingAgent?.agent}
      size="md"
    >
      <form onSubmit={handleSubmit}>
        <div className="form-grid">
          <div className="field field-full">
            <label htmlFor="ag-provider">模型供应商</label>
            <select
              id="ag-provider"
              name="provider"
              className="select"
              value={form.provider || ""}
              onChange={(e) => {
                setForm({ ...form, provider: e.target.value });
                setProbeResult(null);
              }}
            >
              {data?.providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} ({p.id})
                  {p.keyConfigured ? "" : " · 未填密钥"}
                </option>
              ))}
            </select>
          </div>

          <div className="field field-full">
            <div className="field-label-row">
              <label htmlFor="ag-model">模型 ID</label>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                disabled={!form.provider || activeModelsLoading}
                onClick={() => form.provider && onFetchModels(form.provider)}
              >
                {activeModelsLoading ? (
                  <Loader2 size={12} className="is-spinning" />
                ) : (
                  <RefreshCw size={12} />
                )}
                {activeModelsLoading ? "获取列表中…" : "自动获取模型列表"}
              </button>
            </div>
            <div className="input-action-row">
              <input
                id="ag-model"
                name="model"
                list="ag-model-datalist"
                required
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="input mono"
                value={form.model || ""}
                onChange={(e) => {
                  setForm({ ...form, model: e.target.value });
                  setProbeResult(null);
                }}
                placeholder="输入关键词筛选或直接填写模型 ID…"
              />
              <datalist id="ag-model-datalist">
                {(activeModels?.models || []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label !== m.id ? m.label : undefined}
                  </option>
                ))}
              </datalist>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={probeLoading || !form.provider || !form.model?.trim()}
                onClick={handleTestDraft}
              >
                {probeLoading ? (
                  <Loader2 size={14} className="is-spinning" />
                ) : (
                  <Activity size={14} />
                )}
                {probeLoading ? "测试中…" : "测试可用性"}
              </button>
            </div>

            {activeModelsError && (
              <span className="field-hint" style={{ color: "var(--down)" }}>
                获取模型列表失败：{activeModelsError}（仍可手动输入模型 ID）
              </span>
            )}

            {activeModels && activeModels.models.length > 0 && (
              <div className="model-picker-tray">
                <div className="model-picker-head">
                  <span>
                    已自动拉取 <strong>{activeModels.models.length}</strong>{" "}
                    个模型（{activeModels.latencyMs}ms）· 点击快速选用
                  </span>
                </div>
                <div className="model-chip-list scroller">
                  {filteredModels.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`model-chip ${
                        form.model === m.id ? "is-active" : ""
                      }`}
                      onClick={() => {
                        setForm({ ...form, model: m.id });
                        setProbeResult(null);
                      }}
                    >
                      {m.id}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {probeResult && (
              <ProbeBanner result={probeResult} includeModelPrefix={false} />
            )}
          </div>

          {editingAgent && data?.agentRuntimes?.[editingAgent.agent] && (
            <>
              <div className="field">
                <label htmlFor="ag-runtime">执行运行时</label>
                <select
                  id="ag-runtime"
                  name="runtime"
                  className="select"
                  value={form.runtime || ""}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      runtime: e.target.value as
                        | "claude-code"
                        | "codex"
                        | "opencode",
                    })
                  }
                >
                  {allowedRuntimes.map((rt) => (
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
                  name="maxTurns"
                  type="number"
                  min={1}
                  max={100}
                  className="input"
                  value={form.maxTurns ?? 8}
                  onChange={(e) =>
                    setForm({ ...form, maxTurns: Number(e.target.value) })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="ag-timeout">单次超时秒数 (30–3600)</label>
                <input
                  id="ag-timeout"
                  name="timeoutSeconds"
                  type="number"
                  min={30}
                  max={3600}
                  className="input"
                  value={form.timeoutSeconds ?? 1200}
                  onChange={(e) =>
                    setForm({ ...form, timeoutSeconds: Number(e.target.value) })
                  }
                />
              </div>
              {form.runtime === "claude-code" && (
                <div className="field">
                  <label htmlFor="ag-budget">Claude Code 单次美元预算上限</label>
                  <input
                    id="ag-budget"
                    name="maxBudgetUsd"
                    type="number"
                    step="0.1"
                    min={0.1}
                    className="input"
                    value={form.maxBudgetUsd ?? 1}
                    onChange={(e) =>
                      setForm({ ...form, maxBudgetUsd: Number(e.target.value) })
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
                  checked={form.enabled ?? true}
                  onChange={(e) =>
                    setForm({ ...form, enabled: e.target.checked })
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
            onClick={() => {
              setProbeResult(null);
              onClose();
            }}
          >
            取消
          </button>
          <button type="submit" className="btn btn-primary">
            保存配置
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}

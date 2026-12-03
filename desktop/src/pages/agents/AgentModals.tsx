import { ModalDialog } from "../../components/ModalDialog";
import type {
  AgentRow,
  AgentSetting,
  AgentsOverviewData,
  ProviderItem,
} from "../../types";

interface AgentModalsProps {
  data: AgentsOverviewData | null;
  editingAgent: AgentRow | null;
  agentForm: AgentSetting;
  setAgentForm: (next: AgentSetting) => void;
  onCloseAgent: () => void;
  onSaveAgent: (e: React.FormEvent) => Promise<void>;
  providerModalOpen: boolean;
  editingProviderId: string | null;
  providerForm: ProviderItem;
  setProviderForm: (next: ProviderItem) => void;
  onCloseProvider: () => void;
  onSaveProvider: (e: React.FormEvent) => Promise<void>;
  keyModalEnv: { envName: string; label: string } | null;
  keyInput: string;
  setKeyInput: (v: string) => void;
  onCloseKey: () => void;
  onSaveKey: (e: React.FormEvent) => Promise<void>;
}

export function AgentModals({
  data,
  editingAgent,
  agentForm,
  setAgentForm,
  onCloseAgent,
  onSaveAgent,
  providerModalOpen,
  editingProviderId,
  providerForm,
  setProviderForm,
  onCloseProvider,
  onSaveProvider,
  keyModalEnv,
  keyInput,
  setKeyInput,
  onCloseKey,
  onSaveKey,
}: AgentModalsProps) {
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
    <>
      <ModalDialog
        open={Boolean(editingAgent)}
        onClose={onCloseAgent}
        title={`配置 ${editingAgent?.label || ""} Agent`}
        subtitle={editingAgent?.agent}
        size="md"
      >
        <form onSubmit={onSaveAgent}>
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
              onClick={onCloseAgent}
            >
              取消
            </button>
            <button type="submit" className="btn btn-primary">
              保存配置
            </button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={providerModalOpen}
        onClose={onCloseProvider}
        title={editingProviderId ? "编辑模型供应商" : "新增自定义供应商"}
        size="sm"
      >
        <form onSubmit={onSaveProvider}>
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
              onClick={onCloseProvider}
            >
              取消
            </button>
            <button type="submit" className="btn btn-primary">
              保存供应商
            </button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(keyModalEnv)}
        onClose={onCloseKey}
        title={`设置 ${keyModalEnv?.label || ""} 密钥`}
        subtitle={`将写入核心项目 .env 文件的 ${keyModalEnv?.envName || ""} 字段`}
        size="sm"
      >
        <form onSubmit={onSaveKey}>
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
              onClick={onCloseKey}
            >
              取消
            </button>
            <button type="submit" className="btn btn-primary">
              写入 .env
            </button>
          </div>
        </form>
      </ModalDialog>
    </>
  );
}

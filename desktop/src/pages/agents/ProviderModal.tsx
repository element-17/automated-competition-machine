import { useEffect, useState } from "react";
import { ListFilter, Loader2 } from "lucide-react";
import { bridgeCall } from "../../api/tauri";
import { ModalDialog } from "../../components/ModalDialog";
import { PasswordInput } from "../../components/ui";
import type {
  ModelTestResult,
  ProviderItem,
  ProviderModelsResult,
} from "../../types";
import { ProbeBanner, ProbeErrorBanner } from "./ProbeBanner";

interface ProviderModalProps {
  open: boolean;
  editingProvider: ProviderItem | null;
  cachedModels: ProviderModelsResult | null;
  onClose: () => void;
  onSave: (payload: {
    editingProviderId: string | null;
    form: ProviderItem;
    noKey: boolean;
    apiKeyDraft: string;
  }) => Promise<void>;
  onCacheModels: (providerId: string, res: ProviderModelsResult) => void;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
}

export function ProviderModal({
  open,
  editingProvider,
  cachedModels,
  onClose,
  onSave,
  onCacheModels,
  onNotify,
}: ProviderModalProps) {
  const [form, setForm] = useState<ProviderItem>({
    id: "",
    label: "",
    protocol: "openai",
    baseURL: "",
    apiKeyEnv: "",
  });
  const [noKey, setNoKey] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState("");
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsResult, setModelsResult] = useState<ProviderModelsResult | null>(
    null,
  );
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [probeLoading, setProbeLoading] = useState<string | null>(null);
  const [probeResult, setProbeResult] = useState<ModelTestResult | null>(null);

  const editingProviderId = editingProvider?.id || null;

  useEffect(() => {
    if (!open) return;
    if (editingProvider) {
      setForm({
        id: editingProvider.id,
        label: editingProvider.label,
        protocol: editingProvider.protocol,
        baseURL: editingProvider.baseURL || "",
        apiKeyEnv: editingProvider.apiKeyEnv || "",
        builtin: editingProvider.builtin,
        keyConfigured: editingProvider.keyConfigured,
      });
      setNoKey(!editingProvider.apiKeyEnv);
      setModelsResult(cachedModels);
    } else {
      setForm({
        id: "",
        label: "",
        protocol: "openai",
        baseURL: "",
        apiKeyEnv: "",
      });
      setNoKey(false);
      setModelsResult(null);
    }
    setApiKeyDraft("");
    setModelsError(null);
    setProbeResult(null);
  }, [open, editingProvider, cachedModels]);

  const handleFetchDraftModels = async () => {
    setModelsLoading(true);
    setModelsError(null);
    setProbeResult(null);
    try {
      const res = await bridgeCall<ProviderModelsResult>("provider_models", {
        ...(editingProviderId ? { providerId: editingProviderId } : {}),
        protocol: form.protocol,
        baseURL: form.baseURL?.trim() || "",
        noKey,
        ...(apiKeyDraft.trim() ? { apiKey: apiKeyDraft.trim() } : {}),
      });
      setModelsResult(res);
      if (editingProviderId) onCacheModels(editingProviderId, res);
      onNotify(
        `连接成功：拉取到 ${res.models.length} 个模型（${res.latencyMs}ms）`,
        "success",
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setModelsError(msg);
      onNotify(`获取模型列表失败：${msg}`, "error");
    } finally {
      setModelsLoading(false);
    }
  };

  const handleProbeDraftModel = async (modelId: string) => {
    setProbeLoading(modelId);
    setProbeResult(null);
    try {
      const res = await bridgeCall<ModelTestResult>("test_model", {
        ...(editingProviderId ? { providerId: editingProviderId } : {}),
        protocol: form.protocol,
        baseURL: form.baseURL?.trim() || "",
        noKey,
        ...(apiKeyDraft.trim() ? { apiKey: apiKeyDraft.trim() } : {}),
        model: modelId,
      });
      setProbeResult(res);
    } catch (err) {
      setProbeResult({
        reachable: false,
        providerId: editingProviderId || form.id || "custom",
        model: modelId,
        protocol: form.protocol,
        latencyMs: 0,
        replyPreview: null,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setProbeLoading(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave({ editingProviderId, form, noKey, apiKeyDraft });
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={editingProviderId ? "编辑模型供应商" : "新增自定义供应商"}
      subtitle="密钥存储由系统自动托管至本机 .env，无需手动配置环境变量名"
      size="md"
    >
      <form onSubmit={handleSubmit}>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="prov-id">供应商 ID</label>
            <input
              id="prov-id"
              name="providerId"
              required
              disabled={Boolean(editingProviderId)}
              pattern="^[a-z0-9][a-z0-9_-]{0,31}$"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              className="input mono"
              value={form.id}
              onChange={(e) => setForm({ ...form, id: e.target.value })}
              placeholder="例如：openrouter / siliconflow"
            />
            <span className="error-msg">仅允许小写字母、数字、连字符和下划线</span>
          </div>
          <div className="field">
            <label htmlFor="prov-label">显示名称</label>
            <input
              id="prov-label"
              name="label"
              required
              className="input"
              value={form.label}
              onChange={(e) => setForm({ ...form, label: e.target.value })}
              placeholder="例如：OpenRouter / 硅基流动"
            />
          </div>
          <div className="field">
            <label htmlFor="prov-proto">接口协议</label>
            <select
              id="prov-proto"
              name="protocol"
              className="select"
              value={form.protocol}
              onChange={(e) =>
                setForm({
                  ...form,
                  protocol: e.target.value as "gemini" | "anthropic" | "openai",
                })
              }
            >
              <option value="openai">OpenAI 兼容（Chat Completions）</option>
              <option value="anthropic">Anthropic Messages</option>
              <option value="gemini">Gemini API</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="prov-url">Base URL（留空使用官方地址）</label>
            <input
              id="prov-url"
              name="baseURL"
              type="url"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              className="input mono"
              value={form.baseURL || ""}
              onChange={(e) => setForm({ ...form, baseURL: e.target.value })}
              placeholder="https://api.example.com/v1"
            />
          </div>

          {!noKey && (
            <div className="field field-full">
              <label htmlFor="prov-api-key">
                API 密钥（
                {editingProviderId && form.keyConfigured
                  ? "已配置，留空保持不变"
                  : "可选，填写后将安全写入本机 .env"}
                ）
              </label>
              <PasswordInput
                id="prov-api-key"
                name="apiKey"
                value={apiKeyDraft}
                onChange={setApiKeyDraft}
                showLabel="显示 API 密钥"
                hideLabel="隐藏 API 密钥"
                placeholder={
                  editingProviderId && form.keyConfigured
                    ? "••••••••（留空不修改已有密钥）"
                    : "粘贴 API Key（如 sk-...）"
                }
              />
            </div>
          )}

          <div className="field field-full">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={noKey}
                onChange={(e) => setNoKey(e.target.checked)}
              />
              <span>本地免密钥服务（如 Ollama / 本机代理，无需 API Key）</span>
            </label>
          </div>

          <div className="field field-full">
            <div className="btn-group">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={modelsLoading}
                onClick={handleFetchDraftModels}
              >
                {modelsLoading ? (
                  <Loader2 size={14} className="is-spinning" />
                ) : (
                  <ListFilter size={14} />
                )}
                {modelsLoading
                  ? "正在拉取模型列表…"
                  : "自动获取模型列表（验证连通）"}
              </button>
            </div>

            {modelsError && (
              <ProbeErrorBanner title="获取模型失败" detail={modelsError} />
            )}

            {modelsResult && (
              <div className="model-picker-tray">
                <div className="model-picker-head">
                  <span>
                    已获取 <strong>{modelsResult.models.length}</strong>{" "}
                    个模型（{modelsResult.latencyMs}ms）· 点击任意模型测试可用性
                  </span>
                </div>
                <div className="model-chip-list scroller">
                  {modelsResult.models.slice(0, 30).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`model-chip ${
                        probeResult?.model === m.id ? "is-active" : ""
                      }`}
                      disabled={Boolean(probeLoading)}
                      onClick={() => handleProbeDraftModel(m.id)}
                    >
                      {probeLoading === m.id ? "测试中… " : ""}
                      {m.id}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {probeResult && <ProbeBanner result={probeResult} />}
          </div>
        </div>

        <div className="modal-actions-row" style={{ marginBlockStart: 16 }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn btn-primary">
            保存供应商
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}

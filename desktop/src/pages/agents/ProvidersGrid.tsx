import { KeyRound, ListFilter, Loader2, Plus, Trash2 } from "lucide-react";
import { StatusBadge } from "../../components/StatusBadge";
import { KvItem, Panel } from "../../components/ui";
import type {
  ModelTestResult,
  ProviderItem,
  ProviderModelsResult,
} from "../../types";
import { ProbeBanner, ProbeErrorBanner } from "./ProbeBanner";

interface ProvidersGridProps {
  providers: ProviderItem[];
  protocolLabels: Record<string, string>;
  modelsByProvider: Record<string, ProviderModelsResult>;
  loadingModelsFor: Record<string, boolean>;
  modelFetchErrors: Record<string, string | null>;
  providerCardProbeLoading: Record<string, string | null>;
  providerCardProbe: Record<string, ModelTestResult | null>;
  onAddProvider: () => void;
  onEditProvider: (provider: ProviderItem) => void;
  onDeleteProvider: (provider: ProviderItem) => Promise<void>;
  onOpenKeyModal: (provider: ProviderItem) => void;
  onFetchModels: (providerId: string) => Promise<unknown>;
  onProbeModel: (providerId: string, modelId: string) => Promise<void>;
}

export function ProvidersGrid({
  providers,
  protocolLabels,
  modelsByProvider,
  loadingModelsFor,
  modelFetchErrors,
  providerCardProbeLoading,
  providerCardProbe,
  onAddProvider,
  onEditProvider,
  onDeleteProvider,
  onOpenKeyModal,
  onFetchModels,
  onProbeModel,
}: ProvidersGridProps) {
  return (
    <div>
      <div className="toolbar">
        <span className="muted-text">
          API 密钥由系统自动托管至本机 .env（Git 忽略），无需手动填写环境变量名。
        </span>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={onAddProvider}
        >
          <Plus size={14} />
          新增自定义供应商
        </button>
      </div>

      <div className="grid-2">
        {providers.map((p) => {
          const fetched = modelsByProvider[p.id];
          const fetching = Boolean(loadingModelsFor[p.id]);
          const fetchErr = modelFetchErrors[p.id];
          const cardProbe = providerCardProbe[p.id];
          const cardProbingModel = providerCardProbeLoading[p.id];
          return (
            <Panel
              key={p.id}
              flushBottom
              compactHeader
              title={
                <span className="btn-group">
                  <strong>{p.label}</strong>
                  <span className="chip mono">{p.id}</span>
                  {p.builtin && <span className="chip">内置</span>}
                </span>
              }
              actions={
                <StatusBadge
                  value={p.keyConfigured ? "passed" : "unverified"}
                  label={
                    !p.apiKeyEnv
                      ? "免密钥就绪"
                      : p.keyConfigured
                        ? "密钥已配置"
                        : "未配置密钥"
                  }
                />
              }
            >
              <div className="kv-grid" style={{ marginBlockEnd: 12 }}>
                <KvItem
                  label="接口协议"
                  value={protocolLabels[p.protocol] || p.protocol}
                />
                <KvItem
                  label="鉴权方式"
                  value={
                    p.apiKeyEnv
                      ? "API 密钥（本地安全托管）"
                      : "免密钥（本地服务）"
                  }
                />
                <KvItem
                  label="Base URL"
                  value={p.baseURL || "使用官方默认接口地址"}
                  mono
                  full
                />
              </div>

              <div className="btn-group">
                {p.apiKeyEnv && (
                  <button
                    type="button"
                    className="btn btn-primary btn-xs"
                    onClick={() => onOpenKeyModal(p)}
                  >
                    <KeyRound size={12} />
                    {p.keyConfigured ? "更新密钥" : "填写密钥"}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  disabled={fetching}
                  onClick={() => onFetchModels(p.id)}
                  title="调用接口自动拉取该供应商支持的模型列表"
                >
                  {fetching ? (
                    <Loader2 size={12} className="is-spinning" />
                  ) : (
                    <ListFilter size={12} />
                  )}
                  {fetching
                    ? "获取中…"
                    : fetched
                      ? `刷新模型 (${fetched.models.length})`
                      : "获取模型列表"}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => onEditProvider(p)}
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

              {fetchErr && (
                <ProbeErrorBanner title="模型列表获取失败" detail={fetchErr} />
              )}

              {fetched && (
                <div className="model-picker-tray">
                  <div className="model-picker-head">
                    <span>
                      已获取 <strong>{fetched.models.length}</strong> 个模型（
                      {fetched.latencyMs}ms）· 点击任意模型测试可用性
                    </span>
                  </div>
                  {fetched.models.length === 0 ? (
                    <span className="muted-text" style={{ fontSize: 12 }}>
                      接口返回空列表，可直接在 Agent 配置中手动输入模型 ID。
                    </span>
                  ) : (
                    <div className="model-chip-list scroller">
                      {fetched.models.slice(0, 36).map((m) => {
                        const isProbing = cardProbingModel === m.id;
                        const isLastTested = cardProbe?.model === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            className={`model-chip ${isLastTested ? "is-active" : ""}`}
                            disabled={Boolean(cardProbingModel)}
                            onClick={() => onProbeModel(p.id, m.id)}
                            title={`点击测试模型 ${m.id} 是否可用`}
                          >
                            {isProbing ? "测试中… " : ""}
                            {m.id}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {cardProbe && (
                    <ProbeBanner
                      result={cardProbe}
                      style={{ marginBlockStart: 4 }}
                    />
                  )}
                </div>
              )}
            </Panel>
          );
        })}
      </div>
    </div>
  );
}

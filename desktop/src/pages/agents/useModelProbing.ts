import { useCallback, useState } from "react";
import { bridgeCall } from "../../api/tauri";
import type {
  AgentRow,
  AgentsOverviewData,
  ModelTestResult,
  ProviderModelsResult,
} from "../../types";

export function useModelProbing(
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void,
) {
  const [rowTesting, setRowTesting] = useState<Record<string, boolean>>({});
  const [rowProbeResults, setRowProbeResults] = useState<
    Record<string, ModelTestResult>
  >({});
  const [testingAllRows, setTestingAllRows] = useState(false);

  const [modelsByProvider, setModelsByProvider] = useState<
    Record<string, ProviderModelsResult>
  >({});
  const [loadingModelsFor, setLoadingModelsFor] = useState<
    Record<string, boolean>
  >({});
  const [modelFetchErrors, setModelFetchErrors] = useState<
    Record<string, string | null>
  >({});
  const [providerCardProbeLoading, setProviderCardProbeLoading] = useState<
    Record<string, string | null>
  >({});
  const [providerCardProbe, setProviderCardProbe] = useState<
    Record<string, ModelTestResult | null>
  >({});

  const fetchModelsForProvider = useCallback(
    async (providerId: string, opts?: { silent?: boolean }) => {
      if (!providerId) return null;
      setLoadingModelsFor((prev) => ({ ...prev, [providerId]: true }));
      setModelFetchErrors((prev) => ({ ...prev, [providerId]: null }));
      try {
        const res = await bridgeCall<ProviderModelsResult>("provider_models", {
          providerId,
        });
        setModelsByProvider((prev) => ({ ...prev, [providerId]: res }));
        if (!opts?.silent) {
          onNotify(
            `已获取 ${res.models.length} 个可用模型（${res.latencyMs}ms）`,
            "success",
          );
        }
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setModelFetchErrors((prev) => ({ ...prev, [providerId]: msg }));
        if (!opts?.silent) onNotify(`获取模型列表失败：${msg}`, "error");
        return null;
      } finally {
        setLoadingModelsFor((prev) => ({ ...prev, [providerId]: false }));
      }
    },
    [onNotify],
  );

  const testSingleAgentRow = useCallback(
    async (row: AgentRow) => {
      if (!row.provider || !row.model) {
        onNotify(`${row.label} 尚未指定供应商或模型`, "error");
        return;
      }
      setRowTesting((prev) => ({ ...prev, [row.agent]: true }));
      try {
        const res = await bridgeCall<ModelTestResult>("test_model", {
          providerId: row.provider,
          model: row.model,
        });
        setRowProbeResults((prev) => ({ ...prev, [row.agent]: res }));
        onNotify(
          res.reachable
            ? `${row.label}（${row.model}）可用 · ${res.latencyMs}ms`
            : `${row.label}（${row.model}）不可用：${res.error || "连接失败"}`,
          res.reachable ? "success" : "error",
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setRowProbeResults((prev) => ({
          ...prev,
          [row.agent]: {
            reachable: false,
            providerId: row.provider || "",
            model: row.model || "",
            protocol: row.protocol || "openai",
            latencyMs: 0,
            replyPreview: null,
            error: msg,
          },
        }));
        onNotify(`${row.label} 测试失败：${msg}`, "error");
      } finally {
        setRowTesting((prev) => ({ ...prev, [row.agent]: false }));
      }
    },
    [onNotify],
  );

  const testAllAgentsInline = useCallback(
    async (data: AgentsOverviewData | null) => {
      if (!data) return;
      const targets = data.agents.filter(
        (r) => r.enabled !== false && r.provider && r.model && !r.error,
      );
      if (targets.length === 0) {
        onNotify("暂无可测试的 Agent 配置", "info");
        return;
      }
      setTestingAllRows(true);
      setRowTesting((prev) => ({
        ...prev,
        ...Object.fromEntries(targets.map((r) => [r.agent, true])),
      }));

      const uniquePairs = new Map<
        string,
        { providerId: string; model: string }
      >();
      for (const r of targets) {
        const key = `${r.provider}::${r.model}`;
        if (!uniquePairs.has(key)) {
          uniquePairs.set(key, { providerId: r.provider!, model: r.model! });
        }
      }

      const pairResults = new Map<string, ModelTestResult>();
      await Promise.all(
        [...uniquePairs.entries()].map(async ([key, pair]) => {
          try {
            pairResults.set(
              key,
              await bridgeCall<ModelTestResult>("test_model", pair),
            );
          } catch (err) {
            pairResults.set(key, {
              reachable: false,
              providerId: pair.providerId,
              model: pair.model,
              protocol: "openai",
              latencyMs: 0,
              replyPreview: null,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }),
      );

      const nextResults: Record<string, ModelTestResult> = {};
      const doneMap: Record<string, boolean> = {};
      let passedCount = 0;
      for (const r of targets) {
        const res = pairResults.get(`${r.provider}::${r.model}`);
        if (res) {
          nextResults[r.agent] = res;
          if (res.reachable) passedCount++;
        }
        doneMap[r.agent] = false;
      }
      setRowProbeResults((prev) => ({ ...prev, ...nextResults }));
      setRowTesting((prev) => ({ ...prev, ...doneMap }));
      setTestingAllRows(false);
      onNotify(
        `模型可用性测试完成：${passedCount}/${targets.length} 个角色可用`,
        passedCount === targets.length ? "success" : "info",
      );
    },
    [onNotify],
  );

  const probeProviderCardModel = useCallback(
    async (providerId: string, modelId: string) => {
      setProviderCardProbeLoading((prev) => ({
        ...prev,
        [providerId]: modelId,
      }));
      try {
        const res = await bridgeCall<ModelTestResult>("test_model", {
          providerId,
          model: modelId,
        });
        setProviderCardProbe((prev) => ({ ...prev, [providerId]: res }));
      } catch (err) {
        setProviderCardProbe((prev) => ({
          ...prev,
          [providerId]: {
            reachable: false,
            providerId,
            model: modelId,
            protocol: "openai",
            latencyMs: 0,
            replyPreview: null,
            error: err instanceof Error ? err.message : String(err),
          },
        }));
      } finally {
        setProviderCardProbeLoading((prev) => ({ ...prev, [providerId]: null }));
      }
    },
    [],
  );

  const recordAgentProbeResult = useCallback(
    (agent: string, res: ModelTestResult) => {
      setRowProbeResults((prev) => ({ ...prev, [agent]: res }));
    },
    [],
  );

  const cacheProviderModels = useCallback(
    (providerId: string, res: ProviderModelsResult) => {
      setModelsByProvider((prev) => ({ ...prev, [providerId]: res }));
    },
    [],
  );

  return {
    rowTesting,
    rowProbeResults,
    testingAllRows,
    modelsByProvider,
    loadingModelsFor,
    modelFetchErrors,
    providerCardProbeLoading,
    providerCardProbe,
    fetchModelsForProvider,
    testSingleAgentRow,
    testAllAgentsInline,
    probeProviderCardModel,
    recordAgentProbeResult,
    cacheProviderModels,
  };
}

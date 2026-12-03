/**
 * 供应商模型列表拉取与单模型连通性探测（支持 OpenAI / Anthropic / Gemini 协议及中转兼容）。
 */

export function resolveProviderProbe(cfg, modelsMod, payload) {
  const providerId = String(payload?.providerId || "").trim();
  const saved = providerId ? modelsMod.findProvider(cfg, providerId) : null;
  if (providerId && !saved && !payload?.protocol) {
    throw new Error(`未找到模型供应商：${providerId}`);
  }
  const protocol = String(payload?.protocol || saved?.protocol || "openai").trim();
  if (!["openai", "anthropic", "gemini"].includes(protocol)) {
    throw new Error(`不支持的模型协议：${protocol}`);
  }
  const baseURL =
    payload?.baseURL !== undefined
      ? String(payload.baseURL || "").trim() || undefined
      : saved?.baseURL || undefined;
  const noKey =
    payload?.noKey !== undefined
      ? Boolean(payload.noKey)
      : saved
        ? !saved.apiKeyEnv
        : false;
  const directKey = String(payload?.apiKey || "").trim();
  const savedKey = saved ? modelsMod.apiKey(saved) || "" : "";
  const key = directKey || savedKey;
  return {
    providerId: providerId || saved?.id || "custom",
    protocol,
    baseURL,
    key,
    requiresKey: !noKey,
  };
}

async function readHttpErrorMessage(res) {
  const raw = (await res.text().catch(() => "")).slice(0, 4000).trim();
  let detail = "";
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      detail =
        parsed?.error?.message ||
        parsed?.message ||
        (typeof parsed?.error === "string" ? parsed.error : "") ||
        raw;
    } catch {
      detail = raw;
    }
  }
  detail = String(detail).replace(/\s+/g, " ").trim().slice(0, 260);
  return detail ? `HTTP ${res.status}: ${detail}` : `HTTP ${res.status}`;
}

function normalizeModelListPayload(json, protocol) {
  const rawList = Array.isArray(json?.data)
    ? json.data
    : Array.isArray(json?.models)
      ? json.models
      : Array.isArray(json)
        ? json
        : [];
  const seen = new Set();
  const out = [];
  for (const item of rawList) {
    if (typeof item === "string") {
      const id = item.trim().replace(/^models\//, "");
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, label: id });
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const rawId = String(item.id || item.name || item.model || "").trim();
    const id = protocol === "gemini" ? rawId.replace(/^models\//, "") : rawId;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const methods = Array.isArray(item.supportedGenerationMethods)
      ? item.supportedGenerationMethods.map(String)
      : undefined;
    const displayName =
      typeof item.display_name === "string" && item.display_name.trim()
        ? item.display_name.trim()
        : typeof item.displayName === "string" && item.displayName.trim()
          ? item.displayName.trim()
          : undefined;
    const ownedBy =
      typeof item.owned_by === "string" && item.owned_by.trim()
        ? item.owned_by.trim()
        : undefined;
    const supportsChat = methods
      ? methods.includes("generateContent") || methods.includes("predict")
      : true;
    out.push({
      id,
      label: displayName && displayName !== id ? displayName : id,
      ...(ownedBy ? { ownedBy } : {}),
      supportsChat,
    });
  }
  out.sort((a, b) => {
    if (a.supportsChat !== b.supportsChat) return a.supportsChat ? -1 : 1;
    return a.id.localeCompare(b.id);
  });
  return out;
}

export async function fetchProviderModels(probe) {
  if (probe.requiresKey && !probe.key) {
    throw new Error("未配置该供应商的 API 密钥，请先填写密钥后再获取模型列表");
  }
  const started = performance.now();
  const candidates = [];

  if (probe.protocol === "gemini") {
    const rawBase = (
      probe.baseURL ||
      process.env.COMPETE_GEMINI_BASE_URL ||
      "https://generativelanguage.googleapis.com"
    ).replace(/\/+$/, "");
    const headers = {
      accept: "application/json",
      ...(probe.key ? { "x-goog-api-key": probe.key } : {}),
    };
    if (/\/v1(?:beta)?$/i.test(rawBase)) {
      candidates.push({ url: `${rawBase}/models?pageSize=200`, headers });
    } else {
      candidates.push({ url: `${rawBase}/v1beta/models?pageSize=200`, headers });
      candidates.push({ url: `${rawBase}/v1/models?pageSize=200`, headers });
    }
    if (probe.baseURL) {
      candidates.push({
        url: `${rawBase}/models`,
        headers: {
          accept: "application/json",
          ...(probe.key ? { authorization: `Bearer ${probe.key}` } : {}),
        },
      });
    }
  } else if (probe.protocol === "anthropic") {
    const rawBase = (probe.baseURL || "https://api.anthropic.com").replace(/\/+$/, "");
    const primaryHeaders = {
      accept: "application/json",
      "anthropic-version": "2023-06-01",
      ...(probe.key ? { "x-api-key": probe.key } : {}),
    };
    const bearerHeaders = {
      accept: "application/json",
      "anthropic-version": "2023-06-01",
      ...(probe.key ? { authorization: `Bearer ${probe.key}` } : {}),
    };
    const urls = [];
    if (/\/v1$/i.test(rawBase)) {
      urls.push(`${rawBase}/models`);
    } else if (/\/anthropic$/i.test(rawBase)) {
      urls.push(`${rawBase}/v1/models`);
      urls.push(`${rawBase.replace(/\/anthropic$/i, "")}/models`);
      urls.push(`${rawBase}/models`);
    } else {
      urls.push(`${rawBase}/v1/models`);
      urls.push(`${rawBase}/models`);
    }
    for (const url of urls) {
      candidates.push({ url, headers: primaryHeaders });
      if (probe.baseURL && probe.key) {
        candidates.push({ url, headers: bearerHeaders });
      }
    }
  } else {
    const rawBase = (probe.baseURL || "https://api.openai.com/v1").replace(/\/+$/, "");
    const headers = {
      accept: "application/json",
      ...(probe.key ? { authorization: `Bearer ${probe.key}` } : {}),
    };
    if (/\/v\d+$/i.test(rawBase)) {
      candidates.push({ url: `${rawBase}/models`, headers });
    } else {
      candidates.push({ url: `${rawBase}/models`, headers });
      candidates.push({ url: `${rawBase}/v1/models`, headers });
    }
  }

  let lastError = "无法连接到模型列表接口";
  for (const candidate of candidates) {
    try {
      const res = await fetch(candidate.url, {
        method: "GET",
        headers: candidate.headers,
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        lastError = await readHttpErrorMessage(res);
        continue;
      }
      const json = await res.json().catch(() => null);
      if (!json) {
        lastError = "模型列表接口返回了非 JSON 内容";
        continue;
      }
      const models = normalizeModelListPayload(json, probe.protocol);
      return {
        providerId: probe.providerId,
        protocol: probe.protocol,
        models,
        endpoint: candidate.url.split("?")[0],
        latencyMs: Math.round(performance.now() - started),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastError = /abort|timeout/i.test(msg)
        ? "获取模型列表超时（15 秒），请检查网络或 Base URL"
        : msg;
    }
  }

  throw new Error(lastError);
}

export async function probeModelAvailability(probe, model) {
  if (probe.requiresKey && !probe.key) {
    return {
      reachable: false,
      providerId: probe.providerId,
      model,
      protocol: probe.protocol,
      latencyMs: 0,
      replyPreview: null,
      error: "未配置该供应商的 API 密钥，请先填写密钥",
    };
  }
  const started = performance.now();
  try {
    if (probe.protocol === "gemini") {
      const rawBase = (
        probe.baseURL ||
        process.env.COMPETE_GEMINI_BASE_URL ||
        "https://generativelanguage.googleapis.com"
      ).replace(/\/+$/, "");
      const prefix = /\/v1(?:beta)?$/i.test(rawBase) ? rawBase : `${rawBase}/v1beta`;
      const url = `${prefix}/models/${encodeURIComponent(model)}:generateContent`;
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          ...(probe.key ? { "x-goog-api-key": probe.key } : {}),
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: "Reply with OK." }] }],
          generationConfig: { maxOutputTokens: 16 },
        }),
        signal: AbortSignal.timeout(25_000),
      });
      const latencyMs = Math.round(performance.now() - started);
      if (!res.ok) {
        return {
          reachable: false,
          providerId: probe.providerId,
          model,
          protocol: probe.protocol,
          latencyMs,
          replyPreview: null,
          error: await readHttpErrorMessage(res),
        };
      }
      const json = await res.json().catch(() => null);
      const parts = json?.candidates?.[0]?.content?.parts || [];
      const text = parts
        .filter((p) => !p?.thought && typeof p?.text === "string")
        .map((p) => p.text)
        .join("")
        .trim();
      const hasMedia = parts.some((p) => p?.inlineData);
      return {
        reachable: true,
        providerId: probe.providerId,
        model,
        protocol: probe.protocol,
        latencyMs,
        replyPreview: (text || (hasMedia ? "已返回图像内容" : "连接正常")).slice(0, 80),
        error: null,
      };
    }

    if (probe.protocol === "anthropic") {
      const rawBase = (probe.baseURL || "https://api.anthropic.com").replace(/\/+$/, "");
      const url = /\/v1$/i.test(rawBase) ? `${rawBase}/messages` : `${rawBase}/v1/messages`;
      let isDeepSeek = false;
      try {
        isDeepSeek = /(^|\.)deepseek\.com$/i.test(new URL(url).hostname);
      } catch {
        /* 非法 URL 将在 fetch 阶段报错 */
      }
      const bodyStr = JSON.stringify({
        model,
        max_tokens: 16,
        ...(isDeepSeek ? { thinking: { type: "disabled" } } : {}),
        messages: [{ role: "user", content: "Reply with OK." }],
      });
      const sendReq = (useBearer) =>
        fetch(url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json",
            "anthropic-version": "2023-06-01",
            ...(probe.key
              ? useBearer
                ? { authorization: `Bearer ${probe.key}` }
                : { "x-api-key": probe.key }
              : {}),
          },
          body: bodyStr,
          signal: AbortSignal.timeout(25_000),
        });

      let res = await sendReq(false);
      if (res.status === 401 && probe.baseURL && probe.key) {
        await res.text().catch(() => "");
        res = await sendReq(true);
      }
      const latencyMs = Math.round(performance.now() - started);
      if (!res.ok) {
        return {
          reachable: false,
          providerId: probe.providerId,
          model,
          protocol: probe.protocol,
          latencyMs,
          replyPreview: null,
          error: await readHttpErrorMessage(res),
        };
      }
      const json = await res.json().catch(() => null);
      const text = (Array.isArray(json?.content) ? json.content : [])
        .filter((x) => x?.type === "text" && typeof x?.text === "string")
        .map((x) => x.text)
        .join(" ")
        .trim();
      return {
        reachable: true,
        providerId: probe.providerId,
        model,
        protocol: probe.protocol,
        latencyMs,
        replyPreview: (text || "连接正常").slice(0, 80),
        error: null,
      };
    }

    const rawBase = (probe.baseURL || "https://api.openai.com/v1").replace(/\/+$/, "");
    const url = `${rawBase}/chat/completions`;
    const sendOpenAI = (useCompletionTokens) =>
      fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          ...(probe.key ? { authorization: `Bearer ${probe.key}` } : {}),
        },
        body: JSON.stringify({
          model,
          stream: false,
          ...(useCompletionTokens
            ? { max_completion_tokens: 32 }
            : { max_tokens: 16 }),
          messages: [{ role: "user", content: "Reply with OK." }],
        }),
        signal: AbortSignal.timeout(25_000),
      });

    let res = await sendOpenAI(false);
    if (res.status === 400) {
      const errMsg = await readHttpErrorMessage(res);
      if (/max_completion_tokens/i.test(errMsg)) {
        res = await sendOpenAI(true);
      } else {
        return {
          reachable: false,
          providerId: probe.providerId,
          model,
          protocol: probe.protocol,
          latencyMs: Math.round(performance.now() - started),
          replyPreview: null,
          error: errMsg,
        };
      }
    }
    const latencyMs = Math.round(performance.now() - started);
    if (!res.ok) {
      return {
        reachable: false,
        providerId: probe.providerId,
        model,
        protocol: probe.protocol,
        latencyMs,
        replyPreview: null,
        error: await readHttpErrorMessage(res),
      };
    }
    const json = await res.json().catch(() => null);
    const msg = json?.choices?.[0]?.message;
    const text = String(msg?.content || msg?.reasoning_content || "").trim();
    return {
      reachable: true,
      providerId: probe.providerId,
      model,
      protocol: probe.protocol,
      latencyMs,
      replyPreview: (text || "连接正常").slice(0, 80),
      error: null,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - started);
    const raw = err instanceof Error ? err.message : String(err);
    return {
      reachable: false,
      providerId: probe.providerId,
      model,
      protocol: probe.protocol,
      latencyMs,
      replyPreview: null,
      error: /abort|timeout/i.test(raw)
        ? "模型请求超时（25 秒），请检查接口连通性或模型名"
        : raw,
    };
  }
}

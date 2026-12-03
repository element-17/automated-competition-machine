/**
 * 多协议模型调用适配器（Gemini / Anthropic / OpenAI 兼容文本、看图与生图）。
 */
import { GoogleGenAI } from "@google/genai";
import Anthropic from "@anthropic-ai/sdk";
import type { ResolvedAgent } from "../../agents/models.js";
import { providerUsage } from "../model-metrics.js";
import {
  EmptyModelResponseError,
  IncompleteModelResponseError,
  checkAnthropicCompletion,
  checkGeminiCompletion,
  checkOpenAICompletion,
  requireBody,
  requireCompletedBody,
  sniff,
  type AttemptUsage,
} from "./errors.js";

export async function parseOpenAIResponseText(
  res: Response,
  metrics: AttemptUsage,
): Promise<string> {
  if (!res.ok) {
    const json = (await res.json().catch(() => null)) as any;
    throw Error(`HTTP ${res.status} ${json?.error?.message || ""}`.trim());
  }
  if (!/text\/event-stream/i.test(res.headers.get("content-type") || "")) {
    let json: any;
    try {
      json = await res.json();
    } catch {
      throw new IncompleteModelResponseError("invalid_response");
    }
    metrics.usage = providerUsage("openai", json?.usage);
    if (json?.error) throw new IncompleteModelResponseError("invalid_response");
    const choice = json?.choices?.[0];
    checkOpenAICompletion(choice?.finish_reason, choice?.message?.refusal);
    const content = choice?.message?.content;
    return requireCompletedBody(
      typeof content === "string" ? content : "",
      typeof choice?.finish_reason === "string" &&
        choice.finish_reason.toLowerCase() === "stop",
    );
  }
  if (!res.body) throw new EmptyModelResponseError();
  let text = "",
    buffer = "",
    eventType = "";
  let dataLines: string[] = [];
  let stopped = false,
    done = false;
  const decoder = new TextDecoder();
  const event = () => {
    const data = dataLines.join("\n").trim(),
      type = eventType;
    dataLines = [];
    eventType = "";
    if (type === "error")
      throw new IncompleteModelResponseError("invalid_response");
    if (!data) return;
    if (done) throw new IncompleteModelResponseError("invalid_response");
    if (data === "[DONE]") {
      done = true;
      return;
    }
    let chunk: any;
    try {
      chunk = JSON.parse(data);
    } catch {
      throw new IncompleteModelResponseError("invalid_response");
    }
    const usage = providerUsage("openai", chunk?.usage);
    if (usage) metrics.usage = { ...metrics.usage, ...usage };
    if (chunk?.error) throw new IncompleteModelResponseError("invalid_response");
    const choice = chunk?.choices?.[0];
    const fr = choice?.finish_reason;
    if (fr !== "")
      checkOpenAICompletion(
        fr,
        choice?.delta?.refusal ?? choice?.message?.refusal,
      );
    // reasoning/thinking 不作为正文；不能以已收到前缀代替完整终止信息。
    const delta = choice?.delta?.content ?? choice?.message?.content;
    if (typeof delta === "string" && delta) {
      if (stopped) throw new IncompleteModelResponseError("invalid_response");
      text += delta;
    }
    if (typeof fr === "string" && fr.toLowerCase() === "stop") stopped = true;
  };
  const line = (raw: string) => {
    const value = raw.replace(/\r$/, "");
    if (!value) {
      event();
      return;
    }
    if (value.startsWith("data:"))
      dataLines.push(value.slice(5).replace(/^ /, ""));
    else if (value.startsWith("event:")) eventType = value.slice(6).trim();
  };
  try {
    for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(part, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const l of lines) line(l);
    }
    line(buffer + decoder.decode());
    event();
  } catch (error) {
    if (error instanceof IncompleteModelResponseError) throw error;
    throw new IncompleteModelResponseError("stream_interrupted");
  }
  // 保留完全空/只含思考响应的原有重试分类；显式错误已在上面优先拒绝。
  requireBody(text);
  if (!stopped || !done)
    throw new IncompleteModelResponseError("stream_interrupted");
  return text;
}

export async function completeOnce(
  a: ResolvedAgent,
  key: string,
  maxOutput: number,
  system: string,
  prompt: string,
  timeoutMs: number,
  metrics: AttemptUsage,
): Promise<string> {
  const signal = AbortSignal.timeout(timeoutMs),
    p = a.provider;
  if (p.protocol === "gemini") {
    const baseUrl = p.baseURL || process.env.COMPETE_GEMINI_BASE_URL;
    const response = await new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        ...(baseUrl ? { baseUrl } : {}),
        retryOptions: { attempts: 1 },
      },
    }).models.generateContent({
      model: a.model,
      contents: prompt,
      config: {
        systemInstruction: system,
        abortSignal: signal,
        maxOutputTokens: maxOutput,
      },
    });
    metrics.usage = providerUsage(p.protocol, response.usageMetadata);
    checkGeminiCompletion(response);
    return requireCompletedBody(
      response.candidates?.[0]?.content?.parts
        ?.filter((part) => !part.thought && typeof part.text === "string")
        .map((part) => part.text)
        .join("") || "",
      response.candidates?.[0]?.finishReason === "STOP",
    );
  }
  if (p.protocol === "anthropic") {
    const deepseek = /(^|\.)deepseek\.com$/.test(
      p.baseURL ? new URL(p.baseURL).hostname : "",
    );
    const client = new Anthropic({
      apiKey: key,
      maxRetries: 0,
      ...(p.baseURL ? { baseURL: p.baseURL } : {}),
    });
    const body = {
      model: a.model,
      max_tokens: maxOutput,
      system,
      ...(deepseek ? { thinking: { type: "disabled" as const } } : {}),
      messages: [{ role: "user" as const, content: prompt }],
    };
    // SDK 只在未显式给出 timeout 时以“可能超过 10 分钟”拒绝 max_tokens>8192 的非流式请求；
    // 本次请求的时限已由 signal（requestTimeoutSeconds）约束，这里显式传入同一时限，长文写作拿到完整额度。
    const response = await client.messages.create(
      { ...body, max_tokens: Math.min(maxOutput, 64_000) },
      { signal, timeout: timeoutMs },
    );
    metrics.usage = providerUsage(p.protocol, response?.usage);
    checkAnthropicCompletion(response);
    return requireCompletedBody(
      (response?.content || [])
        .filter((x) => x.type === "text")
        .map((x) => x.text)
        .join("\n"),
      response.stop_reason === "end_turn",
    );
  }
  // 流式请求：长文生成时中转站（Cloudflare 等）在约 100 秒无数据后会返回 524；服务端不支持流式而直接返回 JSON 时照常解析。
  // 524 也常表示“上游等待首个字节超时”，此时非流式反而更稳，因此 524 后降级重试一次。
  const base = (p.baseURL || "https://api.openai.com/v1").replace(/\/$/, "");
  const request = (stream: boolean) =>
    fetch(`${base}/chat/completions`, {
      method: "POST",
      signal,
      headers: {
        "content-type": "application/json",
        accept: stream
          ? "text/event-stream, application/json"
          : "application/json",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: a.model,
        stream,
        max_tokens: maxOutput,
        messages: [
          { role: "system", content: system },
          { role: "user", content: prompt },
        ],
      }),
    });
  const res = await request(true);
  if (res.status !== 524) return parseOpenAIResponseText(res, metrics);
  // 先读完错误体释放连接，再用非流式重试；非流式不受中转站“无数据 100 秒”限制。
  await res.text().catch(() => "");
  return parseOpenAIResponseText(await request(false), metrics);
}

export async function inspectImageOnce(
  a: ResolvedAgent,
  key: string,
  maxOutput: number,
  system: string,
  prompt: string,
  image: { data: Buffer; mime: string },
  timeoutMs: number,
  metrics: AttemptUsage,
): Promise<string> {
  const b64 = image.data.toString("base64");
  const signal = AbortSignal.timeout(timeoutMs),
    p = a.provider;
  if (p.protocol === "anthropic") {
    const deepseek = /(^|\.)deepseek\.com$/.test(
      p.baseURL ? new URL(p.baseURL).hostname : "",
    );
    const r = await new Anthropic({
      apiKey: key,
      maxRetries: 0,
      ...(p.baseURL ? { baseURL: p.baseURL } : {}),
    }).messages.create(
      {
        model: a.model,
        max_tokens: Math.min(maxOutput, 8192),
        system,
        ...(deepseek ? { thinking: { type: "disabled" as const } } : {}),
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64",
                  media_type: image.mime as "image/png",
                  data: b64,
                },
              },
              { type: "text", text: prompt },
            ],
          },
        ],
      },
      { signal },
    );
    metrics.usage = providerUsage(p.protocol, r?.usage);
    checkAnthropicCompletion(r);
    return requireCompletedBody(
      (r?.content || [])
        .filter((x) => x.type === "text")
        .map((x) => x.text)
        .join("\n"),
      r.stop_reason === "end_turn",
    );
  }
  if (p.protocol === "gemini") {
    const baseUrl = p.baseURL || process.env.COMPETE_GEMINI_BASE_URL;
    const r = await new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        ...(baseUrl ? { baseUrl } : {}),
        retryOptions: { attempts: 1 },
      },
    }).models.generateContent({
      model: a.model,
      contents: [
        {
          role: "user",
          parts: [
            { inlineData: { mimeType: image.mime, data: b64 } },
            { text: prompt },
          ],
        },
      ],
      config: {
        systemInstruction: system,
        abortSignal: signal,
        maxOutputTokens: maxOutput,
      },
    });
    metrics.usage = providerUsage(p.protocol, r.usageMetadata);
    checkGeminiCompletion(r);
    return requireCompletedBody(
      r.candidates?.[0]?.content?.parts
        ?.filter((part) => !part.thought && typeof part.text === "string")
        .map((part) => part.text)
        .join("") || "",
      r.candidates?.[0]?.finishReason === "STOP",
    );
  }
  const base = (p.baseURL || "https://api.openai.com/v1").replace(/\/$/, "");
  // 推理类视觉模型在非流式看图时容易因思考阶段无首字节而在中转站超时；与 textOnce 一致默认流式，524 时降级非流式一次。
  const request = (stream: boolean) =>
    fetch(`${base}/chat/completions`, {
      method: "POST",
      signal,
      headers: {
        "content-type": "application/json",
        accept: stream
          ? "text/event-stream, application/json"
          : "application/json",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: a.model,
        stream,
        max_tokens: maxOutput,
        messages: [
          { role: "system", content: system },
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              {
                type: "image_url",
                image_url: { url: `data:${image.mime};base64,${b64}` },
              },
            ],
          },
        ],
      }),
    });
  const res = await request(true);
  if (res.status !== 524) return parseOpenAIResponseText(res, metrics);
  await res.text().catch(() => "");
  return parseOpenAIResponseText(await request(false), metrics);
}

export async function geminiImage(
  a: ResolvedAgent,
  key: string,
  prompt: string,
  signal: AbortSignal,
  metrics: AttemptUsage,
) {
  const baseUrl = a.provider.baseURL || process.env.COMPETE_GEMINI_BASE_URL;
  const response = await new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      ...(baseUrl ? { baseUrl } : {}),
      retryOptions: { attempts: 1 },
    },
  }).models.generateContent({
    model: a.model,
    contents: prompt,
    config: { responseModalities: ["TEXT", "IMAGE"], abortSignal: signal },
  });
  metrics.usage = providerUsage(a.provider.protocol, response.usageMetadata);
  const part = response.candidates
    ?.flatMap((c) => c.content?.parts || [])
    .find(
      (p) =>
        p.inlineData?.data &&
        /^image\/(png|jpeg|webp)$/.test(p.inlineData.mimeType || ""),
    );
  if (!part?.inlineData?.data) throw Error("图片模型未返回图片");
  return {
    data: Buffer.from(part.inlineData.data, "base64"),
    mime: part.inlineData.mimeType!,
  };
}

/** OpenAI 兼容的 images/generations（gpt-image 等）；返回 b64_json 或图片 URL。 */
export async function openaiImage(
  a: ResolvedAgent,
  key: string,
  prompt: string,
  signal: AbortSignal,
  metrics: AttemptUsage,
  orientation?: "landscape" | "portrait" | "square",
) {
  const base = (a.provider.baseURL || "https://api.openai.com/v1").replace(
    /\/$/,
    "",
  );
  const size =
    orientation === "portrait"
      ? "1024x1536"
      : orientation === "square"
        ? "1024x1024"
        : "1536x1024";
  const res = await fetch(`${base}/images/generations`, {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({ model: a.model, prompt, size, n: 1 }),
  });
  const json = (await res.json().catch(() => null)) as any;
  if (!res.ok)
    throw Error(`HTTP ${res.status} ${json?.error?.message || ""}`.trim());
  metrics.usage = providerUsage(a.provider.protocol, json?.usage);
  const item = json?.data?.[0];
  if (item?.b64_json) {
    const data = Buffer.from(item.b64_json, "base64");
    return { data, mime: sniff(data) };
  }
  if (typeof item?.url === "string") {
    const img = await fetch(item.url, { signal });
    if (!img.ok) throw Error(`下载图片失败 (${img.status})`);
    const data = Buffer.from(await img.arrayBuffer());
    return { data, mime: sniff(data) };
  }
  throw Error("图片模型未返回图片");
}

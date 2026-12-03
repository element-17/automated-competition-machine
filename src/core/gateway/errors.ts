/**
 * 网关错误分类、完成度校验、重试退避策略与共享进度类型。
 */
import type { GenerateContentResponse } from "@google/genai";
import type Anthropic from "@anthropic-ai/sdk";
import type { AgentName } from "../../agents/prompts.js";
import type { ModelUsage } from "../model-metrics.js";

export const agentNames: Record<AgentName, string> = {
  writer: "写作",
  reviewer: "评审",
  planner: "调度规划",
  screener: "搜索结果评估",
  research: "研究",
  coder: "编码",
  layout: "排版",
  image: "图片",
};

export type GatewayProgress = {
  agent: AgentName;
  model: string;
  provider: string;
  action: string;
  raw?: string;
  stage?: string;
  taskId?: string;
  round?: number;
  maxRounds?: number;
  elapsedSeconds?: number;
  budget?: { used: number; limit: number };
};

/** 空正文属于单次上游请求失败，包括只返回 reasoning/thinking 的响应。 */
export class EmptyModelResponseError extends Error {
  readonly code = "EMPTY_MODEL_RESPONSE";
  readonly retryable = true;
  constructor(
    message = "模型返回空正文（empty response；思考过程不作为正文）",
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "EmptyModelResponseError";
  }
}

export type IncompleteResponseReason =
  | "truncated"
  | "refused"
  | "unfinished"
  | "stream_interrupted"
  | "invalid_response";

/** 不保留响应正文或供应商错误原文；仅连接不完整允许在既有预算内重试。 */
export class IncompleteModelResponseError extends Error {
  readonly code = "INCOMPLETE_MODEL_RESPONSE";
  readonly retryable: boolean;
  constructor(
    readonly reason: IncompleteResponseReason,
    message = `模型响应未完整完成（${reason}）；不接受部分正文`,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "IncompleteModelResponseError";
    // 中转站常在流中途插入 error 事件或返回残缺 JSON（invalid_response），换一次请求通常就好；
    // 截断、拒答、未完成属于确定性结果，重试不会改变。
    this.retryable =
      reason === "stream_interrupted" || reason === "invalid_response";
  }
}

export const requireBody = (text: string) => {
  if (!text.trim()) throw new EmptyModelResponseError();
  return text;
};

export const requireCompletedBody = (text: string, completed: boolean) => {
  // 空正文仍由 requestText 在同一请求边界内分类及重试。
  if (text.trim() && !completed)
    throw new IncompleteModelResponseError("unfinished");
  return text;
};

export type AttemptUsage = { usage: ModelUsage | null };

/**
 * 中转站抖动类错误：连接被对端中断、超时、429/5xx、账号池暂时耗尽，
 * 以及部分中转站限流时返回的泛化 404 "Resource not found"。
 * 模型不存在（model_not_found / is not supported）、鉴权失败等确定性错误不在此列。
 */
export function transientError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  if (
    /model_not_found|is not supported|invalid_api_key|unauthorized|HTTP 40[13]\b/i.test(
      message,
    )
  )
    return false;
  return /timeout|timed out|aborted|abort|terminated|other side closed|premature close|fetch failed|network|socket|ECONN|EPIPE|ETIMEDOUT|EAI_AGAIN|429|500|502|503|504|52[0-9]|overloaded|temporar|rate.?limit|exhausted|RESOURCE_EXHAUSTED|try again|retry later|Resource not found|without output text|reasoning without|empty (?:response|content)/i.test(
    message,
  );
}

/** 退避：2s、6s、18s、54s，之后每次 60s，叠加最多 20% 抖动，避免多个请求同时撞上恢复中的中转站。 */
export const retryPause = (attempt: number) => {
  const base = Math.min(2000 * 3 ** attempt, 60_000);
  return Math.round(base * (1 + Math.random() * 0.2));
};

// 显式失败优先于空正文分类；非空 HTTP JSON 还必须提供明确正常终止状态。
export function checkOpenAICompletion(reason: unknown, refusal: unknown) {
  if (typeof refusal === "string" && refusal.length > 0)
    throw new IncompleteModelResponseError("refused");
  const normalized = typeof reason === "string" ? reason.toLowerCase() : reason;
  if (normalized === "length" || normalized === "max_tokens")
    throw new IncompleteModelResponseError("truncated");
  if (normalized === "content_filter" || normalized === "refusal")
    throw new IncompleteModelResponseError("refused");
  if (normalized != null && normalized !== "stop")
    throw new IncompleteModelResponseError("unfinished");
}

export function checkGeminiCompletion(response: GenerateContentResponse) {
  const blocked = response.promptFeedback?.blockReason;
  if (blocked && blocked !== "BLOCKED_REASON_UNSPECIFIED")
    throw new IncompleteModelResponseError("refused");
  const reason = response.candidates?.[0]?.finishReason;
  if (reason === "MAX_TOKENS" || reason === "CONTINUATION")
    throw new IncompleteModelResponseError("truncated");
  if (
    reason &&
    [
      "SAFETY",
      "RECITATION",
      "LANGUAGE",
      "BLOCKLIST",
      "PROHIBITED_CONTENT",
      "SPII",
      "IMAGE_SAFETY",
      "IMAGE_PROHIBITED_CONTENT",
      "IMAGE_RECITATION",
    ].includes(reason)
  )
    throw new IncompleteModelResponseError("refused");
  if (reason != null && reason !== "STOP")
    throw new IncompleteModelResponseError("unfinished");
}

export function checkAnthropicCompletion(response: Anthropic.Message) {
  const reason = response.stop_reason;
  if (reason === "max_tokens" || reason === "model_context_window_exceeded")
    throw new IncompleteModelResponseError("truncated");
  if (reason === "refusal") throw new IncompleteModelResponseError("refused");
  if (reason != null && reason !== "end_turn")
    throw new IncompleteModelResponseError("unfinished");
}

/** 按文件头判断图片类型。 */
export const sniff = (b: Buffer) =>
  b[0] === 0x89 && b[1] === 0x50
    ? "image/png"
    : b[0] === 0xff && b[1] === 0xd8
      ? "image/jpeg"
      : b.subarray(8, 12).toString() === "WEBP"
        ? "image/webp"
        : "image/png";

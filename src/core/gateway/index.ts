/**
 * 模型与搜索统一网关：预算记账、重试退避、进度上报、指标落盘与外部运行时调度。
 */
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  executionSettings,
  searchSettings,
  type AppConfig,
} from "../config.js";
import { assertJobCanRun } from "../job-control.js";
import { saveJobProgress, type JobProgress } from "../job-progress.js";
import {
  appendModelCall,
  type ModelCallContext,
  type ModelCallEvent,
} from "../model-metrics.js";
import type { Store } from "../store.js";
import { traceLLM } from "../tracing.js";
import type { ModelGateway, ModelRole, SearchOptions } from "../types.js";
import { runAgentTask, type Drivers } from "../../agents/agents.js";
import {
  apiKey,
  protocolLabels,
  resolveAgent,
  runtimeProtocols,
  type ResolvedAgent,
} from "../../agents/models.js";
import { promptOf, type AgentName } from "../../agents/prompts.js";
import { runtimeReady } from "../../agents/runtimes.js";
import {
  EmptyModelResponseError,
  IncompleteModelResponseError,
  agentNames,
  requireBody,
  retryPause,
  transientError,
  type AttemptUsage,
  type GatewayProgress,
} from "./errors.js";
import {
  completeOnce as providerCompleteOnce,
  geminiImage,
  inspectImageOnce as providerInspectImageOnce,
  openaiImage,
} from "./providers.js";
import { searchWeb } from "./search.js";

export { parseJSON, normalizeQuery } from "./json.js";
export {
  EmptyModelResponseError,
  IncompleteModelResponseError,
  transientError,
  retryPause,
  type GatewayProgress,
  type IncompleteResponseReason,
} from "./errors.js";

export class OfficialGateway implements ModelGateway {
  private phase: JobProgress | undefined;
  constructor(
    private cfg: AppConfig,
    private store?: Store,
    private jobId?: string,
    private drivers: Drivers = {},
    private onProgress?: (event: GatewayProgress) => void,
  ) {}

  get canSearch() {
    return this.cfg.search?.provider !== "sources";
  }

  private charge(count = 1) {
    if (this.jobId && this.store) {
      assertJobCanRun(this.store, this.jobId);
      this.store.reserveCalls(this.jobId, count);
    }
  }

  private agent(name: AgentName) {
    return resolveAgent(this.cfg, name);
  }

  private key(a: ResolvedAgent) {
    const key = apiKey(a.provider);
    if (a.provider.apiKeyEnv && !key)
      throw Error(`缺少 ${a.provider.apiKeyEnv}`);
    return key || "none";
  }

  async reportProgress(event: JobProgress) {
    this.phase = event;
    const agent: AgentName =
      event.stage === "planning"
        ? "planner"
        : event.stage === "review"
          ? "reviewer"
          : event.stage === "research"
            ? "research"
            : "writer";
    const a = this.agent(agent),
      job = this.jobId && this.store ? this.store.job(this.jobId) : null;
    const enriched = {
      ...event,
      ...(job ? { budget: { used: job.calls, limit: job.maxCalls } } : {}),
    };
    this.onProgress?.({
      agent,
      model: a.model,
      provider: a.provider.label,
      ...enriched,
    });
    if (this.jobId)
      await saveJobProgress(this.cfg.dataDir, this.jobId, enriched);
  }

  private async tracked<T>(
    a: ResolvedAgent,
    action: string,
    run: () => Promise<T>,
    limitMs?: number,
  ): Promise<T> {
    const started = Date.now();
    let writes = Promise.resolve();
    const emit = (message: string) => {
      const job = this.jobId && this.store ? this.store.job(this.jobId) : null;
      const progress = {
        ...this.phase,
        stage: a.name,
        action: message,
        elapsedSeconds: Math.floor((Date.now() - started) / 1000),
        ...(job ? { budget: { used: job.calls, limit: job.maxCalls } } : {}),
      };
      this.onProgress?.({
        agent: a.name,
        model: a.model,
        provider: a.provider.label,
        ...progress,
      });
      if (this.jobId)
        writes = writes
          .then(() => saveJobProgress(this.cfg.dataDir, this.jobId!, progress))
          .catch(() => {});
    };
    // 明确写出本次调用最多会持续多久：只显示“仍在执行”无法区分慢请求和卡死。
    const bound = limitMs
      ? `；本次调用最多 ${Math.round(limitMs / 1000)} 秒（含重试）`
      : "";
    emit(action);
    const timer = setInterval(
      () => emit(`${action}；仍在执行${bound}`),
      15_000,
    );
    timer.unref();
    try {
      const result = await run();
      emit(`${action}完成`);
      return result;
    } catch (e) {
      emit(`${action}未完成，保留已有进度`);
      throw e;
    } finally {
      clearInterval(timer);
      await writes;
    }
  }

  private callContext(
    a: ResolvedAgent,
    operation: ModelCallContext["operation"],
    role: string,
    scope: ModelCallContext["scope"] = "model",
  ): ModelCallContext {
    return {
      callId: randomUUID(),
      scope,
      operation,
      role,
      agent: a.name,
      providerId: a.provider.id,
      protocol: a.provider.protocol,
      model: a.model,
      stage: this.phase?.stage,
      taskId: this.phase?.taskId,
      round: this.phase?.round,
      ...(scope === "runtime" ? { runtime: a.runtime } : {}),
    };
  }

  private async measured<T>(
    context: ModelCallContext,
    attempt: number,
    run: (metrics: AttemptUsage) => Promise<T>,
  ): Promise<T> {
    const record = (event: ModelCallEvent) =>
      this.jobId
        ? appendModelCall(this.cfg.dataDir, this.jobId, event)
        : Promise.resolve(false);
    const started = performance.now();
    const startWrite = record({
      ...context,
      version: 1,
      attempt,
      at: new Date().toISOString(),
      event: "start",
    });
    const metrics: AttemptUsage = { usage: null };
    let result: ModelCallEvent;
    try {
      const value = await run(metrics);
      result = {
        ...context,
        version: 1,
        attempt,
        at: new Date().toISOString(),
        event: "result",
        status: "success",
        durationMs: performance.now() - started,
        usage: metrics.usage,
      };
      return value;
    } catch (error) {
      result = {
        ...context,
        version: 1,
        attempt,
        at: new Date().toISOString(),
        event: "result",
        status: "failure",
        durationMs: performance.now() - started,
        usage: metrics.usage,
        errorKind:
          error instanceof EmptyModelResponseError
            ? "empty_response"
            : error instanceof Error && /timeout|abort/i.test(error.name)
              ? "timeout"
              : "upstream",
      };
      throw error;
    } finally {
      // IO 从不影响成功/失败判定；等待刷盘便于调用方随后读取完整记录。
      await Promise.all([startWrite, record(result!)]);
    }
  }

  private retryable(error: unknown) {
    if (
      error instanceof EmptyModelResponseError ||
      error instanceof IncompleteModelResponseError
    )
      return error.retryable;
    return transientError(error);
  }

  private async requestText(
    context: ModelCallContext,
    run: (timeoutMs: number, metrics: AttemptUsage) => Promise<string>,
  ): Promise<string> {
    // 文本和看图共用截止时间，退避与所有尝试都计入同一个总时限。
    const settings = executionSettings(this.cfg),
      deadline =
        Date.now() +
        settings.requestTimeoutSeconds * settings.requestAttempts * 1000;
    let last: unknown;
    for (let attempt = 0; attempt < settings.requestAttempts; attempt++) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      try {
        return await this.measured(context, attempt + 1, async (metrics) =>
          requireBody(
            await run(
              Math.min(settings.requestTimeoutSeconds * 1000, remaining),
              metrics,
            ),
          ),
        );
      } catch (e) {
        last = e;
        if (!this.retryable(e)) throw e;
        if (attempt === settings.requestAttempts - 1) break;
        const pause = Math.min(retryPause(attempt), deadline - Date.now());
        if (pause <= 0) break;
        await new Promise((r) => setTimeout(r, pause));
      }
    }
    throw (
      last ||
      Error(
        `模型调用超过 ${settings.requestTimeoutSeconds * settings.requestAttempts} 秒总时限`,
      )
    );
  }

  private completeOnce(
    a: ResolvedAgent,
    key: string,
    maxTokens: number,
    system: string,
    prompt: string,
    timeout: number,
    metrics: AttemptUsage,
  ) {
    return providerCompleteOnce(a, key, maxTokens, system, prompt, timeout, metrics);
  }

  private inspectImageOnce(
    a: ResolvedAgent,
    key: string,
    maxTokens: number,
    system: string,
    prompt: string,
    image: { data: Buffer; mime: string },
    timeout: number,
    metrics: AttemptUsage,
  ) {
    return providerInspectImageOnce(
      a,
      key,
      maxTokens,
      system,
      prompt,
      image,
      timeout,
      metrics,
    );
  }

  /** role 只决定任务类型；模型、供应商和系统提示词都按 agent 读取，未指定时与 role 相同。 */
  async generate(role: ModelRole, prompt: string, agent: AgentName = role) {
    this.charge();
    const a = this.agent(agent);
    const context = this.callContext(a, "generate", role);
    try {
      const system = promptOf(this.cfg, agent);
      const settings = executionSettings(this.cfg);
      const budgetMs =
        settings.requestTimeoutSeconds * settings.requestAttempts * 1000;
      const key = this.key(a);
      const text = await this.tracked(
        a,
        "调用模型",
        () =>
          traceLLM(
            `${agentNames[agent]}调用`,
            {
              agent,
              providerId: a.provider.id,
              providerLabel: a.provider.label,
              model: a.model,
              protocol: a.provider.protocol,
              ls_provider: a.provider.id,
              ls_model_name: a.model,
              ...(this.jobId ? { jobId: this.jobId } : {}),
            },
            system,
            prompt,
            () =>
              this.requestText(context, (timeout, metrics) =>
                this.completeOnce(
                  a,
                  key,
                  settings.maxOutputTokens,
                  system,
                  prompt,
                  timeout,
                  metrics,
                ),
              ),
            (value) => value,
          ),
        budgetMs,
      );
      this.onProgress?.({
        agent,
        model: a.model,
        provider: a.provider.label,
        action: "模型返回",
        raw: text,
      });
      return text;
    } catch (e) {
      const message = `${agentNames[agent]}模型（${a.provider.label}）调用失败：${e instanceof Error ? e.message : String(e)}；不会切换其他模型`;
      throw e instanceof EmptyModelResponseError
        ? new EmptyModelResponseError(message, { cause: e })
        : e instanceof IncompleteModelResponseError
          ? new IncompleteModelResponseError(e.reason, message, { cause: e })
          : new Error(message, { cause: e });
    }
  }

  async search(rawQuery: string, options: SearchOptions = {}) {
    return searchWeb(searchSettings(this.cfg), rawQuery, options);
  }

  /** 把实际图片交给评审模型看图评审；用于图片作品和 PPT 中图片的视觉验收。 */
  async inspectImage(
    prompt: string,
    image: { data: Buffer; mime: string },
    agent: AgentName = "reviewer",
  ) {
    this.charge();
    const a = this.agent(agent);
    const system = promptOf(this.cfg, agent);
    const settings = executionSettings(this.cfg);
    try {
      const key = this.key(a);
      return await this.tracked(
        a,
        "查看图片并评审",
        () =>
          this.requestText(
            this.callContext(a, "inspectImage", "reviewer"),
            (timeout, metrics) =>
              this.inspectImageOnce(
                a,
                key,
                settings.maxOutputTokens,
                system,
                prompt,
                image,
                timeout,
                metrics,
              ),
          ),
        settings.requestTimeoutSeconds * settings.requestAttempts * 1000,
      );
    } catch (e) {
      const message = `${agentNames[agent]}模型（${a.provider.label}）看图调用失败：${e instanceof Error ? e.message : String(e)}；不会切换其他模型`;
      throw e instanceof EmptyModelResponseError
        ? new EmptyModelResponseError(message, { cause: e })
        : e instanceof IncompleteModelResponseError
          ? new IncompleteModelResponseError(e.reason, message, { cause: e })
          : new Error(message, { cause: e });
    }
  }

  async generateImage(
    prompt: string,
    options?: { orientation?: "landscape" | "portrait" | "square" },
  ) {
    this.charge();
    const a = this.agent("image");
    this.onProgress?.({
      agent: "image",
      model: a.model,
      provider: a.provider.label,
      action: "生成图片",
    });
    try {
      const orientationHint =
        options?.orientation === "portrait"
          ? "\nComposition orientation: vertical portrait framing (height greater than width)."
          : options?.orientation === "square"
            ? "\nComposition orientation: 1:1 square framing."
            : "";
      const full = `${promptOf(this.cfg, "image")}\n\n${prompt}${orientationHint}`;
      const settings = executionSettings(this.cfg);
      const key = this.key(a);
      if (!["openai", "gemini"].includes(a.provider.protocol))
        throw Error(
          "图片生成只支持 Gemini 协议或 OpenAI 兼容的 images/generations 接口",
        );
      const callCtx = this.callContext(a, "generateImage", "image");
      return await this.tracked(
        a,
        "生成图片",
        async () => {
          let last: unknown;
          const attempts = Math.max(1, settings.requestAttempts);
          for (let attempt = 0; attempt < attempts; attempt++) {
            const signal = AbortSignal.timeout(
              settings.requestTimeoutSeconds * 1000,
            );
            try {
              return await this.measured(
                callCtx,
                attempt + 1,
                async (metrics) => {
                  const image =
                    a.provider.protocol === "openai"
                      ? await openaiImage(
                          a,
                          key,
                          full,
                          signal,
                          metrics,
                          options?.orientation,
                        )
                      : await geminiImage(a, key, full, signal, metrics);
                  if (!image.data.length || image.data.length > 20_000_000)
                    throw Error("图片为空或超过 20 MB");
                  return image;
                },
              );
            } catch (e) {
              last = e;
              if (!this.retryable(e) || attempt === attempts - 1) throw e;
              await new Promise((r) => setTimeout(r, retryPause(attempt)));
            }
          }
          throw last;
        },
        settings.requestTimeoutSeconds * settings.requestAttempts * 1000,
      );
    } catch (e) {
      throw Error(
        `图片模型调用失败：${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  private runnable(name: "research" | "coder") {
    const a = this.agent(name);
    if (a.runtime && !runtimeProtocols[a.runtime].includes(a.provider.protocol))
      throw Error(
        `${agentNames[name]} Agent 的运行时 ${a.runtime} 不支持 ${protocolLabels[a.provider.protocol]}，请在 Agent 设置中调整`,
      );
    this.key(a);
    return a;
  }

  private async runLongTask(
    a: ResolvedAgent,
    task: Parameters<typeof runAgentTask>[1],
  ) {
    const deadline = Date.now() + task.timeoutMs;
    const context = this.callContext(
      a,
      task.kind === "research" ? "investigate" : "buildProject",
      a.name,
      "runtime",
    );
    let last: unknown;
    const attempts = Math.max(3, executionSettings(this.cfg).requestAttempts);
    for (let attempt = 0; attempt < attempts; attempt++) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw Error("Agent 执行超时，进度已保留");
      if (attempt)
        this.charge(
          task.kind === "research" || a.runtime === "claude-code"
            ? a.maxTurns
            : 8,
        );
      try {
        return await this.measured(context, attempt + 1, () =>
          runAgentTask(a, { ...task, timeoutMs: remaining }, this.drivers),
        );
      } catch (e) {
        last = e;
        const message = e instanceof Error ? e.message : String(e);
        if (
          attempt === attempts - 1 ||
          !(
            /暂时|临时|退出码|overloaded_error|api_error/i.test(message) ||
            transientError(e)
          )
        )
          throw e;
        await new Promise((r) =>
          setTimeout(
            r,
            Math.min(retryPause(attempt), Math.max(0, deadline - Date.now())),
          ),
        );
      }
    }
    throw last;
  }

  async investigate(prompt: string) {
    if (!this.jobId) throw Error("研究 Agent 必须绑定任务");
    const a = this.runnable("research");
    this.onProgress?.({
      agent: "research",
      model: a.model,
      provider: a.provider.label,
      action: "运行研究 Agent（检索和核对网页）",
    });
    this.charge(a.maxTurns);
    const folder = join(
      this.cfg.dataDir,
      "jobs",
      this.jobId,
      "claude-research",
    );
    await mkdir(folder, { recursive: true });
    return this.tracked(a, "研究运行时执行", () =>
      this.runLongTask(a, {
        kind: "research",
        cwd: folder,
        prompt,
        system: promptOf(this.cfg, "research"),
        statePath: join(folder, "session.txt"),
        eventsPath: join(folder, "events.jsonl"),
        timeoutMs: a.timeoutSeconds * 1000,
      }),
    );
  }

  async buildProject(workspace: string, prompt: string) {
    const a = this.runnable("coder");
    this.onProgress?.({
      agent: "coder",
      model: a.model,
      provider: a.provider.label,
      action: "运行编码 Agent（生成软件作品）",
    });
    this.charge(a.runtime === "claude-code" ? a.maxTurns : 8);
    const state = {
      codex: ".codex-thread-id",
      "claude-code": ".claude-session-id",
      opencode: ".opencode-session-id",
    }[a.runtime!];
    const base = join(
      this.cfg.dataDir,
      "jobs",
      this.jobId || "unbound",
      "agent-runtime",
    );
    const workspacePath = resolve(workspace);
    const runtimeDir = join(
      base,
      Buffer.from(workspacePath).toString("hex").slice(-48),
    );
    await mkdir(runtimeDir, { recursive: true });
    await this.tracked(a, "编码运行时执行", () =>
      this.runLongTask(a, {
        kind: "code",
        cwd: workspace,
        runtimeHome: join(runtimeDir, "home"),
        prompt,
        system: promptOf(this.cfg, "coder"),
        statePath: join(runtimeDir, state),
        eventsPath: join(runtimeDir, "events.jsonl"),
        timeoutMs: a.timeoutSeconds * 1000,
      }),
    );
  }

  async testAgent(name: AgentName): Promise<{
    agent: AgentName;
    model: string;
    provider: string;
    runtime?: string;
    detail: string;
  }> {
    const a = this.agent(name);
    this.key(a);
    if (a.runtime) {
      if (!runtimeProtocols[a.runtime].includes(a.provider.protocol))
        throw Error(
          `${name} 的运行时 ${a.runtime} 不支持 ${a.provider.protocol} 协议`,
        );
      if (!runtimeReady(a.runtime))
        throw Error(`${name} 的运行时 ${a.runtime} 未下载`);
      return {
        agent: name,
        model: a.model,
        provider: a.provider.label,
        runtime: a.runtime,
        detail: "密钥、协议和运行时均可用（未启动实际任务）",
      };
    }
    if (name === "image") {
      const img = await this.generateImage(
        "Minimalist clean geometric icon on white background, no text.",
      );
      return {
        agent: name,
        model: a.model,
        provider: a.provider.label,
        detail: `图片模型已成功响应（${img.mime}, ${img.data.length} bytes）`,
      };
    }
    await this.generate("reviewer", "只回复 OK。", name);
    return {
      agent: name,
      model: a.model,
      provider: a.provider.label,
      detail: "模型已成功响应",
    };
  }
}

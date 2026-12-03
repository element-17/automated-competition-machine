/**
 * 终端交互界面共享类型、状态文案、校验辅助、按键控制与进度日志。
 */
import * as p from "@clack/prompts";
import pc from "picocolors";
import type { AppConfig } from "../core/config.js";
import type { GatewayProgress } from "../core/gateway.js";
import type { Store } from "../core/store.js";
import { agentReady } from "../agents/models.js";
import { agentLabels } from "../agents/prompts.js";

export type Entry = {
  competitionId: string;
  title: string;
  url: string;
  state: string;
  jobId: string | null;
  error: string | null;
  reviewStatus: string;
  reviewReason: string | null;
  reviewUrl: string | null;
  reviewQuote: string | null;
  reviewDeadline: string | null;
  reviewedBy: string | null;
};

export const stateLabels: Record<string, string> = {
  candidate: "待审核",
  queued: "等待",
  pending: "等待执行",
  running: "正在执行",
  processing: "处理中",
  completed: "流程结束",
  failed: "执行中断",
  paused: "已暂停",
  stopped: "已停止",
};

export const reviewLabels: Record<string, string> = {
  unreviewed: "未审核",
  valid: "通过",
  invalid: "无效",
  needs_review: "待确认",
};

// 新流程只产出 submission；其余是旧任务的历史状态，仅用于显示。
export const deliveryLabels: Record<string, string> = {
  submission: "投稿候选",
  draft: "历史草稿",
  supporting_material: "历史辅助材料",
  blocked: "历史阻塞",
};

export const checkLabels: Record<string, string> = {
  passed: "通过",
  failed: "失败",
  unverified: "未核实",
};

/** 接近 git log 的 pager：按当前终端高度读取一屏，避免固定输出大块内容。 */
export const queuePageSize = () =>
  Math.max(5, Math.min(30, (process.stdout.rows || 24) - 6));

export const menuPageSize = () =>
  Math.max(5, Math.min(10, (process.stdout.rows || 24) - 12));

/** 历史赛事名称可能包含整段公告；菜单和标题只展示安全的单行摘要。 */
export const jobTitle = (title: string) => {
  const chars = Array.from(
    title
      .replace(/[\x00-\x1f\x7f-\x9f]/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );
  return chars.length > 28 ? `${chars.slice(0, 28).join("")}…` : chars.join("");
};

export function queueSummary(items: Entry[]) {
  const counts = { queued: 0, processing: 0, completed: 0, failed: 0 };
  for (const item of items)
    if (item.state in counts) counts[item.state as keyof typeof counts]++;
  return counts;
}

export function credentials(cfg: AppConfig) {
  return {
    writer: agentReady(cfg, "writer"),
    reviewer: agentReady(cfg, "reviewer"),
    search:
      cfg.search.provider === "sources"
        ? cfg.sources.length > 0
        : cfg.search.provider === "brave"
          ? !!process.env.BRAVE_SEARCH_API_KEY
          : !!cfg.search.url,
    coder: agentReady(cfg, "coder"),
  };
}

export const cancelled = (value: unknown): value is symbol => p.isCancel(value);
export const yesno = (ready: boolean) =>
  ready ? pc.green("已配置") : pc.yellow("未配置");
export const nonEmpty = (v: string | undefined) =>
  v?.trim() ? undefined : "不能为空";
export const intIn = (min: number, max: number) => (v: string | undefined) =>
  /^\d+$/.test(v || "") && Number(v) >= min && Number(v) <= max
    ? undefined
    : `请输入 ${min}-${max} 的整数`;
export const httpUrl = (v: string | undefined) => {
  try {
    const u = new URL(v || "");
    if (!["http:", "https:"].includes(u.protocol))
      return "请输入 HTTP 或 HTTPS 地址";
  } catch {
    return "请输入有效地址";
  }
};

let showRawResponses = false;

/** 运行中保留简单按键控制；当前调用完成后由持久控制请求在安全边界生效。 */
export function taskKeys(store: Store, current: () => string | undefined) {
  if (!process.stdin.isTTY) return () => {};
  const prior = process.stdin.isRaw;
  process.stdin.setRawMode(true);
  process.stdin.resume();
  const onData = (chunk: Buffer) => {
    const key = chunk.toString().toLowerCase();
    if (!["p", "s", "\u0003"].includes(key)) return;
    const id = current();
    if (!id) return;
    try {
      const result = store.requestJobControl(
        id,
        key === "s" ? "stop" : "pause",
      );
      p.log.info(
        result.pending
          ? "控制请求已保存，当前调用及产物保存后生效。"
          : "任务控制已生效。",
      );
    } catch (e) {
      p.log.warn(e instanceof Error ? e.message : String(e));
    }
  };
  process.stdin.on("data", onData);
  return () => {
    process.stdin.off("data", onData);
    process.stdin.setRawMode(prior);
    process.stdin.pause();
  };
}

export async function logMenu() {
  const value = await p.select({
    message: "本次界面的运行日志显示",
    initialValue: showRawResponses ? "raw" : "concise",
    options: [
      { value: "concise", label: "简洁进度", hint: "动作、轮次、耗时和预算" },
      {
        value: "raw",
        label: "显示原始模型返回",
        hint: "用于诊断；长文本可能刷屏",
      },
    ],
  });
  if (!cancelled(value)) {
    showRawResponses = value === "raw";
    p.log.success(
      showRawResponses ? "已启用原始模型返回。" : "已使用简洁进度。",
    );
  }
}

export async function showReportLines(title: string, lines: string[]) {
  const pageSize = Math.max(6, Math.min(18, (process.stdout.rows || 28) - 10));
  let offset = 0;
  if (!lines.length) {
    p.log.info(`${title}：尚无记录。`);
    return;
  }
  while (true) {
    p.note(
      lines.slice(offset, offset + pageSize).join("\n"),
      `${title} · ${Math.floor(offset / pageSize) + 1}/${Math.ceil(lines.length / pageSize)}`,
    );
    const choice = await p.select({
      message: "查看记录",
      options: [
        ...(offset + pageSize < lines.length
          ? [{ value: "next", label: "下一页" }]
          : []),
        ...(offset > 0 ? [{ value: "previous", label: "上一页" }] : []),
        { value: "back", label: "返回任务" },
      ],
    });
    if (cancelled(choice) || choice === "back") return;
    offset =
      choice === "next" ? offset + pageSize : Math.max(0, offset - pageSize);
  }
}

export const progressLog = (event: GatewayProgress) => {
  const detail = [
    event.taskId,
    event.round !== undefined
      ? `第 ${event.round}/${event.maxRounds ?? "?"} 轮`
      : null,
    event.elapsedSeconds !== undefined
      ? `已用 ${event.elapsedSeconds} 秒`
      : null,
    event.budget ? `预算 ${event.budget.used}/${event.budget.limit}` : null,
  ]
    .filter(Boolean)
    .join(" | ");
  p.log.step(
    `${agentLabels[event.agent]} / ${event.model}：${event.action}${detail ? " | " + detail : ""}`,
  );
  if (showRawResponses && event.raw !== undefined)
    p.note(
      event.raw.length > 12000
        ? event.raw.slice(0, 12000) + "\n…（已截断）"
        : event.raw,
      `${agentLabels[event.agent]} 原始返回`,
    );
};

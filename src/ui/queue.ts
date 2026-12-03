/**
 * 队列浏览、赛事详情、编辑移除、人工审核与失败重试菜单。
 */
import * as p from "@clack/prompts";
import Table from "cli-table3";
import type { AppConfig } from "../core/config.js";
import type { Store } from "../core/store.js";
import { modelLabel } from "../agents/models.js";
import { inspectJob } from "./jobs.js";
import {
  cancelled,
  credentials,
  queuePageSize,
  reviewLabels,
  stateLabels,
  yesno,
  type Entry,
} from "./shared.js";

export function overview(cfg: AppConfig, store: Store) {
  const count = store.queueStats(),
    auth = credentials(cfg);
  p.note(
    [
      `寻找/待审核 ${count.candidate}  |  人工审核 ${count.needs_review}  |  处理队列：等待 ${count.queued} / 处理中 ${count.processing}  |  完成 ${count.completed}  |  中断 ${count.failed}  |  暂停 ${count.paused}  |  停止 ${count.stopped}`,
      `审核结果：未审核 ${count.unreviewed}  |  通过 ${count.valid}  |  待确认 ${count.needs_review}  |  无效 ${count.invalid}`,
      `写作 ${modelLabel(cfg, "writer")}：${yesno(auth.writer)}  |  评审 ${modelLabel(cfg, "reviewer")}：${yesno(auth.reviewer)}  |  ${cfg.search.provider === "sources" ? "高校来源列表" : "搜索"}：${yesno(auth.search)}`,
      cfg.search.provider === "sources"
        ? "当前仅扫描配置的高校来源列表，不支持全网关键词搜索。"
        : "凭据状态仅表示已配置，不能证明可用。",
    ].join("\n"),
    "赛事队列（寻找 → 审核 → 处理）",
  );
}

/** 查看队列时直接进入赛事操作，避免用户先返回主菜单再找修改和移除。 */
export async function showQueue(cfg: AppConfig, store: Store) {
  while (true) {
    const item = await selectEntry(store, "选择赛事");
    if (!item) return;
    const choice = await p.select({
      message: `赛事操作：${item.title}`,
      options: [
        { value: "details", label: "查看赛事详情" },
        { value: "edit", label: "修改赛事" },
        { value: "delete", label: "移除赛事" },
        { value: "back", label: "返回队列" },
      ],
    });
    if (cancelled(choice)) return;
    if (choice === "back") continue;
    // 查看详情后直接回到主菜单，避免详情页结束后又被重新带回赛事选择器。
    if (choice === "details") {
      await details(cfg, store, item);
      return;
    } else if (choice === "edit") await edit(store, item);
    else if (choice === "delete") await remove(store, item);
  }
}

function printQueuePage(
  page: Entry[],
  pageSize: number,
  offset: number,
  count: number,
  search: string,
) {
  const width = process.stdout.columns || 100;
  if (width < 80) {
    for (const item of page)
      p.log.info(
        `${stateLabels[item.state] || item.state} / ${reviewLabels[item.reviewStatus] || item.reviewStatus}  ${item.title}\n    任务：${item.jobId || "-"}`,
      );
  } else {
    const table = new Table({
      head: ["状态", "审核", "赛事", "任务 ID"],
      colWidths: [10, 10, Math.min(width, 120) - 59, 35],
      wordWrap: true,
    });
    for (const item of page)
      table.push([
        stateLabels[item.state] || item.state,
        reviewLabels[item.reviewStatus] || item.reviewStatus,
        item.title,
        item.jobId || "-",
      ]);
    console.log(table.toString());
  }
  const pages = Math.max(1, Math.ceil(count / pageSize)),
    current = Math.floor(offset / pageSize) + 1;
  p.log.info(
    `第 ${current}/${pages} 页${search ? `，筛选：${search}` : ""}（${count} 条）`,
  );
}

export async function selectEntry(
  store: Store,
  message: string,
  opts?: { reviewStatus?: string },
) {
  const pageSize = queuePageSize(),
    total = store.queueCount(undefined, opts?.reviewStatus);
  if (!total) {
    p.log.info(
      opts?.reviewStatus === "needs_review"
        ? "人工审核队列是空的；自动审核标记为待确认的赛事会出现在这里。"
        : "队列为空。",
    );
    return null;
  }
  let search = "",
    offset = 0;
  while (true) {
    const count = store.queueCount(search, opts?.reviewStatus),
      page = store.queuePage(pageSize, offset, search, opts?.reviewStatus) as Entry[];
    if (!page.length) {
      offset = Math.max(0, offset - pageSize);
      continue;
    }
    printQueuePage(page, pageSize, offset, count, search);
    const controls = [
      { value: "i", label: "选择当前页赛事" },
      ...(offset + pageSize < count ? [{ value: "n", label: "下一页" }] : []),
      ...(offset > 0 ? [{ value: "p", label: "上一页" }] : []),
      ...(count > pageSize ? [{ value: "j", label: "跳转到页码" }] : []),
      { value: "s", label: search ? "修改筛选关键词" : "按关键词筛选" },
      ...(search ? [{ value: "a", label: "显示全部赛事" }] : []),
      { value: "q", label: "返回主菜单" },
    ];
    // selectKey 只监听按键，不显示可聚焦选项；用户按 Enter/方向键时会像卡住。
    // 使用普通 select 后，所有操作都能通过方向键和 Enter 明确选择。
    const choice = await p.select({ message, options: controls });
    if (cancelled(choice) || choice === "q") return null;
    if (choice === "i") {
      const selected = await p.select({
        message: "选择当前页赛事",
        options: page.map((x) => ({
          value: x.competitionId,
          label: x.title,
          hint: `${stateLabels[x.state] || x.state} | ${reviewLabels[x.reviewStatus] || x.reviewStatus}`,
        })),
      });
      if (cancelled(selected)) return null;
      return page.find((x) => x.competitionId === selected) || null;
    }
    if (choice === "n") {
      offset += pageSize;
      continue;
    }
    if (choice === "p") {
      offset = Math.max(0, offset - pageSize);
      continue;
    }
    if (choice === "j") {
      const pages = Math.ceil(count / pageSize),
        raw = await p.text({
          message: `跳转到第几页？（1-${pages}）`,
          defaultValue: String(Math.floor(offset / pageSize) + 1),
          validate: (value) =>
            /^\d+$/.test(value || "") &&
            Number(value) >= 1 &&
            Number(value) <= pages
              ? undefined
              : `请输入 1-${pages} 的整数`,
        });
      if (cancelled(raw)) return null;
      offset = (Number(raw) - 1) * pageSize;
      continue;
    }
    if (choice === "s") {
      const query = await p.text({
        message: "输入赛事名称或网址关键词（留空显示全部）",
        defaultValue: search,
      });
      if (cancelled(query)) return null;
      const text = query.trim();
      if (text && store.queueCount(text, opts?.reviewStatus) === 0) {
        p.log.warn("没有匹配的赛事。");
        continue;
      }
      search = text;
      offset = 0;
      continue;
    }
    if (choice === "a") {
      search = "";
      offset = 0;
      continue;
    }
  }
}

export async function details(cfg: AppConfig, store: Store, item?: Entry | null) {
  item = item || (await selectEntry(store, "选择一场赛事查看详情"));
  if (!item) return;
  const short = (value: string, max = 180) =>
    value.length > max ? `${value.slice(0, max)}…` : value;
  const lines = [
    `状态：${stateLabels[item.state] || item.state}`,
    `审核：${reviewLabels[item.reviewStatus] || item.reviewStatus}`,
    `理由：${short(item.reviewReason || "尚未审核")}`,
    `截止：${item.reviewDeadline || "未确认"}`,
    `审核来源：${item.reviewUrl || "无"}`,
    `原文依据：${short(item.reviewQuote || "无", 120)}`,
    `审核人：${item.reviewedBy || "无"}`,
    `公告：${short(item.url, 150)}`,
    `赛事 ID：${item.competitionId}`,
  ];
  if (item.jobId) {
    const job = store.job(item.jobId);
    lines.push(`任务 ID：${item.jobId}`, `预算：${job.calls}/${job.maxCalls}`);
    if (job.error) lines.push(`错误：${short(job.error)}`);
    const result = job.result as { outputs?: string[]; gaps?: string[] } | null;
    if (result?.outputs?.length)
      lines.push(
        "产物：",
        ...result.outputs.slice(0, 2).map((x) => `  ${short(x, 180)}`),
        ...(result.outputs.length > 2
          ? [`  另有 ${result.outputs.length - 2} 个产物`]
          : []),
      );
    if (result?.gaps?.length)
      lines.push(
        `待核实（${result.gaps.length} 项）：`,
        ...result.gaps.slice(0, 3).map((x) => `  ${short(x, 140)}`),
        ...(result.gaps.length > 3
          ? [`  另有 ${result.gaps.length - 3} 项；完整列表见 result.json`]
          : []),
      );
  }
  if (item.error && !item.jobId) lines.push(`错误：${short(item.error)}`);
  const history = store.queueReviewHistory(item.competitionId) as {
    decision: string;
    reason: string;
    reviewer: string;
    reviewedAt: string;
  }[];
  if (history.length) {
    const latest = history.at(-1)!;
    lines.push(
      `最近审核记录：${latest.reviewedAt} ${reviewLabels[latest.decision] || latest.decision} | ${latest.reviewer}`,
      short(latest.reason),
    );
  }
  p.note(lines.join("\n"), item.title);
  const action = await p.select({
    message: "详情已显示",
    options: [
      ...(item.jobId
        ? [{ value: "job", label: "查看任务进度与交付验收" }]
        : []),
      { value: "back", label: "返回主菜单" },
    ],
  });
  if (action === "job" && item.jobId) await inspectJob(cfg, store, item.jobId);
}

async function edit(store: Store, item?: Entry | null) {
  item = item || (await selectEntry(store, "选择要修改的赛事"));
  if (!item) return;
  const title = await p.text({
    message: "赛事名称",
    initialValue: item.title,
    validate: (v) => (v?.trim() ? undefined : "名称不能为空"),
  });
  if (cancelled(title)) return;
  const url = await p.text({
    message: "公告地址",
    initialValue: item.url,
    validate(v) {
      try {
        const u = new URL(v || "");
        if (!["http:", "https:"].includes(u.protocol))
          return "请输入 HTTP 或 HTTPS 地址";
      } catch {
        return "请输入有效地址";
      }
    },
  });
  if (cancelled(url)) return;
  store.updateQueue(item.competitionId, title, url);
  p.log.success("已修改；需重新审核。");
}

async function remove(store: Store, item?: Entry | null) {
  item = item || (await selectEntry(store, "选择要从队列移除的赛事"));
  if (!item) return;
  const confirmed = await p.confirm({
    message: `移除“${item.title}”？赛事档案和已有作品会保留。`,
    initialValue: false,
  });
  if (cancelled(confirmed) || !confirmed) return;
  store.deleteQueue(item.competitionId);
  p.log.success("已从队列移除。");
}

/** 人工审核队列：自动审核标记为待确认的赛事在这里逐场处理；通过→处理队列，无效→丢弃候选。 */
export async function manual(store: Store) {
  while (true) {
    const item = await selectEntry(store, "人工审核队列", {
      reviewStatus: "needs_review",
    });
    if (!item) return;
    const decision = await p.select({
      message: `审核结果：${item.title}`,
      options: [
        { value: "valid", label: "通过", hint: "进入处理队列，等待制作作品" },
        {
          value: "invalid",
          label: "无效",
          hint: "丢弃：候选和未领取的排队项移出队列；已处理过的保留记录",
        },
        { value: "needs_review", label: "继续待确认" },
      ],
    });
    if (cancelled(decision)) return;
    const reason = await p.text({
      message: "填写判断理由",
      validate: (v) => (v?.trim() ? undefined : "请填写理由"),
    });
    if (cancelled(reason)) return;
    store.setQueueReview(item.competitionId, {
      decision: decision as "valid" | "invalid" | "needs_review",
      reason: reason.trim(),
      reviewer: "manual",
    });
    p.log.success(
      decision === "valid"
        ? "已通过；赛事进入处理队列。"
        : decision === "invalid"
          ? "已标记无效；候选已从队列丢弃。"
          : "已保存，赛事留在人工审核队列。",
    );
  }
}

export async function retry(store: Store) {
  const failed = (store.queue() as Entry[]).filter((x) => x.state === "failed");
  if (!failed.length) {
    p.log.info("没有失败的赛事。");
    return;
  }
  const choice = await p.select({
    message: "选择要重试的赛事",
    options: [
      { value: "all", label: "全部失败赛事" },
      ...failed.map((x) => ({ value: x.competitionId, label: x.title })),
    ],
  });
  if (cancelled(choice)) return;
  const n = store.retryQueue(choice === "all" ? undefined : choice);
  p.log.success(`已重新排队 ${n} 场。`);
}

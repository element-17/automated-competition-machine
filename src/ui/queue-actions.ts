/**
 * 队列执行动作：赛事发现导入、自动审核、重新审核与批量处理。
 */
import * as p from "@clack/prompts";
import type { AppConfig } from "../core/config.js";
import { OfficialGateway } from "../core/gateway.js";
import type { Store } from "../core/store.js";
import { discoverCompetitions, siteOf } from "../competition/discovery.js";
import { processQueue } from "../competition/queue.js";
import { screenQueue } from "../competition/screening.js";
import { fetchDocument, normalizeUrl } from "../competition/sources.js";
import { runAutomatic } from "../workflows/autonomous.js";
import { selectEntry } from "./queue.js";
import {
  cancelled,
  credentials,
  progressLog,
  reviewLabels,
  taskKeys,
} from "./shared.js";

export async function review(cfg: AppConfig, store: Store) {
  const pending = store.queueStats().unreviewed;
  if (!pending) {
    p.log.info("没有未审核的等待赛事；可在详情查看结果或通过命令重新审核。");
    return;
  }
  if (!credentials(cfg).reviewer) {
    p.log.warn("缺少评审模型凭据。");
    return;
  }
  const count = await p.text({
    message: `审核多少场？当前待审核 ${pending} 场，每场最多一次模型调用`,
    defaultValue: String(Math.min(10, pending)),
    validate: (v) =>
      /^\d+$/.test(v || "") && Number(v) > 0 ? undefined : "请输入正整数",
  });
  if (cancelled(count)) return;
  const result = await screenQueue(
    cfg,
    store,
    new OfficialGateway(cfg, store, undefined, {}, progressLog),
    {
      limit: Number(count),
      onStart: (item) => p.log.step(`审核：${item.title}`),
      onError: (item, error) =>
        p.log.error(`审核失败：${item.title}\n${error}`),
      onResult: (_item, decision) =>
        p.log.info(`结果：${reviewLabels[decision] || decision}`),
    },
  );
  p.log.success(
    `已审核 ${result.length} 场；通过项已进入处理队列，无效项已移除。`,
  );
}

export async function scan(cfg: AppConfig, store: Store) {
  const choice = await p.select({
    message: "选择发现方式",
    options: [
      { value: "search", label: "搜索赛事", hint: "搜索并加入待审核候选" },
      { value: "url", label: "导入公告", hint: "输入网页地址" },
    ],
  });
  if (cancelled(choice)) return;
  if (choice === "url") {
    const url = await p.text({
      message: "输入赛事公告地址",
      placeholder: "https://...",
      validate(value) {
        try {
          const u = new URL(value || "");
          if (!["http:", "https:"].includes(u.protocol))
            return "请输入 HTTP 或 HTTPS 地址";
        } catch {
          return "请输入有效的网址";
        }
      },
    });
    if (cancelled(url)) return;
    const spin = p.spinner();
    spin.start("读取公告");
    try {
      const doc = await fetchDocument(url);
      const id = store.addCompetition(normalizeUrl(url), doc.title);
      const added = store.addCandidate(id);
      spin.stop(added ? "已加入待审核候选" : "赛事已在队列中");
      p.note(
        `${doc.title}\n赛事 ID：${id}\n状态：待审核；审核通过后才会进入处理队列。`,
        "公告",
      );
    } catch (e) {
      spin.stop("读取失败");
      throw e;
    }
    return;
  }
  const term =
    cfg.search.provider === "sources"
      ? ""
      : await p.text({
          message: "搜索方向（留空则搜索多类赛事）",
          placeholder: "例如：大学生 设计大赛",
          defaultValue: "",
        });
  if (cancelled(term)) return;
  if (cfg.search.provider === "sources")
    p.log.info("当前仅扫描配置的高校来源列表，不支持全网关键词搜索。");
  const spin = p.spinner();
  spin.start("正在搜索赛事");
  try {
    const ids = await discoverCompetitions(
      store,
      new OfficialGateway(cfg, store),
      term.trim() || undefined,
      cfg.sources,
      cfg.search,
    );
    let added = 0;
    for (const id of ids) if (store.addCandidate(id)) added++;
    const sites = new Set(ids.map((id) => siteOf(store.competition(id).url)))
      .size;
    spin.stop(
      `发现 ${ids.length} 场（来自 ${sites} 个网站），新增 ${added} 个待审核候选`,
    );
    if (!ids.length)
      p.log.warn("没有找到赛事，请检查搜索配置或使用公告地址导入。");
  } catch (e) {
    spin.stop("搜索失败");
    throw e;
  }
}

export async function recheck(cfg: AppConfig, store: Store) {
  const item = await selectEntry(store, "选择要重新审核的赛事");
  if (!item) return;
  if (!credentials(cfg).reviewer) {
    p.log.warn("缺少评审模型凭据。");
    return;
  }
  if (item.state !== "queued" && item.state !== "candidate") {
    p.log.warn("只能重新审核等待处理或待审核的赛事。");
    return;
  }
  const result = await screenQueue(
    cfg,
    store,
    new OfficialGateway(cfg, store, undefined, {}, progressLog),
    {
      id: item.competitionId,
      limit: 1,
      force: true,
      onStart: (x) => p.log.step(`审核：${x.title}`),
      onError: (_item, error) => p.log.error(`审核失败：${error}`),
    },
  );
  for (const r of result)
    p.note(
      `${reviewLabels[r.decision] || r.decision}：${r.reason}`,
      "审核结果",
    );
}

export async function work(cfg: AppConfig, store: Store) {
  const count = store.queueStats();
  if (
    !count.queued &&
    !count.processing &&
    !count.candidate &&
    !count.unreviewed
  ) {
    p.log.info("没有等待处理的赛事。");
    return;
  }
  const auth = credentials(cfg);
  if (!auth.reviewer) {
    p.log.warn("缺少评审模型凭据。");
    return;
  }
  const limit = await p.text({
    message: "本次最多审核并处理多少场？",
    defaultValue: "3",
    validate(v) {
      if (!/^\d+$/.test(v || "") || Number(v) < 1) return "请输入正整数";
    },
  });
  if (cancelled(limit)) return;
  const budget = await p.text({
    message: "每场模型调用预算单位",
    defaultValue: String(cfg.maxCalls),
    validate(v) {
      if (!/^\d+$/.test(v || "") || Number(v) < 1) return "请输入正整数";
    },
  });
  if (cancelled(budget)) return;
  let reviewing: ReturnType<typeof p.spinner> | undefined;
  const reviewed = await screenQueue(
    cfg,
    store,
    new OfficialGateway(cfg, store, undefined, {}, progressLog),
    {
      limit: Number(limit),
      onStart: (item) => {
        reviewing = p.spinner();
        reviewing.start(`审核中：${item.title}（读取公告并核对截止时间）`);
      },
      onError: (item, error) =>
        p.log.error(`审核失败：${item.title}\n${error}`),
      onResult: (_item, decision) => {
        reviewing?.stop(`审核结果：${reviewLabels[decision] || decision}`);
        reviewing = undefined;
      },
    },
  );
  if (reviewing) {
    reviewing.stop("审核阶段结束");
    reviewing = undefined;
  }
  if (reviewed.length) p.log.info("仅审核通过的赛事进入制作。");
  if (!store.countQueueForReview()) {
    p.log.info("没有审核通过的待处理赛事；可继续审核或人工确认。");
    return;
  }
  if (!auth.writer) {
    p.log.warn("缺少写作模型凭据；审核结果已保存。");
    return;
  }
  p.log.info(
    "开始逐场处理；下面会显示当前 Agent、模型和动作，输出和检查点会保存到数据目录。",
  );
  let activeJob: string | undefined;
  const restore = taskKeys(store, () => activeJob);
  p.log.info("运行中按 P 暂停，S 停止；当前调用保存后生效。");
  let result;
  try {
    result = await processQueue(store, {
      limit: Number(limit),
      budget: Number(budget),
      onStart: (t) => {
        activeJob = t.jobId;
        p.log.step(
          `${t.resume ? "恢复" : "开始"}：${store.competition(t.competitionId).title}（${t.jobId}）`,
        );
      },
      onError: (_t, error) => p.log.error(error),
      run: (t) =>
        runAutomatic(
          cfg,
          store,
          new OfficialGateway(cfg, store, t.jobId, {}, progressLog),
          t.jobId,
          t.resume,
        ),
    });
  } finally {
    restore();
  }
  if (!result.length) {
    p.log.info("没有可领取的赛事。");
    return;
  }
  for (const item of result) {
    if (item.error) continue;
    const details = item.result as {
      gaps?: string[];
      outputs?: string[];
    } | null;
    p.log.success(
      `${store.competition(item.competitionId).title}：流程结束${details?.gaps?.length ? `，${details.gaps.length} 项待核实` : ""}`,
    );
    if (details?.outputs?.length)
      p.note(
        details.outputs.map((path) => `输出：${path}`).join("\n"),
        "输出路径",
      );
  }
  p.log.info("选择“查看赛事详情”可以查看产物和待核实项。");
}

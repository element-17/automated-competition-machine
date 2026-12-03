/**
 * CLI 任务执行与生命周期控制命令组（research/produce/work/auto/status/pause/stop/budget/resume）。
 */
import type { Command } from "commander";
import type { loadConfig } from "../core/config.js";
import { OfficialGateway } from "../core/gateway.js";
import { stampCompletedJobFolder } from "../core/job-names.js";
import { loadJobView } from "../core/job-view.js";
import type { Store } from "../core/store.js";
import { hasKey, resolveAgent } from "../agents/models.js";
import { discoverCompetitions } from "../competition/discovery.js";
import { processQueue } from "../competition/queue.js";
import { screenQueue } from "../competition/screening.js";
import { fetchDocument, normalizeUrl } from "../competition/sources.js";
import { runAutomatic } from "../workflows/autonomous.js";
import { runJob } from "../workflows/workflow.js";
import { context, print } from "./context.js";

async function workQueue(
  cfg: ReturnType<typeof loadConfig>,
  store: Store,
  opts: {
    limit: number;
    budget: number;
    concurrency?: number;
    review?: boolean;
    competition?: string;
  },
) {
  const concurrency = opts.concurrency ?? 1;
  if (
    !Number.isInteger(opts.limit) ||
    opts.limit < 1 ||
    !Number.isInteger(opts.budget) ||
    opts.budget < 1 ||
    !Number.isInteger(concurrency) ||
    concurrency < 1
  )
    throw Error("limit、budget 和 concurrency 必须为正整数");
  const targetCompetitionIds: string[] = [];
  if (opts.competition) {
    const rawIds = String(opts.competition)
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    for (const rawId of rawIds) {
      const resolved = store.resolveEntityId(rawId);
      if (!resolved) throw Error(`找不到赛事或任务 ID：${rawId}`);
      const cid =
        resolved.kind === "competition"
          ? resolved.id
          : store.job(resolved.id).competitionId;
      if (!targetCompetitionIds.includes(cid)) targetCompetitionIds.push(cid);
    }
  }
  const hasTargets = targetCompetitionIds.length > 0;
  if (
    !store
      .queue()
      .some(
        (x: any) =>
          (!hasTargets || targetCompetitionIds.includes(x.competitionId)) &&
          (x.state === "queued" || x.state === "processing"),
      )
  )
    return [];
  const reviewer = resolveAgent(cfg, "reviewer");
  if (!hasKey(reviewer.provider))
    throw Error(
      `赛事队列已保存，但模型不可用：请配置 ${reviewer.provider.apiKeyEnv}`,
    );
  const makeProgress =
    (tag?: string) =>
    (e: {
      agent: string;
      model: string;
      provider: string;
      action: string;
      raw?: string;
      round?: number;
      maxRounds?: number;
      elapsedSeconds?: number;
      budget?: { used: number; limit: number };
    }) => {
      const prefix = tag ? `[工作中:${tag}]` : "[工作中]";
      console.error(
        `${prefix} ${e.agent} Agent / ${e.provider} / ${e.model}：${e.action}${e.round ? ` | 第 ${e.round}/${e.maxRounds} 轮` : ""}${e.elapsedSeconds !== undefined ? ` | 已用 ${e.elapsedSeconds} 秒` : ""}${e.budget ? ` | 预算 ${e.budget.used}/${e.budget.limit}` : ""}`,
      );
      if (process.env.COMPETE_VERBOSE === "1" && e.raw !== undefined)
        console.error(
          `[${e.agent} Agent 原始返回]\n${e.raw.length > 30000 ? `${e.raw.slice(0, 30000)}\n…（返回过长，已截断；完整长度 ${e.raw.length} 字符）` : e.raw}\n[原始返回结束]`,
        );
    };
  const reviewed: unknown[] = [];
  if (opts.review !== false) {
    const gw = new OfficialGateway(cfg, store, undefined, {}, makeProgress());
    if (hasTargets) {
      for (const cid of targetCompetitionIds) {
        reviewed.push(
          ...(await screenQueue(cfg, store, gw, {
            limit: 1,
            id: cid,
            onStart: (item) => console.log(`审核：${item.title}`),
          })),
        );
      }
    } else {
      reviewed.push(
        ...(await screenQueue(cfg, store, gw, {
          limit: opts.limit,
          onStart: (item) => console.log(`审核：${item.title}`),
        })),
      );
    }
  }
  if (reviewed.length)
    console.log(
      `本次审核 ${reviewed.length} 场，只有审核通过的赛事会进入制作；其他结果可在队列查看。`,
    );
  if (
    !store
      .queue()
      .some(
        (x: any) =>
          (!hasTargets || targetCompetitionIds.includes(x.competitionId)) &&
          x.state === "queued" &&
          x.reviewStatus === "valid",
      )
  ) {
    console.log("没有审核通过的待处理赛事；可继续审核或人工确认。");
    return [];
  }
  const writer = resolveAgent(cfg, "writer");
  if (!hasKey(writer.provider))
    throw Error(
      `赛事队列已保存，但模型不可用：请配置 ${writer.provider.apiKeyEnv}`,
    );
  return processQueue(store, {
    limit: opts.limit,
    budget: opts.budget,
    concurrency,
    dataDir: cfg.dataDir,
    ...(hasTargets ? { competitionIds: targetCompetitionIds } : {}),
    onStart: (task) => {
      const title = store.competition(task.competitionId).title;
      store.recordAudit({
        competitionId: task.competitionId,
        jobId: task.jobId,
        stage: "production",
        event: task.resume ? "job_resume" : "job_start",
        actor: "worker",
        status: "running",
        detail: {
          title,
          budget: opts.budget,
          concurrency,
          summary: `${task.resume ? "恢复" : "开始"}自主制作《${title}》`,
        },
      });
      console.log(`${task.resume ? "恢复" : "开始"} ${title}；任务 ${task.jobId}`);
    },
    onError: (task, error) => {
      store.recordAudit({
        competitionId: task.competitionId,
        jobId: task.jobId,
        stage: "production",
        event: "job_error",
        actor: "worker",
        status: "failed",
        detail: {
          error,
          summary: `任务 ${task.jobId} 未完成：${error}`,
        },
      });
      console.error(`任务 ${task.jobId} 未完成：${error}`);
    },
    run: async (task) => {
      const tag = concurrency > 1 ? task.jobId.slice(0, 18) : undefined;
      const res = await runAutomatic(
        cfg,
        store,
        new OfficialGateway(cfg, store, task.jobId, {}, makeProgress(tag)),
        task.jobId,
        task.resume,
      );
      store.recordAudit({
        competitionId: task.competitionId,
        jobId: task.jobId,
        stage: "production",
        event: "job_completed",
        actor: "worker",
        status: "completed",
        detail: {
          outputs: res.outputs || [],
          gaps: res.gaps || [],
          summary: `制作完成，产出 ${(res.outputs || []).length} 个交付文件`,
        },
      });
      return res;
    },
  });
}

export function registerWorkJobCommands(program: Command) {
  program
    .command("research")
    .description("研究赛事规则与往届公开作品")
    .argument("<competition-id>")
    .option("--budget <calls>", "最多模型调用次数", Number)
    .action(async (id, opts) => {
      const { cfg, store } = context(program);
      try {
        store.competition(id);
        const job = store.createJob(
          id,
          "research",
          {},
          opts.budget ?? cfg.maxCalls,
        );
        console.log(`任务 ID: ${job}`);
        const result = await runJob(
          cfg,
          store,
          new OfficialGateway(cfg, store, job),
          job,
        );
        const finalJobId =
          store.job(job).state === "completed"
            ? stampCompletedJobFolder(store, cfg.dataDir, job)
            : job;
        const finalOutputPath =
          typeof result.outputPath === "string"
            ? result.outputPath
                .replace(`jobs\\${job}`, `jobs\\${finalJobId}`)
                .replace(`jobs/${job}`, `jobs/${finalJobId}`)
            : result.outputPath;
        print({ jobId: finalJobId, outputPath: finalOutputPath });
      } finally {
        store.close();
      }
    });

  program
    .command("produce")
    .description("制作翻译或报告作品")
    .argument("<competition-id>")
    .option(
      "--type <type>",
      "作品类型：translation、report；唯一可识别时自动选择",
    )
    .requiredOption("--source <path>", "原文或材料文件路径")
    .option("--target <language>", "翻译目标语言")
    .option("--instructions <text>", "报告撰写要求")
    .requiredOption("--format <format>", "输出格式：txt、md、docx")
    .option("--budget <calls>", "最多模型调用次数", Number)
    .action(async (id, opts) => {
      const { cfg, store } = context(program);
      try {
        const c = store.competition(id);
        if (!c.brief) throw Error("请先执行 research，核对比赛交付要求");
        const types = new Set<string>();
        for (const d of c.brief.deliverables) {
          if (/translation|翻译|译文|译稿/i.test(d.type))
            types.add("translation");
          if (
            /report|document|proposal|报告|文档|文稿|方案书|申报书/i.test(d.type)
          )
            types.add("report");
        }
        const type = opts.type || (types.size === 1 ? [...types][0] : null);
        if (!type)
          throw Error(
            "无法唯一确定已支持的交付类型，请使用 --type 指定；不支持的类型请人工处理",
          );
        if (!["translation", "report"].includes(type))
          throw Error(`暂不支持作品类型：${type}；赛事档案已保留`);
        const job = store.createJob(
          id,
          type,
          {
            sourcePath: opts.source,
            targetLanguage: opts.target || "",
            instructions: opts.instructions || "",
            format: opts.format.toLowerCase(),
          },
          opts.budget ?? cfg.maxCalls,
        );
        console.log(`任务 ID: ${job}`);
        const result = await runJob(
          cfg,
          store,
          new OfficialGateway(cfg, store, job),
          job,
        );
        const finalJobId =
          store.job(job).state === "completed"
            ? stampCompletedJobFolder(store, cfg.dataDir, job)
            : job;
        const finalOutputPath =
          typeof result.outputPath === "string"
            ? result.outputPath
                .replace(`jobs\\${job}`, `jobs\\${finalJobId}`)
                .replace(`jobs/${job}`, `jobs/${finalJobId}`)
            : result.outputPath;
        print({ jobId: finalJobId, outputPath: finalOutputPath });
      } finally {
        store.close();
      }
    });

  program
    .command("status")
    .description("查看任务、当前轮次、交付验收与证据记录")
    .argument("<job-id>")
    .action(async (id) => {
      const { cfg, store } = context(program);
      try {
        print({
          job: store.job(id),
          control: store.jobControl(id) || null,
          view: await loadJobView(cfg.dataDir, id),
          artifacts: store.artifacts(id),
        });
      } finally {
        store.close();
      }
    });

  program
    .command("work")
    .description("处理已持久化的赛事队列（支持多赛事异步并发）")
    .option("--limit <number>", "本次最多处理的赛事数", Number, 3)
    .option(
      "--concurrency <number>",
      "异步并行处理的赛事数（默认 1，可设 2-4）",
      Number,
      1,
    )
    .option("--budget <calls>", "每场赛事预算单位（默认使用长任务设置）", Number)
    .option(
      "--competition <ids>",
      "仅处理指定赛事 ID（支持前缀及逗号分隔多场），不抢占其他排队项",
    )
    .option("--no-review", "跳过审核未审赛事，直接处理已通过审核的排队任务")
    .option(
      "--interactive-gates",
      "在选题确认与素材注入节点启用 30 秒人机协同确认",
    )
    .action(async (opts) => {
      const { cfg, store } = context(program);
      try {
        if (opts.interactiveGates) cfg.quality.interactiveGates = true;
        opts.budget ??= cfg.maxCalls;
        const processed = await workQueue(cfg, store, opts);
        print({ processed });
        if (processed.some((x) => x.error)) process.exitCode = 1;
      } finally {
        store.close();
      }
    });

  program
    .command("pause")
    .description("在当前调用保存后的安全边界暂停任务")
    .argument("<job-id>")
    .action((id) => {
      const { store } = context(program);
      try {
        print(store.requestJobControl(id, "pause"));
      } finally {
        store.close();
      }
    });

  program
    .command("stop")
    .description("停止任务并保留已有产物；继续制作需创建新任务")
    .argument("<job-id>")
    .action((id) => {
      const { store } = context(program);
      try {
        print(store.requestJobControl(id, "stop"));
      } finally {
        store.close();
      }
    });

  program
    .command("budget")
    .description("调整任务总预算，不清零已消耗量")
    .argument("<job-id>")
    .argument("<total>", "总预算单位", Number)
    .action((id, total) => {
      const { store } = context(program);
      try {
        store.setBudget(id, total);
        print(store.job(id));
      } finally {
        store.close();
      }
    });

  program
    .command("resume")
    .description("继续暂停或失败任务；队列任务重新排队")
    .argument("<job-id>")
    .option("--budget <calls>", "调整预算总上限", Number)
    .option("--interactive-gates", "在选题确认与素材注入节点启用人机协同确认")
    .action(async (id, opts) => {
      const { cfg, store } = context(program);
      try {
        if (opts.interactiveGates) cfg.quality.interactiveGates = true;
        const job = store.job(id);
        if (opts.budget !== undefined) store.setBudget(id, opts.budget);
        const next = store.resumeJob(id);
        store.recordAudit({
          stage: "production",
          event: next.queued ? "job_requeued" : "job_resume",
          status: "info",
          competitionId: job.competitionId,
          jobId: id,
          detail: {
            summary: next.queued
              ? `任务 ${id} 已重新排队等待继续制作`
              : `手动恢复任务 ${id}`,
            queued: next.queued,
            budget: opts.budget ?? null,
          },
        });
        if (next.queued) {
          print({
            jobId: id,
            state: "queued",
            note: "已重新排队，运行 work 继续；仍需通过赛事审核",
          });
          return;
        }
        const gateway = new OfficialGateway(cfg, store, id);
        const result =
          job.kind === "automatic"
            ? await runAutomatic(cfg, store, gateway, id, next.resume)
            : await runJob(cfg, store, gateway, id, next.resume);
        const finalId =
          store.job(id).state === "completed"
            ? stampCompletedJobFolder(store, cfg.dataDir, id)
            : id;
        print({ jobId: finalId, result });
      } finally {
        store.close();
      }
    });

  program
    .command("auto")
    .description("自动发现赛事、追查往届作品、比较方案并制作可支持的交付物")
    .option("-q, --query <query>", "限定搜索方向；不指定时覆盖多种赛事")
    .option("-u, --url <url>", "直接处理指定公告；不指定时自动发现")
    .option("--limit <number>", "本次最多处理的赛事数", Number, 3)
    .option("--budget <calls>", "每场赛事预算单位（默认使用长任务设置）", Number)
    .option("--redo", "重新处理已完成的赛事")
    .option(
      "--interactive-gates",
      "在选题确认与素材注入节点启用 30 秒人机协同确认",
    )
    .action(async (opts) => {
      const { cfg, store } = context(program);
      try {
        if (opts.interactiveGates) cfg.quality.interactiveGates = true;
        opts.budget ??= cfg.maxCalls;
        if (opts.query && cfg.search.provider === "sources" && !opts.url)
          throw Error(
            "当前仅监测来源列表，不支持关键词搜索；请配置 Brave 或 SearXNG",
          );
        if (cfg.search.provider === "sources" && !opts.url)
          console.error("当前仅扫描配置的高校来源列表，不支持全网关键词搜索。");
        if (
          !Number.isInteger(opts.limit) ||
          opts.limit < 1 ||
          !Number.isInteger(opts.budget) ||
          opts.budget < 1
        )
          throw Error("limit 和 budget 必须为正整数");
        const discoveryGateway = new OfficialGateway(cfg, store);
        let ids: string[];
        if (opts.url) {
          const page = await fetchDocument(opts.url);
          ids = [store.addCompetition(normalizeUrl(opts.url), page.title)];
        } else
          ids = await discoverCompetitions(
            store,
            discoveryGateway,
            opts.query,
            cfg.sources,
            cfg.search,
          );
        let added = 0;
        for (const id of ids) if (store.enqueue(id, !!opts.redo)) added++;
        const queued = store
          .queue()
          .filter(
            (x: any) => x.state === "queued" || x.state === "processing",
          ).length;
        console.log(
          `发现 ${ids.length} 个赛事候选，新入队 ${added} 个；队列中 ${queued} 个等待或正在处理，本次最多处理 ${opts.limit} 个。候选并不保证仍可报名。`,
        );
        if (!queued) {
          print({
            discovered: ids.length,
            enqueued: added,
            processed: [],
            note: ids.length
              ? "已处理过所有候选；使用 --redo 可重新处理"
              : "未发现赛事；请检查搜索服务或稍后重试",
          });
          if (!ids.length) process.exitCode = 1;
          return;
        }
        const results = await workQueue(cfg, store, opts);
        print({ discovered: ids.length, enqueued: added, processed: results });
        if (results.some((x) => x.error)) process.exitCode = 1;
      } finally {
        store.close();
      }
    });
}

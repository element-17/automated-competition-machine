/**
 * CLI 赛事发现、资料导入、队列管理、审核与溯源命令组。
 */
import type { Command } from "commander";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { browserSettings } from "../core/config.js";
import { migrateHashJobFolders } from "../core/job-names.js";
import { buildLineage, formatLineageMarkdown } from "../core/lineage.js";
import {
  fetchDocumentWithBrowser,
  ingestDownloadedAttachments,
} from "../competition/browser-fetcher.js";
import {
  SCREEN_RECORD,
  discoverCompetitions,
  siteOf,
} from "../competition/discovery.js";
import { screenQueue } from "../competition/screening.js";
import { fetchDocument, normalizeUrl } from "../competition/sources.js";
import { context, print } from "./context.js";

export function registerQueueDiscoveryCommands(program: Command) {
  program
    .command("trace")
    .description(
      "导出单场赛事或任务的全链路本地溯源报告（发现→审核→研究→制作→验收→登录与交付）",
    )
    .argument("<id>", "赛事 ID 或任务 ID（支持 6 位以上前缀）")
    .option(
      "--markdown",
      "输出可读 Markdown 报告（默认输出结构化 JSON，便于桌面端消费）",
    )
    .option(
      "-o, --out <path>",
      "将溯源报告写入指定文件；传 auto 自动写入任务目录 lineage-report.{md,json}",
    )
    .action(async (id, opts) => {
      const { cfg, store } = context(program);
      try {
        const lineage = await buildLineage(store, cfg.dataDir, id);
        const outputText = opts.markdown
          ? formatLineageMarkdown(lineage)
          : JSON.stringify(lineage, null, 2);
        let writtenPath: string | null = null;
        if (opts.out) {
          const ext = opts.markdown ? "md" : "json";
          writtenPath =
            opts.out === "auto"
              ? lineage.production.jobId
                ? join(
                    cfg.dataDir,
                    "jobs",
                    lineage.production.jobId,
                    `lineage-report.${ext}`,
                  )
                : join(
                    cfg.dataDir,
                    "lineage",
                    `${lineage.competition.id}.${ext}`,
                  )
              : String(opts.out);
          mkdirSync(dirname(writtenPath), { recursive: true });
          writeFileSync(writtenPath, outputText + "\n", "utf8");
        }
        if (opts.markdown) {
          console.log(outputText);
          if (writtenPath) console.error(`\n[trace] 已保存溯源报告：${writtenPath}`);
        } else {
          print(writtenPath ? { writtenPath, ...lineage } : lineage);
        }
      } finally {
        store.close();
      }
    });

  program
    .command("rename-jobs")
    .description(
      "将历史哈希/UUID 任务目录重命名为对应赛事名称，并同步更新数据库与内部路径引用",
    )
    .action(() => {
      const { cfg, store } = context(program);
      try {
        const result = migrateHashJobFolders(store, cfg.dataDir);
        print({
          renamedCount: result.renamed.length,
          skippedCount: result.skipped,
          renamed: result.renamed,
        });
      } finally {
        store.close();
      }
    });

  program
    .command("scan")
    .description("发现或导入公开赛事公告")
    .option("-q, --query <query>", "搜索关键词")
    .option("-u, --url <url>", "导入赛事公告 URL")
    .option("--browser", "使用内置无头浏览器渲染导入页面并自动下载比赛附件")
    .option("--profile <name>", "配合 --browser 使用的已保存登录会话名")
    .action(async (opts) => {
      const { cfg, store, gateway } = context(program);
      try {
        const bCfg = browserSettings(cfg);
        const browserFallback =
          process.env.COMPETE_DISABLE_BROWSER !== "1" &&
          bCfg.enabled &&
          bCfg.autoFallback
            ? {
                dataDir: cfg.dataDir,
                profile: opts.profile,
                headless: bCfg.headless,
                downloadAttachments: bCfg.downloadAttachments,
              }
            : undefined;
        if (opts.url) {
          if (opts.browser) {
            const doc = await fetchDocumentWithBrowser(opts.url, {
              dataDir: cfg.dataDir,
              profile: opts.profile,
              headless: bCfg.headless,
              downloadAttachments: true,
            });
            const id = store.addCompetition(normalizeUrl(doc.url), doc.title);
            const { randomUUID } = await import("node:crypto");
            store.putEvidence({
              id: randomUUID(),
              competitionId: id,
              url: doc.url,
              title: doc.title,
              text: doc.text,
              fetchedAt: new Date().toISOString(),
              kind: "entry",
            });
            const attachments = await ingestDownloadedAttachments(
              store,
              id,
              doc.downloads,
            );
            const refreshedTitle = store.competition(id).title;
            const enqueued = store.enqueue(id);
            store.recordAudit({
              competitionId: id,
              stage: "discovery",
              event: "scan_url_browser",
              actor: "browser",
              status: enqueued ? "enqueued" : "existing",
              detail: {
                url: normalizeUrl(doc.url),
                title: refreshedTitle,
                attachments,
                summary: `内置浏览器导入《${refreshedTitle}》（附件 ${attachments} 个）`,
              },
            });
            print({
              id,
              title: refreshedTitle,
              url: normalizeUrl(doc.url),
              enqueued,
              via: "browser",
              attachments,
              downloads: doc.downloads,
            });
            return;
          }
          const d = await fetchDocument(opts.url, { browserFallback });
          const id = store.addCompetition(normalizeUrl(opts.url), d.title);
          const enqueued = store.enqueue(id);
          print({ id, title: d.title, url: normalizeUrl(opts.url), enqueued });
          return;
        }
        if (opts.query && cfg.search.provider === "sources")
          throw Error(
            "当前仅监测来源列表，不支持关键词搜索；请配置 Brave 或 SearXNG",
          );
        if (cfg.search.provider === "sources")
          console.error("当前仅扫描配置的高校来源列表，不支持全网关键词搜索。");
        const started = new Date().toISOString();
        const ids = await discoverCompetitions(
          store,
          gateway,
          opts.query,
          cfg.sources,
          cfg.search,
          browserFallback,
        );
        let enqueued = 0;
        const found = ids.map((id) => {
          const c = store.competition(id);
          const added = store.enqueue(id);
          if (added) enqueued++;
          store.recordAudit({
            competitionId: id,
            stage: "discovery",
            event: "scan_discover",
            actor: cfg.search.provider,
            status: added ? "enqueued" : "existing",
            detail: {
              query: opts.query || null,
              url: c.url,
              title: c.title,
              summary: `通过 ${cfg.search.provider} 发现赛事《${c.title}》${added ? "并入队" : "（已在队列/档案）"}`,
            },
          });
          return { id, title: c.title, url: c.url };
        });
        const screen = (
          store.searches(null) as {
            query: string;
            results: string;
            searched_at: string;
            error: string | null;
          }[]
        )
          .filter((x) => x.query === SCREEN_RECORD && x.searched_at >= started)
          .at(-1);
        print({
          found,
          enqueued,
          sites: new Set(found.map((x) => siteOf(x.url))).size,
          screening: screen
            ? { ...JSON.parse(screen.results), error: screen.error }
            : null,
        });
        if (!found.length) {
          console.error(
            "没有找到结果；检查搜索服务，或使用 scan --url 导入官方公告。",
          );
          process.exitCode = 1;
        }
      } finally {
        store.close();
      }
    });

  program
    .command("list")
    .description("列出已发现赛事")
    .action(() => {
      const { store } = context(program);
      try {
        print(store.list());
      } finally {
        store.close();
      }
    });

  program
    .command("show")
    .description("查看赛事、规则、证据及检索日志")
    .argument("<competition-id>")
    .action((id) => {
      const { store } = context(program);
      try {
        print({
          competition: store.competition(id),
          evidence: store
            .evidence(id)
            .map(({ text, ...x }) => ({ ...x, excerpt: text.slice(0, 500) })),
          searches: store.searches(id),
        });
      } finally {
        store.close();
      }
    });

  program
    .command("queue")
    .description("查看持久化赛事处理队列")
    .action(() => {
      const { store } = context(program);
      try {
        print(store.queue());
      } finally {
        store.close();
      }
    });

  program
    .command("queue-history")
    .description("查看赛事的审核历史")
    .argument("<competition-id>")
    .action((id) => {
      const { store } = context(program);
      try {
        store.competition(id);
        print(store.queueReviewHistory(id));
      } finally {
        store.close();
      }
    });

  program
    .command("materials")
    .description(
      "导入你提供的资料（照片说明、实测数据、调研、个人信息等），下次生成时替换作品中的【待补充】",
    )
    .argument("<competition-id>")
    .argument("<files...>", "txt、md、docx 或 pdf 文件")
    .action(async (id: string, files: string[]) => {
      const { store } = context(program);
      try {
        store.competition(id);
        const { readSource } = await import("../competition/sources.js");
        const { randomUUID } = await import("node:crypto");
        const { resolve, basename } = await import("node:path");
        const { pathToFileURL } = await import("node:url");
        const imported = [];
        for (const file of files) {
          const path = resolve(file);
          const text = (await readSource(path)).trim();
          if (!text) throw Error(`${file} 没有可读取的文字`);
          // 以文件地址作为来源 URL，同一文件重复导入时覆盖旧内容。
          store.putEvidence({
            id: randomUUID(),
            competitionId: id,
            url: pathToFileURL(path).href,
            title: `用户提供的资料：${basename(path)}`,
            text,
            fetchedAt: new Date().toISOString(),
            kind: "user",
          });
          imported.push({ file: path, chars: text.length });
        }
        print({
          imported,
          next: `资料已导入。运行 compete enqueue ${id} --redo 后 compete work，作品会用这些资料重新生成。`,
        });
      } finally {
        store.close();
      }
    });

  program
    .command("queue-add")
    .description("手动添加公告到队列")
    .argument("<url>")
    .option("--title <title>", "手动指定名称；不指定时读取公告")
    .action(async (url, opts) => {
      const { store } = context(program);
      try {
        const link = normalizeUrl(url);
        const title = opts.title?.trim() || (await fetchDocument(link)).title;
        if (!title) throw Error("赛事名称不能为空");
        const id = store.addCompetition(link, title);
        print({ competitionId: id, enqueued: store.enqueue(id) });
      } finally {
        store.close();
      }
    });

  program
    .command("queue-edit")
    .description("修改队列中的赛事名称或公告地址")
    .argument("<competition-id>")
    .option("--title <title>", "新名称")
    .option("--url <url>", "新公告地址")
    .action((id, opts) => {
      const { store } = context(program);
      try {
        if (opts.title === undefined && opts.url === undefined)
          throw Error("请指定 --title 或 --url");
        const c = store.competition(id);
        store.updateQueue(id, opts.title ?? c.title, opts.url ?? c.url);
        print({ competitionId: id, reviewStatus: "unreviewed" });
      } finally {
        store.close();
      }
    });

  program
    .command("queue-delete")
    .description("从队列移除赛事，保留赛事档案和任务产物")
    .argument("<competition-id>")
    .action((id) => {
      const { store } = context(program);
      try {
        store.deleteQueue(id);
        print({ competitionId: id, removed: true });
      } finally {
        store.close();
      }
    });

  program
    .command("queue-review")
    .description("用评审模型审核队列，保留原文依据")
    .argument("[competition-id]")
    .option("--limit <number>", "最多审核条数", Number, 10)
    .option("--force", "重新审核已有结果")
    .action(async (id, opts) => {
      const { cfg, store, gateway } = context(program);
      try {
        const results = await screenQueue(cfg, store, gateway, {
          id,
          limit: opts.limit,
          force: !!opts.force,
          onStart: (item) => console.error(`审核：${item.title}`),
          onResult: (item, decision) =>
            store.recordAudit({
              competitionId: item.competitionId,
              stage: "screening",
              event: "queue_review",
              actor: "reviewer",
              status: decision,
              detail: {
                title: item.title,
                url: item.url,
                summary: `队列审核完成：${decision}`,
              },
            }),
          onError: (item, error) =>
            console.error(`审核失败：${item.title}\n${error}`),
        });
        print({ results });
      } finally {
        store.close();
      }
    });

  program
    .command("queue-decision")
    .description("人工设置审核结果")
    .argument("<competition-id>")
    .argument("<decision>", "valid、invalid 或 needs_review")
    .requiredOption("--reason <reason>", "人工判断理由")
    .action((id, decision, opts) => {
      const { store } = context(program);
      try {
        if (!["valid", "invalid", "needs_review"].includes(decision))
          throw Error("审核结果必须为 valid、invalid 或 needs_review");
        if (!opts.reason.trim()) throw Error("请填写判断理由");
        store.setQueueReview(id, {
          decision,
          reason: opts.reason.trim(),
          reviewer: "manual",
        });
        print({ competitionId: id, decision });
      } finally {
        store.close();
      }
    });

  program
    .command("enqueue")
    .description("将已有赛事加入队列")
    .argument("[competition-id]")
    .option("--all", "加入所有已发现赛事")
    .option("--redo", "重新加入已完成或失败的赛事")
    .action((id, opts) => {
      const { store } = context(program);
      try {
        if (!id && !opts.all) throw Error("请指定赛事 ID 或 --all");
        if (id && opts.all) throw Error("赛事 ID 和 --all 不能同时使用");
        const ids = id ? [id] : store.list().map((x) => x.id as string);
        let enqueued = 0;
        for (const item of ids) if (store.enqueue(item, !!opts.redo)) enqueued++;
        print({ enqueued });
      } finally {
        store.close();
      }
    });

  program
    .command("retry")
    .description("将失败的队列项重新加入等待队列")
    .argument("[competition-id]", "不指定时重试所有失败项")
    .action((id) => {
      const { store } = context(program);
      try {
        print({ requeued: store.retryQueue(id) });
      } finally {
        store.close();
      }
    });
}

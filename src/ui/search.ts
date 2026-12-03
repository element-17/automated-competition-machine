/**
 * 搜索服务、发现参数、高校来源列表与发现记录菜单。
 */
import * as p from "@clack/prompts";
import pc from "picocolors";
import Table from "cli-table3";
import {
  loadConfig,
  saveSearchConfig,
  timeRanges,
  type AppConfig,
} from "../core/config.js";
import { OfficialGateway } from "../core/gateway.js";
import type { Store } from "../core/store.js";
import {
  SCREEN_RECORD,
  isCompetitionCandidate,
  plannedQueries,
  siteOf,
} from "../competition/discovery.js";
import { cancelled, httpUrl, intIn } from "./shared.js";

const providerLabels: Record<string, string> = {
  brave: "Brave Search API",
  searxng: "SearXNG",
  sources: "仅高校来源列表",
};

const rangeLabels: Record<string, string> = {
  any: "不限",
  day: "一天内",
  week: "一周内",
  month: "一个月内",
  year: "一年内",
};

export function searchSummary(cfg: AppConfig, store: Store) {
  const s = cfg.search,
    lines = [
      `搜索服务：${providerLabels[s.provider]}${s.url ? `（${s.url}）` : ""}`,
    ];
  if (s.provider !== "sources")
    lines.push(
      `每个搜索词翻 ${s.pages} 页 | 时间范围 ${rangeLabels[s.timeRange]} | 语言 ${s.language || "不限"}`,
      `每次发现 ${s.queriesPerRun} 个搜索词 | 每个网站每次最多新增 ${s.perHost} 场`,
      `搜索结果评估：${s.screen ? "开启（入队前由评审模型按批初筛标题和摘要）" : "关闭"}`,
      `自定义搜索词 ${s.queries.length} 个：${s.queries.join("；") || "无"}`,
      "下次将搜索：",
      ...plannedQueries(store, s).map((q) => `  ${q}`),
    );
  lines.push(
    `高校来源列表 ${cfg.sources.length} 个：`,
    ...cfg.sources.map((x) => `  ${x}`),
  );
  return lines.join("\n");
}

async function editList(
  message: string,
  items: string[],
  validate: (v: string | undefined) => string | undefined,
  placeholder: string,
) {
  const action = await p.select({
    message,
    options: [
      { value: "add", label: "添加" },
      ...(items.length ? [{ value: "remove", label: "删除" }] : []),
      { value: "back", label: "返回" },
    ],
  });
  if (cancelled(action) || action === "back") return null;
  if (action === "add") {
    const v = await p.text({ message: "输入内容", placeholder, validate });
    if (cancelled(v)) return null;
    return items.includes(v.trim()) ? items : [...items, v.trim()];
  }
  const picked = await p.multiselect({
    message: "选择要删除的项（空格选择）",
    options: items.map((x) => ({ value: x, label: x })),
    required: false,
  });
  if (cancelled(picked)) return null;
  return items.filter((x) => !picked.includes(x));
}

function siteStats(store: Store) {
  const counts = new Map<string, number>();
  for (const c of store.list() as { url: string }[]) {
    const site = siteOf(c.url);
    counts.set(site, (counts.get(site) || 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]);
}

const screenCount = (raw: string) => {
  const x = JSON.parse(raw) as { checked: number; dropped: unknown[] };
  return `剔除 ${x.dropped.length}/${x.checked}`;
};

function history(store: Store) {
  const rows = (
    store.searches(null) as {
      query: string;
      results: string;
      searched_at: string;
      error: string | null;
    }[]
  )
    .slice(-20)
    .reverse();
  if (!rows.length) p.log.info("还没有发现记录。");
  else {
    const width = Math.min(process.stdout.columns || 100, 120);
    const table = new Table({
      head: ["时间", "搜索词 / 来源", "结果"],
      colWidths: [18, width - 42, 18],
      wordWrap: true,
    });
    for (const r of rows)
      table.push([
        r.searched_at.slice(5, 16).replace("T", " "),
        r.query,
        r.error
          ? pc.yellow(r.error.slice(0, 40))
          : r.query === SCREEN_RECORD
            ? screenCount(r.results)
            : String(JSON.parse(r.results).length),
      ]);
    console.log(table.toString());
    const last = rows.find((r) => r.query === SCREEN_RECORD && !r.error);
    const dropped: { title: string; reason: string }[] = last
      ? JSON.parse(last.results).dropped
      : [];
    if (dropped.length)
      p.note(
        dropped
          .slice(0, 15)
          .map((x) => `${x.title.slice(0, 40)}\n    ${pc.dim(x.reason)}`)
          .join("\n"),
        `最近一次评估剔除 ${dropped.length} 条`,
      );
  }
  const stats = siteStats(store);
  if (stats.length)
    p.note(
      stats
        .slice(0, 15)
        .map(([site, n]) => `${String(n).padStart(4)}  ${site}`)
        .join("\n"),
      `已收录赛事来自 ${stats.length} 个网站`,
    );
}

async function testSearch(cfg: AppConfig) {
  if (cfg.search.provider === "sources") {
    p.log.warn("当前为来源列表模式，没有全网搜索可测试。");
    return;
  }
  const q = await p.text({
    message: "测试搜索词",
    defaultValue: `${new Date().getFullYear()} 大学生 设计大赛 征集`,
    placeholder: `${new Date().getFullYear()} 大学生 设计大赛 征集`,
  });
  if (cancelled(q)) return;
  const spin = p.spinner();
  spin.start("正在搜索");
  try {
    const rs = await new OfficialGateway(cfg).search(q, {
      pages: cfg.search.pages,
      timeRange: cfg.search.timeRange,
    });
    const hits = rs.filter((r) => isCompetitionCandidate(r.title));
    spin.stop(
      `返回 ${rs.length} 条，${hits.length} 条像赛事公告，来自 ${new Set(rs.map((r) => siteOf(r.url))).size} 个网站`,
    );
    if (rs.length)
      p.note(
        rs
          .slice(0, 20)
          .map(
            (r) =>
              `${isCompetitionCandidate(r.title) ? pc.green("+") : pc.dim("-")} ${r.title}\n    ${pc.dim(siteOf(r.url))}`,
          )
          .join("\n"),
        "搜索结果（+ 会被收录）",
      );
  } catch (e) {
    spin.stop("搜索失败");
    throw e;
  }
}

export async function searchMenu(
  cfg: AppConfig,
  store: Store,
  configPath?: string,
): Promise<AppConfig> {
  p.note(searchSummary(cfg, store), "搜索设置");
  while (true) {
    const choice = await p.select({
      message: "搜索设置",
      options: [
        {
          value: "provider",
          label: "切换搜索服务",
          hint: providerLabels[cfg.search.provider],
        },
        ...(cfg.search.provider === "sources"
          ? []
          : [
              {
                value: "params",
                label: "调整搜索参数",
                hint: "页数、时间范围、每站上限",
              },
              {
                value: "queries",
                label: "自定义搜索词",
                hint: `${cfg.search.queries.length} 个`,
              },
              { value: "test", label: "测试搜索" },
            ]),
        {
          value: "sources",
          label: "高校来源列表",
          hint: `${cfg.sources.length} 个`,
        },
        { value: "history", label: "最近发现记录" },
        { value: "view", label: "查看当前设置" },
        { value: "back", label: "返回" },
      ],
    });
    if (cancelled(choice) || choice === "back") return cfg;
    try {
      let search = { ...cfg.search },
        sources = [...cfg.sources];
      if (choice === "view") {
        p.note(searchSummary(cfg, store), "搜索设置");
        continue;
      }
      if (choice === "history") {
        history(store);
        continue;
      }
      if (choice === "test") {
        await testSearch(cfg);
        continue;
      }
      if (choice === "provider") {
        const provider = await p.select({
          message: "选择搜索服务",
          initialValue: search.provider,
          options: [
            {
              value: "searxng",
              label: "SearXNG",
              hint: "自建实例，需开启 JSON 输出",
            },
            {
              value: "brave",
              label: "Brave Search API",
              hint: "需要 BRAVE_SEARCH_API_KEY",
            },
            { value: "sources", label: "仅高校来源列表", hint: "不做全网搜索" },
          ],
        });
        if (cancelled(provider)) continue;
        search.provider = provider;
        if (provider === "searxng") {
          const url = await p.text({
            message: "SearXNG 地址",
            initialValue: search.url || "http://127.0.0.1:8080",
            validate: httpUrl,
          });
          if (cancelled(url)) continue;
          search.url = url.trim();
        } else if (provider === "brave") delete search.url;
      }
      if (choice === "params") {
        const pages = await p.text({
          message: "每个搜索词翻几页（1-5）",
          initialValue: String(search.pages),
          validate: intIn(1, 5),
        });
        if (cancelled(pages)) continue;
        const timeRange = await p.select({
          message: "赛事发现的时间范围",
          initialValue: search.timeRange,
          options: timeRanges.map((x) => ({
            value: x,
            label: rangeLabels[x]!,
          })),
        });
        if (cancelled(timeRange)) continue;
        const language = await p.text({
          message: "搜索语言（留空不限，SearXNG 有效）",
          initialValue: search.language,
          defaultValue: "",
        });
        if (cancelled(language)) continue;
        const perHost = await p.text({
          message: "每个网站每次最多新增几场（1-50）",
          initialValue: String(search.perHost),
          validate: intIn(1, 50),
        });
        if (cancelled(perHost)) continue;
        const perRun = await p.text({
          message: "每次发现使用几个搜索词（1-30）",
          initialValue: String(search.queriesPerRun),
          validate: intIn(1, 30),
        });
        if (cancelled(perRun)) continue;
        const screen = await p.confirm({
          message: "入队前用模型评估搜索结果？（约每 20 条一次调用）",
          initialValue: search.screen,
        });
        if (cancelled(screen)) continue;
        search = {
          ...search,
          screen,
          pages: Number(pages),
          timeRange,
          language: language.trim(),
          perHost: Number(perHost),
          queriesPerRun: Number(perRun),
        };
      }
      if (choice === "queries") {
        const next = await editList(
          "自定义搜索词每次发现都会使用",
          search.queries,
          (v) => (v?.trim() ? undefined : "不能为空"),
          "例如：2026 大学生 摄影大赛 征稿",
        );
        if (!next) continue;
        search.queries = next;
      }
      if (choice === "sources") {
        const next = await editList(
          "高校来源列表（赛事通知列表页）",
          sources,
          httpUrl,
          "https://某高校/竞赛通知列表",
        );
        if (!next) continue;
        sources = next;
      }
      saveSearchConfig(configPath, search, sources);
      cfg = loadConfig(configPath);
      p.log.success(
        `已保存到 ${configPath || process.env.COMPETE_CONFIG || "config/config.json"}`,
      );
    } catch (e) {
      p.log.error(e instanceof Error ? e.message : String(e));
    }
  }
}

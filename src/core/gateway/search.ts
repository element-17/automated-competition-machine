/**
 * Brave Search API 与 SearXNG 分页检索实现。
 */
import type { SearchSettings } from "../config.js";
import { traceTool } from "../tracing.js";
import type { SearchOptions, SearchResult } from "../types.js";
import { normalizeQuery } from "./json.js";

async function searchPage(
  search: SearchSettings,
  queryText: string,
  page: number,
  timeRange: SearchOptions["timeRange"],
): Promise<SearchResult[]> {
  let url: URL;
  const headers: Record<string, string> = { accept: "application/json" };
  if (search.provider === "brave") {
    if (!process.env.BRAVE_SEARCH_API_KEY)
      throw Error("缺少 BRAVE_SEARCH_API_KEY；也可配置 SearXNG");
    url = new URL(
      search.url || "https://api.search.brave.com/res/v1/web/search",
    );
    url.searchParams.set("q", queryText);
    url.searchParams.set("count", "20");
    if (page > 1) url.searchParams.set("offset", String(Math.min(9, page - 1)));
    const fresh = {
      day: "pd",
      week: "pw",
      month: "pm",
      year: "py",
    } as Record<string, string>;
    if (timeRange && fresh[timeRange])
      url.searchParams.set("freshness", fresh[timeRange]);
    headers["X-Subscription-Token"] = process.env.BRAVE_SEARCH_API_KEY;
  } else {
    if (!search.url) throw Error("SearXNG 缺少 search.url");
    url = new URL(
      "search",
      search.url.endsWith("/") ? search.url : `${search.url}/`,
    );
    url.searchParams.set("q", queryText);
    url.searchParams.set("format", "json");
    url.searchParams.set("pageno", String(page));
    if (search.language) url.searchParams.set("language", search.language);
    if (timeRange && timeRange !== "any")
      url.searchParams.set("time_range", timeRange);
  }
  const res = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok)
    throw Error(
      search.provider === "searxng" && res.status === 403
        ? "SearXNG 拒绝 JSON 请求 (403)；请在 settings.yml 的 search.formats 中加入 json"
        : `搜索服务失败 (${res.status})`,
    );
  const json = (await res.json()) as any;
  const results =
    search.provider === "brave" ? json.web?.results : json.results;
  if (!Array.isArray(results)) throw Error("搜索服务没有返回有效结果");
  if (
    !results.length &&
    page === 1 &&
    Array.isArray(json.unresponsive_engines) &&
    json.unresponsive_engines.length
  )
    throw Error(
      `SearXNG 引擎均无结果：${json.unresponsive_engines.map((x: unknown) => (Array.isArray(x) ? x.join(" ") : String(x))).join("；")}`,
    );
  return results
    .filter((x: any) => typeof x.url === "string")
    .map((x: any) => ({
      url: x.url,
      title: String(x.title || x.url),
      snippet: String(x.description || x.content || ""),
    }));
}

/** 未传 options 时只取一页且不限时间，供研究往届资料使用；赛事发现会传入配置的页数和时间范围。 */
export async function searchWeb(
  search: SearchSettings,
  rawQuery: string,
  options: SearchOptions = {},
): Promise<SearchResult[]> {
  if (search.provider === "sources")
    throw Error("来源列表模式未配置全网关键词搜索");
  // 模型偶尔把整段方案正文当查询词；截成关键词片段既省配额也更容易有结果。
  const queryText = normalizeQuery(rawQuery);
  if (!queryText) throw Error("搜索词为空");
  const pages = options.pages ?? 1,
    timeRange = options.timeRange ?? "any";
  const found: SearchResult[] = [];
  for (let page = 1; page <= pages; page++) {
    let batch: SearchResult[];
    try {
      batch = await traceTool(
        `${search.provider} 搜索`,
        { provider: search.provider, page, timeRange },
        { query: queryText, page, timeRange },
        () => searchPage(search, queryText, page, timeRange),
        (value) => value.map((x) => `${x.title} ${x.url}`).join("\n"),
      );
    } catch (e) {
      if (page === 1) throw e;
      break;
    }
    const fresh = batch.filter((x) => !found.some((y) => y.url === x.url));
    found.push(...fresh);
    if (!fresh.length) break;
  }
  return found;
}

import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Store } from "../core/store.js";
import { leaseOwner, trackLeaseOnExit } from "../core/store.js";
import type { ModelGateway } from "../core/types.js";
import type { AppConfig } from "../core/config.js";
import { fetchDocument, saveSource } from "./sources.js";
import type { BrowserFetchOptions } from "./browser-fetcher.js";
import { parseJSON } from "../core/gateway.js";
import { modelLabel } from "../agents/models.js";
import { guards } from "../agents/prompts.js";
import { assessWinnability } from "./winnability.js";

const Verdict = z.object({
  decision: z.enum(["valid", "invalid", "needs_review"]),
  reason: z.string().min(1),
  deadline: z.string().nullable().default(null),
  source_url: z.string().nullable().default(null),
  quote: z.string().nullable().default(null),
});
type Entry = {
  competitionId: string;
  title: string;
  url: string;
  state: string;
  reviewStatus: string;
};
const normalize = (s: string) => s.replace(/\s+/g, " ").trim();
export const todayChina = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

/** 读取来源与相关公告链接，再用第二模型判断；证据不足的一律保留待确认。 */
export async function screenOne(
  cfg: AppConfig,
  store: Store,
  gateway: ModelGateway,
  item: Entry,
) {
  const browserCfg = (cfg as any).browser as
    | { enabled?: boolean; autoFallback?: boolean; headless?: boolean }
    | undefined;
  const browserFallback: BrowserFetchOptions | undefined =
    process.env.COMPETE_DISABLE_BROWSER !== "1" &&
    browserCfg?.enabled &&
    browserCfg?.autoFallback !== false
      ? {
          dataDir: cfg.dataDir,
          headless: browserCfg.headless ?? true,
        }
      : undefined;
  let page;
  try {
    page = await fetchDocument(item.url, { browserFallback });
  } catch (e) {
    store.sourceAttempt(
      item.competitionId,
      item.url,
      "queue_review",
      e instanceof Error ? e.message : String(e),
    );
    throw e;
  }
  store.putEvidence({
    id: randomUUID(),
    competitionId: item.competitionId,
    url: page.url,
    title: page.title,
    text: page.text,
    fetchedAt: new Date().toISOString(),
    kind: "queue_review",
  });
  store.sourceAttempt(item.competitionId, item.url, "queue_review");
  const links = page.links
    .filter(
      (x) =>
        /报名|参赛|赛事通知|竞赛通知|章程|规程|赛题|附件/.test(x.title) &&
        !/上一篇|下一篇|上一条|下一条|返回列表/.test(x.title),
    )
    .slice(0, 2);
  const linked = await Promise.all(
    links.map((x) =>
      saveSource(
        store,
        item.competitionId,
        x.url,
        "queue_review_link",
        x.title,
        { browserFallback },
      ).catch(() => null),
    ),
  );
  // 纳入此前已通过浏览器下载并解析入库的官方 PDF/DOCX 附件（如 SPA 官网的参赛简章），避免审核漏看核心规则。
  const savedAttachments = store
    .evidence(item.competitionId)
    .filter((e) => e.kind === "attachment")
    .slice(0, 2);
  const evidence = [page, ...linked.filter((x) => x !== null), ...savedAttachments].map(
    ({ url, title, text }) => ({ url, title, text: text.slice(0, 16000) }),
  );
  const prompt = `${guards.webpage}
任务：赛事资格审核。判断候选是否为当前仍有机会报名或提交作品的高校赛事。获奖公示、结果新闻、宣传报道、竞赛目录、过期比赛标 invalid；没有明确截止日期、未开放报名、资格不明、规则冲突、公告未覆盖本届等标 needs_review；仅有明确当前赛事和未来报名或提交截止日期才可标 valid。仅依据给定原文，不得猜测日期和资格。本次时间是北京时间 ${todayChina()}；用户资料 ${JSON.stringify(cfg.profile)}。只输出 JSON {"decision":"valid|invalid|needs_review","reason":"简述原因","deadline":"YYYY-MM-DD或null","source_url":"来源URL或null","quote":"支持判断的来源原文或null"}。quote 必须逐字来自 source_url 正文，valid 必须引用包含报名或作品提交截止日期的原文；若只看到赛事举办或决赛日期，不等于报名截止。赛事名称 ${item.title}\n来源 ${JSON.stringify(evidence)}`;
  const verdict = Verdict.parse(
    parseJSON(await gateway.generate("reviewer", prompt)),
  );
  const proof =
    verdict.quote &&
    verdict.source_url &&
    verdict.quote.trim().length >= 5 &&
    evidence.some(
      (e) =>
        e.url === verdict.source_url &&
        normalize(e.text).includes(normalize(verdict.quote!)),
    );
  if (!proof && verdict.decision !== "needs_review") {
    verdict.decision = "needs_review";
    verdict.reason = `模型判断缺少可逐字核对的来源：${verdict.reason}`;
    verdict.quote = null;
    verdict.source_url = null;
  }
  const deadline =
    verdict.deadline &&
    /^\d{4}-\d{2}-\d{2}$/.test(verdict.deadline) &&
    !Number.isNaN(Date.parse(`${verdict.deadline}T00:00:00Z`))
      ? verdict.deadline
      : null;
  if (verdict.decision === "valid") {
    // 引用认可词表：报名/投稿/提交之外，“截稿时间/截稿日期/征稿截止”同样表明这是提交截止日。
    // 日期一致性：允许引用用中文写法（2026年12月15日）与 deadline（2026-12-15）等值。
    const quoteText = verdict.quote || "";
    const nums = quoteText.match(/\d+/g)?.map(Number) || [];
    const cnDate = deadline
      ? `${deadline.slice(0, 4)}年${Number(deadline.slice(5, 7))}月${Number(deadline.slice(8, 10))}日`
      : "";
    const dateMatches = !!deadline &&
      (deadline.split("-").every((n) => nums.includes(Number(n))) ||
        (cnDate && quoteText.includes(cnDate)));
    if (
      !deadline ||
      !dateMatches ||
      !/报名|投稿|截稿|作品.{0,6}(?:提交|征集|截止)|提交.{0,5}作品|(?:提交|征集|竞赛|比赛|参赛).{0,5}截止|截止(?:时间|日期)|征文.{0,6}止/.test(quoteText) ||
      /开始前|尚未开放|未开放报名/.test(verdict.reason)
    ) {
      verdict.decision = "needs_review";
      verdict.reason = `报名或作品提交截止日期缺少可核对的原文，或尚未开放报名：${verdict.reason}`;
    } else if (deadline < todayChina()) {
      verdict.decision = "invalid";
      verdict.reason = `报名或作品提交截止日期 ${deadline} 已过；${verdict.reason}`;
    } else if (deadline === todayChina()) {
      verdict.decision = "needs_review";
      verdict.reason = `截止日期是今天，请核实具体时刻：${verdict.reason}`;
    } else {
      // 前置可行性与赛道可胜率评估：发现封闭外部平台作品ID/纯手写扫描/实物邮寄等硬阻塞时，提前转待人工确认。
      const win = assessWinnability(
        item.title,
        evidence.map((e) => e.text).join("\n"),
        cfg.profile,
      );
      if (win.tier === "blocked") {
        verdict.decision = "needs_review";
        verdict.reason = `前置可行性拦截（${win.hardBlockers.join("；")}），已转人工确认避免空耗制作额度；原判断：${verdict.reason}`;
      } else {
        verdict.reason = `[可胜率 ${win.score}/100·${win.tier}] ${verdict.reason}`;
      }
    }
  }
  const review = {
    decision: verdict.decision,
    reason: verdict.reason,
    sourceUrl: verdict.source_url,
    quote: verdict.quote,
    deadline,
    reviewer: modelLabel(cfg, "reviewer"),
  };
  store.setQueueReview(item.competitionId, review, {
    url: item.url,
    title: item.title,
  });
  return review;
}

/** 使用与队列处理共享的租约，避免多进程重复审查或同时处理。 */
export async function screenQueue(
  cfg: AppConfig,
  store: Store,
  gateway: ModelGateway,
  options: {
    limit: number;
    id?: string;
    force?: boolean;
    onStart?: (item: Entry) => void;
    onResult?: (item: Entry, decision: string) => void;
    onError?: (item: Entry, error: string) => void;
  },
) {
  if (!Number.isInteger(options.limit) || options.limit < 1)
    throw Error("审核数量必须为正整数");
  const owner = leaseOwner(),
    lease = 300_000;
  store.acquireWorker(owner, lease);
  const heartbeat = setInterval(() => {
    try {
      store.heartbeatWorker(owner, lease);
    } catch {
      // 忽略单次心跳失败（库关闭或短暂锁竞争）；租约到期后由下次心跳或新进程接管
    }
  }, 15_000);
  heartbeat.unref();
  const detach = trackLeaseOnExit(() => {
    clearInterval(heartbeat);
    store.releaseWorker(owner);
  });
  const results: { competitionId: string; decision: string; reason: string }[] =
    [];
  try {
    store.expireQueueReviews(todayChina());
    const items = store.queueReviewCandidates(
      options.limit,
      options.id,
      options.force,
    ) as Entry[];
    for (const item of items) {
      options.onStart?.(item);
      try {
        const review = await screenOne(cfg, store, gateway, item);
        results.push({
          competitionId: item.competitionId,
          decision: review.decision,
          reason: review.reason,
        });
        options.onResult?.(item, review.decision);
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        options.onError?.(item, message);
        try {
          store.setQueueReview(
            item.competitionId,
            {
              decision: "needs_review",
              reason: `自动审核失败：${message}`,
              reviewer: modelLabel(cfg, "reviewer"),
            },
            { url: item.url, title: item.title },
          );
        } catch {
          // 队列项可能已被并发删除或数据库短暂不可用；保留下方结果上报并继续处理剩余队列
        }
        results.push({
          competitionId: item.competitionId,
          decision: "needs_review",
          reason: message,
        });
        options.onResult?.(item, "needs_review");
      }
    }
    return results;
  } finally {
    detach();
  }
}

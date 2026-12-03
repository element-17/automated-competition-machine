/**
 * 赛事研究 LangGraph：采集公告与附件、多轮追查、可选外部研究运行时、规则抽取核验与研究报告撰写。
 */
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";
import { executionSettings, type AppConfig } from "../core/config.js";
import { parseJSON } from "../core/gateway.js";
import { isJobControlError } from "../core/job-control.js";
import { saveJobProgress } from "../core/job-progress.js";
import type { Store } from "../core/store.js";
import { Brief, type ModelGateway } from "../core/types.js";
import { modelLabel, resolveAgent } from "../agents/models.js";
import {
  fetchDocumentWithBrowser,
  ingestDownloadedAttachments,
  type BrowserFetchOptions,
} from "../competition/browser-fetcher.js";
import {
  fetchDocument,
  saveSource,
  saveSourceBestEffort,
  searchLogged,
} from "../competition/sources.js";
import { cleanSearchTitle } from "./formats.js";
import { Guard, budgetError } from "./shared.js";

export const WorkflowState = Annotation.Root({
  jobId: Annotation<string>,
  competitionId: Annotation<string>,
  sourcePath: Annotation<string>,
  targetLanguage: Annotation<string>,
  instructions: Annotation<string>,
  format: Annotation<string>,
  draft: Annotation<string>,
  finalText: Annotation<string>,
  report: Annotation<string>,
  outputPath: Annotation<string>,
});

export type WorkflowStateData = typeof WorkflowState.State;

export function workflowJobDir(cfg: AppConfig, id: string) {
  return join(cfg.dataDir, "jobs", id);
}

export async function saveWorkflowArtifact(
  cfg: AppConfig,
  store: Store,
  id: string,
  name: string,
  content: string,
  kind: string,
  model: string | null,
) {
  await mkdir(workflowJobDir(cfg, id), { recursive: true });
  const p = join(workflowJobDir(cfg, id), name);
  await writeFile(p, content, "utf8");
  store.artifact(id, kind, p, model);
  return p;
}

export function researchGraph(
  cfg: AppConfig,
  store: Store,
  gateway: ModelGateway,
) {
  const builder = new StateGraph(WorkflowState)
    .addNode("collect", async (s: WorkflowStateData) => {
      const c = store.competition(s.competitionId);
      const browserCfg = (cfg as any).browser as
        | {
            enabled?: boolean;
            autoFallback?: boolean;
            downloadAttachments?: boolean;
            headless?: boolean;
          }
        | undefined;
      const browserFallback: BrowserFetchOptions | undefined =
        process.env.COMPETE_DISABLE_BROWSER !== "1" &&
        browserCfg?.enabled &&
        browserCfg?.autoFallback !== false
          ? {
              dataDir: cfg.dataDir,
              headless: browserCfg.headless ?? true,
              downloadDir: join(cfg.dataDir, "attachments", s.competitionId),
              downloadAttachments: browserCfg.downloadAttachments !== false,
            }
          : undefined;
      let entryViaHttpOk = false;
      try {
        await saveSource(store, s.competitionId, c.url, "entry", undefined, {
          browserFallback,
        });
        entryViaHttpOk = true;
      } catch (e) {
        store.sourceAttempt(
          s.competitionId,
          c.url,
          "entry",
          e instanceof Error ? e.message : String(e),
        );
      }
      // 启用内置浏览器附件抓取时，用无头浏览器补抓入口页的动态下载按钮与附件。
      if (browserFallback?.downloadAttachments) {
        try {
          const rendered = await fetchDocumentWithBrowser(c.url, browserFallback);
          if (!entryViaHttpOk) {
            store.putEvidence({
              id: randomUUID(),
              competitionId: s.competitionId,
              url: rendered.url,
              title: rendered.title,
              text: rendered.text,
              fetchedAt: new Date().toISOString(),
              kind: "entry",
            });
          }
          if (rendered.downloads.length) {
            await ingestDownloadedAttachments(
              store,
              s.competitionId,
              rendered.downloads,
            );
          }
        } catch {
          // 浏览器附件补抓失败不阻断常规搜索与规则分析
        }
      }
      const collectTitle = cleanSearchTitle(c.title);
      const queries = [
        `${collectTitle} 比赛 通知 规程 参赛要求`,
        `${collectTitle} 往届 获奖名单 作品`,
        `${collectTitle} 获奖作品 展示 作者 学校`,
      ];
      const results = await Promise.all(
        queries.map((q) => searchLogged(store, gateway, s.competitionId, q)),
      );
      await Promise.all(
        results.flatMap((group) =>
          group
            .slice(0, 3)
            .map((r) =>
              saveSourceBestEffort(
                store,
                s.competitionId,
                r.url,
                "search",
                r.title,
              ),
            ),
        ),
      );
      // 查找赛事页面中真实存在的附件或历届链接，控制数量。
      try {
        const page = await fetchDocument(c.url);
        for (const link of page.links
          .filter((x) =>
            /附件|规程|往届|获奖|作品|提交|通知|原文|赛题|下载|模板/.test(
              x.title,
            ),
          )
          .slice(0, 8))
          await saveSourceBestEffort(
            store,
            s.competitionId,
            link.url,
            "linked",
            link.title,
          );
      } catch (e) {
        await saveWorkflowArtifact(
          cfg,
          store,
          s.jobId,
          "entry-fetch-error.json",
          JSON.stringify(
            {
              error: e instanceof Error ? e.message : String(e),
              continued: true,
            },
            null,
            2,
          ),
          "source_error",
          null,
        );
      }
      return {};
    })
    .addNode("followup", async (s: WorkflowStateData) => {
      const c = store.competition(s.competitionId);
      const used = new Set(
        (store.searches(s.competitionId) as { query: string }[]).map(
          (x) => x.query,
        ),
      );
      // 追查公开的往届一等奖/优秀作品展示、高校报道、开源代码与评分细则，不再空耗在电商平台。
      const searchTitle = cleanSearchTitle(c.title);
      const showcaseQueries = [
        `${searchTitle} 往届 一等奖 作品 展示`,
        `${searchTitle} 获奖作品 源码 OR 论文 OR 答辩`,
        `${searchTitle} 评分标准 评审细则`,
      ];
      for (const q of showcaseQueries)
        if (!used.has(q)) {
          used.add(q);
          await searchLogged(store, gateway, s.competitionId, q);
        }
      for (
        let round = 1;
        round <= executionSettings(cfg).researchRounds;
        round++
      ) {
        const progress = {
          stage: "research",
          action: "沿来源缺口继续检索",
          round,
          maxRounds: executionSettings(cfg).researchRounds,
        };
        if (gateway.reportProgress) await gateway.reportProgress(progress);
        else await saveJobProgress(cfg.dataDir, s.jobId, progress);
        const evidence = store
          .evidence(s.competitionId)
          .map((e) => ({
            url: e.url,
            title: e.title,
            text: e.text.slice(0, 8000),
          }));
        let raw: string;
        try {
          raw = await gateway.generate(
            "writer",
            `${Guard}\n根据以下证据提出最多三个具体的后续搜索词，用于寻找往届作品、获奖团队、评分细则、开源实现或原始规则附件。当前第 ${round} 轮，已经搜索 ${JSON.stringify([...used])}，不要重复。沿获奖名单→作品名称/作者→高校官网报道/公开代码仓库/作品展示页追查，有确切名称或团队线索时必须追查其作品；找不到线索时搜索往届获奖名单与评分标准。只输出 JSON 字符串数组，不要虚构名称；若已无必要的查询输出空数组。赛事：${c.title}\n证据：${JSON.stringify(evidence)}`,
            "research",
          );
        } catch (e) {
          if (isJobControlError(e) || budgetError(e)) throw e;
          await saveWorkflowArtifact(
            cfg,
            store,
            s.jobId,
            `followup-error-${round}.json`,
            JSON.stringify(
              {
                error: e instanceof Error ? e.message : String(e),
                continued: true,
              },
              null,
              2,
            ),
            "research_error",
            null,
          );
          break;
        }
        let parsed: unknown;
        try {
          parsed = parseJSON(raw);
        } catch {
          await saveWorkflowArtifact(
            cfg,
            store,
            s.jobId,
            `followup-invalid-${round}.json`,
            JSON.stringify({ response: raw, continued: true }, null, 2),
            "research_error",
            null,
          );
          break;
        }
        if (
          !Array.isArray(parsed) ||
          !parsed.every((x) => typeof x === "string")
        ) {
          await saveWorkflowArtifact(
            cfg,
            store,
            s.jobId,
            `followup-invalid-${round}.json`,
            JSON.stringify({ response: raw, continued: true }, null, 2),
            "research_error",
            null,
          );
          break;
        }
        const queries = parsed
          .filter((x) => x.trim() && !used.has(x))
          .slice(0, 3);
        if (!queries.length) break;
        queries.forEach((q) => used.add(q));
        const results = await Promise.all(
          queries.map((q) => searchLogged(store, gateway, s.competitionId, q)),
        );
        await Promise.all(
          results.flatMap((group) =>
            group
              .slice(0, 2)
              .map((r) =>
                saveSourceBestEffort(
                  store,
                  s.competitionId,
                  r.url,
                  "followup",
                  r.title,
                ),
              ),
          ),
        );
      }
      return {};
    })
    .addNode("agentResearch", async (s: WorkflowStateData) => {
      if (!gateway.investigate || !resolveAgent(cfg, "research").enabled)
        return {};
      const c = store.competition(s.competitionId);
      const evidence = store
        .evidence(s.competitionId)
        .map((e) => ({
          url: e.url,
          title: e.title,
          text: e.text.slice(0, 5000),
        }));
      try {
        const result = await gateway.investigate(
          `${Guard}\n自主研究 ${c.title} 的往届获奖名单、作品名称和作者，再沿学校报道、团队页面追查公开的完整作品或演示。每一步用搜索与页面验证，不得编造。仅输出 JSON {"urls":[{"url":"https://...","title":"..."}],"missing":["..."]}，只填实际访问过的 URL，最多 10 个。已有证据：${JSON.stringify(evidence)}`,
        );
        await saveWorkflowArtifact(
          cfg,
          store,
          s.jobId,
          "claude-research.json",
          JSON.stringify(
            { sessionId: result.sessionId, result: result.text },
            null,
            2,
          ),
          "research_agent",
          modelLabel(cfg, "research"),
        );
        const parsed = parseJSON(result.text) as any;
        if (!Array.isArray(parsed?.urls))
          throw Error("研究 Agent 未返回可验证的来源列表");
        await Promise.all(
          parsed.urls
            .slice(0, 10)
            .filter((x: any) => typeof x?.url === "string")
            .map((x: any) =>
              saveSourceBestEffort(
                store,
                s.competitionId,
                x.url,
                "agent_research",
                typeof x.title === "string" ? x.title : undefined,
              ),
            ),
        );
      } catch (e) {
        if (isJobControlError(e) || budgetError(e)) throw e;
        await saveWorkflowArtifact(
          cfg,
          store,
          s.jobId,
          "research-agent-error.json",
          JSON.stringify(
            {
              error: e instanceof Error ? e.message : String(e),
              continued: true,
            },
            null,
            2,
          ),
          "research_agent_error",
          null,
        );
      }
      return {};
    })
    .addNode("analyze", async (s: WorkflowStateData) => {
      const c = store.competition(s.competitionId);
      const byUrl = new Map<
        string,
        typeof store extends { evidence: (id: string) => (infer E)[] } ? E : never
      >();
      for (const e of store.evidence(s.competitionId)) {
        const prev = byUrl.get(e.url);
        if (!prev || e.text.length > prev.text.length) byUrl.set(e.url, e);
      }
      const sources = [...byUrl.values()].map((e) => ({
        url: e.url,
        title: e.title,
        kind: e.kind,
        text: e.text.slice(
          0,
          e.kind === "entry" ||
            e.kind === "user" ||
            /\.pdf(\?|$)/i.test(e.url)
            ? 45000
            : 18000,
        ),
      }));
      const prompt = `${Guard}\n读取来源并只输出一个 JSON 对象，字段必须为 title, edition, eligibility, deadline, ai_rules, scoring, deliverables, requires_idea, missing, citations, research。未知值用 null，不要猜测；冲突与未知记在 missing。deliverables 是数组，每项包含 type, quantity, formats(数组), limits(数组), naming, attachments(数组), submission, official_template；没有明确规定的项用 null 或空数组；不要制定模板。deliverables 只收录需要产出提交文件的参赛作品（论文、方案、设计、译文等）；线上报名、问卷填报、注册缴费这类流程性事项不是交付物，不要列入，也不要把“报名信息表”当成交付物。若赛事包含多个互斥赛道/组别/专项主题（如“主体赛事 vs 揭榜挂帅专项赛”“图片类 vs 视频类”“小说 vs 散文”“多个定向主题专项”），只选取唯一一个最适合参赛者、可用文档/PPT/图片/软件完整交付且每一项必交材料在来源中都有明确文件格式（如 JPG/PNG/PDF/DOCX/PPTX/ZIP/HTML 等）的赛道或专项收录其初赛必需交付物（避开纯视频/音频/实物/手写赛道，以及含格式未写明的文档/附件的专项，并在 missing 中注明已选赛道）；不要收录仅在特殊例外条件下才提交的文件（如“仅非首次参赛项目”“仅申请减员/退赛/申诉时”）。citations 为数组，每项包含 field、url、quote，其中 quote 必须逐字摘自该 url 的来源正文；每项已知规则尽量提供引用。research 必须为 {past_winners:[],past_works:[],judging:[],missing:[],benchmark:{winning_patterns:[],judge_preferences:[],overused_topics:[],differentiator_angles:[]}}，前三项为 {url,quote,title} 数组；仅当找到真实获奖名单时填 past_winners，仅找到实际公开作品、代码或展示时填 past_works，仅有奖项或标题不足以证明完整作品；评分依据填 judging。benchmark 仅基于实际抓取的评分细则和往届线索提炼抽象的评委偏好、高分结构特征、常见扎堆/饱和题材与差异化切入角度（不抄袭具体项目正文，没有依据的数组留空）。quote 必须逐字来自该 URL 正文；未找到就留空，不要猜测。requires_idea 对翻译等给定材料的任务为 false，不确定为 null。赛事：${c.title}\n用户情况：${JSON.stringify(cfg.profile)}\n来源：${JSON.stringify(sources)}`;
      let candidate = parseJSON(
        await gateway.generate("writer", prompt, "research"),
      );
      let parsed = Brief.safeParse(candidate);
      if (!parsed.success) {
        candidate = parseJSON(
          await gateway.generate(
            "writer",
            `${Guard}\n上一份规则档案不符合指定 JSON 字段类型。请只修复结构和字段类型，不增加未证实事实；eligibility、deadline、ai_rules、scoring、edition 必须是字符串或 null，deliverables 的 type 必须是字符串。返回完整 JSON 对象。\n校验问题：${JSON.stringify(parsed.error.issues)}\n原始档案：${JSON.stringify(candidate)}`,
            "research",
          ),
        );
        parsed = Brief.safeParse(candidate);
      }
      if (!parsed.success) throw parsed.error;
      const brief = parsed.data;
      if (
        brief.deliverables.some((item) =>
          /征文|论文|essay|paper|article/i.test(item.type),
        )
      )
        brief.requires_idea = true;
      const known = store.evidence(s.competitionId);
      const normalized = (x: string) => x.replace(/\s+/g, " ").trim();
      const valid = brief.citations.filter((citation) =>
        known.some(
          (e) =>
            e.url === citation.url &&
            citation.quote.trim().length > 0 &&
            normalized(e.text).includes(normalized(citation.quote)),
        ),
      );
      if (valid.length !== brief.citations.length)
        brief.missing.push("部分引用无法在实际来源正文中核对，已剔除");
      brief.citations = valid;
      for (const key of ["past_winners", "past_works", "judging"] as const) {
        const before = brief.research[key].length;
        brief.research[key] = brief.research[key].filter((proof) =>
          known.some(
            (e) =>
              e.url === proof.url &&
              proof.quote.trim().length >= 5 &&
              normalized(e.text).includes(normalized(proof.quote)),
          ),
        );
        if (before !== brief.research[key].length)
          brief.research.missing.push(`${key} 部分证据无法逐字核对，已剔除`);
      }
      // 同一赛事可能多轮分析：缺口按语义去重后写回，避免提示词里堆出十条相同内容。
      const missingGaps: string[] = [];
      if (!brief.research.past_winners.length)
        missingGaps.push("尚未找到可核对的往届获奖名单");
      if (!brief.research.past_works.length)
        missingGaps.push("尚未找到可核对的往届完整作品或展示；不能判断创新性");
      if (!brief.research.judging.length)
        missingGaps.push("尚未找到可核对的评分细则");
      if (gateway.canSearch === false)
        missingGaps.push(
          "未配置全网关键词搜索，往届作品与相似方案检索范围受限",
        );
      brief.research.missing = [
        ...new Set([...brief.research.missing, ...missingGaps]),
      ];
      for (const field of ["eligibility", "deadline", "ai_rules", "scoring"])
        if (
          brief[field as keyof typeof brief] &&
          !valid.some((x) => x.field === field)
        )
          brief.missing.push(`${field} 缺少可核对的原文引用`);
      store.setBrief(s.competitionId, brief);
      await saveWorkflowArtifact(
        cfg,
        store,
        s.jobId,
        "research-coverage.json",
        JSON.stringify(
          {
            coverage: brief.research,
            searches: store.searches(s.competitionId),
            source_attempts: store.sourceAttempts(s.competitionId),
          },
          null,
          2,
        ),
        "research_coverage",
        null,
      );
      return {};
    })
    .addNode("writeReport", async (s: WorkflowStateData) => {
      const c = store.competition(s.competitionId);
      const evidence = store
        .evidence(s.competitionId)
        .map(({ url, title, kind, text }) => ({
          url,
          title,
          kind,
          excerpt: text.slice(0, 12000),
        }));
      const searches = store.searches(s.competitionId);
      const report = await gateway.generate(
        "writer",
        `${Guard}\n依据以下数据撰写中文赛事研究报告。对每项可核实事实标注来源 URL。明确区分当届规则、历届获奖名单与公开完整作品；如果证据不足或无公开作品，明确说明，不得推断其不存在或捏造。指出资格、截止日期、评分、AI规则、交付要求、冲突及资料缺口。\n档案：${JSON.stringify(c.brief)}\n证据：${JSON.stringify(evidence)}\n检索记录：${JSON.stringify(searches)}\n来源访问记录：${JSON.stringify(store.sourceAttempts(s.competitionId))}`,
      );
      const path = await saveWorkflowArtifact(
        cfg,
        store,
        s.jobId,
        "research.md",
        report,
        "research_report",
        modelLabel(cfg, "writer"),
      );
      return { report, outputPath: path };
    })
    .addEdge(START, "collect")
    .addEdge("collect", "followup")
    .addEdge("followup", "agentResearch")
    .addEdge("agentResearch", "analyze")
    .addEdge("analyze", "writeReport")
    .addEdge("writeReport", END);
  const saver = SqliteSaver.fromConnString(
    join(cfg.dataDir, "checkpoints.sqlite"),
  );
  return { graph: builder.compile({ checkpointer: saver }), saver };
}

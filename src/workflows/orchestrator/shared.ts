/**
 * 中心调度共享类型、常量、格式识别、交付物筛选与路径/进度辅助。
 */
import { join } from "node:path";
import { z } from "zod";
import type { AppConfig } from "../../core/config.js";
import { assertJobCanRun } from "../../core/job-control.js";
import { saveJobProgress, type JobProgress } from "../../core/job-progress.js";
import type { Store } from "../../core/store.js";
import type { Brief, ModelGateway } from "../../core/types.js";
import type { AgentName } from "../../agents/prompts.js";
import type { ProjectSpec } from "../project-spec.js";
import {
  Idea,
  contents,
  errorHead,
  type DeliverableResult,
} from "../shared.js";
import { taskInputHash, type TaskReceipt } from "../task-receipts.js";
import type { Plan, PlanTask } from "./plan.js";
import type { Verdict } from "./verify.js";

export const Original = z.object({
  url: z.string().nullable(),
  text: z.string().nullable(),
  reason: z.string(),
});

export const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** 预算耗尽、模型接口失败或编码运行时明确返回 401/403/404 模型不可用时中止任务，保留检查点，修复后可恢复；其余错误在任务内处理。 */
export const fatal = (m: string) =>
  /预算|上限|调用失败/.test(errorHead(m)) ||
  /(?:Codex|OpenCode|Claude Code)\s*Agent\s*失败.*(?:status\s*(?:401|403|404)|not supported|unauthorized|invalid_api_key|model_not_found)/i.test(
    m,
  );

export class Blocked extends Error {
  detail?: { draftPath?: string };
}

export const artifactKinds = [
  "document",
  "translation",
  "slides",
  "spreadsheet",
  "image",
  "software",
] as const;
export type ArtifactKind = (typeof artifactKinds)[number];

/** 每种产物可制作的格式和固定的执行 Agent；路由不由模型临场决定。 */
export const kindFormats: Record<ArtifactKind, readonly string[]> = {
  document: ["docx", "pdf", "md", "txt"],
  translation: ["docx", "pdf", "md", "txt"],
  slides: ["pptx"],
  spreadsheet: ["xlsx"],
  image: ["png", "jpg"],
  software: ["zip", "html"],
};

export const executors: Record<ArtifactKind, AgentName> = {
  document: "writer",
  translation: "writer",
  slides: "writer",
  spreadsheet: "writer",
  image: "image",
  software: "coder",
};

/** 默认值；每个任务的实际上限从 execution.productionRounds 读取。 */
export const maxRounds = 4;

export const normFormat = (x: string) => {
  const f = x.toLowerCase().trim().replace(/^\./, "");
  return f === "jpeg" ? "jpg" : f;
};

/** 可选创作 brief；按媒介取用，不扩展为逐项验收合同。 */
export function strategyPrompt(selection: unknown, kind?: ArtifactKind): string {
  if (!selection || typeof selection !== "object" || kind === "translation") return "";
  const selected = selection as Record<string, unknown>;
  const value = selected.strategy;
  const strings = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()) : [];
  const risks = strings(selected.similarity_risks).slice(0, 3).map((v) => v.slice(0, 300));
  const suggestions = risks.length
    ? `\n选题改进建议（供创作参考，不单独要求证明或触发返工）：${JSON.stringify(risks)}\n`
    : "";
  if (!value || typeof value !== "object") return suggestions;
  const strategy = value as Record<string, unknown>;
  const brief = {
    problem: strategy.problem,
    audience: strategy.audience,
    mechanism: strategy.mechanism,
    differentiators: strings(strategy.differentiators).slice(0, 3),
    constraints: strings(strategy.tradeoffs).slice(0, 3),
  };
  const media = {
    document: "正文用具体论证或叙事展开核心问题和机制。",
    translation: "忠实翻译原文。",
    slides: "幻灯片用适合讲解的结构、图示和实例表达。",
    spreadsheet: "表格用与官方栏目一致的表头和逐行真实数据表达，可直接汇总核对。",
    image: "图片通过主体、部件关系和使用场景表达，不强塞文字或多格。",
    software: "软件把核心机制落实为可运行的输入处理输出与交互。",
  };
  return `${suggestions}\n创作 brief：${JSON.stringify(brief)}\n${kind ? media[kind] : "按各交付物的媒介和用途取用。"}最多突出2-3个特色，不要求每份说明、附表都覆盖所有字段；翻译忠实原文，官方模板保持固定字段。事实和实测结果必须有真实资料支持，验证计划不得写成已完成实验。\n`;
}

/** 无固定作品模板：优先使用比赛指定的可制作格式；其余显式列入缺口。 */
export function deliveryFormat(
  type: string,
  formats: string[],
): {
  format: string | null;
  kind: "text" | "slides" | "software" | "image" | null;
} {
  const f = formats.map((x) => x.toLowerCase().replace(/^\./, ""));
  const joined = (f.length ? f : [type.toLowerCase()]).join(" ");
  const software =
    /软件|代码|源码|网页|网站|程序|prototype|software|source code|web\s*app/i.test(
      type,
    );
  if (software && /\bzip\b/.test(joined))
    return { format: "zip", kind: "software" };
  if (software && /\bhtml?\b/.test(joined))
    return { format: "html", kind: "software" };
  if (software) return { format: null, kind: null };
  const textOnly =
    /翻译|译文|译稿|translation|报告|文档|方案书|申报书|report|document|proposal/i.test(
      type,
    );
  if (/\bpng\b/.test(joined))
    return textOnly
      ? { format: null, kind: null }
      : { format: "png", kind: "image" };
  if (/\bjpe?g\b/.test(joined))
    return textOnly
      ? { format: null, kind: null }
      : { format: "jpg", kind: "image" };
  if (
    /pptx|powerpoint|幻灯|ppt/i.test(type) &&
    f.length &&
    !/pptx|powerpoint/.test(joined)
  )
    return { format: null, kind: null };
  if (/pptx|powerpoint|幻灯|ppt/.test(joined))
    return { format: "pptx", kind: "slides" };
  if (/docx|word/.test(joined)) return { format: "docx", kind: "text" };
  if (/\bpdf\b/.test(joined)) return { format: "pdf", kind: "text" };
  if (/markdown|\bmd\b/.test(joined)) return { format: "md", kind: "text" };
  if (/\btxt\b|纯文本/.test(joined)) return { format: "txt", kind: "text" };
  if (f.length) return { format: null, kind: null };
  if (
    /报告|文档|文稿|方案|翻译|译文|translation|report|document|proposal/.test(
      joined,
    )
  )
    return { format: "txt", kind: "text" };
  return { format: null, kind: null };
}

/** 只识别明确写出的格式；公告未给格式时，不把规划器的选择当作官方要求。 */
const formatAliases: Record<string, string> = {
  word: "docx",
  doc: "docx",
  powerpoint: "pptx",
  ppt: "pptx",
  excel: "xlsx",
  xls: "xlsx",
  jpeg: "jpg",
  markdown: "md",
};

const conditionalDeliverableRe =
  /仅(?:限)?非首次参赛|非首次参赛项目|仅申请(?:成员)?减员|减员申请表|退赛申请|申诉材料|复议申请/i;
const unsupportedMediaDeliverableRe =
  /视频演示|演示视频|短视频|微视频|宣传视频|视频作品|视频类|\bmp4\b|\bmov\b|\bavi\b|音频作品|\bmp3\b|\bwav\b/i;

function deliverableTrackTag(d: Brief["deliverables"][number]): string | null {
  const m =
    /[（(]([^()（）]{2,20}(?:赛道|专项赛|主体赛事|图片类|视频类|平面类|常规赛|实战赛)[^()（）]{0,12})[）)]/.exec(
      d.type,
    );
  if (m) return m[1]!.replace(/(?:初赛|复赛|终审|决赛)$/, "").trim();
  if (/主体赛事/.test(d.type)) return "主体赛事";
  if (/揭榜挂帅/.test(d.type)) return "揭榜挂帅专项赛";
  if (/图片类/.test(d.type)) return "图片类";
  if (/视频类/.test(d.type)) return "视频类";
  return null;
}

/**
 * 公告里的“小说/散文/诗歌/视频/短剧”是体裁或作品类别，不是文件格式。
 * 把体裁当格式会让这类赛事永远规划不出可执行任务，所以要单独剔掉。
 */
const notAFileFormat =
  /^(?:小说|散文|诗歌|诗词|剧本|短剧|戏剧|相声|小品|歌词|征文|文章|论文|报告|作品|稿件|书画|书法|绘画|摄影|音视频|音频|视频|短片|动画|音乐|软件|程序|网页|网站|app|游戏|设计|海报|展板|模型|实物|数据集|方案|说明书|源码|代码)$/i;
const chineseFormatAliases: [RegExp, string][] = [
  [/压缩包|压缩文件|打包文件/, "zip"],
  [/演示文稿|幻灯片/, "pptx"],
  [/电子表格|工作簿|数据表/, "xlsx"],
  [/word\s*文档|电子文档|文字文档/i, "docx"],
  [/纯文本/, "txt"],
  [/网页/, "html"],
];

/** 体裁类交付物默认落成文档；公告明确写了文件格式时以格式为准。 */
export function requestedFormats(item: Brief["deliverables"][number]): string[] {
  return [
    ...new Set(
      item.formats.flatMap((raw) => {
        const tokens = (raw.toLowerCase().match(/[a-z0-9]+/g) || []).map(
          (x) => formatAliases[x] || x,
        );
        const known = tokens.filter((x) =>
          Object.values(kindFormats).some((formats) => formats.includes(x)),
        );
        if (known.length) return known;
        const zh = chineseFormatAliases
          .filter(([re]) => re.test(raw))
          .map(([, fmt]) => fmt);
        if (zh.length) return zh;
        // 既不是已知格式、也不是体裁时才算“写了别的格式”，用于判定不匹配。
        return notAFileFormat.test(raw.trim()) ? [] : [normFormat(raw)];
      }),
    ),
  ];
}

/**
 * 多赛道/条件交付物筛选：
 * - 单一交付物赛事原样保留（绝不静默丢弃唯一交付物，纯视频赛照常诚实报错）；
 * - 多项交付物时：排除仅在特殊条件下才需提交的例外文件（如非首次参赛原作品、减员申请表）；
 * - 若同时混入了多个互斥赛道且其中某赛道含系统无法制作的视频/音频项，则自动聚焦可完整交付的主赛道，并将排除项写入缺口说明。
 */
export function selectActiveDeliverables(brief: Brief): {
  brief: Brief;
  skipped: string[];
} {
  if (brief.deliverables.length <= 1) return { brief, skipped: [] };
  const skipped: string[] = [];
  let active = [...brief.deliverables];

  // 1. 排除仅在例外条件下提交的交付物（首次原创参赛无需提交）
  const nonConditional = active.filter((d) => {
    const text = [d.type, ...d.limits].join(" ");
    if (conditionalDeliverableRe.test(text)) {
      skipped.push(`已排除不适用首次原创参赛的条件交付物：「${d.type}」`);
      return false;
    }
    return true;
  });
  if (nonConditional.length >= 1) active = nonConditional;

  // 2. 若混入多赛道且某赛道含不可制作媒体（如视频），优先聚焦完全可制作的主赛道
  if (active.length > 1) {
    const producible = new Set(Object.values(kindFormats).flat());
    const isProducibleItem = (d: Brief["deliverables"][number]) => {
      if (unsupportedMediaDeliverableRe.test([d.type, ...d.formats].join(" ")))
        return false;
      const wanted = requestedFormats(d).filter((f) => f !== "zip");
      return wanted.length === 0 || wanted.some((f) => producible.has(f));
    };
    const trackGroups = new Map<string, Brief["deliverables"][number][]>();
    for (const d of active) {
      const tag = deliverableTrackTag(d);
      if (tag) trackGroups.set(tag, [...(trackGroups.get(tag) || []), d]);
    }
    if (trackGroups.size >= 2) {
      const cleanTracks = [...trackGroups.entries()].filter(([, items]) =>
        items.every((d) => isProducibleItem(d) && (d.formats.length > 0 || !!d.official_template)),
      );
      const dirtyTracks = [...trackGroups.entries()].filter(([, items]) =>
        items.some((d) => !isProducibleItem(d) || (!d.formats.length && !d.official_template)),
      );
      if (cleanTracks.length >= 1 && dirtyTracks.length >= 1) {
        // 优先选择主体赛事/图片类/常规赛等核心可交付赛道，同时保留不属于任何赛道的公共交付物
        cleanTracks.sort(([a], [b]) => {
          const score = (t: string) =>
            (/主体赛事|图片类|常规赛/.test(t) ? 2 : 0) + (trackGroups.get(t)!.length > 0 ? 1 : 0);
          return score(b) - score(a);
        });
        const [chosenTrack, chosenItems] = cleanTracks[0]!;
        const commonItems = active.filter((d) => !deliverableTrackTag(d) && isProducibleItem(d));
        const next = [...chosenItems, ...commonItems];
        if (next.length >= 1 && next.length < active.length) {
          for (const d of active)
            if (!next.includes(d))
              skipped.push(
                `赛事含多赛道，已聚焦可完整交付的「${chosenTrack}」，跳过跨赛道或不可制作项：「${d.type}」`,
              );
          active = next;
        }
      }
    }
  }

  // 3. 若主交付物已明确且存在后续阶段/另附视频类材料，剥离该辅助视频项并明确提示人工准备
  if (active.length > 1) {
    const nonAuxVideo = active.filter((d) => {
      const text = [d.type, ...d.formats, ...d.limits].join(" ");
      const isAuxVideo =
        unsupportedMediaDeliverableRe.test(text) &&
        /终审|复赛|决赛|可选|另附|视频类|短视频|演示视频|视频演示/i.test(text);
      if (isAuxVideo) {
        skipped.push(
          `「${d.type}」为视频/后续阶段辅助材料，系统不制作视频，请人工按需准备`,
        );
        return false;
      }
      return true;
    });
    if (nonAuxVideo.length >= 1) active = nonAuxVideo;
  }

  if (active.length === brief.deliverables.length) return { brief, skipped: [] };
  return { brief: { ...brief, deliverables: active }, skipped };
}

/** 待补资料去重：写作和评审常把同一项写成不同说法，被另一条完整包含的短条目并入长条目。 */
export function mergeRequests(items: string[]): string[] {
  const key = (x: string) =>
    x.replace(/[\s，,。.、；;：:（）()【】\[\]“”"'-]/g, "");
  const unique = [
    ...new Map(
      items
        .map((x) => x.trim())
        .filter(Boolean)
        .map((x) => [key(x), x]),
    ).values(),
  ];
  return unique.filter(
    (x) =>
      !unique.some(
        (y) =>
          y !== x && key(y).length > key(x).length && key(y).includes(key(x)),
      ),
  );
}

export type Ctx = {
  cfg: AppConfig;
  store: Store;
  gateway: ModelGateway;
  jobId: string;
  competitionTitle: string;
  brief: Brief;
  idea: Idea | null;
  evidence: ReturnType<typeof contents>;
  sourceText: string | null;
  plan: Plan;
  inputContext: unknown;
  selection?: unknown;
  images: Record<string, { path: string; title: string; caption: string }>;
  projectSpec?: ProjectSpec;
};

/** 一次制作的结果；reviewText 为评审可读的产物内容，null 表示无法评审（如压缩包）。 */
export type Attempt = {
  paths: string[];
  reviewText: string | null;
  notes: string[];
  needsInput?: string[];
};

export type Check = {
  id: string;
  status: "passed" | "failed" | "unverified";
  details: string[];
};

export type TaskResult = DeliverableResult & {
  id: string;
  deliverable: number;
  title: string;
  kind: ArtifactKind;
  format: string;
  executor: AgentName;
  review: Verdict | null;
  rounds: number;
  checks: Check[];
  receipt?: TaskReceipt;
  needsInput?: string[];
  workTitle?: string;
};

export const jobDir = (ctx: Ctx) => join(ctx.cfg.dataDir, "jobs", ctx.jobId);

/** 任务收据哈希仅绑定规则、资料、方案、个人档案与提示词等语义输入，不绑定供应商/模型名；遭遇上游 API 502/限流切换模型恢复时，已验收通过且 SHA-256 完整的产物可直接复用。 */
export const taskInputContext = (
  _cfg: AppConfig,
  baseContext: Record<string, unknown>,
  _task: PlanTask,
) => baseContext;

export const taskKey = (ctx: Ctx, task: PlanTask) =>
  `task-${task.id}-${taskInputHash(task, taskInputContext(ctx.cfg, ctx.inputContext as Record<string, unknown>, task)).slice(0, 20)}`;

export const taskFolder = (ctx: Ctx, task: PlanTask, round: number) =>
  join(jobDir(ctx), taskKey(ctx, task), `r${round + 1}`);

export const announce = (ctx: Ctx, event: JobProgress) => {
  assertJobCanRun(ctx.store, ctx.jobId);
  return ctx.gateway.reportProgress
    ? ctx.gateway.reportProgress(event)
    : saveJobProgress(ctx.cfg.dataDir, ctx.jobId, event);
};

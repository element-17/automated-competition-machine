/**
 * 作品交付计划 Schema、静态约束校验与规划 Agent 调度。
 */
import { z } from "zod";
import type { AppConfig } from "../../core/config.js";
import { executionSettings } from "../../core/config.js";
import { isJobControlError } from "../../core/job-control.js";
import { saveJobProgress } from "../../core/job-progress.js";
import type { Store } from "../../core/store.js";
import type { Brief, ModelGateway } from "../../core/types.js";
import { parseJSON } from "../../core/gateway.js";
import { profileEntries, profileNote } from "../../core/profile.js";
import { modelLabel } from "../../agents/models.js";
import { parseBounds } from "../../artifacts/delivery-checks.js";
import { Guard, Idea, budgetError, cached, record } from "../shared.js";
import { taskInputHash } from "../task-receipts.js";
import {
  artifactKinds,
  kindFormats,
  message,
  normFormat,
  requestedFormats,
  strategyPrompt,
} from "./shared.js";

export const CheckKind = z.enum(["interaction", "visual", "file", "content"]);
export type CheckKind = z.infer<typeof CheckKind>;

export const AcceptanceAssignment = z.object({
  criterion: z.number().int().min(0).max(11),
  checks: z.array(CheckKind).min(1).max(4),
});

export const PlanTask = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/),
  deliverable: z.number().int().min(0),
  title: z.string().min(1).max(120),
  kind: z.enum(artifactKinds),
  format: z.string().transform(normFormat),
  instructions: z.string().min(1).max(4000),
  acceptance: z.array(z.string().min(1)).min(1).max(12),
  acceptanceChecks: z.array(AcceptanceAssignment).max(12).optional(),
  reason: z.string().default(""),
});
export type PlanTask = z.infer<typeof PlanTask>;

export const PlanPackage = z.object({
  name: z.string().min(1).max(120),
  deliverable: z.number().int().min(0),
  includes: z.array(z.string()).min(1),
});

export const Plan = z.object({
  tasks: z.array(PlanTask).min(1).max(12),
  packages: z.array(PlanPackage).max(6).default([]),
  notes: z.array(z.string()).default([]),
});
export type Plan = z.infer<typeof Plan>;

/** 旧计划只推导能明确识别的标准；无法分类时必须由规划器补齐，不能默认通过。 */
function requiredChecks(task: PlanTask, criterion: string): CheckKind[] {
  const checks: CheckKind[] = [];
  if (
    task.kind === "software" &&
    /点击|输入|提交|搜索|筛选|切换|选择|排序|删除|添加|计数|交互|功能|识别|登录|保存|导出|导入|上传|下载|刷新|持久|按钮|离线|click|input|submit|search|filter|toggle|persist/i.test(
      criterion,
    )
  )
    checks.push("interaction");
  // 文档/翻译类作品的正文经常在阐述“视觉语法/视觉逻辑/移动端展陈方案”，不应因出现“视觉/画面/移动端”等题材词就强行交给逐页版面视觉审查；
  // 只有真正约束文档排版/版面/字号/配色/清晰度的标准才强制 visual；图片/PPT/软件类则保留完整视觉关键词触发。
  const docVisualRe =
    /布局|排版|版面|配色|字号|对比度|溢出|重叠|(?:图像|图片|渲染|文字|字迹|图表|图形|版面|布局)清晰|清晰无重叠|美观|layout|contrast/i;
  const fullVisualRe =
    /视觉|布局|排版|配色|字号|对比度|溢出|重叠|(?:画面|图像|图片|主体|渲染|视觉|文字|字迹|图表|图形|显示|成像|版面|布局)清晰|清晰无重叠|美观|构图|画面|响应式|移动端|visual|layout|contrast/i;
  if (
    task.kind === "document" || task.kind === "translation" || task.kind === "spreadsheet"
      ? docVisualRe.test(criterion)
      : fullVisualRe.test(criterion)
  )
    checks.push("visual");
  if (
    /文件名|命名|格式|扩展名|附件|压缩包|字数|页数|分辨率|像素|大小|[0-9]\s*(?:页|字|MB|KB)|filename|extension|file size/i.test(
      criterion,
    )
  )
    checks.push("file");
  if (
    /内容|正文|论证|设计思路|方案|机制|原理|背景|章节|封面|效果图|签名|原文|翻译|引用|来源|参考文献|说明|结构完整|content|explanation/i.test(
      criterion,
    )
  )
    checks.push("content");
  return checks;
}

export function acceptanceAssignments(task: PlanTask): z.infer<typeof AcceptanceAssignment>[] {
  return task.acceptance.map((criterion, index) => ({
    criterion: index,
    checks: [
      ...new Set([
        ...requiredChecks(task, criterion),
        ...(task.acceptanceChecks?.find((a) => a.criterion === index)?.checks || []),
      ]),
    ],
  }));
}

export const criteriaFor = (task: PlanTask, kind: CheckKind) =>
  acceptanceAssignments(task)
    .filter((a) => a.checks.includes(kind))
    .map((a) => ({ criterion: a.criterion, requirement: task.acceptance[a.criterion]! }));

/** 计划的结构外校验：Agent 与格式匹配、引用存在、每个交付物都有任务。 */
export function planProblems(
  plan: Plan,
  brief: Brief,
  hasSource: boolean,
): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  const count = Math.max(1, brief.deliverables.length);
  for (const t of plan.tasks) {
    if (ids.has(t.id)) out.push(`任务 id 重复：${t.id}`);
    ids.add(t.id);
    if (
      t.acceptanceChecks &&
      (new Set(t.acceptanceChecks.map((a) => a.criterion)).size !==
        t.acceptanceChecks.length ||
        t.acceptanceChecks.some((a) => a.criterion >= t.acceptance.length))
    )
      out.push(`任务 ${t.id} 的 acceptanceChecks 存在重复或越界序号`);
    for (const a of acceptanceAssignments(t)) {
      if (!a.checks.length)
        out.push(
          `任务 ${t.id} 的标准 ${a.criterion} 未分类：${t.acceptance[a.criterion]}；必须在 acceptanceChecks 明确对应检查`,
        );
      if (a.checks.includes("interaction") && t.kind !== "software")
        out.push(`任务 ${t.id} 不是软件，不能执行浏览器交互标准 ${a.criterion}`);
      if (
        a.checks.includes("visual") &&
        !["software", "image", "slides"].includes(t.kind) &&
        !["docx", "pdf"].includes(t.format)
      )
        out.push(
          `任务 ${t.id} 的 ${t.format} 暂无真实页面视觉验收，不能承诺标准 ${a.criterion}（${t.acceptance[a.criterion]}）；请移除 visual 检查并改为 file/content 可核对的结构、字段或格式标准`,
        );
    }
    if (t.deliverable >= count)
      out.push(
        `任务 ${t.id} 的 deliverable ${t.deliverable} 超出交付物范围 0-${count - 1}`,
      );
    if (!kindFormats[t.kind].includes(t.format))
      out.push(
        `任务 ${t.id} 的 ${t.kind} 只能制作 ${kindFormats[t.kind].join("/")}，不能是 ${t.format}`,
      );
    // 没有原文时不能编造译文，也不能用“辅助材料”顶替：直接让规划失败，暴露资料缺口。
    if (t.kind === "translation" && !hasSource)
      out.push(
        `任务 ${t.id} 是翻译，但资料中没有比赛指定的原文；请先补充原文资料，不能凭空生成译文`,
      );
  }
  for (const p of plan.packages) {
    const item = brief.deliverables[p.deliverable];
    const wanted = item ? requestedFormats(item) : [];
    // 交付物只写了体裁（小说/散文等）时没有格式约束；识别出真实格式才按格式核对。
    if (wanted.length && !wanted.includes("zip"))
      out.push(
        `打包 ${p.name} 的 ZIP 不符合交付物指定格式 ${item!.formats.join("/")}`,
      );
    if (new Set(p.includes).size !== p.includes.length)
      out.push(`打包 ${p.name} 重复包含同一任务`);
    for (const id of p.includes) {
      const task = plan.tasks.find((t) => t.id === id);
      if (!task) out.push(`打包 ${p.name} 引用了不存在的任务 ${id}`);
      else if (task.deliverable !== p.deliverable)
        out.push(`打包 ${p.name} 引用了其他交付物的任务 ${id}`);
    }
    if (p.deliverable >= count)
      out.push(`打包 ${p.name} 的 deliverable 超出范围`);
  }
  for (const t of plan.tasks) {
    const item = brief.deliverables[t.deliverable];
    const packaged = plan.packages.some(
      (p) => p.deliverable === t.deliverable && p.includes.includes(t.id),
    );
    const wanted = item ? requestedFormats(item) : [];
    // 与打包判定一致：只有识别出真实文件格式才构成约束，体裁类默认落成文档。
    if (wanted.length && !packaged && !wanted.includes(t.format))
      out.push(
        `任务 ${t.id} 的 ${t.format} 不符合交付物指定格式 ${item!.formats.join("/")}`,
      );
  }
  for (let i = 0; i < brief.deliverables.length; i++)
    if (!plan.tasks.some((t) => t.deliverable === i))
      out.push(`交付物 ${i}（${brief.deliverables[i]!.type}）没有对应任务`);
  // 打包由代码完成；执行 Agent 拿不到其他任务的文件，"打包任务"只会产出空壳或伪造的压缩包。
  // 一个图片任务只生成一张图；验收要求多张时必须拆开，否则评审永远无法通过。
  for (const t of plan.tasks)
    if (
      t.kind === "image" &&
      /(交付|生成|输出|包含)\s*[2-9二三四五六七八九两]\s*张|多张/.test(
        [t.title, t.instructions, ...t.acceptance].join(" "),
      )
    )
      out.push(
        `任务 ${t.id} 要求多张图片，但一个 image 任务只生成一张；请拆成每张图一个 image 任务`,
      );
  for (const t of plan.tasks)
    if (
      /打包|压缩包|归档/.test(t.title) &&
      plan.tasks.some(
        (o) =>
          o.id !== t.id &&
          o.deliverable === t.deliverable &&
          t.instructions.includes(o.id),
      )
    )
      out.push(
        `任务 ${t.id} 在打包其他任务的文件；执行 Agent 拿不到这些文件，请删除该任务，改用 packages 列出要打包的任务 id`,
      );
  for (const [i, item] of brief.deliverables.entries()) {
    if (!item.quantity) continue;
    const bounds = parseBounds(item.quantity, "(?:份|个|件|张|套|文件)?");
    const packaged = new Set(plan.packages.flatMap((p) => p.includes));
    const finalCount =
      plan.tasks.filter((t) => t.deliverable === i && !packaged.has(t.id))
        .length + plan.packages.filter((p) => p.deliverable === i).length;
    if (
      bounds &&
      ((bounds.minimum !== undefined && finalCount < bounds.minimum) ||
        (bounds.maximum !== undefined && finalCount > bounds.maximum))
    )
      out.push(
        `交付物 ${i} 要求 ${item.quantity}，计划只有 ${finalCount} 个最终文件`,
      );
  }
  return out;
}

const capabilities = `可用的制作能力（kind → 可选 format → 执行者）：
- document → docx/pdf/md/txt → 写作 Agent 撰写完整正文（论文、报告、方案书、作品说明书、承诺书等）
- translation → docx/pdf/md/txt → 写作 Agent 翻译比赛提供的原文（仅当资料中有原文）
- slides → pptx → 写作 Agent 设计并排版每页内容
- spreadsheet → xlsx → 写作 Agent 设计表头并逐行填写数据（参赛项目汇总表、报名信息表等数据表）；没有官方模板时按公告栏目建表，官方要求的信息缺失就留空并登记，不编造
- image → png/jpg → 图片模型生成一张画面，写作 Agent 设计画面和图上少量文字。图片模型画不出可读文字，image 任务的要求和验收标准里不要写编号标签、零件名、尺寸标注、图例文字，只写画面内容；需要标注的结构图用 slides 制作，在 PPT 里把图片和文字标注组合起来。一个 image 任务只产出一张图；需要多张图（主视图、爆炸图、场景图等）就拆成多个 image 任务。图片模型不擅长排大量文字，信息图、流程图、对比表这类以文字为主的版面用 slides 或 document 制作
- software → zip/html → 编码 Agent 制作可在浏览器离线运行的完整网页软件（含 README）`;

const PlanRecord = z.object({
  plan: Plan,
  source: z.literal("planner"),
  gaps: z.array(z.string()).default([]),
});
export type PlanRecord = z.infer<typeof PlanRecord>;

/** 规划 Agent 在配置轮数内修复 schema 和交付约束；仍失败就保留检查点并明确失败。 */
export async function planWork(
  cfg: AppConfig,
  store: Store,
  gateway: ModelGateway,
  input: {
    jobId: string;
    brief: Brief;
    idea: Idea | null;
    evidence: { url: string; title: string; text: string }[];
    hasSource: boolean;
    selection?: unknown;
  },
): Promise<PlanRecord> {
  const { jobId, brief, idea, evidence, hasSource } = input;
  const creativeBrief = strategyPrompt(input.selection);
  // 规划前先核对每个交付物要求的格式是否落在可制作范围内；无交集时规划注定失败，
  // 直接给出明确原因，不烧掉多轮规划调用。
  const producible = new Set(Object.values(kindFormats).flat());
  const unsatisfiable = brief.deliverables.flatMap((d, i) => {
    const wanted = requestedFormats(d).filter((f) => f !== "zip");
    if (!wanted.length || wanted.some((f) => producible.has(f))) return [];
    return [
      `交付物 ${i}（${d.type}）要求 ${d.formats.join("/")}，本系统无法制作该格式（可制作：${[...producible].join("/")}）；请人工准备该文件或确认公告原文后重试`,
    ];
  });
  if (unsatisfiable.length) throw Error(unsatisfiable.join("\n"));
  const key = taskInputHash(
    { policy: 6, hasSource, profile: profileEntries(cfg.profile) },
    {
      brief,
      idea,
      evidence,
      selection: input.selection,
      model: modelLabel(cfg, "planner"),
      prompts: cfg.prompts,
    },
  );
  const result = await cached(
    cfg,
    store,
    jobId,
    `plan-${key}.json`,
    PlanRecord,
    modelLabel(cfg, "planner"),
    async () => {
      const base = `${Guard}\n把这项比赛的参赛作品拆解成可以实际制作的文件任务。\n${capabilities}\n${profileNote(cfg.profile)}\n要求：
1. brief.deliverables 中每个交付物（下标从 0 开始）至少对应一个任务；一个交付物可以拆成多个文件，例如“参赛作品压缩包（含作品文件、原创承诺书）”应拆为作品本体（如 software 或 slides）、作品说明 document、原创承诺书 document，再用 packages 打包。打包由系统完成：不要安排“打包/压缩”任务，各任务也拿不到彼此的文件。全部任务完成后，系统还会把所有要提交的文件汇总成一个最终提交包，所以也不要安排汇总全部文件的任务。
2. 必须遵守交付物指定格式；只有 ZIP 交付物的内部文件可以使用其他格式，packages 只能包含同一 deliverable 的任务。交付物没写格式时必须先核实官方要求；不得自行选择替代格式或把未确认的产物登记完成。
3. 每个任务的 acceptance 写 2-12 条可以从产物本身检查的验收标准。acceptanceChecks 必须逐条列出 criterion（acceptance 零起始序号）和 checks：interaction（真实浏览器操作）、visual（真实图片/页面/截图）、file（实际文件格式、命名、数量、限制）、content（正文、结构、论证）。一条涉及多方面时分配多个检查；不得把功能降为内容检查、把命名交给浏览器或遗漏无法分类的标准。visual 仅适用于可渲染视觉验收的产物（software/image/slides 及 docx/pdf）；xlsx/md/txt 暂无视觉验收，只能分配 file/content，不要书写排版/配色/画面类视觉承诺。复杂条件拆成独立标准，文件标准写成可精确核对的规则。
4. instructions 要具体：紧扣选定方案和评分要求，写清楚要包含哪些部分/页面/功能。需要真实个人信息时使用已提供的用户资料；缺少官方必填信息则明确列为缺口，可选信息留空，签字盖章不得代造。只安排要提交给主办方的文件；给作者看的待补资料清单、投稿事务清单、格式核对清单不要单独安排任务，系统会把各任务登记的待补资料自动汇总成文件交给用户。
${creativeBrief}
5. 资料中${hasSource ? "有" : "没有"}比赛指定的翻译原文${hasSource ? "" : "，不能安排 translation 任务"}。
只输出 JSON：{"tasks":[{"id":"小写字母数字和-","deliverable":0,"title":"","kind":"","format":"","instructions":"","acceptance":[""],"acceptanceChecks":[{"criterion":0,"checks":["content"]}],"reason":"为何这样拆"}],"packages":[{"name":"按比赛命名规则的文件名.zip","deliverable":0,"includes":["任务id"]}],"notes":[""]}
比赛档案：${JSON.stringify(brief)}\n选定方案：${JSON.stringify(idea)}\n资料摘录：${JSON.stringify(evidence.slice(0, 20).map((e) => ({ ...e, text: e.text.slice(0, 3000) })))}`;
      let feedback = "",
        previousRaw = "";
      const gaps: string[] = [];
      for (
        let attempt = 0;
        attempt < executionSettings(cfg).plannerRounds;
        attempt++
      ) {
        const progress = {
          stage: "planning",
          action: "规划交付物并核对格式与数量",
          round: attempt + 1,
          maxRounds: executionSettings(cfg).plannerRounds,
        };
        if (gateway.reportProgress) await gateway.reportProgress(progress);
        else await saveJobProgress(cfg.dataDir, jobId, progress);
        let raw: string;
        try {
          const response = await cached(
            cfg,
            store,
            jobId,
            `plan-${key}-attempt-${attempt + 1}.json`,
            z.object({ raw: z.string() }),
            modelLabel(cfg, "planner"),
            async () => ({
              raw: await gateway.generate(
                "reviewer",
                feedback
                  ? `${base}\n\n上一份计划：${previousRaw}\n上一份计划有以下问题，请保留正确部分并修正后输出完整 JSON：\n${feedback}`
                  : base,
                "planner",
              ),
            }),
          );
          raw = response.raw;
          previousRaw = raw;
        } catch (e) {
          // 规划不可用就直接失败：确定性“兜底计划”会把格式和数据缺口掩盖成看似完成的作品。
          const m = message(e);
          if (isJobControlError(e) || budgetError(m)) throw e;
          throw Error(`规划 Agent 调用失败：${m}`);
        }
        let plan: Plan;
        try {
          plan = Plan.parse(parseJSON(raw));
        } catch (e) {
          feedback = message(e).slice(0, 2000);
          continue;
        }
        const problems = planProblems(plan, brief, hasSource);
        if (!problems.length) return { plan, source: "planner" as const, gaps };
        feedback = problems.join("\n");
      }
      throw Error(
        `规划 Agent 在 ${executionSettings(cfg).plannerRounds} 轮内没有给出可执行计划：${feedback.slice(0, 1500)}`,
      );
    },
  );
  await record(
    cfg,
    store,
    jobId,
    "plan.json",
    result,
    modelLabel(cfg, "planner"),
  );
  return result;
}

/**
 * 作品制作执行器：长文分章写作、文稿/PPT/表格生成、图片绘制与网页软件构建。
 */
import { cp, lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { parseJSON } from "../../core/gateway.js";
import { applyProfile, coveredByProfile, profileEntries, profileNote } from "../../core/profile.js";
import { modelLabel } from "../../agents/models.js";
import {
  Work,
  isSemanticSlide,
  parseTypographyRules,
  renderWork,
  validateWork,
} from "../../artifacts/artifacts.js";
import { softwareArtifactDigest } from "../../artifacts/browser-checks.js";
import { previewSlides } from "../../artifacts/preview.js";
import { buildSoftware } from "../../artifacts/software.js";
import { VisualBrief, makeVisual, parseImageSpec } from "../../artifacts/visual.js";
import { projectSpecPrompt } from "../project-spec.js";
import { Guard, cached, record } from "../shared.js";
import { atomicWriteJson, taskInputHash } from "../task-receipts.js";
import type { PlanTask } from "./plan.js";
import {
  fillTemplate,
  humanOriginalBlock,
  requiresHumanOriginal,
} from "./produce-template.js";
import {
  jobDir,
  strategyPrompt,
  taskFolder,
  taskKey,
  type Attempt,
  type Ctx,
} from "./shared.js";

/** 制作要求和验收标准里的目标字数（取最大的下限），如”8000–12000字””不少于1.5万字”。 */
export function targetLength(task: {
  instructions: string;
  acceptance: string[];
}): number {
  let best = 0;
  for (const m of [task.instructions, ...task.acceptance]
    .join(" ")
    .matchAll(
      /(\d+(?:\.\d+)?)\s*(万)?\s*(?:[-–—~～至到]\s*\d+(?:\.\d+)?\s*万?\s*)?字(?!节|体|号|母|段|典|库|幕|符)/g,
    )) {
    const n = Number(m[1]) * (m[2] ? 10000 : 1);
    if (n > best) best = n;
  }
  return best;
}

/** 长文一次生成容易写短、各章深浅不一，超过这个字数就先列大纲再逐章写。 */
export const longDocumentChars = 8000;

const Outline = z.object({
  title: z.string().min(1),
  facts: z.array(z.string()).default([]),
  sections: z
    .array(
      z.object({
        heading: z.string().min(1),
        points: z.array(z.string()).default([]),
        chars: z.number().int().min(300).max(8000).default(2000),
        rewrite: z.boolean().default(true),
      }),
    )
    .min(2)
    .max(10),
  needs_input: z.array(z.string()).default([]),
});
const Sections = z.object({ outline: Outline, texts: z.array(z.string()) });

/** 分章写作：大纲一次调用，每章一次调用；返工时只重写评审意见涉及的章节，其余沿用上一版。 */
async function writeLong(
  ctx: Ctx,
  task: PlanTask,
  round: number,
  feedback: string[],
  head: string,
  facts: string,
  target: number,
): Promise<Work> {
  const label = modelLabel(ctx.cfg, "writer");
  const key = `${taskKey(ctx, task)}-r${round + 1}`;
  let previous: z.infer<typeof Sections> | null = null;
  if (round > 0) {
    try {
      previous = Sections.parse(
        JSON.parse(
          await readFile(
            join(jobDir(ctx), `${taskKey(ctx, task)}-r${round}-sections.json`),
            "utf8",
          ),
        ),
      );
    } catch (e) {
      if (
        (e as NodeJS.ErrnoException).code !== "ENOENT" &&
        !(e instanceof SyntaxError) &&
        !(e instanceof z.ZodError)
      )
        throw e;
    }
  }
  const feedbackText = feedback.length
    ? `上一版未通过评审，必须解决：\n${feedback.map((x, i) => `${i + 1}. ${x}`).join("\n")}\n`
    : "";
  const outline = await cached(
    ctx.cfg,
    ctx.store,
    ctx.jobId,
    `${key}-outline.json`,
    Outline,
    label,
    async () =>
      parseJSON(
        await ctx.gateway.generate(
          "writer",
          `${head}\n这份作品要求约 ${target} 字以上，分章写作。先只输出大纲 JSON：{"title":"作品标题","facts":["全文共用信息，每条注明“已证实资料/设计参数/验证计划：名称：取值及依据”；已证实资料只能来自给定材料，来源缺失不得编造"],"sections":[{"heading":"## 章节标题","points":["本章要写清楚的要点"],"chars":本章目标字数,"rewrite":true}],"needs_input":[]}。sections 4-8 个，chars 之和不少于 ${target}，按评分要点分配篇幅。facts 是跨章一致性约定，不是新增事实证据：已证实资料必须有给定材料依据；自行拟定的尺寸、材料和工艺属于设计参数，拟定的样本量、流程属于验证计划，不得写成已实施实验或实测结果。各章引用同一参数时保持一致；真实统计、价格、测试结果缺少资料时，对应章节改写成设计目标或验证方案，不得为了统一数值而编造，也不要安排留给别人填写的空表或占位；needs_input 只列官方要求必须由用户本人提供的材料。返工时按真实资料纠正冲突；设计参数调整后需同步所有相关章节。章节标题必须唯一，chars 总和必须达到要求。${previous ? `这是返工：只把需要按评审意见修改的章节标 rewrite:true，其余章节保持标题不变并标 false。上一版大纲及各章开头：${JSON.stringify({ outline: previous.outline, excerpts: previous.texts.map((t) => t.slice(0, 300)) })}` : ""}\n${feedbackText}${facts}`,
        ),
      ),
  );
  const headingName = (heading: string) =>
    heading.trim().replace(/^#{1,6}\s*/, "").replace(/\s+#+\s*$/, "").trim();
  const headings = outline.sections.map((s) => headingName(s.heading));
  if (headings.some((heading) => !heading) || new Set(headings).size !== headings.length)
    throw Error("章节标题不能为空或重复；每章必须有唯一标题");
  const totalChars = outline.sections.reduce((sum, s) => sum + s.chars, 0);
  if (totalChars < target)
    throw Error(`大纲目标字数合计 ${totalChars}，少于要求 ${target}；请调整各章 chars 使总和不少于 ${target}`);
  // 每章都接收全文大纲与共享参数；rewrite:false 只是模型的建议，不能覆盖依赖变化。
  const chapterContext = (o: z.infer<typeof Outline>) => ({
    title: o.title,
    facts: o.facts,
    sections: o.sections.map(({ rewrite, ...section }) => section),
  });
  const unchanged =
    previous &&
    taskInputHash(chapterContext(previous.outline), null) ===
      taskInputHash(chapterContext(outline), null);
  const texts: string[] = [];
  for (const [i, s] of outline.sections.entries()) {
    const Text = z.object({
      text: z
        .string()
        .trim()
        .min(1, "章节正文为空")
        .refine(
          (text) =>
            text
              .split(/\r?\n/)
              .some(
                (line) =>
                  line.trim() &&
                  !/^\s*#{1,6}(?:\s|$)/.test(line) &&
                  !/^\s*[-=]+\s*$/.test(line) &&
                  headingName(line) !== headingName(s.heading),
              ),
          "章节正文为空，不能只输出标题",
        ),
    });
    const old = previous
      ? previous.outline.sections.findIndex((p) => p.heading === s.heading)
      : -1;
    const oldText = old >= 0 ? previous!.texts[old] : undefined;
    const precedingEnd = texts.at(-1)?.slice(-600) || "";
    const oldPrecedingEnd = old > 0 ? previous!.texts[old - 1]?.slice(-600) || "" : "";
    if (
      !s.rewrite &&
      unchanged &&
      old === i &&
      oldText &&
      precedingEnd === oldPrecedingEnd &&
      Text.safeParse({ text: oldText }).success
    ) {
      texts.push(oldText);
      continue;
    }
    const r = await cached(
      ctx.cfg,
      ctx.store,
      ctx.jobId,
      `${key}-section-${i + 1}.json`,
      Text,
      label,
      async () => ({
        text: (
          await ctx.gateway.generate(
            "writer",
            `${head}\n分章写作：现在只写第 ${i + 1}/${outline.sections.length} 章。直接输出这一章的 Markdown 正文，以「${s.heading}」开头；不要 JSON，不要写其他章。参考文献只列资料中实际出现、可核对的文献或标准，不要凭记忆写期刊卷期页码；没有可核对的文献时少列或不列。本章约 ${s.chars} 字，必须有实质论证、机制细节和具体内容：每个设计决定解释为什么这样选择，每个参数说明计算依据或选取理由，关键机构和工艺说清楚工作原理。不要只罗列要点、不要只下结论不给推导、不要泛泛而谈。正文不得出现【待补充】【待填写】之类的占位：缺真实资料的地方写成设计目标、验证方案或待实施步骤，支撑不了的主张不写。证据中 kind 为 user 的条目是用户提供的真实资料，直接使用。\n全文共用信息（区分已证实资料、设计参数与验证计划；本大纲不是事实证据，只有给定材料支持的内容才能写成真实数据或已完成实验，设计取值与计划不得冒充实测结果；引用参数保持一致，不要擅自新增零件或工艺）：${JSON.stringify(outline.facts)}\n全文大纲：${JSON.stringify(outline.sections.map((x) => ({ heading: x.heading, points: x.points })))}\n本章要点：${JSON.stringify(s.points)}\n${texts.length ? `上一章结尾（保持衔接，不要重复）：${texts.at(-1)!.slice(-600)}\n` : ""}${oldText ? `本章上一版（在此基础上按评审意见改写）：${oldText}\n` : ""}${feedbackText}${facts}`,
          )
        )
          .replace(/^```(?:markdown|md)?\s*/i, "")
          .replace(/\s*```$/, "")
          .trim(),
      }),
    );
    texts.push(
      /^#/.test(r.text)
        ? r.text
        : `${s.heading.startsWith("#") ? s.heading : `## ${s.heading}`}\n\n${r.text}`,
    );
  }
  await atomicWriteJson(join(jobDir(ctx), `${key}-sections.json`), {
    outline,
    texts,
  });
  const text = texts.join("\n\n");
  const marks = [...text.matchAll(/【待补充[:：]\s*([^】]+)】/g)].map((m) =>
    m[1]!.trim(),
  );
  return Work.parse({
    kind: "text",
    title: outline.title,
    text,
    sources: [],
    needs_input: [...new Set([...outline.needs_input, ...marks])].filter(
      (x) => !coveredByProfile(x, ctx.cfg.profile),
    ),
  });
}

const imagePaths = (ctx: Ctx) =>
  Object.fromEntries(
    Object.entries(ctx.images).map(([ref, x]) => [ref, x.path]),
  );

async function writeWork(
  ctx: Ctx,
  task: PlanTask,
  round: number,
  feedback: string[],
): Promise<Attempt> {
  const slides = task.kind === "slides";
  const spreadsheet = task.kind === "spreadsheet";
  const item = ctx.brief.deliverables[task.deliverable];
  const needs =
    '"needs_input":["只有用户才能提供的资料，写清要什么、用在作品哪里"]';
  // 同一作品中已生成的图片与数值仿真图表可直接嵌入 PPT 或 DOCX/PDF；写作模型只引用 id，路径由程序填入。
  const imageList = Object.entries(ctx.images).map(([ref, x]) => ({
    ref,
    title: x.title,
    caption: x.caption,
  }));
  const imageSpec = slides
    ? imageList.length
      ? `可用的已生成图片与图表（语义版式用 "imageRef":"图片 ref"，自由布局用 {"type":"image","ref":"图片 ref","x":0,"y":0,"w":6,"h":4}）：${JSON.stringify(imageList)}。展示外观、结构、场景、仿真数据的页面应放入对应图片，不要只写文件名；也不要在可见的标题、要点或图题文字中写出内部 ref 代号（如 sim-chart-1），只用“左图”“仿真对比图”等自然语言指代。`
      : "目前没有可用的已生成图片，不要使用 imageRef 或 image 元素。"
    : imageList.length
      ? `正文可直接用标准 Markdown 图片语法 \`![图题](ref)\` 嵌入已生成的高清图片或仿真图表，可用 ref：${JSON.stringify(imageList)}。严禁编造不存在的图片文件名或链接；正文叙述中用“如图1所示”等自然语言指代，不要把内部 ref 代号写进正文字句。`
      : "正文不得编造不存在的图片文件名或 Markdown 图片链接；需要展示系统架构、工作流程或定量对比图时，请使用 ```mermaid 代码块（flowchart TD/LR、sequenceDiagram、stateDiagram-v2）或 ```chart JSON 代码块（支持 bar/horizontal-bar/line/pie/donut/radar），导出系统会自动将其渲染为高清图片并嵌入 DOCX/PDF。";
  const spec = slides
    ? `优先使用语义化专业版式输出 JSON {"kind":"slides","title":"","theme":"${ctx.projectSpec?.theme || "academic-blue"}","sources":[],${needs},"slides":[{"layout":"cover|toc|hero-stats|two-column|image-text|architecture|table|chart|timeline|ending","title":"页标题","subtitle":"可选副标题","kicker":"可选英文/短标签","bullets":["精简要点"],"metrics":[{"value":"核心数","label":"指标名","detail":"说明"}],"left":{"heading":"左栏标题","points":["要点"]},"right":{"heading":"右栏标题","points":["要点"]},"imageRef":"可选图片ref","imageCaption":"可选图题","imageSide":"left|right","mermaid":"可选mermaid流程/架构代码","chart":{"type":"bar|line|pie|donut|radar","title":"图名","labels":["A","B"],"series":[{"name":"系列","values":[1,2]}]},"table":{"headers":["列1","列2"],"rows":[["值1","值2"]]},"steps":[{"phase":"阶段1","title":"名称","detail":"说明"}],"meta":["作者/学校"]}]}` +
      `。每页按 layout 选填对应字段，单页文字精炼不超过 220 字，善用 hero-stats/two-column/architecture/table/chart/timeline 丰富视觉节奏。${imageSpec}`
    : spreadsheet
      ? `输出 JSON {"kind":"spreadsheet","title":"工作簿标题","sources":[],${needs},"sheets":[{"name":"工作表名","rows":[["第1行表头1","表头2"],["第2行起是数据行，单元格数与表头一致"]]}]}。第一行必须是表头行：与官方要求的栏目一致、顺序一致、不重复；数据行每行单元格数与表头一致；所有单元格都是字符串，不写公式（以 = 开头会被拒绝）。没有依据的序号、日期、编号列不添加；用户资料已提供的字段直接填入；缺真实资料的数据留空字符串并写进 needs_input，不得编造。`
      : `输出 JSON {"kind":"text","title":"","text":"完整作品正文","sources":[],${needs}}。title 只写作品本身的标题，不要拼入姓名、学校、赛事名称、下划线或文件命名格式（文件名由系统按命名规则处理）；署名等信息按赛事要求写在正文里。正文支持 Markdown 标题（#、##、###）、有序/无序列表、标准 Markdown 表格（|列1|列2|）、公式（$...$）、**加粗**、\`\`\`mermaid 架构/流程图与 \`\`\`chart 声明式数据图，导出时会自动排版为真实 Word/PDF 表格、上下标公式与高清插图。JSON 字符串中的 LaTeX 公式反斜杠请务必双写（如 \\\\frac、\\\\sigma、\\\\Delta）或使用清晰可读的 Unicode 数学符号，避免单反斜杠触发 JSON 解析错误或截断公式。${imageSpec}`;
  const specBlock = projectSpecPrompt(ctx.projectSpec, task.kind);
  let previous: unknown = null;
  if (round > 0) {
    // 若上一轮因格式/解析异常未能落盘，向前追溯最近一轮有效草稿，避免返工丢掉前序正文与插图。
    for (let prev = round; prev >= 1 && !previous; prev--) {
      for (const suffix of ["-repair-2", "-repair", ""]) {
        try {
          previous = JSON.parse(
            await readFile(
              join(jobDir(ctx), `${taskKey(ctx, task)}-r${prev}${suffix}.json`),
              "utf8",
            ),
          );
          break;
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
        }
      }
    }
  }
  const prompt = `${Guard}\n请针对这项比赛的指定交付物直接创作。${strategyPrompt(ctx.selection, task.kind)}${specBlock}所有参赛文字由你撰写，不使用固定模板。只能依据给定来源和真实原文，不虚构数据、采访、实验和来源。${profileNote(ctx.cfg.profile)}不要防御性写作：设计方案、结构、参数和验证计划都作为作品内容肯定地写，不逐句加“设计假设”“待核实”“仅供参考”等免责声明。作品必须是可以直接提交的完整成稿，正文不得出现【待补充】【待填写】之类的占位。缺少真实外部资料（统计数据、价格、调研、照片、测试记录）时不要留空等人来填：把相关内容写成设计目标、验证方案或待实施步骤，或改用给定来源里已有的事实，支撑不了的主张就不写。只有官方规则明确要求提交、且只能由用户本人提供的材料（签字盖章、证明文件、实物照片、用户资料里没有的必填个人信息）才写进 needs_input，系统会汇总成单独文件交给用户；needs_input 里的事项不要在正文里留占位。证据中 kind 为 user 的条目是用户亲自提供的真实资料，可以直接作为事实使用，用来替换相应的【待补充】，不要再向用户索要。${task.kind === "translation" ? "本任务是翻译：忠实、完整地翻译比赛提供的原文，不增删内容。" : ""}${spec}\n这是第 ${round + 1} 轮，请保留上一版已正确的内容并解决反馈，返回完整作品。上一版作品：${JSON.stringify(previous)}
${feedback.length ? `上一版未通过评审，必须逐条解决：\n${feedback.map((x, i) => `${i + 1}. ${x}`).join("\n")}\n` : ""}任务：${task.title}\n制作要求：${task.instructions}\n验收标准：${JSON.stringify(task.acceptance)}\n规则 ${JSON.stringify(ctx.brief)}\n本项交付物 ${JSON.stringify(item || null)}\n选题 ${JSON.stringify(ctx.idea)}\n证据 ${JSON.stringify(ctx.evidence)}\n比赛提供的原文 ${JSON.stringify(ctx.sourceText)}`;
  // 分章写作只适用于长正文；表格没有“字数”概念，不走大纲分章。
  const target =
    task.kind === "document" || task.kind === "translation"
      ? targetLength(task)
      : 0;
  const head = prompt.slice(0, prompt.indexOf(spec));
  // 往届获奖作品作为写作参考，学习优秀作品的结构、深度和风格
  const winners = ctx.evidence
    .filter(
      (e) =>
        e.kind === "search" ||
        e.kind === "followup" ||
        e.kind === "agent_research",
    )
    .filter((e) => /往届|获奖|作品|展示|优秀/.test(e.title))
    .slice(0, 8)
    .map((e) => ({ title: e.title, excerpt: e.text.slice(0, 5000) }));
  const winnerRef = winners.length
    ? `\n往届获奖作品参考（学习其结构、深度和论述方式，但不要抄袭具体内容）：${JSON.stringify(winners)}`
    : "";
  const facts = `任务：${task.title}
制作要求：${task.instructions}
验收标准：${JSON.stringify(task.acceptance)}
规则 ${JSON.stringify(ctx.brief)}
本项交付物 ${JSON.stringify(item || null)}
选题 ${JSON.stringify(ctx.idea)}
证据 ${JSON.stringify(ctx.evidence.map((e) => ({ ...e, text: e.text.slice(0, 3000) })))}${winnerRef}`;
  const label = modelLabel(ctx.cfg, "writer");
  const want = slides ? "slides" : spreadsheet ? "spreadsheet" : "text";
  let work = await cached(
    ctx.cfg,
    ctx.store,
    ctx.jobId,
    `${taskKey(ctx, task)}-r${round + 1}.json`,
    Work,
    label,
    async () =>
      target >= longDocumentChars
        ? writeLong(ctx, task, round, feedback, head, facts, target)
        : parseJSON(await ctx.gateway.generate("writer", prompt)),
  );
  if (work.kind !== want)
    throw Error(`写作模型返回类型 ${work.kind} 与要求 ${want} 不符`);
  const detectedTypo =
    task.kind === "document" || task.kind === "translation"
      ? parseTypographyRules([
          task.title,
          task.instructions,
          ...(task.acceptance || []),
          ...(item?.limits || []),
          item?.type || "",
        ])
      : undefined;
  const applyWorkProfile = (w: Work) => {
    w.title = applyProfile(w.title, ctx.cfg.profile);
    if (w.text) w.text = applyProfile(w.text, ctx.cfg.profile);
    if (detectedTypo && Object.keys(detectedTypo).length)
      w.typography = { ...detectedTypo, ...(w.typography || {}) };
    if (w.kind === "slides" && !w.theme && ctx.projectSpec?.theme)
      w.theme = ctx.projectSpec.theme;
    for (const sheet of w.sheets || [])
      for (const row of sheet.rows)
        for (let i = 0; i < row.length; i++)
          row[i] = applyProfile(row[i]!, ctx.cfg.profile);
    for (const slide of w.slides || []) {
      if (isSemanticSlide(slide)) {
        slide.title = applyProfile(slide.title, ctx.cfg.profile);
        if (slide.subtitle) slide.subtitle = applyProfile(slide.subtitle, ctx.cfg.profile);
        if (slide.bullets) slide.bullets = slide.bullets.map((b) => applyProfile(b, ctx.cfg.profile));
        if (slide.meta) slide.meta = slide.meta.map((m) => applyProfile(m, ctx.cfg.profile));
        if (slide.footnote) slide.footnote = applyProfile(slide.footnote, ctx.cfg.profile);
        if (slide.left) slide.left.points = slide.left.points.map((p) => applyProfile(p, ctx.cfg.profile));
        if (slide.right) slide.right.points = slide.right.points.map((p) => applyProfile(p, ctx.cfg.profile));
        if (slide.table)
          slide.table.rows = slide.table.rows.map((r) => r.map((c) => applyProfile(c, ctx.cfg.profile)));
      } else {
        for (const element of slide.elements)
          if (element.text) element.text = applyProfile(element.text, ctx.cfg.profile);
      }
    }
    w.needs_input = w.needs_input.filter((x) => !coveredByProfile(x, ctx.cfg.profile));
  };
  applyWorkProfile(work);
  const availImages = slides || task.kind === "document" ? imagePaths(ctx) : undefined;
  let remaining = validateWork(work, availImages);
  for (let repairIdx = 0; remaining.length && repairIdx < 2; repairIdx++) {
    const repairSuffix = repairIdx === 0 ? "-repair" : `-repair-${repairIdx + 1}`;
    work = await cached(
      ctx.cfg,
      ctx.store,
      ctx.jobId,
      `${taskKey(ctx, task)}-r${round + 1}${repairSuffix}.json`,
      Work,
      label,
      async () =>
        parseJSON(
          await ctx.gateway.generate(
            "writer",
            `${prompt}\n自动结构检查未通过，请严格只修改报错涉及的页面或字段（如精简超限页面的措辞），其余合格页面原样保留、不要扩写，然后仅输出完整作品 JSON：${JSON.stringify(remaining)}\n需要修复的作品：${JSON.stringify(work)}`,
          ),
        ),
    );
    if (work.kind !== want) throw Error(`修复后的作品类型 ${work.kind} 与要求 ${want} 不符`);
    applyWorkProfile(work);
    remaining = validateWork(work, availImages);
  }
  if (remaining.length) throw Error(`修复后的作品仍未通过结构检查：${remaining.join("；")}`);
  const folder = taskFolder(ctx, task, round);
  const out = await renderWork(
    work,
    task.format,
    folder,
    "submission",
    imagePaths(ctx),
  );
  const notes: string[] = [];
  if (slides) {
    // 逐页渲染；任何一页渲染失败都抛错，不交付未看过的演示文稿。
    const pages = await previewSlides(out, work.slides!.length);
    await record(
      ctx.cfg,
      ctx.store,
      ctx.jobId,
      `task-${task.id}-preview.json`,
      { pages },
      null,
    );
    for (const page of pages)
      ctx.store.artifact(ctx.jobId, "slide-preview", page, null);
  }
  const reviewText = slides
    ? JSON.stringify(
        work.slides!.map((s, i) =>
          isSemanticSlide(s)
            ? {
                page: i + 1,
                layout: s.layout,
                title: s.title,
                subtitle: s.subtitle,
                bullets: s.bullets,
                metrics: s.metrics,
                left: s.left,
                right: s.right,
                table: s.table,
                chart: s.chart?.title,
                mermaid: s.mermaid ? "含流程图/架构图" : undefined,
                image: s.imageRef ? ctx.images[s.imageRef]?.title || s.imageRef : undefined,
                steps: s.steps,
                meta: s.meta,
              }
            : {
                page: i + 1,
                text: s.elements.filter((e) => e.type === "text").map((e) => e.text),
                images: s.elements
                  .filter((e) => e.type === "image")
                  .map((e) => ctx.images[e.ref!]?.title || e.ref),
              },
        ),
      )
    : spreadsheet
      ? `# ${work.title}\n\n${work.sheets!
          .map((s) =>
            [
              `${s.name}（${s.rows.length} 行）：`,
              ...s.rows
                .slice(0, 30)
                .map((row) => row.join(" | ")),
              ...(s.rows.length > 30 ? ["…（其余行略）"] : []),
            ].join("\n"),
          )
          .join("\n\n")}`
      : `# ${work.title}\n\n${work.text}`;
  return { paths: [out], reviewText, notes, needsInput: work.needs_input };
}

async function drawImage(
  ctx: Ctx,
  task: PlanTask,
  round: number,
  feedback: string[],
): Promise<Attempt> {
  const item = ctx.brief.deliverables[task.deliverable];
  const spec = parseImageSpec([
    task.title,
    task.instructions,
    ...task.acceptance,
    item?.type || "",
    ...(item?.limits || []),
  ]);
  const visual = await cached(
    ctx.cfg,
    ctx.store,
    ctx.jobId,
    `${taskKey(ctx, task)}-r${round + 1}-brief.json`,
    VisualBrief,
    modelLabel(ctx.cfg, "writer"),
    async () =>
      parseJSON(
        await ctx.gateway.generate(
          "writer",
          `${Guard}\n根据赛事要求和选题，设计一张独特的图片作品。${strategyPrompt(ctx.selection, task.kind)}只输出 JSON {"image_prompt":"无文字的图像画面描述","caption":"由你撰写的简短图题或空字符串","caption_mode":"band","caption_color":"FFFFFF","caption_size":0.045}。图片模型只画画面、不画文字；image_prompt 建议用清晰具体的英文正向描述主体、材质、局部细节、构图与光影，切勿用否定句反复提及要避免的元素（扩散模型看到否定词里的名词反而会画出来，应改用正向材质描述，如 smooth unblemished glossy glaze across the vase belly）。若任务要求纯画面、不要出现说明文字或黑底文字带，请把 caption 设为空字符串 ""；需要独立底部图注时才填 caption 并用 "band"；海报或展板需要少量标题压在画面留白处时用 "overlay" 并给出 caption_x、caption_y（0-1 比例）、caption_size（0.02-0.08）和 caption_color（6位十六进制颜色，不含#；浅色/暖白/米色底图务必用深墨色如 "1C1F24" 或 "2B1E1A"，深色底图用浅色如 "FFFFFF"，严禁浅底配白字；caption 可用 \\n 换行区分主标题与副标题，并确保留白区不与主体图形重叠）。一张图只画一个画面，不要拼成多格。不得伪造照片或事实。${spec.orientation ? `当前目标画幅方向为 ${spec.orientation}${spec.width && spec.height ? `（${spec.width}x${spec.height}${spec.dpi ? ` @ ${spec.dpi}DPI` : ""}）` : ""}，构图必须适配该方向。` : ""}${feedback.length ? `上一版评审意见（必须解决）：${JSON.stringify(feedback)}` : ""}任务 ${JSON.stringify(task)} 要求 ${JSON.stringify(ctx.brief)} 选题 ${JSON.stringify(ctx.idea)}`,
        ),
      ),
  );
  const out = await makeVisual(
    ctx.gateway,
    visual,
    task.format as "png" | "jpg",
    taskFolder(ctx, task, round),
    spec,
  );
  return {
    paths: [out],
    reviewText: `画面设计说明：${JSON.stringify(visual)}`,
    notes: [],
  };
}

async function buildApp(
  ctx: Ctx,
  task: PlanTask,
  round: number,
  feedback: string[],
): Promise<Attempt> {
  const folder = taskFolder(ctx, task, round);
  if (round > 0) {
    const previous = join(taskFolder(ctx, task, round - 1), "workspace"),
      workspace = join(folder, "workspace");
    try {
      await lstat(workspace);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      try {
        await cp(previous, workspace, {
          recursive: true,
          filter: async (path) => {
            const name = path.split(/[\\/]/).at(-1)!;
            const info = await lstat(path);
            return (
              !name.startsWith(".") &&
              name !== "node_modules" &&
              !info.isSymbolicLink()
            );
          },
        });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      }
    }
  }
  const out = await buildSoftware(
    ctx.gateway,
    {
      brief: { ...ctx.brief, profile: profileEntries(ctx.cfg.profile) },
      idea: ctx.idea,
      task: {
        ...task,
        instructions:
          task.instructions +
          strategyPrompt(ctx.selection, task.kind) +
          projectSpecPrompt(ctx.projectSpec, task.kind),
      },
      feedback,
    },
    task.format as "zip" | "html",
    folder,
  );
  return { paths: [out], reviewText: await softwareArtifactDigest(out), notes: [] };
}

export async function produce(
  ctx: Ctx,
  task: PlanTask,
  round: number,
  feedback: string[],
): Promise<Attempt> {
  const template = ctx.brief.deliverables[task.deliverable]?.official_template;
  if (
    template &&
    (task.kind === "document" ||
      task.kind === "slides" ||
      task.kind === "spreadsheet")
  )
    return fillTemplate(ctx, task, template, round, feedback);
  // 官方要求本人手写/亲笔原件的交付物：机器不伪造扫描件，只生成排版参考稿与风险点声明。
  if (task.kind === "document" && requiresHumanOriginal(ctx, task))
    await humanOriginalBlock(ctx, task, round, feedback);
  if (task.kind === "image") return drawImage(ctx, task, round, feedback);
  if (task.kind === "software") return buildApp(ctx, task, round, feedback);
  return writeWork(ctx, task, round, feedback);
}

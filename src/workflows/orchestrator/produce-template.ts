/**
 * 官方模板填写、手写原件排版参考稿与风险点声明生成。
 */
import { basename, join } from "node:path";
import { z } from "zod";
import { parseJSON } from "../../core/gateway.js";
import { applyProfile, coveredByProfile, profileNote } from "../../core/profile.js";
import { modelLabel } from "../../agents/models.js";
import { Work, renderWork } from "../../artifacts/artifacts.js";
import {
  compareTemplate,
  downloadTemplate,
  fillTemplateSlots,
  hasFieldValue,
  inspectTemplate,
  readTemplateValues,
  renderTemplate,
  saveTemplateFile,
} from "../../artifacts/templates.js";
import { Guard, cached } from "../shared.js";
import type { PlanTask } from "./plan.js";
import {
  Blocked,
  jobDir,
  strategyPrompt,
  taskFolder,
  taskKey,
  type Attempt,
  type Ctx,
} from "./shared.js";

export async function fillTemplate(
  ctx: Ctx,
  task: PlanTask,
  templateRef: string,
  round: number,
  feedback: string[],
): Promise<Attempt> {
  if (!["docx", "pptx"].includes(task.format))
    throw new Blocked(
      `官方模板 ${task.title} 的 ${task.format} 格式无法自动保留`,
    );
  const templateUrl =
    ctx.evidence.find((e) => e.url === templateRef)?.url ||
    (/^https?:\/\//i.test(templateRef) ? templateRef : null);
  if (!templateUrl)
    throw new Blocked(`未找到可核对的官方模板地址：${templateRef}`);
  const template = await downloadTemplate(templateUrl);
  const inspection = inspectTemplate(template);
  // 无法定位字段时保留官方原件供恢复，但不能把未填写的模板登记完成。
  if (!inspection.tags.length && !inspection.slots.length) {
    const out = await saveTemplateFile(
      template,
      task.format as "docx" | "pptx",
      taskFolder(ctx, task, round),
    );
    throw new Blocked(
      `官方模板 ${task.title} 无法定位需填写字段，未填写原件仅保存在 ${out}，不能登记完成`,
    );
  }
  const targetList = inspection.tags.length
    ? inspection.tags.map((tag) => ({ id: tag, label: tag }))
    : inspection.slots.map((s) => ({ id: s.id, label: s.label }));
  const fields = await cached(
    ctx.cfg,
    ctx.store,
    ctx.jobId,
    `${taskKey(ctx, task)}-r${round + 1}-template-fields.json`,
    z.object({ values: z.record(z.string(), z.string()) }),
    modelLabel(ctx.cfg, "writer"),
    async () => {
      const raw = await ctx.gateway.generate(
        "writer",
        `${Guard}\n填写官方模板，所有文字由你撰写。${profileNote(ctx.cfg.profile)}\n严格返回 JSON {"values":{"字段id":"文字"}}，键只能是这些字段 id：${JSON.stringify(targetList)}。只填写模板要求的正式内容；个人姓名、学校、电话、邮箱、证书、真实调查、实验等资料未提供时对应字段输出空字符串，不得编造，也不要在值的开头重复“字段名：”。任务 ${JSON.stringify(task)}，比赛 ${JSON.stringify(ctx.brief)}，选题 ${JSON.stringify(ctx.idea)}，资料 ${JSON.stringify(ctx.evidence)}，原文 ${JSON.stringify(ctx.sourceText)}。返工意见 ${JSON.stringify(feedback)}`,
      );
      const parsed = z
        .object({ values: z.record(z.string(), z.string()) })
        .parse(parseJSON(raw));
      if (
        Object.keys(parsed.values).some(
          (id) => !targetList.some((s) => s.id === id),
        )
      )
        throw Error("模板填写结果包含不存在的字段 id");
      return parsed;
    },
  );
  // “无”“待定”“【待补充】”这类不是实际值：按留空处理并登记缺项，不让整份表格因此作废。
  const values = Object.fromEntries(
    Object.entries(fields.values).map(([k, v]) => {
      const text = applyProfile(String(v ?? ""), ctx.cfg.profile).trim();
      return [k, hasFieldValue(text) ? text : ""];
    }),
  );
  const data = inspection.tags.length
    ? renderTemplate(template, values)
    : fillTemplateSlots(template, values).data;
  const out = await saveTemplateFile(
    data,
    task.format as "docx" | "pptx",
    taskFolder(ctx, task, round),
  );
  // 验收按实际文件回读的字段判断，不只信写作模型的自述。
  const actual = inspection.slots.length
    ? readTemplateValues(data, inspection.slots)
    : values;
  const missing = targetList
    .filter((s) => !actual[s.id]?.trim())
    .map((s) => s.label);
  const filledLabels = targetList
    .filter((s) => actual[s.id]?.trim())
    .map((s) => `${s.label}=${actual[s.id]}`);
  // 重新打开生成的文件，核对官方模板的字段和签章位置没有在填写过程中丢失。
  const kept = compareTemplate(inspection, data);
  if (!kept.preserved)
    throw new Blocked(
      `官方模板字段缺失：${kept.missing.join("、")}；文件保留在 ${out}`,
    );
  return {
    paths: [out],
    // 模板文件没有可评审的长正文；把实际填入的字段交给评审逐项核对。
    reviewText: `官方模板 ${task.title} 填写结果（从生成文件回读）：${JSON.stringify(
      Object.fromEntries(
        targetList.map((s) => [s.label, actual[s.id] || "（留空）"]),
      ),
    )}`,
    notes: [
      `官方模板 ${task.title} 已填写 ${filledLabels.length} 处：${filledLabels.join("、") || "无"}`,
      ...(missing.length
        ? [
            `${task.title} 保持空白：${[...new Set(missing)].join("、")}（报名表不要求填满，缺真实信息时留白比编造正确）`,
          ]
        : []),
      ...(kept.preserved
        ? [
            `官方模板字段核对通过：${inspection.labels.length} 个字段和签章位置全部保留`,
          ]
        : [`官方模板字段缺失：${kept.missing.join("、")}`]),
    ],
  };
}

/** 官方要求本人手写/亲笔原件的语义特征；命中时机器只做排版参考稿，不伪造扫描件。 */
const humanOriginal =
  /手写原件|亲笔|誊抄|手写[\s\S]{0,10}(?:扫描|拍照)|(?:扫描|拍照)[\s\S]{0,10}手写|扫描页|扫描件/;

export function requiresHumanOriginal(ctx: Ctx, task: PlanTask): boolean {
  const item = ctx.brief.deliverables[task.deliverable];
  return (
    task.kind === "document" &&
    humanOriginal.test(
      [task.title, task.instructions, item?.type || "", ...task.acceptance].join(
        "\n",
      ),
    )
  );
}

/** 排版参考稿：内容按任务要求组织，供用户誊写或对照替换；不模仿手写、不代写。 */
export async function referenceDraft(
  ctx: Ctx,
  task: PlanTask,
  round: number,
  feedback: string[],
): Promise<string> {
  const item = ctx.brief.deliverables[task.deliverable];
  const prompt = `${Guard}\n该交付物官方要求用户本人手写/亲笔完成后扫描提交，机器不能伪造手写内容、手写风格或扫描件。请输出 JSON {"kind":"text","title":"排版参考稿","text":"完整参考稿正文","sources":[],"needs_input":["官方要求本人手写完成后扫描并替换本稿"]}。生成一份排版参考稿：按任务要求组织标题、正文结构与署名位置，供用户照此誊写或对照替换；不模仿手写风格，不添加印章、签名图样，不声称是官方要求的手写原件。缺少的真实资料列入 needs_input，不编造。${profileNote(ctx.cfg.profile)}${strategyPrompt(ctx.selection, task.kind)}${feedback.length ? `返工意见（仅调整参考稿内容，不改变其性质）：${JSON.stringify(feedback)}` : ""}\n任务：${JSON.stringify(task)}\n交付物：${JSON.stringify(item || null)}\n规则：${JSON.stringify(ctx.brief)}\n选题：${JSON.stringify(ctx.idea)}\n证据：${JSON.stringify(ctx.evidence.slice(0, 12).map((e) => ({ ...e, text: e.text.slice(0, 2000) })))}\n比赛提供的原文：${JSON.stringify(ctx.sourceText)}`;
  const work = Work.parse(
    parseJSON(await ctx.gateway.generate("writer", prompt)),
  );
  work.title = applyProfile(work.title, ctx.cfg.profile);
  if (work.text) work.text = applyProfile(work.text, ctx.cfg.profile);
  work.needs_input = work.needs_input.filter((x) =>
    coveredByProfile(x, ctx.cfg.profile),
  );
  const path = await renderWork(
    work,
    "docx",
    taskFolder(ctx, task, round),
    `排版参考稿-${task.id}`,
  );
  ctx.store.artifact(ctx.jobId, "reference-draft", path, modelLabel(ctx.cfg, "writer"));
  return path;
}

/** 风险点声明：说明机器产物与官方要求的差距、风险点和用户提交前必办事项；不属于提交件。 */
export async function writeRiskNote(
  ctx: Ctx,
  task: PlanTask,
  reason: string,
  draftPath?: string | null,
): Promise<string> {
  const item = ctx.brief.deliverables[task.deliverable];
  const manual = requiresHumanOriginal(ctx, task);
  const risks = [
    "本声明与所附参考稿均由机器生成，不属于官方要求的提交件，不得直接作为作品提交。",
    manual
      ? "官方要求本人手写/亲笔完成原件；参考稿仅供誊写对照，誊写必须由用户本人完成，不得由他人或 AI 代写。"
      : "官方要求使用官方模板/保留官方版式；参考稿无法保证与官方模板一致。",
    `交付格式差异：参考稿为 docx，官方要求 ${item?.formats.join("/") || "未明确"}。`,
    "参考稿内容基于给定资料与用户资料生成，誊写或替换前请逐项核对事实与个人信息的准确性。",
    `触发原因：${reason}`,
  ];
  const todos = manual
    ? [
        "按官方要求在官方翻译纸/原件上本人手写完成内容",
        "扫描或拍照生成官方要求的最终文件（按官方命名规则）",
        "用最终文件替换参考稿后再提交",
      ]
    : [
        "从官方渠道获取官方模板/格式要求并导入（compete materials）",
        "按官方模板重新排版或填写后提交",
      ];
  const lines = [
    `# 风险点声明：${task.title}`,
    "本文件由系统自动生成，用于说明本次产物与官方要求的差距。它不属于提交件，请勿提交给主办方。",
    "## 官方要求",
    `- 交付格式：${item?.formats.join("/") || "未明确"}`,
    ...(item?.official_template ? [`- 官方模板：${item.official_template}`] : []),
    "## 机器产出的参考稿",
    draftPath
      ? `- 排版参考稿：${basename(draftPath)}（供誊写对照或替换，不是官方要求的手写/模板原件）`
      : "- 本次未生成参考稿",
    "## 风险点",
    ...risks.map((r, i) => `${i + 1}. ${r}`),
    "## 提交前你必须完成",
    ...todos.map((t, i) => `${i + 1}. ${t}`),
  ].join("\n\n");
  return renderWork(
    Work.parse({ kind: "text", title: `风险点声明：${task.title}`, text: lines, sources: [] }),
    "docx",
    join(jobDir(ctx), "risk"),
    `风险点声明-${task.id}`,
  );
}

/** 手写原件类交付物：生成参考稿后明确失败，等待用户补齐真实原件。 */
export async function humanOriginalBlock(
  ctx: Ctx,
  task: PlanTask,
  round: number,
  feedback: string[],
): Promise<never> {
  const draftPath = await referenceDraft(ctx, task, round, feedback);
  const err = new Blocked(
    `该交付物官方要求用户本人手写/亲笔完成，机器不能伪造手写内容或扫描件；已生成排版参考稿 ${basename(draftPath)} 供誊写对照，风险点声明见任务产物`,
  );
  err.detail = { draftPath };
  throw err;
}

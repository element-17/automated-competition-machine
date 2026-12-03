/**
 * 作品结构 Schema、排版规则解析与渲染前静态校验。
 */
import { z } from "zod";
import { ChartSpec } from "../diagrams.js";
import {
  SemanticSlide,
  contrastRatio,
  slideThemes,
  validateSemanticSlide,
} from "../slide-templates.js";

const color = z.string().regex(/^[0-9A-Fa-f]{6}$/);

/** 结构化文档排版规格：既可由公告自动解析，也可由规划/写作指定，渲染层直接落盘执行。 */
export const Typography = z.object({
  titleFont: z.string().default("黑体"),
  titleSizePt: z.number().min(10).max(48).default(22),
  headingFont: z.string().default("黑体"),
  bodyFont: z.string().default("宋体"),
  bodySizePt: z.number().min(8).max(24).default(12),
  lineSpacing: z.number().min(1).max(3).default(1.5),
  firstLineIndentChars: z.number().min(0).max(4).default(2),
  spaceBeforePt: z.number().min(0).max(36).default(0),
  spaceAfterPt: z.number().min(0).max(36).default(0),
  marginCm: z.number().min(1).max(5).default(2.54),
  pageNumbers: z.boolean().default(true),
  coverPage: z.boolean().default(false),
  pdfLayout: z.enum(["document", "portfolio"]).default("document"),
});
export type Typography = z.infer<typeof Typography>;

const cnFontSizes: [RegExp, number][] = [
  [/初号/, 42],
  [/小初/, 36],
  [/小一/, 24],
  [/一号/, 26],
  [/小二/, 18],
  [/二号/, 22],
  [/小三/, 15],
  [/三号/, 16],
  [/小四/, 12],
  [/四号/, 14],
  [/小五/, 9],
  [/五号/, 10.5],
];
const cnFonts = [
  "仿宋_GB2312",
  "仿宋",
  "楷体",
  "黑体",
  "宋体",
  "微软雅黑",
  "Times New Roman",
];

/** 从赛事规则或任务说明里提取明确的排版参数，直接交给渲染器执行。 */
export function parseTypographyRules(texts: string[]): Partial<Typography> {
  const joined = texts.filter(Boolean).join("\n");
  if (!joined.trim()) return {};
  const out: Partial<Typography> = {};
  const bodySeg = /正文[^。\n；;]{0,40}/.exec(joined)?.[0] || joined;
  for (const font of cnFonts) {
    if (bodySeg.includes(font)) {
      out.bodyFont = font;
      break;
    }
  }
  const titleSeg = /标题[^。\n；;]{0,30}/.exec(joined)?.[0];
  if (titleSeg) {
    for (const font of cnFonts) {
      if (titleSeg.includes(font)) {
        out.titleFont = font;
        out.headingFont = font;
        break;
      }
    }
    for (const [re, pt] of cnFontSizes) {
      if (re.test(titleSeg)) {
        out.titleSizePt = pt;
        break;
      }
    }
  }
  for (const [re, pt] of cnFontSizes) {
    if (re.test(bodySeg)) {
      out.bodySizePt = pt;
      break;
    }
  }
  const ptMatch = /正文[^。\n]{0,20}?(\d+(?:\.\d+)?)\s*(?:磅|pt)/i.exec(joined);
  if (ptMatch) out.bodySizePt = Number(ptMatch[1]);
  if (/单倍行距/.test(joined)) out.lineSpacing = 1.0;
  else if (/1\.25\s*倍行距/.test(joined)) out.lineSpacing = 1.25;
  else if (/1\.5\s*倍行距/.test(joined)) out.lineSpacing = 1.5;
  else if (/(?:2|双|两)\s*倍行距/.test(joined)) out.lineSpacing = 2.0;
  else {
    const fixedPt = /固定值\s*(\d+(?:\.\d+)?)\s*(?:磅|pt)/i.exec(joined);
    if (fixedPt) {
      const ratio = Number(fixedPt[1]) / (out.bodySizePt || 12);
      if (ratio >= 1 && ratio <= 3) out.lineSpacing = Number(ratio.toFixed(2));
    }
  }
  if (/段前段后\s*0|段前\s*0[^0-9]{0,6}段后\s*0/.test(joined)) {
    out.spaceBeforePt = 0;
    out.spaceAfterPt = 0;
  }
  if (/左对齐|取消首行缩进|不缩进/.test(joined)) out.firstLineIndentChars = 0;
  const margin = /页边距[^\d]{0,10}(\d+(?:\.\d+)?)\s*(?:cm|厘米)/i.exec(joined);
  if (margin) {
    const cm = Number(margin[1]);
    if (cm >= 1 && cm <= 5) out.marginCm = cm;
  }
  if (/画册|作品集|图文对开|三联图|海报合集|图片\s*PDF|PDF\s*图集/i.test(joined))
    out.pdfLayout = "portfolio";
  return out;
}

export const Element = z
  .object({
    type: z.enum(["text", "rect", "ellipse", "line", "image"]).default("text"),
    ref: z.string().optional(),
    text: z.string().max(2000).default(""),
    x: z.number().min(0),
    y: z.number().min(0),
    w: z.number().positive(),
    h: z.number().positive(),
    fontSize: z.number().min(8).max(72).default(24),
    color: color.default("202832"),
    fill: color.optional(),
    bold: z.boolean().default(false),
  })
  .superRefine((e, ctx) => {
    if (e.type === "text" && !e.text.trim())
      ctx.addIssue({ code: "custom", message: "文本元素不能为空" });
    if (e.type === "image" && !e.ref?.trim())
      ctx.addIssue({
        code: "custom",
        message: "图片元素必须用 ref 指定图片任务 id",
      });
  });

export const FreeformSlide = z.object({
  background: color.default("FFFFFF"),
  elements: z.array(Element).min(1).max(30),
});
export const Slide = z.union([SemanticSlide, FreeformSlide]);
export type Slide = z.infer<typeof Slide>;
export const isSemanticSlide = (s: Slide): s is SemanticSlide => "layout" in s;

/** 工作表：第一行约定为表头行；单元格一律字符串，公式由禁用规则挡在 validateWork。 */
export const Sheet = z.object({
  name: z.string().trim().min(1).max(60),
  rows: z.array(z.array(z.string().max(2000)).max(40)).min(1).max(1000),
});

export const Work = z
  .object({
    kind: z.enum(["text", "slides", "spreadsheet"]),
    title: z.string().min(1),
    text: z.string().optional(),
    slides: z.array(Slide).max(40).optional(),
    theme: z.enum(slideThemes).optional(),
    typography: Typography.partial().optional(),
    sheets: z.array(Sheet).max(8).optional(),
    sources: z.array(z.string()).default([]),
    needs_input: z.array(z.string()).default([]),
  })
  .superRefine((x, ctx) => {
    if (x.kind === "text" && !x.text?.trim())
      ctx.addIssue({ code: "custom", message: "文字作品为空" });
    if (x.kind === "slides" && !x.slides?.length)
      ctx.addIssue({ code: "custom", message: "PPT 没有幻灯片" });
    if (x.kind === "spreadsheet" && !x.sheets?.length)
      ctx.addIssue({ code: "custom", message: "工作簿没有工作表" });
  });
export type Work = z.infer<typeof Work>;

/** 剥掉代码块后扫描正文里的 Markdown 图片引用。 */
export function markdownImageRefs(text: string): { alt: string; ref: string }[] {
  const stripped = text.replace(/```[\s\S]*?```/g, "");
  return [
    ...stripped.matchAll(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g),
  ].map((m) => ({
    alt: m[1]!.trim(),
    ref: m[2]!.trim(),
  }));
}

export function validateWork(
  work: Work,
  images?: Record<string, string>,
): string[] {
  const issues: string[] = [];
  if (work.kind === "text" && work.text) {
    // 禁止在正文里编造不存在的 Markdown 图片链接（如 image_xxx.png），并拦下写成 [sim-chart-1] 的裸图片代号占位。
    if (images) {
      for (const img of markdownImageRefs(work.text)) {
        if (/^data:image\//i.test(img.ref)) continue;
        if (!images[img.ref])
          issues.push(
            `正文引用了不存在的图片 ${img.ref}；只能引用已生成图片（${Object.keys(images).join("、") || "当前无可用图片"}）或改用 mermaid/chart 代码块绘制图示，不得虚构图片链接`,
          );
      }
      const withoutCodeOrMdImg = work.text
        .replace(/```[\s\S]*?```/g, "")
        .replace(/!\[[^\]]*\]\([^)\s]+(?:\s+"[^"]*")?\)/g, "");
      for (const ref of Object.keys(images)) {
        const escaped = ref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const bareBracket = new RegExp(`\\[${escaped}\\]`);
        const bareToken = new RegExp(
          `(?<![A-Za-z0-9_-])${escaped}(?![A-Za-z0-9_-])`,
        );
        if (
          bareBracket.test(withoutCodeOrMdImg) ||
          bareToken.test(withoutCodeOrMdImg)
        ) {
          issues.push(
            `正文出现了未渲染的图片内部代号「${ref}」（如 [${ref}]）；请改用标准 Markdown 图片语法 \`![图题](${ref})\` 嵌入图片，并在正文中改用“如图1所示”等自然语言指代`,
          );
        }
      }
    }
    // 校验内嵌 chart 代码块的 JSON 合法性。
    for (const m of work.text.matchAll(/```chart\s*\r?\n([\s\S]*?)```/gi)) {
      try {
        ChartSpec.parse(JSON.parse(m[1]!.trim()));
      } catch (e) {
        issues.push(
          `内嵌 chart 图表配置无效：${e instanceof Error ? e.message.slice(0, 180) : String(e)}`,
        );
      }
    }
  }
  if (work.kind === "slides") {
    for (const [i, slide] of (work.slides || []).entries()) {
      if (isSemanticSlide(slide)) {
        issues.push(...validateSemanticSlide(slide, i + 1, images));
        continue;
      }
      const textElements = slide.elements.filter((e) => e.type === "text");
      if (textElements.length) {
        const maxFont = Math.max(...textElements.map((e) => e.fontSize));
        const minFont = Math.min(...textElements.map((e) => e.fontSize));
        const hasTitle =
          maxFont >= 28 ||
          (maxFont >= 24 &&
            (textElements.length === 1 || maxFont >= minFont + 6));
        if (!hasTitle)
          issues.push(
            `第 ${i + 1} 页缺少标题级文本（当前最大字号 ${maxFont}，应不少于 28 或比正文字号大至少 6pt 且不少于 24）`,
          );
        const totalChars = textElements
          .map((e) => e.text.replace(/\s+/g, "").length)
          .reduce((a, b) => a + b, 0);
        if (totalChars > 220)
          issues.push(
            `第 ${i + 1} 页文字过多（共 ${totalChars} 字，超过 220 字上限），请精简要点或拆页`,
          );
      }
      for (const [j, e] of slide.elements.entries()) {
        if (e.x + e.w > 13.3334 || e.y + e.h > 7.5)
          issues.push(`第 ${i + 1} 页第 ${j + 1} 个元素越界`);
        if (e.type === "image" && images && !images[e.ref!])
          issues.push(
            `第 ${i + 1} 页第 ${j + 1} 个图片元素引用了不存在的图片 ${e.ref}；只能使用 ${Object.keys(images).join("、") || "（当前没有可用图片，请删除图片元素）"}`,
          );
        if (e.type === "text") {
          if (e.fontSize < 14)
            issues.push(
              `第 ${i + 1} 页第 ${j + 1} 个文本框字号 ${e.fontSize} 小于 14，投影难以辨认`,
            );
          // 查找文字下方的实心色块（若有），按有效底色计算 WCAG 对比度。
          let effectiveBg = slide.background;
          for (let k = j - 1; k >= 0; k--) {
            const bgEl = slide.elements[k]!;
            if (
              bgEl.type === "rect" &&
              bgEl.fill &&
              bgEl.x <= e.x + 0.05 &&
              bgEl.y <= e.y + 0.05 &&
              bgEl.x + bgEl.w >= e.x + e.w - 0.05 &&
              bgEl.y + bgEl.h >= e.y + e.h - 0.05
            ) {
              effectiveBg = bgEl.fill;
              break;
            }
          }
          const ratio = contrastRatio(e.color, effectiveBg);
          if (ratio < 3)
            issues.push(
              `第 ${i + 1} 页第 ${j + 1} 个文本框颜色 #${e.color} 与背景 #${effectiveBg} 对比度仅 ${ratio.toFixed(2)}（低于 3.0）`,
            );
          const approxChars =
            Math.max(1, Math.floor((e.w * 72) / (e.fontSize * 0.9))) *
            Math.max(1, Math.floor((e.h * 72) / (e.fontSize * 1.25)));
          if (e.text.length > approxChars * 1.4)
            issues.push(`第 ${i + 1} 页第 ${j + 1} 个文本框可能溢出`);
          for (let k = 0; k < j; k++) {
            const other = slide.elements[k];
            if (other?.type !== "text") continue;
            const w = Math.max(
              0,
              Math.min(e.x + e.w, other.x + other.w) - Math.max(e.x, other.x),
            );
            const h = Math.max(
              0,
              Math.min(e.y + e.h, other.y + other.h) - Math.max(e.y, other.y),
            );
            if (w * h > Math.min(e.w * e.h, other.w * other.h) * 0.05)
              issues.push(`第 ${i + 1} 页第 ${k + 1} 与 ${j + 1} 个文本框重叠`);
          }
        }
      }
    }
  }
  if (work.kind === "spreadsheet") {
    const names = new Set<string>();
    for (const [i, sheet] of (work.sheets || []).entries()) {
      if (/[\\/?*[\]:]/.test(sheet.name))
        issues.push(`工作表 ${i + 1} 名称含 Excel 不允许的字符：${sheet.name}`);
      if (names.has(sheet.name))
        issues.push(`工作表名称重复：${sheet.name}`);
      names.add(sheet.name);
      if (sheet.rows.every((row) => row.every((cell) => !cell.trim())))
        issues.push(`工作表 ${sheet.name} 没有任何内容`);
      for (const [r, row] of sheet.rows.entries())
        for (const [c, cell] of row.entries())
          if (cell.trim().startsWith("="))
            issues.push(
              `工作表 ${sheet.name} 第 ${r + 1} 行第 ${c + 1} 列以 = 开头；本系统只交付数据单元格，不写公式`,
            );
    }
  }
  return issues;
}

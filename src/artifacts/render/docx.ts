/**
 * Markdown → Word (DOCX) 排版引擎：行内富文本、表格、插图、公式与完整文档构建。
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type FileChild,
} from "docx";
import sharp from "sharp";
import { ChartSpec, renderChartPng, renderMermaidPng } from "../diagrams.js";
import {
  cleanBareLatexInProse,
  isSignatureLine,
  isTableRow,
  isTableSep,
  mathRuns,
  splitTableCells,
} from "./math.js";
import { Typography, type Work } from "./schema.js";

/** 行内 **加粗**、*斜体*、`代码`、$公式$ / \(公式\) / \[公式\] 转为 Word TextRun。 */
function inlineRuns(
  line: string,
  base: { font?: string; size?: number; bold?: boolean; color?: string } = {},
): TextRun[] {
  const normalized = cleanBareLatexInProse(line);
  const tokenRe =
    /(\*\*[^*]+\*\*|\$\$[^$]+\$\$|\$[^$\n]+\$|\\\[(?:(?!\\\])[^\n])+\\\]|\\\((?:(?!\\\))[^\n])+\\\)|`[^`\n]+`|\*[^*\n]+\*)/g;
  const out: TextRun[] = [];
  let last = 0;
  for (const m of normalized.matchAll(tokenRe)) {
    if (m.index! > last)
      out.push(new TextRun({ text: normalized.slice(last, m.index!), ...base }));
    const tok = m[0];
    if (tok.startsWith("**") && tok.endsWith("**"))
      out.push(...inlineRuns(tok.slice(2, -2), { ...base, bold: true }));
    else if (tok.startsWith("$$") && tok.endsWith("$$"))
      out.push(...mathRuns(tok.slice(2, -2), base));
    else if (tok.startsWith("$") && tok.endsWith("$"))
      out.push(...mathRuns(tok.slice(1, -1), base));
    else if (tok.startsWith("\\[") && tok.endsWith("\\]"))
      out.push(...mathRuns(tok.slice(2, -2), base));
    else if (tok.startsWith("\\(") && tok.endsWith("\\)"))
      out.push(...mathRuns(tok.slice(2, -2), base));
    else if (tok.startsWith("`") && tok.endsWith("`"))
      out.push(
        new TextRun({
          text: tok.slice(1, -1),
          font: "Consolas",
          size: base.size ? Math.max(18, base.size - 2) : 20,
          shading: { type: ShadingType.CLEAR, fill: "F1F5F9" },
        }),
      );
    else if (tok.startsWith("*") && tok.endsWith("*"))
      out.push(new TextRun({ text: tok.slice(1, -1), ...base, italics: true }));
    last = m.index! + tok.length;
  }
  if (last < normalized.length)
    out.push(new TextRun({ text: normalized.slice(last), ...base }));
  return out.length ? out : [new TextRun({ text: normalized, ...base })];
}

async function buildDocxTable(
  headers: string[],
  rows: string[][],
  typo: Typography,
  images: Record<string, string> = {},
): Promise<Table> {
  const cols = Math.max(headers.length, ...rows.map((r) => r.length));
  const cellFont = {
    font: typo.bodyFont,
    size: Math.max(18, Math.round(typo.bodySizePt * 2) - 2),
  };
  const border = { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" };
  const padRow = (r: string[]) =>
    Array.from({ length: cols }, (_, i) => r[i] ?? "");

  const renderCellParagraphs = async (cell: string): Promise<Paragraph[]> => {
    const imgRe = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    const matches = [...cell.matchAll(imgRe)];
    if (!matches.length) {
      return [
        new Paragraph({
          spacing: { line: 280, before: 0, after: 0 },
          children: inlineRuns(cell, cellFont),
        }),
      ];
    }
    const paras: Paragraph[] = [];
    let rest = cell;
    for (const m of matches) {
      const ref = m[2]!.trim();
      const filePath = images[ref];
      if (filePath && existsSync(filePath)) {
        const png = await sharp(await readFile(filePath))
          .resize({ width: 960, height: 720, fit: "inside", withoutEnlargement: true })
          .png()
          .toBuffer();
        const meta = await sharp(png).metadata();
        const maxW = cols <= 2 ? 230 : 160;
        const maxH = 180;
        const ow = meta.width || 600,
          oh = meta.height || 450;
        const scale = Math.min(maxW / ow, maxH / oh, 1);
        paras.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 40, after: 40 },
            children: [
              new ImageRun({
                data: png,
                transformation: {
                  width: Math.max(80, Math.round(ow * scale)),
                  height: Math.max(60, Math.round(oh * scale)),
                },
                type: "png",
              }),
            ],
          }),
        );
        rest = rest.replace(m[0], "").trim();
      }
    }
    if (rest) {
      paras.push(
        new Paragraph({
          alignment: paras.length ? AlignmentType.CENTER : AlignmentType.LEFT,
          spacing: { line: 280, before: 20, after: 0 },
          children: inlineRuns(rest, cellFont),
        }),
      );
    }
    return paras.length
      ? paras
      : [new Paragraph({ spacing: { line: 280, before: 0, after: 0 }, children: [] })];
  };

  const headerRow = new TableRow({
    tableHeader: true,
    children: padRow(headers).map(
      (cell) =>
        new TableCell({
          shading: { type: ShadingType.CLEAR, fill: "1B4F72" },
          margins: { top: 80, bottom: 80, left: 120, right: 120 },
          borders: { top: border, bottom: border, left: border, right: border },
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { line: 280, before: 0, after: 0 },
              children: inlineRuns(cell, {
                ...cellFont,
                bold: true,
                color: "FFFFFF",
              }),
            }),
          ],
        }),
    ),
  });
  const bodyRows = await Promise.all(
    rows.map(
      async (row, ri) =>
        new TableRow({
          cantSplit: true,
          children: await Promise.all(
            padRow(row).map(
              async (cell) =>
                new TableCell({
                  shading:
                    ri % 2 === 1
                      ? { type: ShadingType.CLEAR, fill: "F8FAFC" }
                      : undefined,
                  margins: { top: 70, bottom: 70, left: 120, right: 120 },
                  borders: { top: border, bottom: border, left: border, right: border },
                  children: await renderCellParagraphs(cell),
                }),
            ),
          ),
        }),
    ),
  );
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...bodyRows],
  });
}

async function imageBlocks(
  data: Buffer,
  caption: string,
  figIndex: number,
  typo: Typography,
): Promise<Paragraph[]> {
  const png = await sharp(data)
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();
  const meta = await sharp(png).metadata();
  const maxW = 480,
    maxH = 310;
  const origW = meta.width || 800,
    origH = meta.height || 500;
  const scale = Math.min(maxW / origW, maxH / origH, 1);
  const w = Math.max(120, Math.round(origW * scale));
  const h = Math.max(80, Math.round(origH * scale));
  const out: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      keepNext: Boolean(caption.trim()),
      spacing: { before: 160, after: 80 },
      children: [
        new ImageRun({
          data: png,
          transformation: { width: w, height: h },
          type: "png",
        }),
      ],
    }),
  ];
  if (caption.trim()) {
    out.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 160 },
        children: [
          new TextRun({
            text: /^图\s*\d+/.test(caption.trim())
              ? caption.trim()
              : `图 ${figIndex}  ${caption.trim()}`,
            font: typo.headingFont,
            size: Math.max(18, Math.round(typo.bodySizePt * 2) - 2),
            color: "475569",
          }),
        ],
      }),
    );
  }
  return out;
}

/** 把写作模型的 Markdown 正文转为完整 Word 块（支持表格、有序/无序列表、公式、嵌入式图片与 Mermaid/Chart 图示）。 */
export async function markdownDocxBlocks(
  title: string,
  text: string,
  opts: { typography?: Partial<Typography>; images?: Record<string, string> } = {},
): Promise<FileChild[]> {
  const typo = Typography.parse(opts.typography || {});
  const images = opts.images || {};
  const lines = text.split(/\r?\n/);
  const first = lines.findIndex((l) => l.trim());
  if (first >= 0 && lines[first]!.replace(/^#+\s*/, "").trim() === title.trim())
    lines.splice(first, 1);

  const bodyHalfPt = Math.round(typo.bodySizePt * 2);
  const lineTwips = Math.round(240 * typo.lineSpacing);
  const indentTwips = Math.round(typo.firstLineIndentChars * typo.bodySizePt * 20);
  const beforeTwips = Math.round(typo.spaceBeforePt * 20);
  const afterTwips = Math.round(typo.spaceAfterPt * 20);
  const headingSizes = [
    Math.round((typo.bodySizePt + 4) * 2),
    Math.round((typo.bodySizePt + 2) * 2),
    Math.round((typo.bodySizePt + 1) * 2),
  ];
  const headingLevels = [
    HeadingLevel.HEADING_1,
    HeadingLevel.HEADING_2,
    HeadingLevel.HEADING_3,
  ];

  // A4 版心宽约 450pt：长标题（如 19–26 汉字）按默认 22pt 易在末尾孤立折出 1–2 个字，自适应微调字号让单行居中更均衡。
  const titleUnits = [...title.trim()].reduce(
    (sum, ch) => sum + (/[\u2E80-\u9FFF\uFF00-\uFFEF]/.test(ch) ? 1 : 0.55),
    0,
  );
  const effectiveTitlePt =
    titleUnits > 18 && titleUnits <= 27
      ? Math.max(16, Math.min(typo.titleSizePt, Math.floor(430 / titleUnits)))
      : typo.titleSizePt;

  const out: FileChild[] = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      spacing: { before: 120, after: 240, line: lineTwips },
      children: [
        new TextRun({
          text: title,
          font: typo.titleFont,
          size: Math.round(effectiveTitlePt * 2),
          bold: true,
          color: "111827",
        }),
      ],
    }),
  ];

  let figCount = 0;
  let orderedListInstance = 0;
  let inOrderedList = false;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    const isOrderedLine = /^\s*(\d+)\.\s+(.*)$/.test(line);
    if (!isOrderedLine) inOrderedList = false;

    // 1. 围栏代码块（mermaid / chart / 普通代码）
    const fence = /^\s*```([a-z0-9_-]*)\s*$/i.exec(line);
    if (fence) {
      const lang = (fence[1] || "").toLowerCase();
      const buf: string[] = [];
      let j = i + 1;
      while (j < lines.length && !/^\s*```\s*$/.test(lines[j]!)) {
        buf.push(lines[j]!);
        j++;
      }
      i = j;
      const body = buf.join("\n").trim();
      if (!body) continue;
      if (lang === "mermaid") {
        figCount++;
        const png = await renderMermaidPng(body);
        out.push(...(await imageBlocks(png.data, `系统结构与流程示意`, figCount, typo)));
        continue;
      }
      if (lang === "chart") {
        figCount++;
        const spec = ChartSpec.parse(JSON.parse(body));
        const png = await renderChartPng(spec);
        out.push(...(await imageBlocks(png.data, spec.title, figCount, typo)));
        continue;
      }
      const keepWholeCodeBlock = buf.length <= 36;
      for (const [ci, codeLine] of buf.entries()) {
        out.push(
          new Paragraph({
            keepNext: keepWholeCodeBlock ? ci < buf.length - 1 : ci < Math.min(buf.length - 1, 4),
            shading: { type: ShadingType.CLEAR, fill: "F8FAFC" },
            indent: { left: 240, right: 240 },
            spacing: { line: 260, before: 20, after: 20 },
            children: [
              new TextRun({ text: codeLine || " ", font: "Consolas", size: 19, color: "1E293B" }),
            ],
          }),
        );
      }
      continue;
    }

    // 2. 独立块级公式 $$ ... $$ 或 \[ ... \]（支持单行与多行）
    const singleDisplayMath =
      /^\s*\$\$(.+)\$\$\s*$/.exec(line) || /^\s*\\\[(.+)\\\]\s*$/.exec(line);
    if (singleDisplayMath) {
      out.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 100, after: 100, line: lineTwips },
          children: mathRuns(singleDisplayMath[1]!, { font: typo.bodyFont, size: bodyHalfPt }),
        }),
      );
      continue;
    }
    if (/^\s*(?:\$\$|\\\[)\s*$/.test(line)) {
      const endRe = line.trim() === "$$" ? /^\s*\$\$\s*$/ : /^\s*\\\]\s*$/;
      const buf: string[] = [];
      let j = i + 1;
      while (j < lines.length && !endRe.test(lines[j]!)) {
        buf.push(lines[j]!);
        j++;
      }
      i = j;
      out.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 100, after: 100, line: lineTwips },
          children: mathRuns(buf.join(" "), { font: typo.bodyFont, size: bodyHalfPt }),
        }),
      );
      continue;
    }

    // 3. Markdown 表格
    if (isTableRow(line) && i + 1 < lines.length && isTableSep(lines[i + 1]!)) {
      const headers = splitTableCells(line);
      const rows: string[][] = [];
      let j = i + 2;
      while (j < lines.length && isTableRow(lines[j]!)) {
        rows.push(splitTableCells(lines[j]!));
        j++;
      }
      i = j - 1;
      out.push(await buildDocxTable(headers, rows, typo, images));
      out.push(new Paragraph({ spacing: { before: 0, after: 120 }, children: [] }));
      continue;
    }

    // 4. 分隔线 --- / ***
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      out.push(
        new Paragraph({
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "CBD5E1" } },
          spacing: { before: 80, after: 120 },
          children: [],
        }),
      );
      continue;
    }

    // 5. 独立图片行 ![alt](ref)
    const imgLine = /^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)\s*$/.exec(line);
    if (imgLine) {
      const alt = imgLine[1]!.trim();
      const ref = imgLine[2]!.trim();
      const filePath = images[ref];
      if (filePath && existsSync(filePath)) {
        figCount++;
        out.push(...(await imageBlocks(await readFile(filePath), alt, figCount, typo)));
        continue;
      }
    }

    // 6. 标题
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const lvl = Math.min(h[1]!.length, 3) - 1;
      out.push(
        new Paragraph({
          heading: headingLevels[lvl]!,
          keepNext: true,
          spacing: { before: lvl === 0 ? 220 : 160, after: 100, line: lineTwips },
          children: inlineRuns(h[2]!.replace(/\*\*/g, ""), {
            font: typo.headingFont,
            size: headingSizes[lvl]!,
            bold: true,
            color: lvl === 0 ? "1B4F72" : "1F2937",
          }),
        }),
      );
      continue;
    }

    // 7. 无序列表
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (bullet) {
      out.push(
        new Paragraph({
          bullet: { level: 0 },
          spacing: { line: lineTwips, before: beforeTwips, after: Math.max(40, afterTwips) },
          children: inlineRuns(bullet[1]!, { font: typo.bodyFont, size: bodyHalfPt }),
        }),
      );
      continue;
    }

    // 8. 有序列表（每段独立列表或从 1. 重新开始时分配新 instance，防止跨章节编号顺延成 3/4/5/9/10）
    const ordered = /^\s*(\d+)\.\s+(.*)$/.exec(line);
    if (ordered) {
      if (!inOrderedList || ordered[1] === "1") {
        orderedListInstance++;
        inOrderedList = true;
      }
      out.push(
        new Paragraph({
          numbering: { reference: "ordered-list", level: 0, instance: orderedListInstance },
          spacing: { line: lineTwips, before: beforeTwips, after: Math.max(40, afterTwips) },
          children: inlineRuns(ordered[2]!, { font: typo.bodyFont, size: bodyHalfPt }),
        }),
      );
      continue;
    }

    // 9. 引用块
    if (/^\s*>\s?/.test(line)) {
      out.push(
        new Paragraph({
          indent: { left: 420 },
          border: { left: { style: BorderStyle.SINGLE, size: 18, color: "2E86C1" } },
          shading: { type: ShadingType.CLEAR, fill: "F8FAFC" },
          spacing: { line: lineTwips, before: 60, after: 60 },
          children: inlineRuns(line.replace(/^\s*>\s?/, ""), {
            font: typo.bodyFont,
            size: bodyHalfPt,
            color: "334155",
          }),
        }),
      );
      continue;
    }

    // 10. 表题（防孤行并与下方表格保持同页）、正文与署名短行
    const isTableCaption = /^(?:\*\*)?(?:表\s*\d+|Table\s*\d+)/i.test(line.trim());
    const sig = isSignatureLine(line);
    out.push(
      new Paragraph({
        children: inlineRuns(line.trim(), { font: typo.bodyFont, size: bodyHalfPt }),
        ...(isTableCaption ? { keepNext: true, alignment: AlignmentType.CENTER } : {}),
        ...(sig || isTableCaption || !indentTwips ? {} : { indent: { firstLine: indentTwips } }),
        spacing: {
          line: lineTwips,
          before: isTableCaption ? Math.max(120, beforeTwips) : beforeTwips,
          after: isTableCaption ? 60 : afterTwips,
        },
      }),
    );
  }
  return out;
}

/** 保持兼容的同步段落接口；新导出统一走 markdownDocxBlocks。 */
export function markdownParagraphs(title: string, text: string): Paragraph[] {
  const typo = Typography.parse({});
  const lines = text.split(/\r?\n/);
  const first = lines.findIndex((l) => l.trim());
  if (first >= 0 && lines[first]!.replace(/^#+\s*/, "").trim() === title.trim())
    lines.splice(first, 1);
  const out = [
    new Paragraph({
      text: title,
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
    }),
  ];
  const levels = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3];
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      out.push(
        new Paragraph({
          text: h[2]!.replace(/\*\*/g, ""),
          heading: levels[Math.min(h[1]!.length, 3) - 1]!,
        }),
      );
      continue;
    }
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (bullet) {
      out.push(
        new Paragraph({
          children: inlineRuns(bullet[1]!, { font: typo.bodyFont, size: 24 }),
          bullet: { level: 0 },
        }),
      );
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      out.push(
        new Paragraph({
          children: inlineRuns(line.replace(/^\s*>\s?/, ""), {
            font: typo.bodyFont,
            size: 24,
          }),
          indent: { left: 480 },
        }),
      );
      continue;
    }
    out.push(
      new Paragraph({
        children: inlineRuns(line.trim(), { font: typo.bodyFont, size: 24 }),
        ...(isSignatureLine(line) ? {} : { indent: { firstLine: 480 } }),
        spacing: { line: 360 },
      }),
    );
  }
  return out;
}

export async function buildDocxBuffer(
  work: Work,
  images: Record<string, string>,
): Promise<Buffer> {
  const typo = Typography.parse(work.typography || {});
  const marginTwips = Math.round(typo.marginCm * 566.93);
  const children = await markdownDocxBlocks(work.title, work.text!, {
    typography: typo,
    images,
  });
  const doc = new Document({
    numbering: {
      config: [
        {
          reference: "ordered-list",
          levels: [
            {
              level: 0,
              format: LevelFormat.DECIMAL,
              text: "%1.",
              alignment: AlignmentType.START,
              style: { paragraph: { indent: { left: 600, hanging: 340 } } },
            },
          ],
        },
      ],
    },
    styles: {
      default: {
        document: {
          run: {
            font: typo.bodyFont,
            size: Math.round(typo.bodySizePt * 2),
          },
          paragraph: {
            spacing: { line: Math.round(240 * typo.lineSpacing) },
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: {
              top: marginTwips,
              bottom: marginTwips,
              left: marginTwips,
              right: marginTwips,
            },
          },
        },
        ...(typo.pageNumbers
          ? {
              footers: {
                default: new Footer({
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      children: [
                        new TextRun({
                          children: [PageNumber.CURRENT],
                          font: typo.bodyFont,
                          size: 18,
                          color: "64748B",
                        }),
                      ],
                    }),
                  ],
                }),
              },
            }
          : {}),
        children,
      },
    ],
  });
  return Buffer.from(await Packer.toBuffer(doc));
}

/**
 * Markdown → HTML、纯文本及 PDFKit 结构化回退渲染。
 */
import { createWriteStream, existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import sharp from "sharp";
import { ChartSpec, renderChartPng, renderMermaidPng } from "../diagrams.js";
import {
  cleanBareLatexInProse,
  isSignatureLine,
  isTableRow,
  isTableSep,
  normalizeMathText,
  splitTableCells,
} from "./math.js";
import { Typography, type Work } from "./schema.js";

const PDFDocument = createRequire(import.meta.url)(
  "pdfkit",
) as typeof import("pdfkit");

const escHtml = (x: string) =>
  x
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function inlineHtml(line: string): string {
  const normalized = cleanBareLatexInProse(line);
  const tokenRe =
    /(\*\*[^*]+\*\*|\$\$[^$]+\$\$|\$[^$\n]+\$|\\\[(?:(?!\\\])[^\n])+\\\]|\\\((?:(?!\\\))[^\n])+\\\)|`[^`\n]+`|\*[^*\n]+\*)/g;
  let out = "",
    last = 0;
  for (const m of normalized.matchAll(tokenRe)) {
    if (m.index! > last) out += escHtml(normalized.slice(last, m.index!));
    const tok = m[0];
    if (tok.startsWith("**") && tok.endsWith("**"))
      out += `<strong>${inlineHtml(tok.slice(2, -2))}</strong>`;
    else if (
      tok.startsWith("$$") ||
      tok.startsWith("$") ||
      tok.startsWith("\\[") ||
      tok.startsWith("\\(")
    ) {
      const rawInner =
        tok.startsWith("\\[") || tok.startsWith("\\(")
          ? tok.slice(2, -2)
          : tok.replace(/^\$\$?|\$\$?$/g, "");
      const inner = normalizeMathText(rawInner);
      out += escHtml(inner)
        .replace(/_\{([^{}]+)\}/g, (_, s) => `<sub>${s.replace(/_([A-Za-z0-9]+)/g, "$1")}</sub>`)
        .replace(/\^\{([^{}]+)\}/g, "<sup>$1</sup>")
        .replace(/_([A-Za-z0-9Α-Ωα-ω∞ℓ∂∇])/g, "<sub>$1</sub>")
        .replace(/\^([A-Za-z0-9Α-Ωα-ω°∞*+\-′'])/g, "<sup>$1</sup>");
    } else if (tok.startsWith("`"))
      out += `<code>${escHtml(tok.slice(1, -1))}</code>`;
    else if (tok.startsWith("*"))
      out += `<em>${escHtml(tok.slice(1, -1))}</em>`;
    last = m.index! + tok.length;
  }
  if (last < normalized.length) out += escHtml(normalized.slice(last));
  return out;
}

/** 渲染高质量 A4 HTML 文档（支持画册 portfolio 与正式文档 document 两种打印样式）。 */
export async function markdownToHtml(
  title: string,
  text: string,
  opts: { typography?: Partial<Typography>; images?: Record<string, string> } = {},
): Promise<string> {
  const typo = Typography.parse(opts.typography || {});
  const images = opts.images || {};
  const lines = text.split(/\r?\n/);
  const first = lines.findIndex((l) => l.trim());
  if (first >= 0 && lines[first]!.replace(/^#+\s*/, "").trim() === title.trim())
    lines.splice(first, 1);

  const blocks: string[] = [];
  let figCount = 0;
  const imgDataUri = async (buf: Buffer) => {
    const png = await sharp(buf)
      .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer();
    return `data:image/png;base64,${png.toString("base64")}`;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trimEnd();
    if (!line.trim()) continue;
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
        const uri = await imgDataUri((await renderMermaidPng(body)).data);
        blocks.push(
          `<figure><img src="${uri}" alt="图 ${figCount}"/><figcaption>图 ${figCount} 系统结构与流程示意</figcaption></figure>`,
        );
        continue;
      }
      if (lang === "chart") {
        figCount++;
        const spec = ChartSpec.parse(JSON.parse(body));
        const uri = await imgDataUri((await renderChartPng(spec)).data);
        blocks.push(
          `<figure><img src="${uri}" alt="${escHtml(spec.title)}"/><figcaption>图 ${figCount} ${escHtml(spec.title)}</figcaption></figure>`,
        );
        continue;
      }
      blocks.push(`<pre><code>${escHtml(body)}</code></pre>`);
      continue;
    }
    const singleDisplayMath =
      /^\s*\$\$(.+)\$\$\s*$/.exec(line) || /^\s*\\\[(.+)\\\]\s*$/.exec(line);
    if (singleDisplayMath) {
      blocks.push(
        `<p style="text-align:center;text-indent:0">${inlineHtml(`$$${singleDisplayMath[1]!}$$`)}</p>`,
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
      blocks.push(
        `<p style="text-align:center;text-indent:0">${inlineHtml(`$$${buf.join(" ")}$$`)}</p>`,
      );
      continue;
    }
    if (isTableRow(line) && i + 1 < lines.length && isTableSep(lines[i + 1]!)) {
      const headers = splitTableCells(line);
      const rows: string[][] = [];
      let j = i + 2;
      while (j < lines.length && isTableRow(lines[j]!)) {
        rows.push(splitTableCells(lines[j]!));
        j++;
      }
      i = j - 1;
      blocks.push(
        `<table><thead><tr>${headers.map((h) => `<th>${inlineHtml(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inlineHtml(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`,
      );
      continue;
    }
    const imgLine = /^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)\s*$/.exec(line);
    if (imgLine && images[imgLine[2]!.trim()] && existsSync(images[imgLine[2]!.trim()]!)) {
      figCount++;
      const uri = await imgDataUri(await readFile(images[imgLine[2]!.trim()]!));
      const cap = imgLine[1]!.trim();
      blocks.push(
        `<figure><img src="${uri}" alt="${escHtml(cap)}"/><figcaption>${cap ? escHtml(/^图\s*\d+/.test(cap) ? cap : `图 ${figCount} ${cap}`) : `图 ${figCount}`}</figcaption></figure>`,
      );
      continue;
    }
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      blocks.push("<hr/>");
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const lvl = Math.min(h[1]!.length + 1, 4);
      blocks.push(`<h${lvl}>${inlineHtml(h[2]!)}</h${lvl}>`);
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      let j = i;
      while (j < lines.length && /^\s*[-*+]\s+(.*)$/.test(lines[j]!)) {
        items.push(`<li>${inlineHtml(lines[j]!.replace(/^\s*[-*+]\s+/, ""))}</li>`);
        j++;
      }
      i = j - 1;
      blocks.push(`<ul>${items.join("")}</ul>`);
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      let j = i;
      while (j < lines.length && /^\s*\d+\.\s+(.*)$/.test(lines[j]!)) {
        items.push(`<li>${inlineHtml(lines[j]!.replace(/^\s*\d+\.\s+/, ""))}</li>`);
        j++;
      }
      i = j - 1;
      blocks.push(`<ol>${items.join("")}</ol>`);
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      blocks.push(`<blockquote>${inlineHtml(line.replace(/^\s*>\s?/, ""))}</blockquote>`);
      continue;
    }
    const cls = isSignatureLine(line) ? ' class="sig"' : "";
    blocks.push(`<p${cls}>${inlineHtml(line.trim())}</p>`);
  }

  const isPortfolio = typo.pdfLayout === "portfolio";
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
@page { size: A4; margin: ${typo.marginCm}cm; }
body { font-family: "${typo.bodyFont}", "Microsoft YaHei", "Noto Sans CJK SC", serif; font-size: ${typo.bodySizePt}pt; line-height: ${typo.lineSpacing}; color: #1C2833; margin: 0; }
h1.doc-title { font-family: "${typo.titleFont}", "Microsoft YaHei", sans-serif; font-size: ${typo.titleSizePt}pt; text-align: center; color: ${isPortfolio ? "#1B4F72" : "#111827"}; margin: 0 0 18pt 0; ${isPortfolio ? "padding-bottom: 10pt; border-bottom: 2.5pt solid #1B4F72;" : ""} }
h2, h3, h4 { font-family: "${typo.headingFont}", "Microsoft YaHei", sans-serif; color: #1B4F72; page-break-after: avoid; margin: 14pt 0 6pt 0; }
h2 { font-size: ${typo.bodySizePt + 4}pt; } h3 { font-size: ${typo.bodySizePt + 2}pt; } h4 { font-size: ${typo.bodySizePt + 1}pt; }
p { margin: ${typo.spaceBeforePt}pt 0 ${typo.spaceAfterPt || 4}pt 0; text-indent: ${typo.firstLineIndentChars}em; text-align: justify; }
p.sig { text-indent: 0; margin: 2pt 0; }
ul, ol { margin: 4pt 0 8pt 0; padding-left: 2em; } li { margin: 2pt 0; }
blockquote { margin: 8pt 0; padding: 6pt 12pt; border-left: 3pt solid #2E86C1; background: #F8FAFC; color: #334155; }
table { width: 100%; border-collapse: collapse; margin: 10pt 0; font-size: ${Math.max(9, typo.bodySizePt - 1)}pt; page-break-inside: avoid; }
th { background: #1B4F72; color: #FFF; padding: 6pt 8pt; border: 0.5pt solid #CBD5E1; text-align: center; }
td { padding: 5pt 8pt; border: 0.5pt solid #CBD5E1; }
tbody tr:nth-child(even) { background: #F8FAFC; }
figure { margin: 12pt 0; text-align: center; page-break-inside: avoid; ${isPortfolio ? "background: #F8FAFC; padding: 10pt; border: 0.75pt solid #E2E8F0; border-radius: 6pt;" : ""} }
figure img { max-width: 100%; max-height: ${isPortfolio ? "16cm" : "11.5cm"}; object-fit: contain; }
figcaption { font-family: "${typo.headingFont}", sans-serif; font-size: ${Math.max(9, typo.bodySizePt - 1.5)}pt; color: #475569; margin-top: 6pt; }
pre { background: #F8FAFC; padding: 8pt 10pt; border: 0.5pt solid #E2E8F0; border-radius: 4pt; font-family: Consolas, monospace; font-size: 9.5pt; white-space: pre-wrap; }
code { font-family: Consolas, monospace; background: #F1F5F9; padding: 1pt 3pt; border-radius: 2pt; font-size: 0.92em; }
hr { border: none; border-top: 0.75pt solid #CBD5E1; margin: 12pt 0; }
</style></head><body><h1 class="doc-title">${escHtml(title)}</h1>${blocks.join("\n")}</body></html>`;
}

/** 纯文本：去掉 Markdown 与数学美元符标记，保留标题。 */
export const plainText = (title: string, text: string) => {
  const cleaned = text
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\$\$?([^$\n]+)\$\$?/g, (_, expr) =>
      normalizeMathText(expr).replace(/[_^]\{([^{}]+)\}/g, "$1"),
    );
  return `${title}\n\n${cleaned}`;
};

export async function renderPdfViaPdfkit(
  work: Work,
  out: string,
  images: Record<string, string>,
): Promise<void> {
  const font = [
    process.env.COMPETE_PDF_FONT,
    "C:\\Windows\\Fonts\\simhei.ttf",
    "/usr/share/fonts/truetype/arphic/ukai.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  ].find((x) => x && existsSync(x));
  if (!font)
    throw Error("没有可用的 PDF 字体，请通过 COMPETE_PDF_FONT 设置字体路径");
  if (/[^\x00-\x7F]/.test(work.text!) && font.includes("DejaVuSans"))
    throw Error(
      "PDF 需要中文字体，请通过 COMPETE_PDF_FONT 指定可嵌入的中文 TTF 字体",
    );
  const typo = Typography.parse(work.typography || {});
  const marginPt = Math.round(typo.marginCm * 28.35);
  await new Promise<void>((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margins: { top: marginPt, bottom: marginPt, left: marginPt, right: marginPt },
    });
    const stream = createWriteStream(out);
    stream.on("finish", resolve);
    stream.on("error", reject);
    doc.on("error", reject);
    (async () => {
      try {
        doc.pipe(stream);
        doc.font(font).fontSize(typo.titleSizePt).text(work.title, { align: "center" });
        doc.moveDown(0.8);
        const lines = work.text!.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i]!.trim();
          if (!line) continue;
          const img = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(line);
          if (img && images[img[2]!] && existsSync(images[img[2]!])) {
            const png = await sharp(images[img[2]!])
              .resize({ width: 1000, fit: "inside" })
              .png()
              .toBuffer();
            doc.image(png, { fit: [450, 320], align: "center" });
            if (img[1]) doc.fontSize(10).text(img[1], { align: "center" });
            doc.moveDown(0.4);
            continue;
          }
          const h = /^(#{1,6})\s+(.*)$/.exec(line);
          if (h) {
            const sz = Math.max(typo.bodySizePt + 1, typo.bodySizePt + 5 - h[1]!.length);
            doc.moveDown(0.4).fontSize(sz).text(h[2]!.replace(/\*\*/g, ""));
            doc.moveDown(0.2);
            continue;
          }
          const clean = line
            .replace(/\*\*([^*]+)\*\*/g, "$1")
            .replace(/\$\$?([^$\n]+)\$\$?/g, (_, e) => normalizeMathText(e));
          doc.fontSize(typo.bodySizePt).text(clean, {
            indent: isSignatureLine(line) ? 0 : typo.firstLineIndentChars * typo.bodySizePt,
            lineGap: Math.round(typo.bodySizePt * (typo.lineSpacing - 1)),
          });
        }
        doc.end();
      } catch (e) {
        stream.destroy();
        reject(e);
      }
    })();
  });
}

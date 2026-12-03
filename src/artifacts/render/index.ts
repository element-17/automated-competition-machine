/**
 * 作品多格式统一导出入口（DOCX / PDF / PPTX / XLSX / MD / TXT）。
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { docxToPdf, renderHtmlToPdf } from "../doc-render.js";
import { buildDocxBuffer } from "./docx.js";
import { markdownToHtml, plainText, renderPdfViaPdfkit } from "./html-pdf.js";
import { Typography, validateWork, type Work } from "./schema.js";
import { renderPptx, renderSpreadsheet } from "./slides-sheets.js";

export {
  Typography,
  parseTypographyRules,
  Element,
  FreeformSlide,
  Slide,
  isSemanticSlide,
  Sheet,
  Work,
  markdownImageRefs,
  validateWork,
} from "./schema.js";
export { normalizeMathText } from "./math.js";
export { markdownDocxBlocks, markdownParagraphs } from "./docx.js";
export { markdownToHtml } from "./html-pdf.js";

export async function renderWork(
  work: Work,
  format: string,
  folder: string,
  baseName = "submission",
  images: Record<string, string> = {},
): Promise<string> {
  await mkdir(folder, { recursive: true });
  const ext = format.toLowerCase().replace(/^\./, "");
  const allowed =
    work.kind === "slides"
      ? ["pptx"]
      : work.kind === "spreadsheet"
        ? ["xlsx"]
        : ["txt", "md", "docx", "pdf"];
  if (!allowed.includes(ext))
    throw Error(
      `当前无法制作 ${work.kind}/${ext}，已保留研究和方案；需要相应制作适配器`,
    );
  const issues = validateWork(
    work,
    work.kind === "slides" || work.kind === "text" ? images : undefined,
  );
  if (issues.length) throw Error(`作品自动检查未通过：${issues.join("；")}`);
  const out = join(folder, `${baseName}.${ext}`);
  if (ext === "xlsx") return renderSpreadsheet(work, out);
  if (ext === "pptx") {
    await renderPptx(work, out, images);
  } else if (ext === "pdf") {
    const typo = Typography.parse(work.typography || {});
    let done = false;
    // 画册/作品集 PDF 优先走 HTML+CSS Print → Chromium；正式文稿优先走 DOCX 同源样式 → Office 转 PDF。
    if (typo.pdfLayout === "portfolio") {
      try {
        const html = await markdownToHtml(work.title, work.text!, {
          typography: typo,
          images,
        });
        await renderHtmlToPdf(html, out);
        done = true;
      } catch {
        // 无浏览器时继续尝试 DOCX 转 PDF。
      }
    }
    if (!done) {
      const tempDir = await mkdtemp(join(tmpdir(), "pdf-from-docx-"));
      try {
        const tempDocx = join(tempDir, "source.docx");
        await writeFile(tempDocx, await buildDocxBuffer(work, images));
        await docxToPdf(tempDocx, out);
        done = true;
      } catch {
        // Office 不可用时再尝试 HTML → Chromium，最后退回结构化 pdfkit。
      } finally {
        await rm(tempDir, { recursive: true, force: true }).catch(() => {});
      }
    }
    if (!done) {
      try {
        const html = await markdownToHtml(work.title, work.text!, {
          typography: typo,
          images,
        });
        await renderHtmlToPdf(html, out);
        done = true;
      } catch {
        // 无浏览器时退回结构化 pdfkit。
      }
    }
    if (!done) await renderPdfViaPdfkit(work, out, images);
  } else if (ext === "docx") {
    await writeFile(out, await buildDocxBuffer(work, images));
  } else if (ext === "md") {
    await writeFile(
      out,
      /^#\s/.test(work.text!.trimStart())
        ? work.text!
        : `# ${work.title}\n\n${work.text}`,
      "utf8",
    );
  } else {
    await writeFile(out, plainText(work.title, work.text!), "utf8");
  }
  return out;
}

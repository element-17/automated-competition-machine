/**
 * 产物实测：读取 DOCX / PDF / PPTX / XLSX / ZIP / 图片的客观指标与可读性。
 */
import { readFile, stat } from "node:fs/promises";
import { extname } from "node:path";
import JSZip from "jszip";
import sharp from "sharp";
import { readSource } from "../../competition/sources.js";
import { countPdfImages } from "../doc-render.js";
import { inspectTemplate } from "../templates.js";
import { readXlsx, xlsxText } from "../xlsx.js";
import type { ArtifactMetrics } from "./types.js";

export async function measureArtifact(path: string): Promise<ArtifactMetrics> {
  const result: ArtifactMetrics = {
    path,
    bytes: (await stat(path)).size,
    errors: [],
  };
  const ext = extname(path).toLowerCase();
  try {
    if ([".txt", ".md", ".docx", ".pdf"].includes(ext)) {
      const text = await readSource(path);
      result.text = text;
      result.characters = Array.from(text.replace(/\s/gu, "")).length;
      const han = text.match(/\p{Script=Han}/gu);
      if (han) result.hanCharacters = han.length;
      if (!han)
        result.words = (
          text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || []
        ).length;
    }
    if ([".pptx", ".zip"].includes(ext)) {
      const zip = await JSZip.loadAsync(await readFile(path));
      result.entries = Object.values(zip.files)
        .filter((f) => !f.dir)
        .map((f) => f.name);
      if (ext === ".pptx") {
        result.pages = result.entries.filter((p) =>
          /^ppt\/slides\/slide\d+\.xml$/.test(p),
        ).length;
        result.imageCount = result.entries.filter((p) =>
          /^ppt\/media\/.+\.(?:png|jpe?g|webp|gif)$/i.test(p),
        ).length;
      }
    }
    if (ext === ".pdf") {
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const task = pdfjs.getDocument({
        data: new Uint8Array(await readFile(path)),
        useSystemFonts: true,
      });
      const doc = await task.promise;
      try {
        result.pages = doc.numPages;
      } finally {
        await doc.destroy();
      }
      result.imageCount = await countPdfImages(path).catch(() => 0);
    }
    if ([".png", ".jpg", ".jpeg"].includes(ext)) {
      const info = await sharp(path).metadata();
      result.width = info.width;
      result.height = info.height;
      if (info.density) result.dpi = info.density;
    }
    // xlsx 必须能被真实解析成 OOXML 工作簿；改名冒充的 CSV/HTML 在这里直接报错。
    if (ext === ".xlsx") {
      const workbook = await readXlsx(await readFile(path));
      result.sheets = workbook.sheets.length;
      result.rows = workbook.sheets.reduce((sum, s) => sum + s.rows.length, 0);
      result.text = xlsxText(workbook);
      result.characters = Array.from(result.text.replace(/\s/gu, "")).length;
      // 首工作表的表头行作为可核对栏目（“需填写学校、学院…”），值取首条数据行。
      const header = workbook.sheets[0]?.rows[0] || [];
      const dataRow = workbook.sheets[0]?.rows[1] || [];
      result.fields = header.filter((h) => h.trim());
      result.fieldValues = Object.fromEntries(
        header
          .map((h, i): [string, string[]] => [h.trim(), [dataRow[i] || ""]])
          .filter(([h]) => h),
      );
    }
    // 报名表类规则常写成“需填写团队名称、参赛赛题和所在赛区”，用文档里的实际标签逐项核对；
    // 同时读取 DOCX 实际表格数、嵌入图片数与默认字体/字号/行距，供评审直接核验排版属性。
    if (ext === ".docx") {
      const rawBuf = await readFile(path);
      const inspection = inspectTemplate(rawBuf, false);
      result.fields = inspection.labels;
      result.fieldValues = inspection.fieldValues;
      try {
        const zip = await JSZip.loadAsync(rawBuf);
        const docXml =
          (await zip.file("word/document.xml")?.async("string")) || "";
        const stylesXml =
          (await zip.file("word/styles.xml")?.async("string")) || "";
        result.tableCount = (docXml.match(/<w:tbl\b/g) || []).length;
        const drawings = (docXml.match(/<w:drawing\b|<w:pict\b/g) || []).length;
        const media = Object.keys(zip.files).filter((n) =>
          /^word\/media\/.+\.(?:png|jpe?g|webp|gif)$/i.test(n),
        ).length;
        result.imageCount = Math.max(drawings, media);
        const fontMatch =
          /<w:rFonts[^>]*w:(?:eastAsia|ascii)="([^"]+)"/.exec(stylesXml) ||
          /<w:rFonts[^>]*w:(?:eastAsia|ascii)="([^"]+)"/.exec(docXml);
        const szMatch =
          /<w:sz[^>]*w:val="(\d+)"/.exec(stylesXml) ||
          /<w:sz[^>]*w:val="(\d+)"/.exec(docXml);
        const lineMatch =
          /<w:spacing[^>]*w:line="(\d+)"/.exec(stylesXml) ||
          /<w:spacing[^>]*w:line="(\d+)"/.exec(docXml);
        result.typography = {
          ...(fontMatch ? { bodyFont: fontMatch[1] } : {}),
          ...(szMatch ? { bodySizePt: Number(szMatch[1]) / 2 } : {}),
          ...(lineMatch
            ? { lineSpacing: Number((Number(lineMatch[1]) / 240).toFixed(2)) }
            : {}),
        };
      } catch {
        /* 非标准打包已在上方由 readSource / inspectTemplate 报告错误。 */
      }
    }
  } catch (e) {
    result.errors.push(e instanceof Error ? e.message : String(e));
  }
  return result;
}

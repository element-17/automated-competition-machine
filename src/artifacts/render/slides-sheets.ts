/**
 * PPTX 演示文稿与 XLSX 工作簿导出引擎。
 */
import { readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import JSZip from "jszip";
import sharp from "sharp";
import { runOfficecli } from "../officecli.js";
import { SLIDE_THEMES, renderSemanticSlide } from "../slide-templates.js";
import { readXlsx } from "../xlsx.js";
import { isSemanticSlide, type Work } from "./schema.js";

const PptxGenJS = createRequire(import.meta.url)("pptxgenjs") as new () => any;

/** PPT 中的图片压缩为 JPEG（最长边 1920），避免多张 5 MB 级的 PNG 让演示文稿过大。 */
async function slideImage(path: string) {
  const data = await sharp(path)
    .resize({
      width: 1920,
      height: 1920,
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: 85 })
    .toBuffer();
  return `data:image/jpeg;base64,${data.toString("base64")}`;
}

/** 列号转 Excel 列字母（0 起始）：0→A，25→Z，26→AA。 */
const colLetter = (index: number): string => {
  let n = index + 1,
    out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
};

/** officecli 可能把纯数字写成数值单元格，回读比对时按数值宽限。 */
const sameCell = (a: string, b: string): boolean =>
  a === b ||
  (a.trim() !== "" &&
    b.trim() !== "" &&
    Number.isFinite(Number(a)) &&
    Number.isFinite(Number(b)) &&
    Number(a) === Number(b));

/** 用 officecli 真实创建 OOXML 工作簿；关闭驻留进程后逐格回读核对，不靠命令自述。 */
export async function renderSpreadsheet(work: Work, out: string): Promise<string> {
  const sheets = work.sheets!;
  const commands: Record<string, unknown>[] = [];
  for (const [i, sheet] of sheets.entries()) {
    commands.push(
      i === 0
        ? { command: "set", path: "/Sheet1", props: { name: sheet.name } }
        : {
            command: "add",
            parent: "/",
            type: "sheet",
            props: { name: sheet.name },
          },
    );
    for (const [r, row] of sheet.rows.entries())
      for (const [c, value] of row.entries())
        if (value !== "")
          commands.push({
            command: "set",
            path: `/${sheet.name}/${colLetter(c)}${r + 1}`,
            props: { value, ...(r === 0 ? { bold: "true" } : {}) },
          });
  }
  const batchFile = `${out}.batch.json`;
  await writeFile(batchFile, JSON.stringify(commands), "utf8");
  try {
    await runOfficecli(["create", out], 60_000);
    await runOfficecli(["batch", out, "--input", batchFile], 300_000);
    await runOfficecli(["validate", out], 60_000);
    await runOfficecli(["close", out], 60_000).catch(() => {});
    const written = await readXlsx(await readFile(out));
    const missing: string[] = [];
    for (const [i, sheet] of sheets.entries()) {
      const actual = written.sheets[i];
      if (!actual) {
        missing.push(`工作表 ${sheet.name} 缺失`);
        continue;
      }
      for (const [r, row] of sheet.rows.entries())
        for (const [c, value] of row.entries())
          if (value !== "" && !sameCell(actual.rows[r]?.[c] ?? "", value))
            missing.push(
              `${sheet.name} ${colLetter(c)}${r + 1}：应为 ${value}，实际 ${actual.rows[r]?.[c] ?? "（空）"}`,
            );
    }
    if (missing.length)
      throw Error(`工作簿回读核对不一致：${missing.slice(0, 8).join("；")}`);
    return out;
  } finally {
    await rm(batchFile, { force: true }).catch(() => {});
  }
}

export async function renderPptx(
  work: Work,
  out: string,
  images: Record<string, string>,
): Promise<void> {
  const ppt = new PptxGenJS();
  ppt.layout = "LAYOUT_WIDE";
  ppt.author = "Competition CLI";
  ppt.subject = "Competition entry";
  const theme = SLIDE_THEMES[work.theme || "academic-blue"];
  const total = work.slides!.length;
  for (const [index, slide] of work.slides!.entries()) {
    if (isSemanticSlide(slide)) {
      await renderSemanticSlide(ppt, slide, {
        theme,
        index,
        total,
        deckTitle: work.title,
        images,
      });
      continue;
    }
    const page = ppt.addSlide();
    page.background = { color: slide.background };
    for (const e of slide.elements) {
      if (e.type === "image") {
        page.addImage({
          data: await slideImage(images[e.ref!]!),
          x: e.x,
          y: e.y,
          w: e.w,
          h: e.h,
          sizing: { type: "contain", w: e.w, h: e.h },
        });
      } else if (e.type === "text")
        page.addText(e.text, {
          x: e.x,
          y: e.y,
          w: e.w,
          h: e.h,
          fontFace: "Microsoft YaHei",
          fontSize: e.fontSize,
          color: e.color,
          bold: e.bold,
          margin: 0,
          breakLine: false,
          fit: "shrink",
        });
      else
        page.addShape(ppt.ShapeType[e.type], {
          x: e.x,
          y: e.y,
          w: e.w,
          h: e.h,
          line: { color: e.color },
          ...(e.fill ? { fill: { color: e.fill } } : {}),
        });
    }
  }
  await ppt.writeFile({ fileName: out });
  const archive = await JSZip.loadAsync(await readFile(out));
  const count = Object.keys(archive.files).filter((x) =>
    /^ppt\/slides\/slide\d+\.xml$/.test(x),
  ).length;
  if (count !== work.slides!.length) throw Error("PPT 页数校验失败");
}

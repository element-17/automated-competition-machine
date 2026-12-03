/**
 * 语义幻灯片公共装饰：页眉页脚、图片自适应缩放与行首符号清理。
 */
import sharp from "sharp";
import type { SemanticSlide, SlideTheme } from "./themes.js";

export type SlideRenderContext = {
  ppt: any;
  page: any;
  theme: SlideTheme;
  slide: SemanticSlide;
  index: number;
  total: number;
  deckTitle: string;
  images: Record<string, string>;
  bodyTop: number;
};

/** 剥掉模型自带的行首项目符号（避免母版统一加“• / ▪”后出现“• ◆”双重符号）。 */
export const stripBullet = (text: string) =>
  text
    .replace(
      /^\s*(?:[•▪▸►◆◇●○■□★☆✓✔✅🔹🔸▶\-–—\*]|(?:\d+|[一二三四五六七八九十]+)[.、)])\s*/u,
      "",
    )
    .trim();

export async function toFittedImage(
  input: string | Buffer,
  box: { x: number; y: number; w: number; h: number },
): Promise<{ data: string; x: number; y: number; w: number; h: number }> {
  const img = sharp(input);
  const meta = await img.metadata();
  const data = await img
    .resize({ width: 1920, height: 1920, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 88 })
    .toBuffer();
  const iw = meta.width || 1600;
  const ih = meta.height || 900;
  const aspect = iw / ih;
  const boxAspect = box.w / box.h;
  let w = box.w;
  let h = box.h;
  if (aspect > boxAspect) h = box.w / aspect;
  else w = box.h * aspect;
  return {
    data: `data:image/jpeg;base64,${data.toString("base64")}`,
    x: Number((box.x + (box.w - w) / 2).toFixed(3)),
    y: Number((box.y + (box.h - h) / 2).toFixed(3)),
    w: Number(w.toFixed(3)),
    h: Number(h.toFixed(3)),
  };
}

export function addHeader(
  ppt: any,
  page: any,
  theme: SlideTheme,
  slide: SemanticSlide,
  index: number,
  total: number,
  deckTitle: string,
) {
  page.addShape(ppt.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 13.333,
    h: 0.1,
    fill: { color: theme.primary },
    line: { color: theme.primary },
  });
  if (slide.kicker) {
    page.addText(slide.kicker.toUpperCase(), {
      x: 0.65,
      y: 0.24,
      w: 5,
      h: 0.28,
      fontFace: "Microsoft YaHei",
      fontSize: 11,
      bold: true,
      color: theme.accent,
      margin: 0,
    });
  }
  page.addText(slide.title, {
    x: 0.65,
    y: slide.kicker ? 0.52 : 0.34,
    w: 11.4,
    h: 0.62,
    fontFace: "Microsoft YaHei",
    fontSize: 28,
    bold: true,
    color: theme.text,
    margin: 0,
    fit: "shrink",
  });
  if (slide.subtitle) {
    page.addText(slide.subtitle, {
      x: 0.65,
      y: slide.kicker ? 1.14 : 0.98,
      w: 11.8,
      h: 0.36,
      fontFace: "Microsoft YaHei",
      fontSize: 14,
      color: theme.muted,
      margin: 0,
      fit: "shrink",
    });
  }
  page.addShape(ppt.ShapeType.line, {
    x: 0.65,
    y: slide.subtitle ? 1.42 : 1.24,
    w: 12.03,
    h: 0,
    line: { color: theme.border, width: 1 },
  });
  // 页脚
  page.addText(slide.footnote || deckTitle, {
    x: 0.65,
    y: 7.08,
    w: 10.5,
    h: 0.28,
    fontFace: "Microsoft YaHei",
    fontSize: 10,
    color: theme.muted,
    margin: 0,
  });
  page.addText(`${index + 1} / ${total}`, {
    x: 11.5,
    y: 7.08,
    w: 1.18,
    h: 0.28,
    fontFace: "Microsoft YaHei",
    fontSize: 10,
    bold: true,
    color: theme.muted,
    align: "right",
    margin: 0,
  });
}

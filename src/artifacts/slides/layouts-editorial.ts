/**
 * 文字与结构化母版：cover、ending、toc、hero-stats、two-column。
 */
import { stripBullet, toFittedImage, type SlideRenderContext } from "./chrome.js";

export async function renderCoverSlide(
  ctx: SlideRenderContext,
  palette: { isDarkTheme: boolean; coverText: string; coverMuted: string },
) {
  const { ppt, page, theme, slide, images } = ctx;
  const { isDarkTheme, coverText, coverMuted } = palette;
  page.addShape(ppt.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 0.28,
    h: 7.5,
    fill: { color: theme.primary },
    line: { color: theme.primary },
  });
  const hasHero = !!(slide.imageRef && images[slide.imageRef]);
  const textW = hasHero ? 7.2 : 11.4;
  if (slide.kicker) {
    page.addText(slide.kicker, {
      x: 0.9,
      y: 1.35,
      w: textW,
      h: 0.4,
      fontFace: "Microsoft YaHei",
      fontSize: 14,
      bold: true,
      color: isDarkTheme ? theme.primary : coverText,
      margin: 0,
    });
  }
  page.addText(slide.title, {
    x: 0.9,
    y: 1.9,
    w: textW,
    h: 2.1,
    fontFace: "Microsoft YaHei",
    fontSize: 38,
    bold: true,
    color: coverText,
    margin: 0,
    fit: "shrink",
  });
  if (slide.subtitle) {
    page.addText(slide.subtitle, {
      x: 0.9,
      y: 4.15,
      w: textW,
      h: 0.9,
      fontFace: "Microsoft YaHei",
      fontSize: 18,
      color: coverMuted,
      margin: 0,
      fit: "shrink",
    });
  }
  if (slide.meta?.length) {
    page.addText(slide.meta.join("   |   "), {
      x: 0.9,
      y: 6.1,
      w: textW,
      h: 0.65,
      fontFace: "Microsoft YaHei",
      fontSize: 14,
      color: coverMuted,
      margin: 0,
    });
  }
  if (hasHero) {
    page.addImage(
      await toFittedImage(images[slide.imageRef!]!, { x: 8.45, y: 1.15, w: 4.35, h: 5.2 }),
    );
  }
}

export function renderEndingSlide(
  ctx: SlideRenderContext,
  palette: { coverText: string; coverMuted: string },
) {
  const { ppt, page, theme, slide } = ctx;
  const { coverText, coverMuted } = palette;
  page.addShape(ppt.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 13.333,
    h: 0.12,
    fill: { color: theme.primary },
    line: { color: theme.primary },
  });
  page.addText(slide.title, {
    x: 1.0,
    y: 1.7,
    w: 11.33,
    h: 1.2,
    fontFace: "Microsoft YaHei",
    fontSize: 38,
    bold: true,
    color: coverText,
    align: "center",
    fit: "shrink",
  });
  if (slide.subtitle) {
    page.addText(slide.subtitle, {
      x: 1.4,
      y: 3.05,
      w: 10.53,
      h: 0.7,
      fontFace: "Microsoft YaHei",
      fontSize: 18,
      color: coverMuted,
      align: "center",
    });
  }
  if (slide.bullets?.length) {
    const n = slide.bullets.length;
    const cardW = (11.2 - (n - 1) * 0.3) / n;
    slide.bullets.forEach((b, i) => {
      const cx = 1.06 + i * (cardW + 0.3);
      page.addShape(ppt.ShapeType.roundRect, {
        x: cx,
        y: 4.15,
        w: cardW,
        h: 1.35,
        rectRadius: 0.06,
        fill: { color: theme.surface },
        line: { color: theme.border },
      });
      page.addText(b, {
        x: cx + 0.18,
        y: 4.3,
        w: cardW - 0.36,
        h: 1.05,
        fontFace: "Microsoft YaHei",
        fontSize: 14,
        bold: true,
        color: theme.text,
        align: "center",
        valign: "middle",
        fit: "shrink",
      });
    });
  }
  if (slide.meta?.length) {
    page.addText(slide.meta.join("   ·   "), {
      x: 1.0,
      y: 6.2,
      w: 11.33,
      h: 0.5,
      fontFace: "Microsoft YaHei",
      fontSize: 14,
      color: coverMuted,
      align: "center",
    });
  }
}

export function renderTocSlide(ctx: SlideRenderContext) {
  const { ppt, page, theme, slide, bodyTop } = ctx;
  const items = slide.bullets?.length
    ? slide.bullets
    : (slide.steps || []).map((s) => `${s.phase}  ${s.title}`);
  const cols = items.length <= 3 ? 1 : 2;
  const rows = Math.ceil(items.length / cols);
  const colW = cols === 1 ? 12.0 : 5.85;
  const cardH = Math.min(1.4, (5.1 - (rows - 1) * 0.25) / Math.max(1, rows));
  items.forEach((item, i) => {
    const col = cols === 1 ? 0 : Math.floor(i / rows);
    const row = cols === 1 ? i : i % rows;
    const x = 0.65 + col * (colW + 0.33);
    const y = bodyTop + 0.15 + row * (cardH + 0.25);
    page.addShape(ppt.ShapeType.roundRect, {
      x,
      y,
      w: colW,
      h: cardH,
      fill: { color: theme.surface },
      line: { color: theme.border },
    });
    page.addShape(ppt.ShapeType.rect, {
      x,
      y,
      w: 0.72,
      h: cardH,
      fill: { color: theme.primary },
      line: { color: theme.primary },
    });
    page.addText(String(i + 1).padStart(2, "0"), {
      x,
      y,
      w: 0.72,
      h: cardH,
      fontFace: "Microsoft YaHei",
      fontSize: 22,
      bold: true,
      color: theme.onPrimary,
      align: "center",
      valign: "middle",
    });
    page.addText(item, {
      x: x + 0.9,
      y: y + 0.12,
      w: colW - 1.08,
      h: cardH - 0.24,
      fontFace: "Microsoft YaHei",
      fontSize: 17,
      bold: true,
      color: theme.text,
      valign: "middle",
      fit: "shrink",
    });
  });
}

export function renderHeroStatsSlide(ctx: SlideRenderContext) {
  const { ppt, page, theme, slide, bodyTop } = ctx;
  const cards = slide.metrics || [];
  const n = Math.max(1, cards.length);
  const gap = 0.28;
  const cardW = (12.03 - gap * (n - 1)) / n;
  const cardH = slide.bullets?.length ? 2.75 : 4.4;
  cards.forEach((m, i) => {
    const x = 0.65 + i * (cardW + gap);
    page.addShape(ppt.ShapeType.roundRect, {
      x,
      y: bodyTop + 0.15,
      w: cardW,
      h: cardH,
      rectRadius: 0.05,
      fill: { color: theme.surface },
      line: { color: theme.border },
    });
    page.addShape(ppt.ShapeType.rect, {
      x,
      y: bodyTop + 0.15,
      w: cardW,
      h: 0.1,
      fill: { color: i % 2 === 0 ? theme.primary : theme.accent },
      line: { color: i % 2 === 0 ? theme.primary : theme.accent },
    });
    page.addText(m.value, {
      x: x + 0.2,
      y: bodyTop + 0.45,
      w: cardW - 0.4,
      h: 0.95,
      fontFace: "Microsoft YaHei",
      fontSize: 34,
      bold: true,
      color: theme.primary,
      align: "center",
      valign: "middle",
      fit: "shrink",
    });
    page.addText(m.label, {
      x: x + 0.2,
      y: bodyTop + 1.45,
      w: cardW - 0.4,
      h: 0.45,
      fontFace: "Microsoft YaHei",
      fontSize: 16,
      bold: true,
      color: theme.text,
      align: "center",
      fit: "shrink",
    });
    if (m.detail) {
      page.addText(m.detail, {
        x: x + 0.2,
        y: bodyTop + 1.95,
        w: cardW - 0.4,
        h: cardH - 1.95,
        fontFace: "Microsoft YaHei",
        fontSize: 14,
        color: theme.muted,
        align: "center",
        valign: "top",
        fit: "shrink",
      });
    }
  });
  if (slide.bullets?.length) {
    page.addShape(ppt.ShapeType.roundRect, {
      x: 0.65,
      y: bodyTop + 3.15,
      w: 12.03,
      h: 2.05,
      fill: { color: theme.surface },
      line: { color: theme.border },
    });
    page.addText(
      slide.bullets.map((b) => `▪  ${stripBullet(b)}`).join("\n"),
      {
        x: 0.95,
        y: bodyTop + 3.3,
        w: 11.43,
        h: 1.75,
        fontFace: "Microsoft YaHei",
        fontSize: 15,
        color: theme.text,
        valign: "middle",
        lineSpacingMultiple: 1.35,
        fit: "shrink",
      },
    );
  }
}

export function renderTwoColumnSlide(ctx: SlideRenderContext) {
  const { ppt, page, theme, slide, bodyTop } = ctx;
  const cols = [
    { block: slide.left!, x: 0.65, bar: theme.primary },
    { block: slide.right!, x: 6.83, bar: theme.accent },
  ];
  for (const c of cols) {
    page.addShape(ppt.ShapeType.roundRect, {
      x: c.x,
      y: bodyTop + 0.1,
      w: 5.85,
      h: 5.15,
      rectRadius: 0.04,
      fill: { color: theme.surface },
      line: { color: theme.border },
    });
    page.addShape(ppt.ShapeType.rect, {
      x: c.x,
      y: bodyTop + 0.1,
      w: 5.85,
      h: 0.56,
      fill: { color: c.bar },
      line: { color: c.bar },
    });
    page.addText(c.block.heading, {
      x: c.x + 0.22,
      y: bodyTop + 0.14,
      w: 5.41,
      h: 0.48,
      fontFace: "Microsoft YaHei",
      fontSize: 16,
      bold: true,
      color: theme.onPrimary,
      valign: "middle",
      fit: "shrink",
    });
    page.addText(
      c.block.points.map((p) => `•  ${stripBullet(p)}`).join("\n\n"),
      {
        x: c.x + 0.26,
        y: bodyTop + 0.85,
        w: 5.33,
        h: 4.2,
        fontFace: "Microsoft YaHei",
        fontSize: 15,
        color: theme.text,
        valign: "top",
        lineSpacingMultiple: 1.25,
        fit: "shrink",
      },
    );
  }
}

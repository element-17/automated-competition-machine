/**
 * 图文、架构、表格、图表与时间线母版：image-text、architecture、table、chart、timeline。
 */
import { renderChartPng, renderMermaidPng } from "../diagrams.js";
import { stripBullet, toFittedImage, type SlideRenderContext } from "./chrome.js";

export async function renderImageTextSlide(ctx: SlideRenderContext) {
  const { ppt, page, theme, slide, images, bodyTop } = ctx;
  const imgLeft = slide.imageSide !== "right";
  const imgX = imgLeft ? 0.65 : 6.55;
  const textX = imgLeft ? 6.95 : 0.65;
  page.addShape(ppt.ShapeType.roundRect, {
    x: imgX,
    y: bodyTop + 0.1,
    w: 6.0,
    h: 4.8,
    fill: { color: theme.surface },
    line: { color: theme.border },
  });
  let imgInput: string | Buffer | null = null;
  if (slide.imageRef && images[slide.imageRef]) imgInput = images[slide.imageRef]!;
  else if (slide.mermaid) imgInput = (await renderMermaidPng(slide.mermaid)).data;
  else if (slide.chart) imgInput = (await renderChartPng(slide.chart)).data;
  if (imgInput) {
    page.addImage(
      await toFittedImage(imgInput, {
        x: imgX + 0.15,
        y: bodyTop + 0.22,
        w: 5.7,
        h: 4.56,
      }),
    );
  }
  if (slide.imageCaption) {
    page.addText(slide.imageCaption, {
      x: imgX,
      y: bodyTop + 4.96,
      w: 6.0,
      h: 0.34,
      fontFace: "Microsoft YaHei",
      fontSize: 12,
      color: theme.muted,
      align: "center",
    });
  }
  const bullets = slide.bullets || [];
  const cardH = Math.min(
    1.15,
    (5.1 - Math.max(0, bullets.length - 1) * 0.18) / Math.max(1, bullets.length),
  );
  bullets.forEach((b, i) => {
    const y = bodyTop + 0.1 + i * (cardH + 0.18);
    page.addShape(ppt.ShapeType.roundRect, {
      x: textX,
      y,
      w: 5.73,
      h: cardH,
      fill: { color: theme.surface },
      line: { color: theme.border },
    });
    page.addShape(ppt.ShapeType.rect, {
      x: textX,
      y,
      w: 0.1,
      h: cardH,
      fill: { color: theme.accent },
      line: { color: theme.accent },
    });
    page.addText(b, {
      x: textX + 0.24,
      y: y + 0.08,
      w: 5.36,
      h: cardH - 0.16,
      fontFace: "Microsoft YaHei",
      fontSize: 15,
      color: theme.text,
      valign: "middle",
      fit: "shrink",
    });
  });
}

export async function renderArchitectureSlide(ctx: SlideRenderContext) {
  const { ppt, page, theme, slide, images, bodyTop } = ctx;
  const hasBottom = !!slide.bullets?.length;
  const diagH = hasBottom ? 3.55 : 5.0;
  page.addShape(ppt.ShapeType.roundRect, {
    x: 0.65,
    y: bodyTop + 0.08,
    w: 12.03,
    h: diagH,
    fill: { color: theme.surface },
    line: { color: theme.border },
  });
  let imgInput: string | Buffer | null = null;
  if (slide.mermaid) imgInput = (await renderMermaidPng(slide.mermaid)).data;
  else if (slide.imageRef && images[slide.imageRef]) imgInput = images[slide.imageRef]!;
  else if (slide.chart) imgInput = (await renderChartPng(slide.chart)).data;
  if (imgInput) {
    page.addImage(
      await toFittedImage(imgInput, {
        x: 0.85,
        y: bodyTop + 0.2,
        w: 11.63,
        h: diagH - 0.24,
      }),
    );
  }
  if (hasBottom) {
    const items = slide.bullets!.slice(0, 4);
    const cw = (12.03 - (items.length - 1) * 0.24) / items.length;
    items.forEach((b, i) => {
      const cx = 0.65 + i * (cw + 0.24);
      page.addShape(ppt.ShapeType.roundRect, {
        x: cx,
        y: bodyTop + diagH + 0.24,
        w: cw,
        h: 1.32,
        fill: { color: theme.surface },
        line: { color: theme.border },
      });
      page.addText(b, {
        x: cx + 0.18,
        y: bodyTop + diagH + 0.34,
        w: cw - 0.36,
        h: 1.12,
        fontFace: "Microsoft YaHei",
        fontSize: 14,
        color: theme.text,
        valign: "middle",
        fit: "shrink",
      });
    });
  }
}

export function renderTableSlide(ctx: SlideRenderContext) {
  const { page, theme, slide, bodyTop } = ctx;
  if (!slide.table) return;
  const headerRow = slide.table.headers.map((h) => ({
    text: h,
    options: {
      bold: true,
      color: theme.onPrimary,
      fill: { color: theme.primary },
      fontFace: "Microsoft YaHei",
      fontSize: 14,
      align: "center",
      valign: "middle",
    },
  }));
  const bodyRows = slide.table.rows.map((row, ri) =>
    row.map((cell) => ({
      text: cell,
      options: {
        color: theme.text,
        fill: { color: ri % 2 === 0 ? theme.surface : theme.tableStripe },
        fontFace: "Microsoft YaHei",
        fontSize: 14,
        valign: "middle",
      },
    })),
  );
  page.addTable([headerRow, ...bodyRows], {
    x: 0.65,
    y: bodyTop + 0.12,
    w: 12.03,
    border: { pt: 0.8, color: theme.border },
    margin: [0.08, 0.1, 0.08, 0.1],
    autoPage: false,
  });
}

export async function renderChartSlide(ctx: SlideRenderContext) {
  const { ppt, page, theme, slide, bodyTop } = ctx;
  if (!slide.chart) return;
  const png = await renderChartPng(slide.chart);
  const hasNotes = !!slide.bullets?.length;
  const chartW = hasNotes ? 8.15 : 12.03;
  page.addShape(ppt.ShapeType.roundRect, {
    x: 0.65,
    y: bodyTop + 0.1,
    w: chartW,
    h: 5.1,
    fill: { color: "FFFFFF" },
    line: { color: theme.border },
  });
  page.addImage(
    await toFittedImage(png.data, {
      x: 0.78,
      y: bodyTop + 0.2,
      w: chartW - 0.26,
      h: 4.9,
    }),
  );
  if (hasNotes) {
    page.addShape(ppt.ShapeType.roundRect, {
      x: 9.0,
      y: bodyTop + 0.1,
      w: 3.68,
      h: 5.1,
      fill: { color: theme.surface },
      line: { color: theme.border },
    });
    page.addText("核心结论", {
      x: 9.22,
      y: bodyTop + 0.28,
      w: 3.24,
      h: 0.42,
      fontFace: "Microsoft YaHei",
      fontSize: 17,
      bold: true,
      color: theme.primary,
    });
    page.addText(
      slide.bullets!.map((b) => `▪  ${stripBullet(b)}`).join("\n\n"),
      {
        x: 9.22,
        y: bodyTop + 0.82,
        w: 3.24,
        h: 4.2,
        fontFace: "Microsoft YaHei",
        fontSize: 14,
        color: theme.text,
        valign: "top",
        lineSpacingMultiple: 1.25,
        fit: "shrink",
      },
    );
  }
}

export function renderTimelineSlide(ctx: SlideRenderContext) {
  const { ppt, page, theme, slide, bodyTop } = ctx;
  const steps = slide.steps || [];
  const n = Math.max(1, steps.length);
  const gap = 0.24;
  const cardW = (12.03 - gap * (n - 1)) / n;
  page.addShape(ppt.ShapeType.line, {
    x: 1.1,
    y: bodyTop + 0.62,
    w: 11.1,
    h: 0,
    line: { color: theme.accent, width: 2.5 },
  });
  steps.forEach((st, i) => {
    const x = 0.65 + i * (cardW + gap);
    page.addShape(ppt.ShapeType.roundRect, {
      x: x + cardW * 0.15,
      y: bodyTop + 0.34,
      w: cardW * 0.7,
      h: 0.56,
      fill: { color: theme.primary },
      line: { color: theme.primary },
    });
    page.addText(st.phase, {
      x: x + cardW * 0.15,
      y: bodyTop + 0.34,
      w: cardW * 0.7,
      h: 0.56,
      fontFace: "Microsoft YaHei",
      fontSize: 14,
      bold: true,
      color: theme.onPrimary,
      align: "center",
      valign: "middle",
      fit: "shrink",
    });
    page.addShape(ppt.ShapeType.roundRect, {
      x,
      y: bodyTop + 1.15,
      w: cardW,
      h: 3.95,
      fill: { color: theme.surface },
      line: { color: theme.border },
    });
    page.addText(st.title, {
      x: x + 0.18,
      y: bodyTop + 1.35,
      w: cardW - 0.36,
      h: 0.72,
      fontFace: "Microsoft YaHei",
      fontSize: 17,
      bold: true,
      color: theme.text,
      align: "center",
      valign: "middle",
      fit: "shrink",
    });
    page.addText(st.detail, {
      x: x + 0.18,
      y: bodyTop + 2.15,
      w: cardW - 0.36,
      h: 2.75,
      fontFace: "Microsoft YaHei",
      fontSize: 14,
      color: theme.muted,
      valign: "top",
      lineSpacingMultiple: 1.25,
      fit: "shrink",
    });
  });
}

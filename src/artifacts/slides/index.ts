/**
 * 语义化竞赛答辩 PPT 引擎入口：将语义页调度至对应母版渲染器。
 */
import { addHeader, type SlideRenderContext } from "./chrome.js";
import {
  renderCoverSlide,
  renderEndingSlide,
  renderHeroStatsSlide,
  renderTocSlide,
  renderTwoColumnSlide,
} from "./layouts-editorial.js";
import {
  renderArchitectureSlide,
  renderChartSlide,
  renderImageTextSlide,
  renderTableSlide,
  renderTimelineSlide,
} from "./layouts-visual.js";
import type { SemanticSlide, SlideTheme } from "./themes.js";

export {
  SLIDE_THEMES,
  SemanticSlide,
  contrastRatio,
  semanticSlideTextLength,
  slideThemes,
  validateSemanticSlide,
  type SlideTheme,
  type SlideThemeName,
} from "./themes.js";

/** 把一张语义页编译成 PptxGenJS 幻灯片。 */
export async function renderSemanticSlide(
  ppt: any,
  slide: SemanticSlide,
  opts: {
    theme: SlideTheme;
    index: number;
    total: number;
    deckTitle: string;
    images: Record<string, string>;
  },
) {
  const { theme, index, total, deckTitle, images } = opts;
  const page = ppt.addSlide();
  const isDarkTheme = theme.name === "tech-dark";
  const coverBg = isDarkTheme ? "0B1120" : theme.primary;
  const coverText = isDarkTheme ? theme.text : theme.onPrimary;
  const coverMuted = isDarkTheme ? theme.muted : theme.onPrimary;
  page.background = {
    color: slide.layout === "cover" || slide.layout === "ending" ? coverBg : theme.bg,
  };
  const bodyTop = slide.subtitle ? 1.62 : 1.46;
  const ctx: SlideRenderContext = {
    ppt,
    page,
    theme,
    slide,
    index,
    total,
    deckTitle,
    images,
    bodyTop,
  };

  if (slide.layout === "cover") {
    await renderCoverSlide(ctx, { isDarkTheme, coverText, coverMuted });
    return;
  }
  if (slide.layout === "ending") {
    renderEndingSlide(ctx, { coverText, coverMuted });
    return;
  }

  addHeader(ppt, page, theme, slide, index, total, deckTitle);

  if (slide.layout === "toc") return renderTocSlide(ctx);
  if (slide.layout === "hero-stats") return renderHeroStatsSlide(ctx);
  if (slide.layout === "two-column") return renderTwoColumnSlide(ctx);
  if (slide.layout === "image-text") return renderImageTextSlide(ctx);
  if (slide.layout === "architecture") return renderArchitectureSlide(ctx);
  if (slide.layout === "table") return renderTableSlide(ctx);
  if (slide.layout === "chart") return renderChartSlide(ctx);
  if (slide.layout === "timeline") return renderTimelineSlide(ctx);
}

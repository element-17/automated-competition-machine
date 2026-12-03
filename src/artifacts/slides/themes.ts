/**
 * 语义化竞赛答辩 PPT 引擎：主题、对比度校验与语义页 Schema/校验。
 */
import { z } from "zod";
import { ChartSpec } from "../diagrams.js";

export const slideThemes = [
  "academic-blue",
  "tech-dark",
  "editorial-warm",
  "industrial-clean",
  "eco-green",
] as const;
export type SlideThemeName = (typeof slideThemes)[number];

export type SlideTheme = {
  name: SlideThemeName;
  label: string;
  bg: string;
  surface: string;
  primary: string;
  accent: string;
  text: string;
  muted: string;
  border: string;
  onPrimary: string;
  tableStripe: string;
};

export const SLIDE_THEMES: Record<SlideThemeName, SlideTheme> = {
  "academic-blue": {
    name: "academic-blue",
    label: "学术蓝（工科/论文/挑战杯）",
    bg: "F7F9FC",
    surface: "FFFFFF",
    primary: "1B4F72",
    accent: "2E86C1",
    text: "1C2833",
    muted: "566573",
    border: "D5E0EC",
    onPrimary: "FFFFFF",
    tableStripe: "F0F5FA",
  },
  "tech-dark": {
    name: "tech-dark",
    label: "深邃科技（AI/软件/算法）",
    bg: "0F172A",
    surface: "1E293B",
    primary: "38BDF8",
    accent: "22D3EE",
    text: "F1F5F9",
    muted: "94A3B8",
    border: "334155",
    onPrimary: "0F172A",
    tableStripe: "162234",
  },
  "editorial-warm": {
    name: "editorial-warm",
    label: "温润人文（文创/社科/设计）",
    bg: "FAF7F2",
    surface: "FFFFFF",
    primary: "7B241C",
    accent: "B9770E",
    text: "2C241E",
    muted: "6E5D52",
    border: "E8DFD5",
    onPrimary: "FFFFFF",
    tableStripe: "F4EFE7",
  },
  "industrial-clean": {
    name: "industrial-clean",
    label: "工业极简（产品/创客/制造）",
    bg: "F4F5F7",
    surface: "FFFFFF",
    primary: "1F2937",
    accent: "D97706",
    text: "111827",
    muted: "4B5563",
    border: "D1D5DB",
    onPrimary: "FFFFFF",
    tableStripe: "ECEFF3",
  },
  "eco-green": {
    name: "eco-green",
    label: "生态青绿（农业/环保/ESG）",
    bg: "F4FAF7",
    surface: "FFFFFF",
    primary: "145A32",
    accent: "16A085",
    text: "1B2631",
    muted: "4D5656",
    border: "D0E6DC",
    onPrimary: "FFFFFF",
    tableStripe: "EBF5F0",
  },
};

/** 按 WCAG 2.1 相对亮度公式计算两个 6 位十六进制颜色的对比度（1–21）。 */
export function contrastRatio(hexA: string, hexB: string): number {
  const lum = (hex: string) => {
    const clean = hex.replace(/^#/, "");
    const rgb = [0, 2, 4].map((i) => parseInt(clean.slice(i, i + 2), 16) / 255);
    const lin = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
  };
  const l1 = lum(hexA), l2 = lum(hexB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const MetricCard = z.object({
  value: z.string().trim().min(1).max(32),
  label: z.string().trim().min(1).max(40),
  detail: z.string().trim().max(90).default(""),
});

const ColumnBlock = z.object({
  heading: z.string().trim().min(1).max(48),
  points: z.array(z.string().trim().min(1).max(120)).min(1).max(6),
});

const StepItem = z.object({
  phase: z.string().trim().min(1).max(28),
  title: z.string().trim().min(1).max(48),
  detail: z.string().trim().max(110).default(""),
});

export const SemanticSlide = z.object({
  layout: z.enum([
    "cover",
    "toc",
    "hero-stats",
    "two-column",
    "image-text",
    "architecture",
    "table",
    "chart",
    "timeline",
    "ending",
  ]),
  title: z.string().trim().min(1).max(90),
  subtitle: z.string().trim().max(140).optional(),
  kicker: z.string().trim().max(40).optional(),
  bullets: z.array(z.string().trim().min(1).max(140)).max(6).optional(),
  metrics: z.array(MetricCard).max(4).optional(),
  left: ColumnBlock.optional(),
  right: ColumnBlock.optional(),
  imageRef: z.string().trim().min(1).optional(),
  imageCaption: z.string().trim().max(100).optional(),
  imageSide: z.enum(["left", "right"]).default("left"),
  mermaid: z.string().trim().min(1).optional(),
  chart: ChartSpec.optional(),
  table: z
    .object({
      headers: z.array(z.string().trim().min(1).max(50)).min(2).max(8),
      rows: z.array(z.array(z.string().max(120)).min(2).max(8)).min(1).max(12),
    })
    .optional(),
  steps: z.array(StepItem).max(5).optional(),
  footnote: z.string().trim().max(140).optional(),
  meta: z.array(z.string().trim().min(1).max(80)).max(5).optional(),
});
export type SemanticSlide = z.infer<typeof SemanticSlide>;

/** 统计语义页所有可见文字字符数（用于 220 字密度红线检查）。 */
export function semanticSlideTextLength(s: SemanticSlide): number {
  const chunks: string[] = [
    s.title,
    s.subtitle || "",
    ...(s.bullets || []),
    ...(s.metrics || []).flatMap((m) => [m.value, m.label, m.detail]),
    ...(s.left ? [s.left.heading, ...s.left.points] : []),
    ...(s.right ? [s.right.heading, ...s.right.points] : []),
    ...(s.steps || []).flatMap((st) => [st.phase, st.title, st.detail]),
    ...(s.table ? [...s.table.headers, ...s.table.rows.flat()] : []),
    s.imageCaption || "",
  ];
  return chunks.join("").replace(/\s+/g, "").length;
}

/** 校验语义页引用的图片、表格和图表的完整性。 */
export function validateSemanticSlide(
  slide: SemanticSlide,
  pageNum: number,
  images?: Record<string, string>,
): string[] {
  const issues: string[] = [];
  if (slide.imageRef && images && !images[slide.imageRef])
    issues.push(
      `第 ${pageNum} 页引用了不存在的图片 ${slide.imageRef}；可用图片：${Object.keys(images).join("、") || "无"}`,
    );
  if (slide.layout === "table" && !slide.table)
    issues.push(`第 ${pageNum} 页 layout 为 table 但缺少 table 数据`);
  if (slide.layout === "chart" && !slide.chart)
    issues.push(`第 ${pageNum} 页 layout 为 chart 但缺少 chart 数据`);
  if (slide.layout === "two-column" && (!slide.left || !slide.right))
    issues.push(`第 ${pageNum} 页 layout 为 two-column 但缺少 left 或 right 分栏`);
  if (slide.layout === "hero-stats" && !(slide.metrics?.length))
    issues.push(`第 ${pageNum} 页 layout 为 hero-stats 但缺少 metrics 指标卡片`);
  if (slide.layout === "timeline" && !(slide.steps?.length))
    issues.push(`第 ${pageNum} 页 layout 为 timeline 但缺少 steps 阶段列表`);
  if (slide.table) {
    const cols = slide.table.headers.length;
    if (slide.table.rows.some((r) => r.length !== cols))
      issues.push(`第 ${pageNum} 页表格各行列数与表头（${cols} 列）不一致`);
  }
  const chars = semanticSlideTextLength(slide);
  const limit =
    slide.layout === "table"
      ? 560
      : slide.layout === "two-column" || slide.layout === "timeline" || slide.layout === "hero-stats"
        ? 360
        : 300;
  if (chars > limit)
    issues.push(`第 ${pageNum} 页文字过多（${chars} 字，上限 ${limit} 字），请精简要点或拆分页面`);
  return issues;
}

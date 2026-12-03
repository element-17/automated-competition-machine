/**
 * 离线图表与架构图渲染器对外兼容入口（实际拆分在 `./diagrams/` 目录）。
 */
export {
  CHART_PALETTE,
  ChartSpec,
  renderChartSvg,
  renderChartPng,
} from "./diagrams/charts.js";
export { renderMermaidSvg, renderMermaidPng } from "./diagrams/mermaid.js";

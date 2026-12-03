import type { ReactNode } from "react";

export interface TickSegment {
  color: string;
  opacity?: number;
  marker?: boolean;
  title?: string;
}

export function TickBar({
  segments,
  compact = false,
}: {
  segments: TickSegment[];
  compact?: boolean;
}) {
  return (
    <div
      className={`ticks ${compact ? "ticks-sm" : ""}`}
      aria-hidden="true"
    >
      {segments.map((seg, idx) => (
        <i
          key={idx}
          className={seg.marker ? "mk" : undefined}
          title={seg.title}
          style={
            seg.marker
              ? undefined
              : {
                  background: seg.color,
                  opacity: seg.opacity ?? 1,
                }
          }
        />
      ))}
    </div>
  );
}

export function buildRatioTicks(
  fraction: number,
  color: string,
  count = 36,
  warnAt?: number,
): TickSegment[] {
  const filled = Math.round(Math.max(0, Math.min(1, fraction)) * count);
  const markerIdx =
    warnAt !== undefined ? Math.round(Math.max(0, Math.min(1, warnAt)) * count) : -1;
  return Array.from({ length: count }, (_, i) => {
    if (i === markerIdx) return { color: "var(--ink)", marker: true };
    return {
      color: i < filled ? color : "var(--line2)",
      opacity: i < filled ? 0.92 : 0.7,
    };
  });
}

export function buildSegmentedTicks(
  parts: Array<{ count: number; color: string; opacity?: number }>,
  totalTicks = 36,
): TickSegment[] {
  const sum = parts.reduce((acc, p) => acc + Math.max(0, p.count), 0);
  if (sum <= 0) {
    return Array.from({ length: totalTicks }, () => ({
      color: "var(--line2)",
      opacity: 0.5,
    }));
  }
  const out: TickSegment[] = [];
  for (const p of parts) {
    if (p.count <= 0) continue;
    const n = Math.max(1, Math.round((p.count / sum) * totalTicks));
    for (let i = 0; i < n && out.length < totalTicks; i++) {
      out.push({ color: p.color, opacity: p.opacity ?? 0.92 });
    }
  }
  while (out.length < totalTicks) {
    out.push({ color: "var(--line2)", opacity: 0.45 });
  }
  return out;
}

interface MetricTileProps {
  label: string;
  meta: string;
  value: string | number;
  suffix?: string;
  tooltip?: string;
  ticks: TickSegment[];
  footLeft: ReactNode;
  footRight: ReactNode;
  icon?: ReactNode;
}

export function MetricTile({
  label,
  meta,
  value,
  suffix,
  tooltip,
  ticks,
  footLeft,
  footRight,
  icon,
}: MetricTileProps) {
  return (
    <div className="tile-shell" title={tooltip}>
      <div className="tile-top">
        <span className="tile-top-label">
          {icon}
          <span>{label}</span>
        </span>
        <span className="tile-top-meta">{meta}</span>
      </div>
      <div className="tile-inner">
        <div className="tile-num">
          <b className="tabular">{value}</b>
          {suffix && <small>{suffix}</small>}
        </div>
        <TickBar segments={ticks} />
        <div className="tile-foot">
          <span>{footLeft}</span>
          <span>{footRight}</span>
        </div>
      </div>
    </div>
  );
}

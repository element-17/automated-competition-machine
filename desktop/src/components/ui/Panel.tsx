import type { CSSProperties, ReactNode } from "react";

interface PanelProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  stretch?: boolean;
  flushBottom?: boolean;
  compactHeader?: boolean;
}

export function Panel({
  title,
  subtitle,
  meta,
  actions,
  children,
  className = "",
  style,
  stretch = false,
  flushBottom = false,
  compactHeader = false,
}: PanelProps) {
  const classes = ["panel", stretch ? "is-stretch" : "", className]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={classes}
      style={{ ...(flushBottom ? { marginBlockEnd: 0 } : {}), ...style }}
    >
      {(title || actions) && (
        <div
          className="panel-header"
          style={compactHeader ? { marginBlockEnd: 8 } : undefined}
        >
          <div>
            {title && (
              <h2 className="panel-title">
                {title}
                {meta !== undefined && <span className="panel-meta">{meta}</span>}
              </h2>
            )}
            {subtitle && <p className="panel-subtitle">{subtitle}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </div>
  );
}

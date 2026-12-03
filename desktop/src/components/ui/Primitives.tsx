import type { CSSProperties, ReactNode } from "react";

interface AlertBannerProps {
  tone?: "info" | "warn" | "danger" | "success";
  title?: ReactNode;
  children: ReactNode;
  style?: CSSProperties;
}

export function AlertBanner({
  tone = "info",
  title,
  children,
  style,
}: AlertBannerProps) {
  return (
    <div className={`alert alert-${tone}`} style={style}>
      {title && <strong>{title}</strong>}
      {children}
    </div>
  );
}

interface EmptyStateProps {
  children: ReactNode;
  style?: CSSProperties;
}

export function EmptyState({ children, style }: EmptyStateProps) {
  return (
    <div className="empty-state" style={style}>
      {children}
    </div>
  );
}

interface FileRowProps {
  path?: string;
  children?: ReactNode;
  actions?: ReactNode;
}

export function FileRow({ path, children, actions }: FileRowProps) {
  return (
    <div className="file-row">
      {children ?? <span className="file-path">{path}</span>}
      {actions && <div className="btn-group">{actions}</div>}
    </div>
  );
}

interface KvItemProps {
  label: ReactNode;
  value: ReactNode;
  mono?: boolean;
  full?: boolean;
  tabular?: boolean;
}

export function KvItem({ label, value, mono, full, tabular }: KvItemProps) {
  const valueClass = [
    "kv-value",
    mono ? "mono" : "",
    tabular ? "tabular" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={full ? "kv-item field-full" : "kv-item"}>
      <span className="kv-label">{label}</span>
      <span className={valueClass}>{value}</span>
    </div>
  );
}

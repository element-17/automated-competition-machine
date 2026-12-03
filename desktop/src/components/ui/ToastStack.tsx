import { X } from "lucide-react";
import type { ToastItem } from "../../types";

interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
  onPause: (id: number) => void;
  onResume: (id: number) => void;
}

/**
 * Persistent notification region:
 * - Container stays mounted with `role="region"` and an accessible name.
 * - Pauses auto-dismiss whenever a user focuses or hovers a toast control.
 */
export function ToastStack({
  toasts,
  onDismiss,
  onPause,
  onResume,
}: ToastStackProps) {
  return (
    <div
      className="toast-stack"
      role="region"
      aria-label="系统通知"
      aria-live="polite"
      aria-atomic="false"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`toast toast-${t.tone}`}
          role={t.tone === "error" ? "alert" : "status"}
          onMouseEnter={() => onPause(t.id)}
          onMouseLeave={() => onResume(t.id)}
          onFocus={() => onPause(t.id)}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              onResume(t.id);
            }
          }}
        >
          <span>{t.message}</span>
          <button
            type="button"
            className="icon-btn"
            aria-label="关闭通知"
            onClick={() => onDismiss(t.id)}
          >
            <X size={14} strokeWidth={1.5} />
          </button>
        </div>
      ))}
    </div>
  );
}

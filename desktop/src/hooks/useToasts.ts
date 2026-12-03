import { useCallback, useEffect, useRef, useState } from "react";
import type { ToastItem } from "../types";

const AUTO_DISMISS_MS = 4800;

export function useToasts() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<number, number>>(new Map());
  const pausedRef = useRef<Set<number>>(new Set());

  const dismiss = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    pausedRef.current.delete(id);
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const scheduleDismiss = useCallback(
    (id: number) => {
      const existing = timersRef.current.get(id);
      if (existing !== undefined) window.clearTimeout(existing);
      if (pausedRef.current.has(id)) return;
      const timer = window.setTimeout(() => dismiss(id), AUTO_DISMISS_MS);
      timersRef.current.set(id, timer);
    },
    [dismiss],
  );

  const pause = useCallback((id: number) => {
    pausedRef.current.add(id);
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
  }, []);

  const resume = useCallback(
    (id: number) => {
      if (!pausedRef.current.delete(id)) return;
      scheduleDismiss(id);
    },
    [scheduleDismiss],
  );

  const notify = useCallback(
    (message: string, tone: ToastItem["tone"] = "info") => {
      const id = Date.now() + Math.random();
      setToasts((prev) => {
        const next = [...prev.slice(-3), { id, message, tone }];
        return next;
      });
      scheduleDismiss(id);
      // Announce visible toast text via ariaNotify() where supported
      const doc = document as Document & {
        ariaNotify?: (text: string, opts?: { priority?: string }) => void;
      };
      if (typeof doc.ariaNotify === "function") {
        try {
          doc.ariaNotify(message, {
            priority: tone === "error" ? "high" : "normal",
          });
        } catch {
          /* live-region fallback handles announcement */
        }
      }
    },
    [scheduleDismiss],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  return { toasts, notify, dismiss, pause, resume };
}

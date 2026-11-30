import { useCallback, useEffect, useState } from "react";

export type ColorSchemePreference = "system" | "light" | "dark";

function readStoredScheme(): ColorSchemePreference {
  try {
    const val = localStorage.getItem("color-scheme");
    if (val === "light" || val === "dark") return val;
  } catch {
    /* localStorage 不可用时回退系统设置 */
  }
  return "system";
}

function applyMetaScheme(pref: ColorSchemePreference) {
  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="color-scheme"]',
  );
  if (meta) {
    meta.content = pref === "system" ? "light dark" : pref;
  }
}

export function useTheme() {
  const [preference, setPreferenceState] = useState<ColorSchemePreference>(() =>
    readStoredScheme(),
  );
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
      : false,
  );

  useEffect(() => {
    applyMetaScheme(preference);
  }, [preference]);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onMediaChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", onMediaChange);

    const onStorage = (e: StorageEvent) => {
      if (e.key === "color-scheme") {
        const next = readStoredScheme();
        setPreferenceState(next);
        applyMetaScheme(next);
      }
    };
    window.addEventListener("storage", onStorage);

    return () => {
      mq.removeEventListener("change", onMediaChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const setPreference = useCallback((next: ColorSchemePreference) => {
    setPreferenceState(next);
    applyMetaScheme(next);
    try {
      if (next === "system") {
        localStorage.removeItem("color-scheme");
      } else {
        localStorage.setItem("color-scheme", next);
      }
    } catch {
      /* 忽略存储失败，页面内仍生效 */
    }
  }, []);

  return {
    preference,
    systemDark,
    resolved: preference === "system" ? (systemDark ? "dark" : "light") : preference,
    setPreference,
  };
}

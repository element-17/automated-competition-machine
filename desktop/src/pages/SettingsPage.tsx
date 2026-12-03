import { useCallback, useEffect, useState, type FormEvent } from "react";
import { RefreshCw, Search, Sliders, User, Wrench } from "lucide-react";
import { bridgeCall, setEnginePaths } from "../api/tauri";
import { TabBar } from "../components/ui";
import type { ColorSchemePreference } from "../hooks/useTheme";
import type {
  AppContext,
  ConfigGetData,
  ExecutionSettings,
  QualitySettings,
  SearchSettings,
  UserProfile,
} from "../types";
import { DesktopSection } from "./settings/DesktopSection";
import { ExecutionSection } from "./settings/ExecutionSection";
import { ProfileSection } from "./settings/ProfileSection";
import { SearchSection } from "./settings/SearchSection";

interface SettingsPageProps {
  context: AppContext | null;
  onContextChanged: (next: AppContext) => void;
  themePreference: ColorSchemePreference;
  systemDark: boolean;
  onThemeChange: (pref: ColorSchemePreference) => void;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
  refreshSignal: number;
}

type SubTab = "profile" | "search" | "execution" | "desktop";

export function SettingsPage({
  context,
  onContextChanged,
  themePreference,
  systemDark,
  onThemeChange,
  onNotify,
  refreshSignal,
}: SettingsPageProps) {
  const [subTab, setSubTab] = useState<SubTab>("profile");
  const [loading, setLoading] = useState(false);
  const [cfg, setCfg] = useState<ConfigGetData | null>(null);

  const [profile, setProfile] = useState<UserProfile>({});
  const [search, setSearch] = useState<SearchSettings | null>(null);
  const [queriesText, setQueriesText] = useState("");
  const [sourcesText, setSourcesText] = useState("");

  const [execution, setExecution] = useState<ExecutionSettings | null>(null);
  const [maxCalls, setMaxCalls] = useState(80);
  const [quality, setQuality] = useState<QualitySettings | null>(null);

  const loadConfigData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await bridgeCall<ConfigGetData>("config_get");
      setCfg(res);
      setProfile(res.profile || {});
      setSearch(res.search);
      setQueriesText((res.search.queries || []).join("\n"));
      setSourcesText((res.sources || []).join("\n"));
      setExecution(res.execution);
      setMaxCalls(res.maxCalls);
      setQuality(res.quality);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadConfigData();
  }, [loadConfigData, refreshSignal]);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await bridgeCall("save_profile", { profile });
      onNotify("参赛个人与团队资料已保存，下次生成与填表将自动复用", "success");
      await loadConfigData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleSaveSearch = async (braveApiKey?: string) => {
    if (!search) return;
    const queries = queriesText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const sources = sourcesText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await bridgeCall("save_search", {
        search: { ...search, queries },
        sources,
        braveApiKey,
      });
      onNotify("搜索与高校监测列表设置已保存", "success");
      await loadConfigData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleSaveExecution = async (e: FormEvent) => {
    e.preventDefault();
    if (!execution || !quality) return;
    try {
      await bridgeCall("save_execution", {
        execution,
        maxCalls,
        quality,
      });
      onNotify("长任务预算与冲奖质量参数已保存", "success");
      await loadConfigData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleSaveDesktopPaths = async (paths: {
    engineDir: string;
    configPath: string | null;
    dataDir: string | null;
  }) => {
    try {
      const next = await setEnginePaths(paths);
      onContextChanged(next);
      onNotify("桌面端引擎连接路径已更新", "success");
      await loadConfigData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  return (
    <div>
      <div className="toolbar">
        <TabBar
          ariaLabel="系统设置分区"
          value={subTab}
          onChange={setSubTab}
          items={[
            {
              id: "profile",
              label: "参赛资料",
              icon: <User size={14} strokeWidth={1.5} />,
            },
            {
              id: "search",
              label: "搜索源",
              icon: <Search size={14} strokeWidth={1.5} />,
            },
            {
              id: "execution",
              label: "预算与质量",
              icon: <Sliders size={14} strokeWidth={1.5} />,
            },
            {
              id: "desktop",
              label: "外观与隔离",
              icon: <Wrench size={14} strokeWidth={1.5} />,
            },
          ]}
        />

        <button
          type="button"
          className="icon-btn"
          onClick={loadConfigData}
          disabled={loading}
          aria-label="重新读取配置"
          title="重新读取配置"
        >
          <RefreshCw size={14} strokeWidth={1.5} />
        </button>
      </div>

      {subTab === "profile" && (
        <ProfileSection
          profile={profile}
          onChange={setProfile}
          onSave={handleSaveProfile}
        />
      )}

      {subTab === "search" && search && (
        <SearchSection
          search={search}
          hasBraveKey={Boolean(cfg?.hasBraveKey)}
          queriesText={queriesText}
          sourcesText={sourcesText}
          onChangeSearch={setSearch}
          onChangeQueriesText={setQueriesText}
          onChangeSourcesText={setSourcesText}
          onSave={handleSaveSearch}
        />
      )}

      {subTab === "execution" && execution && quality && (
        <ExecutionSection
          execution={execution}
          maxCalls={maxCalls}
          quality={quality}
          onChangeExecution={setExecution}
          onChangeMaxCalls={setMaxCalls}
          onChangeQuality={setQuality}
          onSave={handleSaveExecution}
        />
      )}

      {subTab === "desktop" && (
        <DesktopSection
          context={context}
          themePreference={themePreference}
          systemDark={systemDark}
          onThemeChange={onThemeChange}
          onSavePaths={handleSaveDesktopPaths}
        />
      )}
    </div>
  );
}

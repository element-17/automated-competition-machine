import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Search, Sliders, User, Wrench } from "lucide-react";
import { bridgeCall, setEnginePaths } from "../api/tauri";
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
  const [braveKey, setBraveKey] = useState("");

  const [execution, setExecution] = useState<ExecutionSettings | null>(null);
  const [maxCalls, setMaxCalls] = useState(80);
  const [quality, setQuality] = useState<QualitySettings | null>(null);

  const [engineDir, setEngineDir] = useState(context?.engineDir || "");
  const [configPathOverride, setConfigPathOverride] = useState(
    context?.configPath || "",
  );
  const [dataDirOverride, setDataDirOverride] = useState(
    context?.dataDir || "",
  );

  useEffect(() => {
    if (context) {
      setEngineDir(context.engineDir);
      setConfigPathOverride(context.configPath || "");
      setDataDirOverride(context.dataDir || "");
    }
  }, [context]);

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

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await bridgeCall("save_profile", { profile });
      onNotify("参赛个人与团队资料已保存，下次生成与填表将自动复用", "success");
      await loadConfigData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleSaveSearch = async (e: React.FormEvent) => {
    e.preventDefault();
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
        braveApiKey: braveKey.trim() || undefined,
      });
      setBraveKey("");
      onNotify("搜索与高校监测列表设置已保存", "success");
      await loadConfigData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleSaveExecution = async (e: React.FormEvent) => {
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

  const handleSaveDesktopPaths = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const next = await setEnginePaths({
        engineDir,
        configPath: configPathOverride || null,
        dataDir: dataDirOverride || null,
      });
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
        <div
          className="tablist"
          role="tablist"
          aria-label="系统设置分区"
          style={{ marginBlockEnd: 0 }}
        >
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={subTab === "profile"}
            onClick={() => setSubTab("profile")}
          >
            <User size={14} />
            参赛资料与队员
          </button>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={subTab === "search"}
            onClick={() => setSubTab("search")}
          >
            <Search size={14} />
            搜索源与监测页
          </button>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={subTab === "execution"}
            onClick={() => setSubTab("execution")}
          >
            <Sliders size={14} />
            长任务与冲奖质量
          </button>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={subTab === "desktop"}
            onClick={() => setSubTab("desktop")}
          >
            <Wrench size={14} />
            外观与引擎隔离配置
          </button>
        </div>

        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={loadConfigData}
          disabled={loading}
        >
          <RefreshCw size={14} />
          重新读取配置
        </button>
      </div>

      {subTab === "profile" && (
        <ProfileSection
          profile={profile}
          setProfile={setProfile}
          onSave={handleSaveProfile}
        />
      )}

      {subTab === "search" && search && (
        <SearchSection
          search={search}
          setSearch={setSearch}
          hasBraveKey={Boolean(cfg?.hasBraveKey)}
          braveKey={braveKey}
          setBraveKey={setBraveKey}
          queriesText={queriesText}
          setQueriesText={setQueriesText}
          sourcesText={sourcesText}
          setSourcesText={setSourcesText}
          onSave={handleSaveSearch}
        />
      )}

      {subTab === "execution" && execution && quality && (
        <ExecutionSection
          execution={execution}
          setExecution={setExecution}
          maxCalls={maxCalls}
          setMaxCalls={setMaxCalls}
          quality={quality}
          setQuality={setQuality}
          onSave={handleSaveExecution}
        />
      )}

      {subTab === "desktop" && (
        <DesktopSection
          context={context}
          themePreference={themePreference}
          systemDark={systemDark}
          onThemeChange={onThemeChange}
          engineDir={engineDir}
          setEngineDir={setEngineDir}
          configPathOverride={configPathOverride}
          setConfigPathOverride={setConfigPathOverride}
          dataDirOverride={dataDirOverride}
          setDataDirOverride={setDataDirOverride}
          onSavePaths={handleSaveDesktopPaths}
        />
      )}
    </div>
  );
}

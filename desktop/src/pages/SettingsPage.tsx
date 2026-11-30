import { useCallback, useEffect, useState } from "react";
import {
  FolderOpen,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sliders,
  Trash2,
  User,
  Wrench,
} from "lucide-react";
import { bridgeCall, pickDirectory, setEnginePaths } from "../api/tauri";
import type { ColorSchemePreference } from "../hooks/useTheme";
import type {
  AppContext,
  ConfigGetData,
  ExecutionSettings,
  QualitySettings,
  SearchSettings,
  TeamMember,
  UserProfile,
} from "../types";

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

  // Forms
  const [profile, setProfile] = useState<UserProfile>({});
  const [search, setSearch] = useState<SearchSettings | null>(null);
  const [queriesText, setQueriesText] = useState("");
  const [sourcesText, setSourcesText] = useState("");
  const [braveKey, setBraveKey] = useState("");

  const [execution, setExecution] = useState<ExecutionSettings | null>(null);
  const [maxCalls, setMaxCalls] = useState(80);
  const [quality, setQuality] = useState<QualitySettings | null>(null);

  // Desktop / Engine Paths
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

  const members: TeamMember[] = profile.members || [];
  const updateMember = (idx: number, patch: Partial<TeamMember>) => {
    const next = [...members];
    next[idx] = { ...next[idx], ...patch };
    setProfile({ ...profile, members: next });
  };
  const addMember = () => {
    setProfile({
      ...profile,
      members: [...members, { name: "", studentId: "", major: "", phone: "" }],
    });
  };
  const removeMember = (idx: number) => {
    setProfile({
      ...profile,
      members: members.filter((_, i) => i !== idx),
    });
  };

  return (
    <div>
      <div className="toolbar">
        <div className="tablist" role="tablist" aria-label="系统设置分区" style={{ marginBlockEnd: 0 }}>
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
        <form className="panel" onSubmit={handleSaveProfile}>
          <div className="panel-header">
            <div>
              <h2 className="panel-title">参赛个人、导师与团队资料</h2>
              <p className="panel-subtitle">
                填写的资料会自动注入作品规划、正文写作、报名表模板填充及交付文件名解析，避免留下【待补充】。
              </p>
            </div>
            <button type="submit" className="btn btn-primary btn-sm">
              <Save size={14} />
              保存资料
            </button>
          </div>

          <div className="form-grid">
            {(
              [
                ["school", "学校", "例如：东北师范大学"],
                ["college", "学院", "例如：信息科学与技术学院"],
                ["major", "专业", "例如：计算机科学与技术"],
                ["identity", "身份 / 学历", "例如：本科生"],
                ["grade", "年级（可选）", "例如：2024级"],
                ["className", "班级（可选）", "例如：计科2班"],
                ["name", "队长 / 作者姓名", ""],
                ["studentId", "学号", ""],
                ["idNumber", "身份证号（报名表必填时用，可选）", ""],
                ["phone", "联系电话", ""],
                ["email", "常用邮箱", ""],
                ["qq", "QQ（可选）", ""],
                ["teamName", "团队名称", ""],
                ["advisor", "指导教师姓名", ""],
                ["advisorPhone", "指导教师电话（可选）", ""],
                ["advisorEmail", "指导教师邮箱（可选）", ""],
                ["advisorDepartment", "指导教师院系（可选）", ""],
                ["advisorTitle", "指导教师职称（可选）", ""],
              ] as const
            ).map(([key, label, placeholder]) => (
              <div key={key} className="field">
                <label htmlFor={`prof-${key}`}>{label}</label>
                <input
                  id={`prof-${key}`}
                  type={key.toLowerCase().includes("email") ? "email" : "text"}
                  className="input"
                  value={profile[key] || ""}
                  placeholder={placeholder}
                  onChange={(e) =>
                    setProfile({ ...profile, [key]: e.target.value })
                  }
                />
              </div>
            ))}
          </div>

          <div style={{ marginBlockStart: 22 }}>
            <div className="panel-header" style={{ marginBlockEnd: 10 }}>
              <h3 className="panel-title">队员列表 ({members.length} 人)</h3>
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={addMember}
              >
                <Plus size={13} />
                添加队员
              </button>
            </div>

            {members.length === 0 ? (
              <div className="empty-state" style={{ padding: 18 }}>
                暂无其他队员；如参加团队赛可点击上方「添加队员」。
              </div>
            ) : (
              <div className="list-stack">
                {members.map((m, idx) => (
                  <div
                    key={idx}
                    className="panel"
                    style={{ marginBlockEnd: 0, padding: "12px 14px" }}
                  >
                    <div className="form-grid">
                      <div className="field">
                        <label>队员 #{idx + 1} 姓名</label>
                        <input
                          className="input"
                          value={m.name || ""}
                          onChange={(e) =>
                            updateMember(idx, { name: e.target.value })
                          }
                        />
                      </div>
                      <div className="field">
                        <label>学号</label>
                        <input
                          className="input"
                          value={m.studentId || ""}
                          onChange={(e) =>
                            updateMember(idx, { studentId: e.target.value })
                          }
                        />
                      </div>
                      <div className="field">
                        <label>专业</label>
                        <input
                          className="input"
                          value={m.major || ""}
                          onChange={(e) =>
                            updateMember(idx, { major: e.target.value })
                          }
                        />
                      </div>
                      <div className="field">
                        <label>电话</label>
                        <input
                          className="input"
                          value={m.phone || ""}
                          onChange={(e) =>
                            updateMember(idx, { phone: e.target.value })
                          }
                        />
                      </div>
                      <div className="field">
                        <label>身份证号（可选）</label>
                        <input
                          className="input"
                          value={m.idNumber || ""}
                          onChange={(e) =>
                            updateMember(idx, { idNumber: e.target.value })
                          }
                        />
                      </div>
                      <div className="field" style={{ justifyContent: "flex-end" }}>
                        <button
                          type="button"
                          className="btn btn-danger btn-xs"
                          onClick={() => removeMember(idx)}
                        >
                          <Trash2 size={13} />
                          移除队员
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>
      )}

      {subTab === "search" && search && (
        <form className="panel" onSubmit={handleSaveSearch}>
          <div className="panel-header">
            <div>
              <h2 className="panel-title">赛事发现搜索源与监测列表</h2>
              <p className="panel-subtitle">
                支持 Brave Search API、自建 SearXNG（需开启 JSON 格式）或仅监测高校官方通知页。
              </p>
            </div>
            <button type="submit" className="btn btn-primary btn-sm">
              <Save size={14} />
              保存搜索设置
            </button>
          </div>

          <div className="form-grid">
            <div className="field">
              <label htmlFor="srch-provider">搜索模式</label>
              <select
                id="srch-provider"
                className="select"
                value={search.provider}
                onChange={(e) =>
                  setSearch({
                    ...search,
                    provider: e.target.value as "brave" | "searxng" | "sources",
                  })
                }
              >
                <option value="brave">Brave Search API</option>
                <option value="searxng">自建 SearXNG</option>
                <option value="sources">仅监测高校来源列表（无需搜索密钥）</option>
              </select>
            </div>

            {search.provider === "brave" && (
              <div className="field">
                <label htmlFor="srch-brave-key">
                  BRAVE_SEARCH_API_KEY（写入 .env，{cfg?.hasBraveKey ? "已配置" : "未配置"}）
                </label>
                <input
                  id="srch-brave-key"
                  type="password"
                  className="input mono"
                  value={braveKey}
                  onChange={(e) => setBraveKey(e.target.value)}
                  placeholder={cfg?.hasBraveKey ? "••••••••（留空不变）" : "输入 Brave API Key"}
                />
              </div>
            )}

            {search.provider === "searxng" && (
              <div className="field">
                <label htmlFor="srch-url">SearXNG 地址</label>
                <input
                  id="srch-url"
                  type="url"
                  required
                  className="input mono"
                  value={search.url || ""}
                  onChange={(e) => setSearch({ ...search, url: e.target.value })}
                  placeholder="http://127.0.0.1:8080"
                />
              </div>
            )}

            <div className="field">
              <label htmlFor="srch-range">发现时间范围</label>
              <select
                id="srch-range"
                className="select"
                value={search.timeRange}
                onChange={(e) =>
                  setSearch({
                    ...search,
                    timeRange: e.target.value as SearchSettings["timeRange"],
                  })
                }
              >
                <option value="day">最近一天 (day)</option>
                <option value="week">最近一周 (week)</option>
                <option value="month">最近一月 (month)</option>
                <option value="year">最近一年 (year)</option>
                <option value="any">不限时间 (any)</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="srch-pages">每词翻页数 (1–5)</label>
              <input
                id="srch-pages"
                type="number"
                min={1}
                max={5}
                className="input"
                value={search.pages}
                onChange={(e) =>
                  setSearch({ ...search, pages: Number(e.target.value) || 2 })
                }
              />
            </div>

            <div className="field">
              <label htmlFor="srch-qpr">每次发现搜索词数 (1–30)</label>
              <input
                id="srch-qpr"
                type="number"
                min={1}
                max={30}
                className="input"
                value={search.queriesPerRun}
                onChange={(e) =>
                  setSearch({
                    ...search,
                    queriesPerRun: Number(e.target.value) || 8,
                  })
                }
              />
            </div>

            <div className="field">
              <label htmlFor="srch-perhost">单网站每轮最多新增场数 (1–50)</label>
              <input
                id="srch-perhost"
                type="number"
                min={1}
                max={50}
                className="input"
                value={search.perHost}
                onChange={(e) =>
                  setSearch({ ...search, perHost: Number(e.target.value) || 4 })
                }
              />
            </div>

            <div className="field field-full">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={search.screen}
                  onChange={(e) =>
                    setSearch({ ...search, screen: e.target.checked })
                  }
                />
                <span>入队前启用搜索结果初筛 Agent（剔除百科、旧闻、获奖公示等明显无关条目）</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={search.socialPlatforms}
                  onChange={(e) =>
                    setSearch({ ...search, socialPlatforms: e.target.checked })
                  }
                />
                <span>研究阶段补充社交平台（小红书/B站/知乎）检索提示词（默认关闭避免抓登录墙）</span>
              </label>
            </div>

            <div className="field field-full">
              <label htmlFor="srch-queries">自定义搜索词（每行一条，每次发现优先使用）</label>
              <textarea
                id="srch-queries"
                className="textarea"
                value={queriesText}
                onChange={(e) => setQueriesText(e.target.value)}
                placeholder="全国大学生 人工智能 创新大赛 通知&#10;大学生 数据可视化 大赛 征集"
              />
            </div>

            <div className="field field-full">
              <label htmlFor="srch-sources">固定监测高校/主办方通知列表页 URL（每行一条）</label>
              <textarea
                id="srch-sources"
                className="textarea mono"
                value={sourcesText}
                onChange={(e) => setSourcesText(e.target.value)}
                placeholder="https://jwc.example.edu.cn/..."
              />
            </div>
          </div>
        </form>
      )}

      {subTab === "execution" && execution && quality && (
        <form className="panel" onSubmit={handleSaveExecution}>
          <div className="panel-header">
            <div>
              <h2 className="panel-title">长任务预算、超时与冲奖质量控制</h2>
              <p className="panel-subtitle">
                单次模型调用总时限上限 = 单次超时 × 尝试次数（当前{" "}
                <strong>
                  {execution.requestTimeoutSeconds * execution.requestAttempts} 秒
                </strong>
                ）。
              </p>
            </div>
            <button type="submit" className="btn btn-primary btn-sm">
              <Save size={14} />
              保存参数
            </button>
          </div>

          <div className="form-grid">
            <div className="field">
              <label htmlFor="ex-calls">新任务默认预算单位 (maxCalls)</label>
              <input
                id="ex-calls"
                type="number"
                min={1}
                className="input"
                value={maxCalls}
                onChange={(e) => setMaxCalls(Number(e.target.value) || 80)}
              />
            </div>
            <div className="field">
              <label htmlFor="ex-prod">单项制作与验收最多轮数 (1–8)</label>
              <input
                id="ex-prod"
                type="number"
                min={1}
                max={8}
                className="input"
                value={execution.productionRounds}
                onChange={(e) =>
                  setExecution({
                    ...execution,
                    productionRounds: Number(e.target.value) || 4,
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="ex-plan">规划修正最多轮数 (1–5)</label>
              <input
                id="ex-plan"
                type="number"
                min={1}
                max={5}
                className="input"
                value={execution.plannerRounds}
                onChange={(e) =>
                  setExecution({
                    ...execution,
                    plannerRounds: Number(e.target.value) || 3,
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="ex-res">研究追查最多轮数 (1–6)</label>
              <input
                id="ex-res"
                type="number"
                min={1}
                max={6}
                className="input"
                value={execution.researchRounds}
                onChange={(e) =>
                  setExecution({
                    ...execution,
                    researchRounds: Number(e.target.value) || 3,
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="ex-timeout">单次模型请求超时秒数 (30–1800)</label>
              <input
                id="ex-timeout"
                type="number"
                min={30}
                max={1800}
                className="input"
                value={execution.requestTimeoutSeconds}
                onChange={(e) =>
                  setExecution({
                    ...execution,
                    requestTimeoutSeconds: Number(e.target.value) || 300,
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="ex-attempts">单次调用最多尝试次数 (1–5)</label>
              <input
                id="ex-attempts"
                type="number"
                min={1}
                max={5}
                className="input"
                value={execution.requestAttempts}
                onChange={(e) =>
                  setExecution({
                    ...execution,
                    requestAttempts: Number(e.target.value) || 3,
                  })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="ex-tokens">最大输出 Token 上限 (1024–200000)</label>
              <input
                id="ex-tokens"
                type="number"
                min={1024}
                max={200000}
                className="input"
                value={execution.maxOutputTokens}
                onChange={(e) =>
                  setExecution({
                    ...execution,
                    maxOutputTokens: Number(e.target.value) || 32000,
                  })
                }
              />
            </div>
          </div>

          <hr style={{ border: 0, borderTop: "1px solid var(--border)", margin: "20px 0" }} />

          <h3 className="panel-title" style={{ marginBlockEnd: 12 }}>
            冲奖质量体系参数 (quality)
          </h3>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="q-min">评委打分卡最低冲奖分 (50–98)</label>
              <input
                id="q-min"
                type="number"
                min={50}
                max={98}
                className="input"
                value={quality.minScore}
                onChange={(e) =>
                  setQuality({ ...quality, minScore: Number(e.target.value) || 82 })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="q-polish">定向冲奖精修轮数 (0–3)</label>
              <input
                id="q-polish"
                type="number"
                min={0}
                max={3}
                className="input"
                value={quality.polishRounds}
                onChange={(e) =>
                  setQuality({
                    ...quality,
                    polishRounds: Number(e.target.value) || 0,
                  })
                }
              />
            </div>
            <div className="field field-full">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={quality.rubricScoring}
                  onChange={(e) =>
                    setQuality({ ...quality, rubricScoring: e.target.checked })
                  }
                />
                <span>启用两级评委打分卡与低分维度定向精修</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={quality.simulation}
                  onChange={(e) =>
                    setQuality({ ...quality, simulation: e.target.checked })
                  }
                />
                <span>启用数值仿真沙箱校验定量指标</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={quality.interactiveGates}
                  onChange={(e) =>
                    setQuality({ ...quality, interactiveGates: e.target.checked })
                  }
                />
                <span>默认启用人机协同确认卡点 (interactiveGates)</span>
              </label>
            </div>
          </div>
        </form>
      )}

      {subTab === "desktop" && (
        <div className="grid-2">
          <div className="panel">
            <h2 className="panel-title" style={{ marginBlockEnd: 6 }}>
              界面主题外观
            </h2>
            <p className="panel-subtitle" style={{ marginBlockEnd: 14 }}>
              默认跟随 Windows 系统配色，也可手动锁定浅色或深色模式。
            </p>
            <div className="segmented" role="group" aria-label="配色方案">
              <button
                type="button"
                aria-pressed={themePreference === "system"}
                onClick={() => onThemeChange("system")}
              >
                跟随系统（当前{systemDark ? "深色" : "浅色"}）
              </button>
              <button
                type="button"
                aria-pressed={themePreference === "light"}
                onClick={() => onThemeChange("light")}
              >
                浅色模式
              </button>
              <button
                type="button"
                aria-pressed={themePreference === "dark"}
                onClick={() => onThemeChange("dark")}
              >
                深色模式
              </button>
            </div>
          </div>

          <form className="panel" onSubmit={handleSaveDesktopPaths}>
            <h2 className="panel-title" style={{ marginBlockEnd: 6 }}>
              核心引擎连接与数据隔离配置
            </h2>
            <p className="panel-subtitle" style={{ marginBlockEnd: 14 }}>
              桌面端完全独立于核心仓库目录运行；如需与并行测试环境隔离，可在此指定独立的 COMPETE_DATA_DIR 与 COMPETE_CONFIG。
            </p>
            <div className="form-grid">
              <div className="field field-full">
                <label htmlFor="eng-dir">核心引擎目录 (automated-competition-machine)</label>
                <div className="btn-group" style={{ width: "100%" }}>
                  <input
                    id="eng-dir"
                    required
                    className="input mono"
                    style={{ flex: 1 }}
                    value={engineDir}
                    onChange={(e) => setEngineDir(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={async () => {
                      const dir = await pickDirectory("选择核心引擎目录");
                      if (dir) setEngineDir(dir);
                    }}
                  >
                    <FolderOpen size={14} />
                  </button>
                </div>
              </div>
              <div className="field field-full">
                <label htmlFor="eng-cfg">自定义配置文件路径 COMPETE_CONFIG（留空使用默认）</label>
                <input
                  id="eng-cfg"
                  className="input mono"
                  value={configPathOverride}
                  onChange={(e) => setConfigPathOverride(e.target.value)}
                  placeholder="留空则使用 config/config.json"
                />
              </div>
              <div className="field field-full">
                <label htmlFor="eng-data">自定义数据目录 COMPETE_DATA_DIR（留空使用默认）</label>
                <div className="btn-group" style={{ width: "100%" }}>
                  <input
                    id="eng-data"
                    className="input mono"
                    style={{ flex: 1 }}
                    value={dataDirOverride}
                    onChange={(e) => setDataDirOverride(e.target.value)}
                    placeholder="留空则使用配置中的 dataDir"
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={async () => {
                      const dir = await pickDirectory("选择独立数据目录");
                      if (dir) setDataDirOverride(dir);
                    }}
                  >
                    <FolderOpen size={14} />
                  </button>
                </div>
              </div>
            </div>

            {context && (
              <div className="kv-grid" style={{ marginBlockStart: 12 }}>
                <div className="kv-item">
                  <span className="kv-label">Node 运行时</span>
                  <span className="kv-value mono">
                    {context.nodeVersion || "未检测到"}
                  </span>
                </div>
                <div className="kv-item">
                  <span className="kv-label">核心 CLI 构建产物</span>
                  <span className="kv-value">
                    {context.cliBuilt ? "dist/cli.js 已就绪" : "未找到 dist/cli.js"}
                  </span>
                </div>
              </div>
            )}

            <div style={{ marginBlockStart: 14 }}>
              <button type="submit" className="btn btn-primary btn-sm">
                <Save size={14} />
                应用引擎路径配置
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

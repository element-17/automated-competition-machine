import { useEffect, useState, type FormEvent } from "react";
import { FolderOpen, Save } from "lucide-react";
import { pickDirectory } from "../../api/tauri";
import { KvItem } from "../../components/ui";
import type { ColorSchemePreference } from "../../hooks/useTheme";
import type { AppContext } from "../../types";

interface DesktopSectionProps {
  context: AppContext | null;
  themePreference: ColorSchemePreference;
  systemDark: boolean;
  onThemeChange: (pref: ColorSchemePreference) => void;
  onSavePaths: (paths: {
    engineDir: string;
    configPath: string | null;
    dataDir: string | null;
  }) => Promise<void>;
}

export function DesktopSection({
  context,
  themePreference,
  systemDark,
  onThemeChange,
  onSavePaths,
}: DesktopSectionProps) {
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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await onSavePaths({
      engineDir,
      configPath: configPathOverride || null,
      dataDir: dataDirOverride || null,
    });
  };

  return (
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

      <form className="panel" onSubmit={handleSubmit}>
        <h2 className="panel-title" style={{ marginBlockEnd: 6 }}>
          核心引擎连接与数据隔离配置
        </h2>
        <p className="panel-subtitle" style={{ marginBlockEnd: 14 }}>
          桌面端完全独立于核心仓库目录运行；如需与并行测试环境隔离，可在此指定独立的
          COMPETE_DATA_DIR 与 COMPETE_CONFIG。
        </p>
        <div className="form-grid">
          <div className="field field-full">
            <label htmlFor="eng-dir">
              核心引擎目录 (automated-competition-machine)
            </label>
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
            <label htmlFor="eng-cfg">
              自定义配置文件路径 COMPETE_CONFIG（留空使用默认）
            </label>
            <input
              id="eng-cfg"
              className="input mono"
              value={configPathOverride}
              onChange={(e) => setConfigPathOverride(e.target.value)}
              placeholder="留空则使用 config/config.json"
            />
          </div>
          <div className="field field-full">
            <label htmlFor="eng-data">
              自定义数据目录 COMPETE_DATA_DIR（留空使用默认）
            </label>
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
            <KvItem
              label="Node 运行时"
              mono
              value={context.nodeVersion || "未检测到"}
            />
            <KvItem
              label="核心 CLI 构建产物"
              value={
                context.cliBuilt ? "dist/cli.js 已就绪" : "未找到 dist/cli.js"
              }
            />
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
  );
}

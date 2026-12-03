/**
 * 隔离桥接公共上下文：动态加载核心仓库 dist/ 模块，并提供配置/数据库/运行时辅助方法。
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const engineDir = process.cwd();
const distDir = join(engineDir, "dist");

export function distUrl(relPath) {
  const full = join(distDir, relPath);
  if (!existsSync(full)) {
    throw new Error(
      `未找到核心引擎构建产物：${full}（请先在核心仓库执行 npm run build）`,
    );
  }
  return pathToFileURL(full).href;
}

export async function readStdinJson() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  return JSON.parse(text);
}

export function safeJsonParse(raw, fallback = null) {
  if (typeof raw !== "string") return raw ?? fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function readRuntimeProgressSync(dataDir, jobId) {
  try {
    const file = join(dataDir, "jobs", jobId, "runtime-progress.json");
    if (!existsSync(file)) return null;
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export function safeAuditEvents(store, { competitionId, jobId, limit = 60 }) {
  try {
    const hasTable = store.db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='audit_events'",
      )
      .get();
    if (!hasTable) return [];
    if (jobId) {
      return store.db
        .prepare(
          "SELECT id,competition_id AS competitionId,job_id AS jobId,stage,event,actor,status,detail,created_at AS createdAt FROM audit_events WHERE job_id=? ORDER BY created_at DESC LIMIT ?",
        )
        .all(jobId, limit)
        .map((row) => ({ ...row, detail: safeJsonParse(row.detail, row.detail) }));
    }
    if (competitionId) {
      return store.db
        .prepare(
          "SELECT id,competition_id AS competitionId,job_id AS jobId,stage,event,actor,status,detail,created_at AS createdAt FROM audit_events WHERE competition_id=? ORDER BY created_at DESC LIMIT ?",
        )
        .all(competitionId, limit)
        .map((row) => ({ ...row, detail: safeJsonParse(row.detail, row.detail) }));
    }
    return [];
  } catch {
    return [];
  }
}

export async function createBridgeContext() {
  const [
    configMod,
    modelsMod,
    promptsMod,
    agentsMod,
    runtimesMod,
    storeMod,
    jobViewMod,
    browserChecksMod,
    browserMod,
    deliveryMod,
    discoveryMod,
    sourcesMod,
  ] = await Promise.all([
    import(distUrl("core/config.js")),
    import(distUrl("agents/models.js")),
    import(distUrl("agents/prompts.js")),
    import(distUrl("agents/agents.js")),
    import(distUrl("agents/runtimes.js")),
    import(distUrl("core/store.js")),
    import(distUrl("core/job-view.js")),
    import(distUrl("artifacts/browser-checks.js")),
    import(distUrl("browser/index.js")),
    import(distUrl("delivery/index.js")),
    import(distUrl("competition/discovery.js")),
    import(distUrl("competition/sources.js")),
  ]);

  const cfgPath = process.env.COMPETE_CONFIG || undefined;
  const envFileOverride = process.env.COMPETE_ENV_FILE || undefined;

  const saveKeySafe = (name, value) =>
    envFileOverride
      ? modelsMod.saveEnvKey(name, value, envFileOverride)
      : modelsMod.saveEnvKey(name, value);

  const ensureConfigDir = () => {
    const file = resolve(configMod.configPath(cfgPath));
    mkdirSync(dirname(file), { recursive: true });
    return file;
  };

  const openContext = () => {
    const cfg = configMod.loadConfig(cfgPath);
    const store = new storeMod.Store(cfg.dataDir);
    return { cfg, store };
  };

  const buildCredentials = (cfg) => ({
    writer: modelsMod.agentReady(cfg, "writer"),
    reviewer: modelsMod.agentReady(cfg, "reviewer"),
    coder: modelsMod.agentReady(cfg, "coder"),
    image: modelsMod.agentReady(cfg, "image"),
    search:
      cfg.search.provider === "sources"
        ? cfg.sources.length > 0
        : cfg.search.provider === "brave"
          ? !!process.env.BRAVE_SEARCH_API_KEY
          : !!cfg.search.url,
  });

  const buildRuntimes = () =>
    modelsMod.runtimeNames.map((name) => ({
      name,
      label: runtimesMod.runtimes[name].label,
      pkg: `${runtimesMod.runtimes[name].pkg}@${runtimesMod.runtimes[name].version}`,
      size: runtimesMod.runtimes[name].size,
      sdkSize: runtimesMod.runtimes[name].sdkSize || null,
      note: runtimesMod.runtimes[name].note,
      ...runtimesMod.runtimeStatus(name),
      stateText: runtimesMod.runtimeStateText(name),
      sdkDownloaded: runtimesMod.isInstalled(name),
      protocols: modelsMod.runtimeProtocols[name],
    }));

  const buildRecentJobs = (cfg, store, limit = 40) => {
    const rows = store.db
      .prepare(
        `SELECT j.id, j.competition_id AS competitionId, j.kind, j.state,
                j.created_at AS createdAt, j.updated_at AS updatedAt,
                j.error, j.calls, j.max_calls AS maxCalls, j.result,
                c.title AS competitionTitle, c.url AS competitionUrl
         FROM jobs j
         JOIN competitions c ON c.id = j.competition_id
         ORDER BY j.updated_at DESC, j.rowid DESC
         LIMIT ?`,
      )
      .all(limit);

    return rows.map((row) => {
      let control = null;
      try {
        control = store.jobControl(row.id) || null;
      } catch {
        control = null;
      }
      const parsedResult = safeJsonParse(row.result, null);
      const outputs = Array.isArray(parsedResult?.outputs)
        ? parsedResult.outputs
        : [];
      return {
        id: row.id,
        competitionId: row.competitionId,
        competitionTitle: row.competitionTitle,
        competitionUrl: row.competitionUrl,
        kind: row.kind,
        state: row.state,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        error: row.error,
        calls: row.calls,
        maxCalls: row.maxCalls,
        outputsCount: outputs.length,
        control,
        progress: readRuntimeProgressSync(cfg.dataDir, row.id),
      };
    });
  };

  return {
    cfgPath,
    mods: {
      configMod,
      modelsMod,
      promptsMod,
      agentsMod,
      runtimesMod,
      storeMod,
      jobViewMod,
      browserChecksMod,
      browserMod,
      deliveryMod,
      discoveryMod,
      sourcesMod,
    },
    saveKeySafe,
    ensureConfigDir,
    openContext,
    buildCredentials,
    buildRuntimes,
    buildRecentJobs,
  };
}

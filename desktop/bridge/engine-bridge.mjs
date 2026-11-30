#!/usr/bin/env node
/**
 * 隔离桥接层：位于 desktop/bridge/，运行时动态加载 ../automated-competition-machine/dist/ 模块。
 * 不修改核心仓库的任何文件，保证与并行开发/测试的 Agent 零冲突。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

const engineDir = process.cwd();
const distDir = join(engineDir, "dist");

function distUrl(relPath) {
  const full = join(distDir, relPath);
  if (!existsSync(full)) {
    throw new Error(
      `未找到核心引擎构建产物：${full}（请先在核心仓库执行 npm run build）`,
    );
  }
  return pathToFileURL(full).href;
}

async function readStdinJson() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  return JSON.parse(text);
}

function safeJsonParse(raw, fallback = null) {
  if (typeof raw !== "string") return raw ?? fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function readRuntimeProgressSync(dataDir, jobId) {
  try {
    const file = join(dataDir, "jobs", jobId, "runtime-progress.json");
    if (!existsSync(file)) return null;
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function safeAuditEvents(store, { competitionId, jobId, limit = 60 }) {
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

async function main() {
  const action = process.argv[2];
  if (!action) {
    throw new Error("缺少桥接 action 参数");
  }
  const payload = await readStdinJson();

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

  let data;

  switch (action) {
    case "dashboard": {
      const { cfg, store } = openContext();
      try {
        const stats =
          typeof store.queueStats === "function"
            ? store.queueStats()
            : {
                candidate: 0,
                queued: 0,
                processing: 0,
                completed: 0,
                failed: 0,
                paused: 0,
                stopped: 0,
                unreviewed: 0,
                valid: 0,
                needs_review: 0,
                invalid: 0,
              };
        const sessionStore = new browserMod.BrowserSessionStore(cfg.dataDir);
        const dCfg = configMod.deliverySettings(cfg);
        const bCfg = configMod.browserSettings(cfg);
        const smtpEnv = dCfg.email.passwordEnv || "SMTP_PASS";
        const emailReady = Boolean(
          dCfg.email.host && dCfg.email.user && process.env[smtpEnv],
        );
        const deliveries = store.deliveries();
        data = {
          dataDir: cfg.dataDir,
          configFile: resolve(configMod.configPath(cfgPath)),
          stats,
          credentials: buildCredentials(cfg),
          agents: agentsMod.agentRows(cfg),
          problems: modelsMod.modelProblems(cfg),
          warnings: modelsMod.modelWarnings(cfg),
          search: cfg.search,
          sourcesCount: cfg.sources.length,
          nextQueries:
            cfg.search.provider === "sources"
              ? []
              : discoveryMod.plannedQueries(store, cfg.search),
          searchScope:
            cfg.search.provider === "sources"
              ? "仅监测已配置高校来源列表"
              : cfg.search.provider === "searxng"
                ? `SearXNG (${cfg.search.url || "未配置 URL"})`
                : "Brave Search 全网检索",
          execution: configMod.executionSettings(cfg),
          maxCalls: cfg.maxCalls,
          quality: cfg.quality,
          browser: {
            availability: browserChecksMod.browserAvailability(),
            settings: bCfg,
            sessionsCount: sessionStore.list().length,
          },
          delivery: {
            emailReady,
            emailUser: dCfg.email.user || null,
            defaultChannel: dCfg.defaultChannel,
            confirmBeforeSubmit: dCfg.confirmBeforeSubmit,
            totalCount: deliveries.length,
          },
          runtimes: buildRuntimes(),
          recentJobs: buildRecentJobs(cfg, store, 10),
          recentDeliveries: deliveries.slice(0, 6),
        };
      } finally {
        store.close();
      }
      break;
    }

    case "queue_list": {
      const { cfg, store } = openContext();
      try {
        const items = store.queue();
        const stats =
          typeof store.queueStats === "function" ? store.queueStats() : null;
        const competitions = store.list();
        data = {
          dataDir: cfg.dataDir,
          stats,
          items,
          competitionsCount: competitions.length,
        };
      } finally {
        store.close();
      }
      break;
    }

    case "competition_detail": {
      const id = String(payload?.id || "").trim();
      if (!id) throw new Error("缺少赛事 ID");
      const { cfg, store } = openContext();
      try {
        const competition = store.competition(id);
        const queueItem =
          store.queue().find((x) => x.competitionId === id) || null;
        const rawEvidence = store.evidence(id);
        const evidence = rawEvidence.map((ev) => ({
          id: ev.id,
          url: ev.url,
          title: ev.title,
          kind: ev.kind,
          fetchedAt: ev.fetchedAt,
          chars: ev.text.length,
          excerpt: ev.text.slice(0, 800),
        }));
        const searches = store.searches(id).map((s) => ({
          ...s,
          results: safeJsonParse(s.results, s.results),
        }));
        const sourceAttempts = store.sourceAttempts(id);
        const reviewHistory = store.queueReviewHistory(id);
        const jobs = store.db
          .prepare(
            `SELECT id, kind, state, created_at AS createdAt, updated_at AS updatedAt,
                    error, calls, max_calls AS maxCalls
             FROM jobs WHERE competition_id=? ORDER BY updated_at DESC, rowid DESC`,
          )
          .all(id);
        const detectedTargets = deliveryMod.detectSubmissionTargets(
          competition.brief,
          competition.url,
          rawEvidence,
        );
        const auditEvents = safeAuditEvents(store, { competitionId: id });
        data = {
          competition,
          queueItem,
          evidence,
          searches,
          sourceAttempts,
          reviewHistory,
          jobs,
          detectedTargets,
          auditEvents,
          dataDir: cfg.dataDir,
        };
      } finally {
        store.close();
      }
      break;
    }

    case "queue_add": {
      const urlRaw = String(payload?.url || "").trim();
      if (!urlRaw) throw new Error("请输入公告网址");
      const { store } = openContext();
      try {
        const link = sourcesMod.normalizeUrl(urlRaw);
        let title = String(payload?.title || "").trim();
        if (!title) {
          const doc = await sourcesMod.fetchDocument(link);
          title = doc.title;
        }
        if (!title) throw new Error("赛事名称不能为空");
        const competitionId = store.addCompetition(link, title);
        const enqueued = store.enqueue(competitionId, Boolean(payload?.redo));
        data = { competitionId, title, url: link, enqueued };
      } finally {
        store.close();
      }
      break;
    }

    case "queue_edit": {
      const id = String(payload?.id || "").trim();
      if (!id) throw new Error("缺少赛事 ID");
      const { store } = openContext();
      try {
        const c = store.competition(id);
        const nextTitle =
          payload?.title !== undefined ? String(payload.title).trim() : c.title;
        const nextUrl =
          payload?.url !== undefined
            ? sourcesMod.normalizeUrl(String(payload.url).trim())
            : c.url;
        if (!nextTitle) throw new Error("赛事名称不能为空");
        store.updateQueue(id, nextTitle, nextUrl);
        data = { competitionId: id, title: nextTitle, url: nextUrl };
      } finally {
        store.close();
      }
      break;
    }

    case "queue_delete": {
      const id = String(payload?.id || "").trim();
      if (!id) throw new Error("缺少赛事 ID");
      const { store } = openContext();
      try {
        store.deleteQueue(id);
        data = { competitionId: id, removed: true };
      } finally {
        store.close();
      }
      break;
    }

    case "queue_decision": {
      const id = String(payload?.id || "").trim();
      const decision = String(payload?.decision || "").trim();
      const reason = String(payload?.reason || "").trim();
      if (!id) throw new Error("缺少赛事 ID");
      if (!["valid", "invalid", "needs_review"].includes(decision)) {
        throw new Error("审核结果必须为 valid、invalid 或 needs_review");
      }
      if (!reason) throw new Error("请填写判断理由");
      const { store } = openContext();
      try {
        store.setQueueReview(id, { decision, reason, reviewer: "manual" });
        data = { competitionId: id, decision, reason };
      } finally {
        store.close();
      }
      break;
    }

    case "queue_enqueue": {
      const { store } = openContext();
      try {
        const redo = Boolean(payload?.redo);
        const ids = payload?.all
          ? store.list().map((x) => x.id)
          : [String(payload?.id || "").trim()].filter(Boolean);
        if (!ids.length) throw new Error("请提供赛事 ID 或设置 all=true");
        let enqueued = 0;
        for (const item of ids) {
          if (store.enqueue(item, redo)) enqueued++;
        }
        data = { enqueued, total: ids.length };
      } finally {
        store.close();
      }
      break;
    }

    case "queue_retry": {
      const { store } = openContext();
      try {
        const id = payload?.id ? String(payload.id).trim() : undefined;
        data = { requeued: store.retryQueue(id) };
      } finally {
        store.close();
      }
      break;
    }

    case "import_materials": {
      const competitionId = String(payload?.competitionId || "").trim();
      const files = Array.isArray(payload?.files) ? payload.files : [];
      if (!competitionId) throw new Error("缺少赛事 ID");
      if (!files.length) throw new Error("请至少选择一个文件");
      const { store } = openContext();
      try {
        store.competition(competitionId);
        const imported = [];
        for (const file of files) {
          const abs = resolve(String(file));
          const text = (await sourcesMod.readSource(abs)).trim();
          if (!text) throw new Error(`${file} 没有可读取的文字`);
          store.putEvidence({
            id: randomUUID(),
            competitionId,
            url: pathToFileURL(abs).href,
            title: `用户提供的资料：${basename(abs)}`,
            text,
            fetchedAt: new Date().toISOString(),
            kind: "user",
          });
          imported.push({ file: abs, name: basename(abs), chars: text.length });
        }
        data = { imported };
      } finally {
        store.close();
      }
      break;
    }

    case "jobs_list": {
      const limit = Math.max(1, Math.min(200, Number(payload?.limit || 60)));
      const { cfg, store } = openContext();
      try {
        data = {
          dataDir: cfg.dataDir,
          jobs: buildRecentJobs(cfg, store, limit),
        };
      } finally {
        store.close();
      }
      break;
    }

    case "job_detail": {
      const id = String(payload?.id || "").trim();
      if (!id) throw new Error("缺少任务 ID");
      const { cfg, store } = openContext();
      try {
        const job = store.job(id);
        const competition = store.competition(job.competitionId);
        const control = store.jobControl(id) || null;
        const view = await jobViewMod.loadJobView(cfg.dataDir, id);
        const summaryLines = jobViewMod.jobViewSummary(view);
        const artifacts = store.artifacts(id);
        const deliveries = store.deliveries(id);
        const jobDir = join(cfg.dataDir, "jobs", id);
        const outputs = Array.isArray(job.result?.outputs)
          ? job.result.outputs
          : [];
        const deliverableFiles = deliveryMod.resolveJobDeliverableFiles(
          jobDir,
          outputs,
        );
        const detectedTargets = deliveryMod.detectSubmissionTargets(
          competition.brief,
          competition.url,
          store.evidence(competition.id),
        );
        const auditEvents = safeAuditEvents(store, { jobId: id });
        data = {
          job,
          competition: {
            id: competition.id,
            title: competition.title,
            url: competition.url,
            brief: competition.brief,
          },
          control,
          view,
          summaryLines,
          artifacts,
          deliveries,
          deliverableFiles,
          detectedTargets,
          auditEvents,
        };
      } finally {
        store.close();
      }
      break;
    }

    case "job_pause": {
      const id = String(payload?.id || "").trim();
      const { store } = openContext();
      try {
        data = store.requestJobControl(id, "pause");
      } finally {
        store.close();
      }
      break;
    }

    case "job_stop": {
      const id = String(payload?.id || "").trim();
      const { store } = openContext();
      try {
        data = store.requestJobControl(id, "stop");
      } finally {
        store.close();
      }
      break;
    }

    case "job_budget": {
      const id = String(payload?.id || "").trim();
      const total = Number(payload?.total);
      const { store } = openContext();
      try {
        store.setBudget(id, total);
        data = store.job(id);
      } finally {
        store.close();
      }
      break;
    }

    case "deliveries_overview": {
      const { cfg, store } = openContext();
      try {
        const dCfg = configMod.deliverySettings(cfg);
        const smtpEnv = dCfg.email.passwordEnv || "SMTP_PASS";
        const hasSmtpPass = Boolean(process.env[smtpEnv]);
        const emailReady = Boolean(
          dCfg.email.host && dCfg.email.user && hasSmtpPass,
        );
        const recentJobs = buildRecentJobs(cfg, store, 30);
        data = {
          deliveries: store.deliveries(),
          recentJobs,
          delivery: dCfg,
          emailReady,
          smtpEnvName: smtpEnv,
          hasSmtpPass,
        };
      } finally {
        store.close();
      }
      break;
    }

    case "delivery_targets": {
      const jobId = String(payload?.jobId || "").trim();
      if (!jobId) throw new Error("缺少任务 ID");
      const { cfg, store } = openContext();
      try {
        const job = store.job(jobId);
        const comp = store.competition(job.competitionId);
        const jobDir = join(cfg.dataDir, "jobs", jobId);
        const outputs = Array.isArray(job.result?.outputs)
          ? job.result.outputs
          : [];
        const resolved = deliveryMod.resolveJobDeliverableFiles(jobDir, outputs);
        const detectedTargets = deliveryMod.detectSubmissionTargets(
          comp.brief,
          comp.url,
          store.evidence(comp.id),
        );
        data = {
          jobId,
          competitionId: comp.id,
          competitionTitle: comp.title,
          competitionUrl: comp.url,
          jobDir,
          files: resolved.files.filter((f) => existsSync(f)),
          bundleZipPath:
            resolved.bundleZipPath && existsSync(resolved.bundleZipPath)
              ? resolved.bundleZipPath
              : null,
          detectedTargets,
        };
      } finally {
        store.close();
      }
      break;
    }

    case "browser_overview": {
      const { cfg, store } = openContext();
      try {
        const sessionStore = new browserMod.BrowserSessionStore(cfg.dataDir);
        data = {
          availability: browserChecksMod.browserAvailability(),
          settings: configMod.browserSettings(cfg),
          rootDir: sessionStore.rootDir,
          sessions: sessionStore.list(),
        };
      } finally {
        store.close();
      }
      break;
    }

    case "browser_session_remove": {
      const name = String(payload?.name || "").trim();
      if (!name) throw new Error("缺少会话名称");
      const { cfg, store } = openContext();
      try {
        const sessionStore = new browserMod.BrowserSessionStore(cfg.dataDir);
        data = { name, removed: sessionStore.remove(name) };
      } finally {
        store.close();
      }
      break;
    }

    case "agents_overview": {
      const cfg = configMod.loadConfig(cfgPath);
      const builtinIds = new Set(modelsMod.builtinProviders.map((p) => p.id));
      data = {
        agents: agentsMod.agentRows(cfg),
        explicitAgents: modelsMod.explicitAgents(cfg),
        providers: modelsMod.providers(cfg).map((p) => ({
          ...p,
          builtin: builtinIds.has(p.id),
          keyConfigured: modelsMod.hasKey(p),
        })),
        problems: modelsMod.modelProblems(cfg),
        warnings: modelsMod.modelWarnings(cfg),
        runtimes: buildRuntimes(),
        prompts: promptsMod.agents.map((name) => ({
          agent: name,
          label: promptsMod.agentLabels[name],
          custom: promptsMod.isCustomPrompt(cfg, name),
          prompt: promptsMod.promptOf(cfg, name),
          defaultPrompt: promptsMod.defaultPrompts[name],
          inheritsReviewer: promptsMod.inheritsReviewer(name),
        })),
        protocolLabels: modelsMod.protocolLabels,
        agentRuntimes: modelsMod.agentRuntimes,
        runtimeProtocols: modelsMod.runtimeProtocols,
      };
      break;
    }

    case "save_models": {
      ensureConfigDir();
      const providerList = Array.isArray(payload?.providers)
        ? payload.providers
        : [];
      const agentSettings =
        payload?.agents && typeof payload.agents === "object"
          ? payload.agents
          : {};
      configMod.saveModels(cfgPath, providerList, agentSettings);
      const cfg = configMod.loadConfig(cfgPath);
      data = {
        saved: true,
        agents: agentsMod.agentRows(cfg),
        problems: modelsMod.modelProblems(cfg),
        warnings: modelsMod.modelWarnings(cfg),
      };
      break;
    }

    case "save_env_key": {
      const name = String(payload?.name || "").trim();
      const value = String(payload?.value || "").trim();
      if (!name) throw new Error("缺少环境变量名");
      if (!value) throw new Error("密钥不能为空");
      saveKeySafe(name, value);
      data = { name, saved: true };
      break;
    }

    case "save_prompt": {
      ensureConfigDir();
      const agent = String(payload?.agent || "").trim();
      const text = String(payload?.text ?? "");
      if (!promptsMod.agents.includes(agent)) {
        throw new Error(`无效的 Agent：${agent}`);
      }
      configMod.savePrompt(cfgPath, agent, text);
      data = { agent, custom: Boolean(text.trim()) };
      break;
    }

    case "config_get": {
      const { cfg, store } = openContext();
      try {
        const dCfg = configMod.deliverySettings(cfg);
        const smtpEnv = dCfg.email.passwordEnv || "SMTP_PASS";
        data = {
          configFile: resolve(configMod.configPath(cfgPath)),
          dataDir: cfg.dataDir,
          profile: cfg.profile || {},
          search: configMod.searchSettings(cfg),
          sources: cfg.sources || [],
          execution: configMod.executionSettings(cfg),
          maxCalls: cfg.maxCalls,
          quality: configMod.qualitySettings(cfg),
          browser: configMod.browserSettings(cfg),
          delivery: dCfg,
          hasBraveKey: Boolean(process.env.BRAVE_SEARCH_API_KEY),
          hasSmtpPass: Boolean(process.env[smtpEnv]),
          smtpEnvName: smtpEnv,
          timeRanges: configMod.timeRanges,
          nextQueries:
            cfg.search.provider === "sources"
              ? []
              : discoveryMod.plannedQueries(store, cfg.search),
        };
      } finally {
        store.close();
      }
      break;
    }

    case "save_profile": {
      const file = ensureConfigDir();
      const raw = existsSync(file)
        ? JSON.parse(readFileSync(file, "utf8"))
        : {};
      const input = payload?.profile || {};
      const cleanStr = (v) => {
        const s = typeof v === "string" ? v.trim() : "";
        return s ? s : undefined;
      };
      const members = Array.isArray(input.members)
        ? input.members
            .map((m) => ({
              name: cleanStr(m?.name),
              studentId: cleanStr(m?.studentId),
              idNumber: cleanStr(m?.idNumber),
              phone: cleanStr(m?.phone),
              major: cleanStr(m?.major),
            }))
            .filter((m) => Object.values(m).some(Boolean))
        : undefined;
      const profile = {
        school: cleanStr(input.school),
        college: cleanStr(input.college),
        major: cleanStr(input.major),
        identity: cleanStr(input.identity),
        grade: cleanStr(input.grade),
        className: cleanStr(input.className),
        studentId: cleanStr(input.studentId),
        idNumber: cleanStr(input.idNumber),
        name: cleanStr(input.name),
        phone: cleanStr(input.phone),
        email: cleanStr(input.email),
        qq: cleanStr(input.qq),
        advisor: cleanStr(input.advisor),
        advisorPhone: cleanStr(input.advisorPhone),
        advisorEmail: cleanStr(input.advisorEmail),
        advisorDepartment: cleanStr(input.advisorDepartment),
        advisorTitle: cleanStr(input.advisorTitle),
        teamName: cleanStr(input.teamName),
        ...(members && members.length ? { members } : {}),
      };
      const next = { ...raw, profile };
      writeFileSync(file, JSON.stringify(next, null, 2) + "\n", "utf8");
      const validated = configMod.loadConfig(cfgPath);
      data = { saved: true, profile: validated.profile };
      break;
    }

    case "save_search": {
      ensureConfigDir();
      if (payload?.braveApiKey && String(payload.braveApiKey).trim()) {
        saveKeySafe(
          "BRAVE_SEARCH_API_KEY",
          String(payload.braveApiKey).trim(),
        );
      }
      const search = {
        provider: payload?.search?.provider || "brave",
        ...(payload?.search?.url ? { url: String(payload.search.url).trim() } : {}),
        pages: Number(payload?.search?.pages ?? 2),
        timeRange: payload?.search?.timeRange || "year",
        language: String(payload?.search?.language || "zh-CN"),
        perHost: Number(payload?.search?.perHost ?? 4),
        queriesPerRun: Number(payload?.search?.queriesPerRun ?? 8),
        queries: Array.isArray(payload?.search?.queries)
          ? payload.search.queries.map((q) => String(q).trim()).filter(Boolean)
          : [],
        screen: Boolean(payload?.search?.screen ?? true),
        socialPlatforms: Boolean(payload?.search?.socialPlatforms ?? false),
      };
      const sources = Array.isArray(payload?.sources)
        ? payload.sources.map((s) => String(s).trim()).filter(Boolean)
        : [];
      configMod.saveSearchConfig(cfgPath, search, sources);
      const validated = configMod.loadConfig(cfgPath);
      data = { saved: true, search: validated.search, sources: validated.sources };
      break;
    }

    case "save_execution": {
      const file = ensureConfigDir();
      const execution = {
        productionRounds: Number(payload?.execution?.productionRounds ?? 4),
        plannerRounds: Number(payload?.execution?.plannerRounds ?? 3),
        researchRounds: Number(payload?.execution?.researchRounds ?? 3),
        requestTimeoutSeconds: Number(
          payload?.execution?.requestTimeoutSeconds ?? 300,
        ),
        requestAttempts: Number(payload?.execution?.requestAttempts ?? 3),
        maxOutputTokens: Number(payload?.execution?.maxOutputTokens ?? 32000),
      };
      const maxCalls = Number(payload?.maxCalls ?? 80);
      configMod.saveExecutionConfig(cfgPath, execution, maxCalls);

      if (payload?.quality && typeof payload.quality === "object") {
        const raw = existsSync(file)
          ? JSON.parse(readFileSync(file, "utf8"))
          : {};
        const quality = {
          rubricScoring: Boolean(payload.quality.rubricScoring ?? true),
          minScore: Number(payload.quality.minScore ?? 82),
          polishRounds: Number(payload.quality.polishRounds ?? 1),
          simulation: Boolean(payload.quality.simulation ?? true),
          interactiveGates: Boolean(payload.quality.interactiveGates ?? false),
        };
        writeFileSync(
          file,
          JSON.stringify({ ...raw, quality }, null, 2) + "\n",
          "utf8",
        );
      }
      const validated = configMod.loadConfig(cfgPath);
      data = {
        saved: true,
        execution: validated.execution,
        maxCalls: validated.maxCalls,
        quality: validated.quality,
      };
      break;
    }

    case "save_browser": {
      ensureConfigDir();
      const browser = {
        enabled: Boolean(payload?.browser?.enabled ?? true),
        autoFallback: Boolean(payload?.browser?.autoFallback ?? true),
        downloadAttachments: Boolean(
          payload?.browser?.downloadAttachments ?? true,
        ),
        headless: Boolean(payload?.browser?.headless ?? true),
        useVision: Boolean(payload?.browser?.useVision ?? true),
        maxSteps: Number(payload?.browser?.maxSteps ?? 14),
      };
      configMod.saveBrowserConfig(cfgPath, browser);
      const validated = configMod.loadConfig(cfgPath);
      data = { saved: true, browser: validated.browser };
      break;
    }

    case "save_delivery": {
      ensureConfigDir();
      const d = payload?.delivery || {};
      const emailIn = d.email || {};
      const envName = String(emailIn.passwordEnv || "SMTP_PASS").trim() || "SMTP_PASS";
      if (payload?.smtpPassword && String(payload.smtpPassword).trim()) {
        saveKeySafe(envName, String(payload.smtpPassword).trim());
      }
      const delivery = {
        defaultChannel: d.defaultChannel || "auto",
        confirmBeforeSubmit: Boolean(d.confirmBeforeSubmit ?? true),
        email: {
          ...(emailIn.host?.trim() ? { host: emailIn.host.trim() } : {}),
          port: Number(emailIn.port ?? 465),
          secure: Boolean(emailIn.secure ?? Number(emailIn.port ?? 465) === 465),
          ...(emailIn.user?.trim() ? { user: emailIn.user.trim() } : {}),
          ...(emailIn.from?.trim()
            ? { from: emailIn.from.trim() }
            : emailIn.user?.trim()
              ? { from: emailIn.user.trim() }
              : {}),
          passwordEnv: envName,
          maxAttachmentMb: Number(emailIn.maxAttachmentMb ?? 25),
        },
      };
      configMod.saveDeliveryConfig(cfgPath, delivery);
      const validated = configMod.loadConfig(cfgPath);
      data = { saved: true, delivery: validated.delivery };
      break;
    }

    default:
      throw new Error(`未知桥接动作：${action}`);
  }

  process.stdout.write(JSON.stringify({ ok: true, data }) + "\n");
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stdout.write(JSON.stringify({ ok: false, error: message }) + "\n");
  process.exitCode = 1;
});

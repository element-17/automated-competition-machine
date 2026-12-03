/**
 * 桥接动作：工作台总览、任务状态与控制、投递记录及浏览器会话管理。
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { safeAuditEvents } from "../context.mjs";

export function jobsAndDeliveryHandlers(ctx) {
  const {
    cfgPath,
    openContext,
    buildCredentials,
    buildRuntimes,
    buildRecentJobs,
    mods,
  } = ctx;
  const {
    configMod,
    modelsMod,
    agentsMod,
    jobViewMod,
    browserChecksMod,
    browserMod,
    deliveryMod,
    discoveryMod,
  } = mods;

  return {
    dashboard() {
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
        return {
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
    },

    jobs_list(payload) {
      const limit = Math.max(1, Math.min(200, Number(payload?.limit || 60)));
      const { cfg, store } = openContext();
      try {
        return {
          dataDir: cfg.dataDir,
          jobs: buildRecentJobs(cfg, store, limit),
        };
      } finally {
        store.close();
      }
    },

    async job_detail(payload) {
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
        return {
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
    },

    job_pause(payload) {
      const id = String(payload?.id || "").trim();
      const { store } = openContext();
      try {
        return store.requestJobControl(id, "pause");
      } finally {
        store.close();
      }
    },

    job_stop(payload) {
      const id = String(payload?.id || "").trim();
      const { store } = openContext();
      try {
        return store.requestJobControl(id, "stop");
      } finally {
        store.close();
      }
    },

    job_budget(payload) {
      const id = String(payload?.id || "").trim();
      const total = Number(payload?.total);
      const { store } = openContext();
      try {
        store.setBudget(id, total);
        return store.job(id);
      } finally {
        store.close();
      }
    },

    deliveries_overview() {
      const { cfg, store } = openContext();
      try {
        const dCfg = configMod.deliverySettings(cfg);
        const smtpEnv = dCfg.email.passwordEnv || "SMTP_PASS";
        const hasSmtpPass = Boolean(process.env[smtpEnv]);
        const emailReady = Boolean(
          dCfg.email.host && dCfg.email.user && hasSmtpPass,
        );
        const recentJobs = buildRecentJobs(cfg, store, 30);
        return {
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
    },

    delivery_targets(payload) {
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
        return {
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
    },

    browser_overview() {
      const { cfg, store } = openContext();
      try {
        const sessionStore = new browserMod.BrowserSessionStore(cfg.dataDir);
        return {
          availability: browserChecksMod.browserAvailability(),
          settings: configMod.browserSettings(cfg),
          rootDir: sessionStore.rootDir,
          sessions: sessionStore.list(),
        };
      } finally {
        store.close();
      }
    },

    browser_session_remove(payload) {
      const name = String(payload?.name || "").trim();
      if (!name) throw new Error("缺少会话名称");
      const { cfg, store } = openContext();
      try {
        const sessionStore = new browserMod.BrowserSessionStore(cfg.dataDir);
        return { name, removed: sessionStore.remove(name) };
      } finally {
        store.close();
      }
    },
  };
}

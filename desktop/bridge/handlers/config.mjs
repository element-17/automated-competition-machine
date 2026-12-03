/**
 * 桥接动作：Agent/模型/提示词、模型探测与系统配置读写。
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  fetchProviderModels,
  probeModelAvailability,
  resolveProviderProbe,
} from "../provider-probe.mjs";

export function configHandlers(ctx) {
  const {
    cfgPath,
    openContext,
    ensureConfigDir,
    saveKeySafe,
    buildRuntimes,
    mods,
  } = ctx;
  const { configMod, modelsMod, promptsMod, agentsMod, discoveryMod } = mods;

  return {
    agents_overview() {
      const cfg = configMod.loadConfig(cfgPath);
      const builtinIds = new Set(modelsMod.builtinProviders.map((p) => p.id));
      return {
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
    },

    save_models(payload) {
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
      return {
        saved: true,
        agents: agentsMod.agentRows(cfg),
        problems: modelsMod.modelProblems(cfg),
        warnings: modelsMod.modelWarnings(cfg),
      };
    },

    save_env_key(payload) {
      const name = String(payload?.name || "").trim();
      const value = String(payload?.value || "").trim();
      if (!name) throw new Error("缺少密钥槽位标识");
      if (!value) throw new Error("密钥不能为空");
      saveKeySafe(name, value);
      return { name, saved: true };
    },

    async provider_models(payload) {
      const cfg = configMod.loadConfig(cfgPath);
      const probe = resolveProviderProbe(cfg, modelsMod, payload);
      return fetchProviderModels(probe);
    },

    async test_model(payload) {
      const cfg = configMod.loadConfig(cfgPath);
      const model = String(payload?.model || "").trim();
      if (!model) throw new Error("请填写要测试的模型 ID");
      const probe = resolveProviderProbe(cfg, modelsMod, payload);
      return probeModelAvailability(probe, model);
    },

    save_prompt(payload) {
      ensureConfigDir();
      const agent = String(payload?.agent || "").trim();
      const text = String(payload?.text ?? "");
      if (!promptsMod.agents.includes(agent)) {
        throw new Error(`无效的 Agent：${agent}`);
      }
      configMod.savePrompt(cfgPath, agent, text);
      return { agent, custom: Boolean(text.trim()) };
    },

    config_get() {
      const { cfg, store } = openContext();
      try {
        const dCfg = configMod.deliverySettings(cfg);
        const smtpEnv = dCfg.email.passwordEnv || "SMTP_PASS";
        return {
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
    },

    save_profile(payload) {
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
      return { saved: true, profile: validated.profile };
    },

    save_search(payload) {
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
      return { saved: true, search: validated.search, sources: validated.sources };
    },

    save_execution(payload) {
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
      return {
        saved: true,
        execution: validated.execution,
        maxCalls: validated.maxCalls,
        quality: validated.quality,
      };
    },

    save_browser(payload) {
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
      return { saved: true, browser: validated.browser };
    },

    save_delivery(payload) {
      ensureConfigDir();
      const d = payload?.delivery || {};
      const emailIn = d.email || {};
      const envName =
        String(emailIn.passwordEnv || "SMTP_PASS").trim() || "SMTP_PASS";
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
      return { saved: true, delivery: validated.delivery };
    },
  };
}

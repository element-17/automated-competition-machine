/**
 * Agent 配置管理、连通性测试与配置体检菜单。
 */
import * as p from "@clack/prompts";
import pc from "picocolors";
import Table from "cli-table3";
import { loadConfig, saveModels, type AppConfig } from "../core/config.js";
import { OfficialGateway } from "../core/gateway.js";
import { agentRows } from "../agents/agents.js";
import {
  agentRuntimes,
  explicitAgents,
  findProvider,
  hasKey,
  modelLabel,
  modelProblems,
  modelWarnings,
  protocolLabels,
  protocols,
  providers,
  resolveAgent,
  runtimeNames,
  runtimeProtocols,
  type Provider,
} from "../agents/models.js";
import {
  agents,
  agentLabels,
  inheritsReviewer,
  type AgentName,
} from "../agents/prompts.js";
import { runtimeReady, runtimes } from "../agents/runtimes.js";
import { browserAvailability } from "../artifacts/browser-checks.js";
import {
  askKey,
  offerInstall,
  promptMenu,
  providerForm,
  providerHint,
  providerMenu,
  runtimeMenu,
  runtimeState,
} from "./providers-prompts.js";
import { cancelled, credentials, intIn, nonEmpty, yesno } from "./shared.js";

/** 用表格展示各 Agent；clack 的 note 边框按字符宽度计算，中文和“·”等符号在部分终端会错位。 */
function agentTable(cfg: AppConfig) {
  const rows = agentRows(cfg),
    width = process.stdout.columns || 100;
  if (width < 90) {
    for (const r of rows)
      console.log(
        "error" in r
          ? pc.red(`${r.label}：${r.error}`)
          : `${pc.bold(r.label)}  ${r.provider}/${r.model}${r.inherited ? pc.dim(" (沿用评审)") : ""}\n    ${r.runtime ? `${runtimes[r.runtime].label} ${runtimeState(r.runtime)} | ` : ""}密钥${yesno(!!r.keyConfigured)}${r.enabled ? "" : pc.dim(" | 已关闭")}`,
      );
  } else {
    const table = new Table({
      head: ["Agent", "供应商 / 模型", "运行时", "密钥", "状态"],
      style: { head: ["cyan"] },
      wordWrap: true,
    });
    for (const r of rows) {
      if ("error" in r) {
        table.push([r.label, { colSpan: 4, content: pc.red(r.error) }]);
        continue;
      }
      table.push([
        r.label,
        `${r.provider}/${r.model}${r.inherited ? pc.dim("\n沿用评审") : ""}`,
        r.runtime
          ? `${runtimes[r.runtime].label}\n${runtimeState(r.runtime)}`
          : pc.dim("不需要"),
        yesno(!!r.keyConfigured),
        r.enabled ? pc.green("启用") : pc.dim("已关闭"),
      ]);
    }
    console.log(table.toString());
  }
  for (const r of rows)
    if (!("error" in r) && r.runtime)
      p.log.info(
        `${r.label}：${r.timeoutSeconds} 秒；${r.runtime === "codex" ? "内部轮数由运行时管理" : `${r.maxTurns} ${r.runtime === "opencode" ? "步骤" : "轮"}`}${r.runtime === "claude-code" ? `；${r.maxBudgetUsd} 美元上限` : ""}`,
      );
  for (const x of modelProblems(cfg)) p.log.warn(x);
}

export function doctor(cfg: AppConfig) {
  const a = credentials(cfg);
  agentTable(cfg);
  const warnings = modelWarnings(cfg);
  for (const w of warnings) p.log.warn(w);
  const browser = browserAvailability();
  p.log.info(
    browser.available ? "浏览器验收：可用" : "浏览器验收：" + browser.reason,
  );
  p.log.info(
    [
      `${cfg.search.provider === "sources" ? "高校来源列表（不支持全网搜索）" : `搜索（${cfg.search.provider}）`}：${yesno(a.search)}`,
      `数据目录：${cfg.dataDir}`,
      pc.dim("仅检查配置是否存在，真实可用性以调用结果为准。"),
    ].join("\n"),
  );
}

/** 配置单个 Agent：供应商、模型，以及研究和编码 Agent 的运行时。只列出与供应商协议兼容的运行时。 */
async function configureAgent(
  cfg: AppConfig,
  configPath?: string,
  requested?: AgentName,
): Promise<AppConfig> {
  const name =
    requested ||
    (await p.select({
      message: "选择要配置的 Agent",
      options: agentRows(cfg).map((r) => ({
        value: r.agent,
        label: r.label,
        hint:
          "error" in r
            ? r.error
            : `${r.provider}/${r.model}${r.runtime ? ` | ${runtimes[r.runtime].label}` : ""}`,
      })),
    }));
  if (cancelled(name)) return cfg;
  const current = resolveAgent(cfg, name),
    set = explicitAgents(cfg),
    own = { ...set[name] };
  const inheritable = inheritsReviewer(name);
  let providerId = await p.select({
    message: "选择供应商",
    initialValue:
      inheritable && current.inherited ? "__inherit" : current.provider.id,
    options: [
      ...(inheritable
        ? [
            {
              value: "__inherit",
              label: "沿用评审 Agent",
              hint: modelLabel(cfg, "reviewer"),
            },
          ]
        : []),
      ...providers(cfg)
        .filter((x) => name !== "image" || x.protocol !== "anthropic")
        .map((x) => ({ value: x.id, label: x.label, hint: providerHint(x) })),
      {
        value: "__custom",
        label: "新增自定义供应商",
        hint: "填写协议、Base URL、密钥变量名",
      },
    ],
  });
  if (cancelled(providerId)) return cfg;
  let providerList = cfg.providers;
  let selectedProvider: Provider | undefined;
  if (providerId === "__custom") {
    const custom = await providerForm(
      undefined,
      providers(cfg),
      name === "image" ? (["gemini", "openai"] as const) : protocols,
    );
    if (!custom) return cfg;
    selectedProvider = custom;
    providerId = custom.id;
    providerList = [...cfg.providers.filter((x) => x.id !== custom.id), custom];
  }
  if (providerId === "__inherit") {
    delete own.provider;
    delete own.model;
  } else {
    const model = await p.text({
      message: "模型名称",
      initialValue: current.provider.id === providerId ? current.model : "",
      placeholder: "例如 deepseek-chat、claude-sonnet-4-5、gemini-2.5-pro",
      validate: nonEmpty,
    });
    if (cancelled(model)) return cfg;
    own.provider = providerId;
    own.model = model.trim();
  }
  const provider =
    providerId === "__inherit"
      ? resolveAgent(cfg, "reviewer").provider
      : selectedProvider ||
        findProvider({ ...cfg, providers: providerList }, providerId)!;
  const options = agentRuntimes[name];
  if (options) {
    const usable = options.filter((r) =>
      runtimeProtocols[r].includes(provider.protocol),
    );
    if (!usable.length) {
      p.log.warn(
        `没有运行时支持 ${protocolLabels[provider.protocol]}；可选：${options.map((r) => `${runtimes[r].label}（${runtimeProtocols[r].join("/")}）`).join("、")}`,
      );
      return cfg;
    }
    const runtime = await p.select({
      message: "选择运行时",
      initialValue: usable.includes(current.runtime!)
        ? current.runtime
        : usable[0],
      options: usable.map((r) => ({
        value: r,
        label: `${runtimes[r].label}  ${runtimeState(r)}`,
        hint: `${runtimes[r].size} | ${runtimes[r].note}`,
      })),
    });
    if (cancelled(runtime)) return cfg;
    own.runtime = runtime;
    if (name === "research") {
      const enabled = await p.confirm({
        message: "启用研究 Agent？",
        initialValue: current.enabled,
      });
      if (cancelled(enabled)) return cfg;
      own.enabled = enabled;
    }
    if (runtime !== "codex") {
      const turns = await p.text({
        message:
          runtime === "opencode"
            ? "最多执行步骤（1-100）"
            : "最多运行轮数（1-100）",
        initialValue: String(current.maxTurns),
        validate: intIn(1, 100),
      });
      if (cancelled(turns)) return cfg;
      own.maxTurns = Number(turns);
    } else
      p.log.info(
        "Codex 内部轮数由运行时管理；本项目通过超时和预算控制每次执行，不提供虚假的轮数限制。",
      );
    const timeout = await p.text({
      message: "单次运行时执行最多秒数（30-3600）",
      initialValue: String(current.timeoutSeconds),
      validate: intIn(30, 3600),
    });
    if (cancelled(timeout)) return cfg;
    own.timeoutSeconds = Number(timeout);
    if (runtime === "claude-code") {
      const usd = await p.text({
        message: "Claude Code 单次执行美元预算上限",
        initialValue: String(current.maxBudgetUsd),
        validate: (v) =>
          Number.isFinite(Number(v)) && Number(v) > 0
            ? undefined
            : "请输入正数",
      });
      if (cancelled(usd)) return cfg;
      own.maxBudgetUsd = Number(usd);
    }
  }
  saveModels(configPath, providerList, { ...set, [name]: own });
  cfg = loadConfig(configPath);
  const saved = resolveAgent(cfg, name);
  p.log.success(
    `${agentLabels[name]} 已设为 ${saved.provider.label} / ${saved.model}${saved.runtime ? ` | ${runtimes[saved.runtime].label}` : ""}`,
  );
  if (saved.runtime && saved.enabled) await offerInstall(saved.runtime);
  if (!hasKey(saved.provider)) {
    const ok = await p.confirm({
      message: `${saved.provider.apiKeyEnv} 未配置，现在输入？`,
      initialValue: true,
    });
    if (!cancelled(ok) && ok) await askKey(saved.provider);
  }
  return cfg;
}

/** 内置角色均支持配置记录的新增、修改和删除；删除后恢复默认或沿用评审 Agent。 */
async function addAgent(
  cfg: AppConfig,
  configPath?: string,
): Promise<AppConfig> {
  const set = explicitAgents(cfg);
  const available = agents.filter(
    (name) => !Object.prototype.hasOwnProperty.call(set, name),
  );
  if (!available.length) {
    p.log.info("所有内置 Agent 都已有配置；可在“修改 Agent 配置”中调整。");
    return cfg;
  }
  const name = await p.select({
    message: "选择要新增配置的 Agent",
    options: available.map((name) => ({
      value: name,
      label: agentLabels[name],
      hint: "创建供应商、模型和运行时配置",
    })),
  });
  if (cancelled(name)) return cfg;
  return configureAgent(cfg, configPath, name);
}

async function deleteAgent(
  cfg: AppConfig,
  configPath?: string,
): Promise<AppConfig> {
  const set = explicitAgents(cfg);
  const configured = agents.filter((name) =>
    Object.prototype.hasOwnProperty.call(set, name),
  );
  if (!configured.length) {
    p.log.info("没有可删除的 Agent 配置。");
    return cfg;
  }
  const name = await p.select({
    message: "选择要删除配置的 Agent",
    options: configured.map((name) => ({
      value: name,
      label: agentLabels[name],
      hint: inheritsReviewer(name)
        ? "删除后沿用评审 Agent"
        : "删除后恢复内置默认",
    })),
  });
  if (cancelled(name)) return cfg;
  const ok = await p.confirm({
    message: `删除${agentLabels[name]}的自定义配置？${inheritsReviewer(name) ? "删除后将沿用评审 Agent。" : "删除后将恢复内置默认。"}`,
    initialValue: false,
  });
  if (cancelled(ok) || !ok) return cfg;
  delete set[name];
  saveModels(configPath, cfg.providers, set);
  cfg = loadConfig(configPath);
  p.log.success(`${agentLabels[name]}的自定义配置已删除。`);
  return cfg;
}

async function testAgents(cfg: AppConfig) {
  const selected = await p.multiselect({
    message: "选择要测试的 Agent（空格选择）",
    options: agents.map((name) => {
      try {
        const a = resolveAgent(cfg, name);
        return {
          value: name,
          label: agentLabels[name],
          hint: `${a.provider.label} / ${a.model}${a.runtime ? ` / ${runtimes[a.runtime].label}` : ""}`,
        };
      } catch {
        return { value: name, label: agentLabels[name], hint: "配置错误" };
      }
    }),
    required: true,
  });
  if (cancelled(selected)) return;
  const gateway = new OfficialGateway(cfg);
  for (const name of selected) {
    const spin = p.spinner();
    spin.start(`测试 ${agentLabels[name]}：${modelLabel(cfg, name)}`);
    try {
      const result = await gateway.testAgent(name);
      spin.stop(`${agentLabels[name]} 可用：${result.detail}`);
    } catch (e) {
      spin.stop(
        `${agentLabels[name]} 不可用：${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }
}

export async function agentMenu(
  cfg: AppConfig,
  configPath?: string,
): Promise<AppConfig> {
  while (true) {
    agentTable(cfg);
    const choice = await p.select({
      message: "Agent 设置",
      options: [
        { value: "add", label: "新增 Agent 配置", hint: "为内置角色创建配置" },
        {
          value: "edit",
          label: "修改 Agent 配置",
          hint: "供应商、模型、运行时",
        },
        {
          value: "test",
          label: "测试 Agent 可用性",
          hint: "验证密钥、模型接口和运行时",
        },
        {
          value: "delete",
          label: "删除 Agent 配置",
          hint: "恢复默认或沿用评审 Agent",
        },
        { value: "providers", label: "供应商", hint: "供应商增删改、密钥" },
        {
          value: "runtimes",
          label: "运行时下载",
          hint: runtimeNames
            .map(
              (r) =>
                `${runtimes[r].label} ${runtimeReady(r) ? "可用" : "未下载"}`,
            )
            .join(" | "),
        },
        {
          value: "prompts",
          label: "系统提示词",
          hint: "查看和修改 Agent 提示词",
        },
        { value: "back", label: "返回" },
      ],
    });
    if (cancelled(choice) || choice === "back") return cfg;
    try {
      if (choice === "add") cfg = await addAgent(cfg, configPath);
      else if (choice === "edit") cfg = await configureAgent(cfg, configPath);
      else if (choice === "test") await testAgents(cfg);
      else if (choice === "delete") cfg = await deleteAgent(cfg, configPath);
      else if (choice === "providers")
        cfg = await providerMenu(cfg, configPath);
      else if (choice === "runtimes") await runtimeMenu(cfg);
      else cfg = await promptMenu(cfg, configPath);
    } catch (e) {
      p.log.error(e instanceof Error ? e.message : String(e));
    }
  }
}

/**
 * CLI 配置体检、Agent、运行时与提示词管理命令组。
 */
import type { Command } from "commander";
import { readFileSync } from "node:fs";
import {
  executionSettings,
  loadConfig,
  savePrompt,
} from "../core/config.js";
import { OfficialGateway } from "../core/gateway.js";
import { agentRows } from "../agents/agents.js";
import {
  agentReady,
  modelProblems,
  modelWarnings,
  resolveAgent,
  runtimeNames,
  runtimeProtocols,
} from "../agents/models.js";
import {
  agents,
  agentLabels,
  isCustomPrompt,
  promptOf,
  type AgentName,
} from "../agents/prompts.js";
import {
  installRuntime,
  installedVersion,
  isInstalled,
  removeRuntime,
  runtimeStatus,
  runtimes,
} from "../agents/runtimes.js";
import { plannedQueries } from "../competition/discovery.js";
import { agentArg, context, print, runtimeArg } from "./context.js";

export function registerAgentCommands(program: Command) {
  program
    .command("doctor")
    .description("检查模型和搜索配置")
    .action(() => {
      const { cfg, store } = context(program);
      try {
        const report = {
          dataDir: cfg.dataDir,
          agents: agentRows(cfg),
          problems: modelProblems(cfg),
          warnings: modelWarnings(cfg),
          quality: cfg.quality,
          credentials: {
            writer: agentReady(cfg, "writer"),
            reviewer: agentReady(cfg, "reviewer"),
            search:
              cfg.search.provider === "sources"
                ? cfg.sources.length > 0
                : cfg.search.provider === "brave"
                  ? !!process.env.BRAVE_SEARCH_API_KEY
                  : !!cfg.search.url,
          },
          search: cfg.search,
          sources: cfg.sources,
          nextQueries:
            cfg.search.provider === "sources"
              ? []
              : plannedQueries(store, cfg.search),
          searchScope:
            cfg.search.provider === "sources"
              ? "仅监测已配置来源，不支持全网关键词搜索"
              : "关键词搜索",
          note: "仅检查配置存在，不验证密钥、模型权限、网络或配额；不会输出密钥",
        };
        print(report);
        if (
          !report.credentials.writer ||
          !report.credentials.reviewer ||
          !report.credentials.search
        )
          process.exitCode = 1;
      } finally {
        store.close();
      }
    });

  program
    .command("execution")
    .description("查看长任务默认预算、轮次与超时设置")
    .action(() => {
      const cfg = loadConfig(program.opts().config);
      const settings = executionSettings(cfg);
      print({
        maxCalls: cfg.maxCalls,
        execution: settings,
        requestBudgetSeconds:
          settings.requestTimeoutSeconds * settings.requestAttempts,
        runtimes: ["research", "coder"].map((name) => {
          const agent = resolveAgent(cfg, name as AgentName);
          return {
            agent: name,
            runtime: agent.runtime,
            maxTurns: agent.runtime === "codex" ? null : agent.maxTurns,
            timeoutSeconds: agent.timeoutSeconds,
            maxBudgetUsd:
              agent.runtime === "claude-code" ? agent.maxBudgetUsd : null,
          };
        }),
      });
    });

  program
    .command("agents")
    .description("查看各 Agent 使用的供应商、模型和运行时")
    .action(() => {
      const cfg = loadConfig(program.opts().config);
      print({
        agents: agentRows(cfg),
        problems: modelProblems(cfg),
        warnings: modelWarnings(cfg),
      });
    });

  program
    .command("agents-test")
    .description("实际测试 Agent 配置、密钥和运行时")
    .argument("[agent]", `指定 Agent；不指定则测试全部：${agents.join("、")}`)
    .action(async (name) => {
      const cfg = loadConfig(program.opts().config);
      const gateway = new OfficialGateway(cfg);
      const names = name ? [agentArg(name)] : agents;
      const results = [];
      for (const agent of names) {
        try {
          results.push({ ok: true, ...(await gateway.testAgent(agent)) });
        } catch (e) {
          results.push({
            ok: false,
            agent,
            error: e instanceof Error ? e.message : String(e),
          });
        }
      }
      print(results);
      if (results.some((x) => !x.ok)) process.exitCode = 1;
    });

  program
    .command("runtimes")
    .description("查看可选 Agent 运行时及下载状态")
    .action(() => {
      print(
        runtimeNames.map((name) => ({
          name,
          label: runtimes[name].label,
          package: `${runtimes[name].pkg}@${runtimes[name].version}`,
          size: runtimes[name].size,
          ...runtimeStatus(name),
          sdkDownloaded: isInstalled(name),
          protocols: runtimeProtocols[name],
        })),
      );
    });

  // 下载运行时不读取配置，便于在 Docker 构建阶段执行。
  program
    .command("runtime-install")
    .description("下载 Agent 运行时（Claude Code、Codex、OpenCode）")
    .argument("<name>", runtimeNames.join("、"))
    .option("--full", "下载完整版，即使本机已安装该 CLI")
    .action(async (name, opts) => {
      const r = runtimeArg(name);
      const status = runtimeStatus(r);
      const sdkOnly = !opts.full && status.mode === "needs-sdk";
      if (status.mode === "bundled" || (!opts.full && status.ready)) {
        print({ runtime: r, ...status, note: "无需下载" });
        return;
      }
      console.error(
        `正在下载 ${runtimes[r].label}${sdkOnly ? ` SDK（${runtimes[r].sdkSize}，使用本机 ${status.version ?? ""}）` : `（${runtimes[r].size}）`}…`,
      );
      await installRuntime(r, undefined, { sdkOnly });
      print({
        runtime: r,
        ...runtimeStatus(r),
        sdkVersion: installedVersion(r),
      });
    });

  program
    .command("runtime-remove")
    .description("删除已下载的 Agent 运行时")
    .argument("<name>", runtimeNames.join("、"))
    .action((name) => {
      const r = runtimeArg(name);
      removeRuntime(r);
      print({ runtime: r, installed: false });
    });

  program
    .command("prompts")
    .description("查看各 Agent 的系统提示词")
    .argument("[agent]", agents.join("、"))
    .action((name) => {
      const cfg = loadConfig(program.opts().config);
      print(
        (name ? [agentArg(name)] : agents).map((a) => ({
          agent: a,
          label: agentLabels[a],
          custom: isCustomPrompt(cfg, a),
          prompt: promptOf(cfg, a),
        })),
      );
    });

  program
    .command("prompt-set")
    .description("修改 Agent 的系统提示词")
    .argument("<agent>", agents.join("、"))
    .option("--text <text>", "新的提示词")
    .option("--file <path>", "从文本文件读取提示词")
    .action((name, opts) => {
      const agent = agentArg(name);
      if (!!opts.text === !!opts.file)
        throw Error("请指定 --text 或 --file 其中之一");
      const text = opts.text ?? readFileSync(opts.file, "utf8");
      if (!text.trim()) throw Error("提示词不能为空；恢复默认请用 prompt-reset");
      savePrompt(program.opts().config, agent, text);
      print({ agent, custom: true });
    });

  program
    .command("prompt-reset")
    .description("恢复 Agent 的默认系统提示词")
    .argument("<agent>", agents.join("、"))
    .action((name) => {
      const agent = agentArg(name);
      savePrompt(program.opts().config, agent, "");
      print({ agent, custom: false });
    });
}

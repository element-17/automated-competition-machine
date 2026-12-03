/**
 * CLI 共享上下文与参数校验工具。
 */
import type { Command } from "commander";
import { loadConfig } from "../core/config.js";
import { OfficialGateway } from "../core/gateway.js";
import { Store } from "../core/store.js";
import { runtimeNames, type RuntimeName } from "../agents/models.js";
import { agents, type AgentName } from "../agents/prompts.js";

export function context(program: Command) {
  const cfg = loadConfig(program.opts().config);
  const store = new Store(cfg.dataDir);
  return { cfg, store, gateway: new OfficialGateway(cfg, store) };
}

export function print(x: unknown) {
  console.log(JSON.stringify(x, null, 2));
}

export function runtimeArg(name: string): RuntimeName {
  if (!(runtimeNames as readonly string[]).includes(name))
    throw Error(`运行时必须为 ${runtimeNames.join("、")}`);
  return name as RuntimeName;
}

export function agentArg(name: string): AgentName {
  if (!(agents as readonly string[]).includes(name))
    throw Error(`Agent 必须为 ${agents.join("、")}`);
  return name as AgentName;
}

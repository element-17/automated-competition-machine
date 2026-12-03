#!/usr/bin/env node
/**
 * 命令行入口：注册所有子命令并在结束后刷新追踪并安全退出。
 */
import { Command } from "commander";
import { finishProcess } from "./core/tracing.js";
import { startUI } from "./ui.js";
import { registerAgentCommands } from "./cli/agents-prompts.js";
import { registerBrowserDeliveryCommands } from "./cli/browser-delivery.js";
import { registerQueueDiscoveryCommands } from "./cli/queue-discovery.js";
import { registerWorkJobCommands } from "./cli/work-jobs.js";

const program = new Command();
program
  .name("compete")
  .description("高校竞赛发现、研究和作品制作 CLI")
  .version("0.1.0")
  .option("-c, --config <path>", "配置文件路径");

program.action(() =>
  process.stdin.isTTY && process.stdout.isTTY
    ? startUI(program.opts().config)
    : program.outputHelp(),
);

program
  .command("ui")
  .description("打开交互式终端界面")
  .action(() => startUI(program.opts().config));

registerBrowserDeliveryCommands(program);
registerAgentCommands(program);
registerQueueDiscoveryCommands(program);
registerWorkJobCommands(program);

// 命令结束后主动收尾：追踪上报限量，随后按退出码结束进程。
// 只靠事件循环自然退出时，模型接口或上报的超时连接会继续占着 socket，看起来就是命令已经做完却卡住。
program
  .parseAsync()
  .catch((e) => {
    console.error(`错误：${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  })
  .then(() => finishProcess(Number(process.exitCode ?? 0)));

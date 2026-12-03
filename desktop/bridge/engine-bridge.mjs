#!/usr/bin/env node
/**
 * 隔离桥接层入口：位于 desktop/bridge/，运行时动态加载核心仓库 dist/ 模块并按 action 分发。
 */
import { createBridgeContext, readStdinJson } from "./context.mjs";
import { configHandlers } from "./handlers/config.mjs";
import { jobsAndDeliveryHandlers } from "./handlers/jobs.mjs";
import { queueHandlers } from "./handlers/queue.mjs";

async function main() {
  const action = process.argv[2];
  if (!action) {
    throw new Error("缺少桥接 action 参数");
  }
  const payload = await readStdinJson();
  const ctx = await createBridgeContext();
  const handlers = {
    ...queueHandlers(ctx),
    ...jobsAndDeliveryHandlers(ctx),
    ...configHandlers(ctx),
  };
  const handler = handlers[action];
  if (!handler) {
    throw new Error(`未知桥接动作：${action}`);
  }
  const data = await handler(payload);
  process.stdout.write(JSON.stringify({ ok: true, data }) + "\n");
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stdout.write(JSON.stringify({ ok: false, error: message }) + "\n");
  process.exitCode = 1;
});

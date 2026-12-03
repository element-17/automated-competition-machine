/**
 * 交互式终端界面主入口。
 */
import * as p from "@clack/prompts";
import pc from "picocolors";
import { loadConfig } from "../core/config.js";
import { Store } from "../core/store.js";
import { agentMenu, doctor } from "./agents.js";
import { browserMenu, deliveryMenu } from "./browser-delivery.js";
import { executionMenu } from "./execution.js";
import { inspectJob } from "./jobs.js";
import { profileMenu } from "./profile.js";
import { recheck, review, scan, work } from "./queue-actions.js";
import { details, manual, overview, retry, showQueue } from "./queue.js";
import { searchMenu } from "./search.js";
import { cancelled, logMenu, menuPageSize } from "./shared.js";

export { queueSummary } from "./shared.js";
export { searchSummary } from "./search.js";

export async function startUI(configPath?: string) {
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw Error("交互界面需要终端；脚本请使用 scan、queue、work 等命令");
  let cfg = loadConfig(configPath);
  const store = new Store(cfg.dataDir);
  try {
    p.intro(pc.bgCyan(pc.black(" 高校竞赛助手 ")));
    overview(cfg, store);
    while (true) {
      const choice = await p.select({
        message: "请选择操作",
        maxItems: menuPageSize(),
        options: [
          { value: "scan", label: "新增赛事", hint: "搜索或导入公告" },
          { value: "queue", label: "查看队列", hint: "查看、修改或移除赛事" },
          { value: "details", label: "查看赛事详情" },
          {
            value: "jobs",
            label: "任务进度与验收",
            hint: "轮次、作品、证据、规则和恢复记录",
          },
          {
            value: "review",
            label: "自动审核候选",
            hint: "审核 Agent 逐场核实资格；通过进入处理队列，无效丢弃",
          },
          { value: "recheck", label: "重新审核一场赛事" },
          {
            value: "manual",
            label: "人工审核队列",
            hint: "待人工确认的赛事；通过进入处理队列，无效丢弃",
          },
          { value: "work", label: "处理队列", hint: "审核后逐场研究并制作" },
          {
            value: "browser",
            label: "内置浏览器工具",
            hint: "登录态保存、动态官网抓附件、后台 Computer-Use 交互",
          },
          {
            value: "deliver",
            label: "作品交付中心",
            hint: "邮箱 SMTP 交付、浏览器自动填表上传、回执记录",
          },
          { value: "retry", label: "重试失败赛事" },
          {
            value: "search",
            label: "搜索设置",
            hint: "搜索服务、搜索词、来源、发现记录",
          },
          {
            value: "agents",
            label: "Agent 设置",
            hint: "Agent 增删改、供应商、运行时下载、提示词",
          },
          {
            value: "execution",
            label: "长任务设置",
            hint: "预算、多轮制作、研究和超时",
          },
          {
            value: "profile",
            label: "用户资料",
            hint: "学校、姓名、学号等个人信息，自动填入作品",
          },
          {
            value: "logs",
            label: "运行日志显示",
            hint: "简洁进度或原始模型返回",
          },
          { value: "doctor", label: "查看配置状态" },
          { value: "exit", label: "退出" },
        ],
      });
      if (cancelled(choice) || choice === "exit") break;
      try {
        if (choice === "scan") await scan(cfg, store);
        else if (choice === "queue") await showQueue(cfg, store);
        else if (choice === "details") await details(cfg, store);
        else if (choice === "jobs") await inspectJob(cfg, store);
        else if (choice === "review") await review(cfg, store);
        else if (choice === "recheck") await recheck(cfg, store);
        else if (choice === "manual") await manual(store);
        else if (choice === "work") await work(cfg, store);
        else if (choice === "browser")
          cfg = await browserMenu(cfg, store, configPath);
        else if (choice === "deliver")
          cfg = await deliveryMenu(cfg, store, configPath);
        else if (choice === "retry") await retry(store);
        else if (choice === "search")
          cfg = await searchMenu(cfg, store, configPath);
        else if (choice === "agents") cfg = await agentMenu(cfg, configPath);
        else if (choice === "execution")
          cfg = await executionMenu(cfg, configPath);
        else if (choice === "profile")
          cfg = await profileMenu(cfg, configPath);
        else if (choice === "logs") await logMenu();
        else if (choice === "doctor") doctor(cfg);
      } catch (e) {
        p.log.error(e instanceof Error ? e.message : String(e));
      }
    }
    p.outro("已退出。队列和任务保存在本地。");
  } finally {
    store.close();
  }
}

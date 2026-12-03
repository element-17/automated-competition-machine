/**
 * CLI 浏览器验收、登录会话、ADB 短信登录、后台代理与作品交付命令组。
 */
import type { Command } from "commander";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  browserSettings,
  deliverySettings,
  loadConfig,
} from "../core/config.js";
import { Store } from "../core/store.js";
import {
  BrowserSuite,
  browserAvailability,
  inspectSoftware,
} from "../artifacts/browser-checks.js";
import {
  BrowserSessionStore,
  adbStatus,
  createGatewayBrowserAdapter,
  openInteractiveLogin,
  profileNameForUrl,
} from "../browser/index.js";
import { exploreCompetitionWithBrowser } from "../competition/browser-fetcher.js";
import {
  createDefaultDeliveryRegistry,
  detectSubmissionTargets,
  resolveJobDeliverableFiles,
} from "../delivery/index.js";
import { context, print } from "./context.js";

export function registerBrowserDeliveryCommands(program: Command) {
  program
    .command("browser-check")
    .description("在隔离浏览器中检查实际 HTML/ZIP，不调用模型")
    .argument("<artifact>")
    .requiredOption("-o, --output <folder>", "截图和报告目录")
    .option("--suite <json>", "声明式关键操作用例")
    .action(async (path, opts) => {
      const suite = opts.suite
        ? BrowserSuite.parse(JSON.parse(readFileSync(opts.suite, "utf8")))
        : undefined;
      const report = await inspectSoftware(path, opts.output, suite);
      print(report);
      if (report.status === "failed") process.exitCode = 1;
    });

  program
    .command("browser-status")
    .description("查看浏览器验收与内置后台浏览器环境")
    .action(() => print(browserAvailability()));

  program
    .command("adb-status")
    .description("检查已连接 Android 手机的 ADB 与短信验证码读取状态")
    .option("--adb <path>", "显式指定 adb 可执行文件路径")
    .option("--serial <serial>", "指定设备序列号")
    .action(async (opts) => {
      const status = await adbStatus({ adbPath: opts.adb, serial: opts.serial });
      print(status);
      if (!status.ready) process.exitCode = 1;
    });

  program
    .command("browser-sms-login")
    .description(
      "使用内置无头浏览器 + 本机已连接手机 ADB 短信验证码完成登录/注册，并保存持久会话（遇到图形/滑块验证码仍停止移交人工）",
    )
    .argument("<url>", "赛事官网或报名/登录地址")
    .option("-p, --profile <name>", "自定义会话名称（默认按域名保存）")
    .option("--phone <phone>", "覆盖配置中的手机号（默认读取 profile.phone）")
    .option(
      "-g, --goal <goal>",
      "自定义登录或报名目标（默认完成手机短信验证码登录并进入个人/参赛中心）",
    )
    .option("--competition-id <id>", "关联赛事 ID（写入审计溯源记录）")
    .option("--max-steps <n>", "最大交互步数", Number, 22)
    .option("--no-vision", "禁用截图，仅使用 DOM @eN 元素引用决策")
    .action(async (url, opts) => {
      const { cfg, store, gateway } = context(program);
      try {
        const phone = String(opts.phone || cfg.profile?.phone || "").trim();
        if (!phone) {
          throw Error(
            "缺少手机号，请在 config/config.json 的 profile.phone 配置或传入 --phone",
          );
        }
        const bCfg = browserSettings(cfg);
        const profileName = opts.profile || profileNameForUrl(url);
        const traceDir = join(
          cfg.dataDir,
          "browser-traces",
          `sms-login-${Date.now()}-${profileName}`,
        );
        const goal =
          opts.goal?.trim() ||
          [
            `访问 ${url}，使用手机号 ${phone} 通过【手机短信验证码】完成登录（若未注册且支持短信一键注册则直接注册登录）。`,
            `用户基本资料（若注册/报名时需补充）：${JSON.stringify(cfg.profile || {})}`,
            `完成登录并看到已登录状态（如个人中心/用户名/参赛报名页）后返回 done。`,
            `如遇到图形验证码、滑块验证或无短信入口的密码/扫码登录，立即返回 needs_human。`,
          ].join("\n");
        const res = await exploreCompetitionWithBrowser(gateway, url, goal, {
          dataDir: cfg.dataDir,
          profile: profileName,
          traceDir,
          maxSteps: opts.maxSteps ?? Math.max(bCfg.maxSteps, 18),
          useVision: opts.vision === false ? false : bCfg.useVision,
          headless: bCfg.headless,
          allowSmsLogin: true,
          phone,
          saveSession: true,
          onStep: (step, note) =>
            console.error(`[browser-sms-login] 第 ${step} 步：${note}`),
        });
        store.recordAudit({
          competitionId: opts.competitionId || null,
          stage: "auth",
          event: "browser_sms_login",
          actor: "browser-agent",
          status: res.status,
          detail: {
            url,
            profileName,
            finalUrl: res.finalUrl,
            humanReason: res.humanReason || null,
            traceDir,
            summary: res.summary,
            steps: res.steps.length,
          },
        });
        print({ profileName, traceDir, ...res });
        if (res.status === "failed") process.exitCode = 1;
      } finally {
        store.close();
      }
    });

  program
    .command("browser-login")
    .description(
      "弹出浏览器供人工登录/扫码，保存持久 Cookie 供后续后台无头操作复用",
    )
    .argument("<url>", "需要登录的赛事官网或报名系统地址")
    .option("-p, --profile <name>", "自定义会话名称（默认按域名保存）")
    .action(async (url, opts) => {
      const cfg = loadConfig(program.opts().config);
      const sessionStore = new BrowserSessionStore(cfg.dataDir);
      const saved = await openInteractiveLogin(sessionStore, url, {
        profile: opts.profile,
      });
      const store = new Store(cfg.dataDir);
      try {
        store.recordAudit({
          stage: "auth",
          event: "browser_login",
          actor: "manual",
          status: "completed",
          detail: {
            url,
            profileName: saved.profileName,
            finalUrl: saved.finalUrl,
            summary: `人工登录并保存会话 ${saved.profileName}`,
          },
        });
      } finally {
        store.close();
      }
      print(saved);
    });

  program
    .command("browser-sessions")
    .description("查看或清理已保存的内置浏览器登录会话")
    .option("--clear <name>", "删除指定名称的登录会话")
    .action((opts) => {
      const cfg = loadConfig(program.opts().config);
      const sessionStore = new BrowserSessionStore(cfg.dataDir);
      if (opts.clear) {
        print({ cleared: opts.clear, removed: sessionStore.remove(opts.clear) });
        return;
      }
      print({ rootDir: sessionStore.rootDir, sessions: sessionStore.list() });
    });

  program
    .command("browser-agent")
    .description(
      "在后台无头浏览器中运行 Computer-Use 代理（不占用鼠标），自主点击浏览或下载比赛附件",
    )
    .argument("<url>", "起始页面网址")
    .requiredOption("-g, --goal <goal>", "要完成的浏览/提取/下载目标")
    .option("-p, --profile <name>", "指定已保存的登录会话名（默认按域名自动匹配）")
    .option("-d, --download-dir <dir>", "附件下载保存目录")
    .option("--trace-dir <dir>", "操作轨迹与每步截图保存目录")
    .option("--adb-sms", "允许使用已连接手机 ADB 读取短信验证码完成登录/报名")
    .option("--max-steps <n>", "最大交互步数", Number)
    .option("--no-vision", "禁用截图，仅使用 DOM @eN 元素引用决策")
    .action(async (url, opts) => {
      const { cfg, store, gateway } = context(program);
      try {
        const bCfg = browserSettings(cfg);
        const traceDir =
          opts.traceDir ||
          join(cfg.dataDir, "browser-traces", `agent-${Date.now()}`);
        const res = await exploreCompetitionWithBrowser(gateway, url, opts.goal, {
          dataDir: cfg.dataDir,
          profile: opts.profile,
          downloadDir: opts.downloadDir,
          traceDir,
          maxSteps: opts.maxSteps ?? bCfg.maxSteps,
          useVision: opts.vision === false ? false : bCfg.useVision,
          headless: bCfg.headless,
          allowSmsLogin: Boolean(opts.adbSms),
          phone:
            typeof cfg.profile?.phone === "string"
              ? cfg.profile.phone.trim()
              : undefined,
          saveSession: Boolean(opts.adbSms || opts.profile),
          onStep: (step, note) =>
            console.error(`[browser-agent] 第 ${step} 步：${note}`),
        });
        print({ traceDir, ...res });
        if (res.status === "failed") process.exitCode = 1;
      } finally {
        store.close();
      }
    });

  program
    .command("deliver")
    .description(
      "通过邮箱（SMTP）或内置无头浏览器交付已完成任务的作品；默认先演练预览",
    )
    .argument("<job-id>", "任务 ID")
    .option("-m, --channel <channel>", "交付通道：auto、email、browser", "auto")
    .option(
      "--to <target>",
      "指定收件邮箱或在线提交网址（留空时自动从赛事规则识别）",
    )
    .option("--subject <subject>", "邮箱交付主题（可选）")
    .option("-p, --profile <name>", "浏览器交付使用的登录会话名")
    .option("--instructions <text>", "给浏览器填表代理的补充说明（如所选赛道）")
    .option(
      "--adb-sms",
      "浏览器交付遇到登录时允许通过已连接手机 ADB 读取短信验证码",
    )
    .option("--max-steps <n>", "浏览器交付最大交互步数", Number)
    .option("--send", "正式执行交付（不加此参数时仅做安全演练预览）")
    .option(
      "--submit",
      "浏览器交付时允许点击最终提交按钮（默认在提交前截图暂停）",
    )
    .action(async (jobId, opts) => {
      const { cfg, store, gateway } = context(program);
      try {
        const job = store.job(jobId);
        const comp = store.competition(job.competitionId);
        const jobDir = join(cfg.dataDir, "jobs", jobId);
        const outputs = Array.isArray(job.result?.outputs)
          ? (job.result.outputs as string[])
          : [];
        const resolved = resolveJobDeliverableFiles(jobDir, outputs);
        if (!resolved.files.length) {
          throw Error(`任务 ${jobId} 下未找到可交付的作品文件（目录：${jobDir}）`);
        }

        const detected = detectSubmissionTargets(
          comp.brief,
          comp.url,
          store.evidence(comp.id),
        );
        let channel = String(opts.channel || "auto");
        let targetStr = opts.to ? String(opts.to).trim() : "";

        if (channel === "auto") {
          if (targetStr) {
            channel =
              targetStr.includes("@") && !/^https?:\/\//i.test(targetStr)
                ? "email"
                : "browser";
          } else if (detected.length) {
            channel = detected[0]!.channel;
            targetStr = detected[0]!.target;
          } else {
            throw Error(
              "无法自动识别交付目标，请使用 --channel 和 --to 明确指定邮箱或网址",
            );
          }
        } else if (!targetStr) {
          const hit = detected.find((d) => d.channel === channel);
          if (!hit) {
            throw Error(
              `未能从赛事规则自动提取 ${channel} 交付目标，请通过 --to 指定`,
            );
          }
          targetStr = hit.target;
        }

        const dCfg = deliverySettings(cfg);
        const bCfg = browserSettings(cfg);
        const registry = createDefaultDeliveryRegistry();
        const receipt = await registry.execute(
          {
            jobId,
            competitionId: comp.id,
            competitionTitle: comp.title,
            files: resolved.files,
            bundleZipPath: resolved.bundleZipPath,
            profile: cfg.profile as Record<string, unknown>,
            dryRun: !opts.send,
            stopBeforeSubmit: opts.submit ? false : dCfg.confirmBeforeSubmit,
            target:
              channel === "email"
                ? {
                    channel: "email",
                    address: targetStr,
                    subject: opts.subject,
                  }
                : {
                    channel: "browser",
                    url: targetStr,
                    browserProfile: opts.profile,
                    instructions: opts.instructions,
                  },
          },
          {
            dataDir: cfg.dataDir,
            email: dCfg.email,
            browserModel: createGatewayBrowserAdapter(gateway, {
              agent: "reviewer",
              preferVision: bCfg.useVision,
            }),
            browserMaxSteps: opts.maxSteps ?? bCfg.maxSteps,
            browserUseVision: bCfg.useVision,
            browserHeadless: bCfg.headless,
            browserAllowSmsLogin: Boolean(opts.adbSms),
          },
        );
        store.addDelivery(receipt);
        store.recordAudit({
          competitionId: comp.id,
          jobId,
          stage: "delivery",
          event: opts.send
            ? opts.submit
              ? "deliver_submit"
              : "deliver_fill"
            : "deliver_dry_run",
          actor: channel,
          status: receipt.status,
          detail: {
            receiptId: receipt.id,
            channel,
            target: targetStr,
            finalUrl: receipt.finalUrl || null,
            humanReason: receipt.humanReason || null,
            summary: receipt.summary,
            files: receipt.files,
          },
        });
        print({ detectedTargets: detected, receipt });
        if (receipt.status === "failed") process.exitCode = 1;
      } finally {
        store.close();
      }
    });

  program
    .command("deliveries")
    .description("查看作品交付历史与回执记录")
    .argument("[job-id]", "可选：按任务 ID 筛选")
    .action((jobId) => {
      const { store } = context(program);
      try {
        print({ deliveries: store.deliveries(jobId) });
      } finally {
        store.close();
      }
    });
}

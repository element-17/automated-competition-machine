import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const desktopDir = resolve(fileURLToPath(new URL("..", import.meta.url)));
const engineDir = existsSync(join(desktopDir, "..", "src", "cli.ts"))
  ? resolve(desktopDir, "..")
  : resolve(desktopDir, "..", "automated-competition-machine");
const bridgeScript = join(desktopDir, "bridge", "engine-bridge.mjs");
const sandboxRoot = join(desktopDir, ".test-sandbox");
mkdirSync(sandboxRoot, { recursive: true });
const tmpDir = mkdtempSync(join(sandboxRoot, "run-"));
const dataDir = join(tmpDir, "data");
const configPath = join(tmpDir, "config.json");
const envFile = join(tmpDir, ".env");

function callBridge(action, payload = {}) {
  const res = spawnSync(process.execPath, [bridgeScript, action], {
    cwd: engineDir,
    input: JSON.stringify(payload),
    encoding: "utf8",
    env: {
      ...process.env,
      COMPETE_DATA_DIR: dataDir,
      COMPETE_CONFIG: configPath,
      COMPETE_ENV_FILE: envFile,
      FORCE_COLOR: "0",
    },
  });
  assert.equal(
    res.status,
    0,
    `bridge [${action}] failed (status ${res.status}): stdout=${res.stdout} stderr=${res.stderr}`,
  );
  const parsed = JSON.parse(res.stdout.trim());
  assert.equal(parsed.ok, true, `bridge [${action}] returned error: ${parsed.error}`);
  return parsed.data;
}

test.after(() => {
  rmSync(tmpDir, { recursive: true, force: true });
  try {
    rmdirSync(sandboxRoot);
  } catch {
    // 并行测试仍在占用时保留沙箱根目录
  }
});

test("dashboard & config_get work in isolated sandbox", () => {
  const dash = callBridge("dashboard");
  assert.equal(dash.dataDir, dataDir);
  assert.ok(Array.isArray(dash.agents) && dash.agents.length === 8);
  assert.ok(Array.isArray(dash.runtimes) && dash.runtimes.length === 3);

  const cfg = callBridge("config_get");
  assert.equal(cfg.configFile, configPath);
  assert.equal(cfg.maxCalls, 80);
});

test("profile, search, execution/quality, browser, and delivery configs persist cleanly", () => {
  const prof = callBridge("save_profile", {
    profile: {
      school: "测试大学",
      name: "张三",
      studentId: "20240001",
      members: [{ name: "李四", major: "计算机" }],
    },
  });
  assert.equal(prof.profile.school, "测试大学");
  assert.equal(prof.profile.members.length, 1);

  const srch = callBridge("save_search", {
    search: {
      provider: "sources",
      pages: 3,
      timeRange: "month",
      language: "zh-CN",
      perHost: 5,
      queriesPerRun: 6,
      queries: ["大学生 人工智能 大赛"],
      screen: true,
      socialPlatforms: false,
    },
    sources: ["https://example.edu.cn/notices"],
  });
  assert.equal(srch.search.provider, "sources");
  assert.equal(srch.sources.length, 1);

  const execRes = callBridge("save_execution", {
    execution: {
      productionRounds: 5,
      plannerRounds: 3,
      researchRounds: 4,
      requestTimeoutSeconds: 240,
      requestAttempts: 2,
      maxOutputTokens: 32000,
    },
    maxCalls: 120,
    quality: {
      rubricScoring: true,
      minScore: 85,
      polishRounds: 2,
      simulation: true,
      interactiveGates: false,
    },
  });
  assert.equal(execRes.maxCalls, 120);
  assert.equal(execRes.quality.minScore, 85);

  const br = callBridge("save_browser", {
    browser: {
      enabled: true,
      autoFallback: true,
      downloadAttachments: true,
      headless: true,
      useVision: false,
      maxSteps: 18,
    },
  });
  assert.equal(br.browser.maxSteps, 18);

  const del = callBridge("save_delivery", {
    delivery: {
      defaultChannel: "email",
      confirmBeforeSubmit: true,
      email: {
        host: "smtp.example.com",
        port: 465,
        secure: true,
        user: "demo@example.com",
        passwordEnv: "TEST_SMTP_PASS",
        maxAttachmentMb: 20,
      },
    },
    smtpPassword: "secret-app-password",
  });
  assert.equal(del.delivery.email.host, "smtp.example.com");
  assert.ok(readFileSync(envFile, "utf8").includes("TEST_SMTP_PASS=secret-app-password"));
});

test("queue lifecycle, manual review, materials import, and cleanup work end-to-end", () => {
  const added = callBridge("queue_add", {
    url: "https://example.edu.cn/contest-2026",
    title: "2026 年测试高校学科竞赛",
  });
  assert.ok(added.competitionId);
  assert.equal(added.enqueued, true);

  const list = callBridge("queue_list");
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].competitionId, added.competitionId);

  callBridge("queue_decision", {
    id: added.competitionId,
    decision: "valid",
    reason: "2026 当届本科生可参赛，未截止",
  });

  const materialFile = join(tmpDir, "notes.txt");
  writeFileSync(materialFile, "这是测试导入的实测数据记录：精度 98.4%。", "utf8");
  const mat = callBridge("import_materials", {
    competitionId: added.competitionId,
    files: [materialFile],
  });
  assert.equal(mat.imported.length, 1);

  const detail = callBridge("competition_detail", { id: added.competitionId });
  assert.equal(detail.queueItem.reviewStatus, "valid");
  assert.equal(detail.evidence.length, 1);
  assert.equal(detail.reviewHistory.length, 1);

  callBridge("queue_edit", {
    id: added.competitionId,
    title: "2026 年测试高校学科竞赛（修订）",
  });
  const detailAfterEdit = callBridge("competition_detail", {
    id: added.competitionId,
  });
  assert.equal(detailAfterEdit.competition.title, "2026 年测试高校学科竞赛（修订）");

  const removed = callBridge("queue_delete", { id: added.competitionId });
  assert.equal(removed.removed, true);
});

test("agents_overview, prompt save/reset, browser_overview, and deliveries_overview work", () => {
  const overview = callBridge("agents_overview");
  assert.equal(overview.agents.length, 8);
  assert.ok(overview.providers.length >= 4);

  callBridge("save_prompt", {
    agent: "writer",
    text: "自定义写作测试提示词",
  });
  const afterSave = callBridge("agents_overview");
  const writerPrompt = afterSave.prompts.find((p) => p.agent === "writer");
  assert.equal(writerPrompt.custom, true);
  assert.equal(writerPrompt.prompt, "自定义写作测试提示词");

  callBridge("save_prompt", { agent: "writer", text: "" });
  const afterReset = callBridge("agents_overview");
  assert.equal(
    afterReset.prompts.find((p) => p.agent === "writer").custom,
    false,
  );

  const brOverview = callBridge("browser_overview");
  assert.ok(Array.isArray(brOverview.sessions));

  const delOverview = callBridge("deliveries_overview");
  assert.ok(Array.isArray(delOverview.deliveries));
});

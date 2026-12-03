import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn, spawnSync } from "node:child_process";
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

function callBridgeAsync(action, payload = {}, extraEnv = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(process.execPath, [bridgeScript, action], {
      cwd: engineDir,
      env: {
        ...process.env,
        COMPETE_DATA_DIR: dataDir,
        COMPETE_CONFIG: configPath,
        COMPETE_ENV_FILE: envFile,
        FORCE_COLOR: "0",
        ...extraEnv,
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", rejectPromise);
    child.on("close", (code) => {
      if (code !== 0) {
        rejectPromise(
          new Error(`bridge [${action}] exit ${code}: ${stdout} ${stderr}`),
        );
        return;
      }
      try {
        const parsed = JSON.parse(stdout.trim());
        if (!parsed.ok) {
          rejectPromise(new Error(parsed.error || "bridge error"));
          return;
        }
        resolvePromise(parsed.data);
      } catch (err) {
        rejectPromise(err);
      }
    });
    child.stdin.end(JSON.stringify(payload), "utf8");
  });
}

test("provider_models & test_model work across openai, anthropic, and gemini endpoints", async () => {
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const bodyText = Buffer.concat(chunks).toString("utf8");
    const urlPath = (req.url || "/").split("?")[0];

    if (req.method === "GET" && urlPath === "/v1/models") {
      if (req.headers["x-api-key"] === "ant-key") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            data: [
              { id: "claude-sonnet-4-5", display_name: "Claude Sonnet 4.5" },
            ],
          }),
        );
        return;
      }
      if (req.headers.authorization === "Bearer oai-key") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            data: [{ id: "gpt-5.4", owned_by: "openai" }, { id: "o4-mini" }],
          }),
        );
        return;
      }
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: "invalid api key" } }));
      return;
    }

    if (req.method === "GET" && urlPath === "/v1beta/models") {
      assert.equal(req.headers["x-goog-api-key"], "gem-key");
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          models: [
            {
              name: "models/gemini-2.5-pro",
              displayName: "Gemini 2.5 Pro",
              supportedGenerationMethods: ["generateContent"],
            },
          ],
        }),
      );
      return;
    }

    if (req.method === "POST" && urlPath === "/v1/chat/completions") {
      const parsed = JSON.parse(bodyText || "{}");
      if (parsed.model === "gpt-5.4" && parsed.max_tokens !== undefined) {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            error: { message: "Unsupported parameter: max_tokens. Use max_completion_tokens instead." },
          }),
        );
        return;
      }
      if (parsed.model === "missing-model") {
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { message: "model_not_found" } }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          choices: [{ message: { content: "OK" }, finish_reason: "stop" }],
        }),
      );
      return;
    }

    if (req.method === "POST" && urlPath === "/v1/messages") {
      assert.equal(req.headers["x-api-key"], "ant-key");
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ content: [{ type: "text", text: "OK" }] }));
      return;
    }

    if (req.method === "POST" && urlPath === "/v1beta/models/gemini-2.5-pro:generateContent") {
      assert.equal(req.headers["x-goog-api-key"], "gem-key");
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "OK" }] } }],
        }),
      );
      return;
    }

    res.writeHead(404);
    res.end("not found");
  });

  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const oaiModels = await callBridgeAsync("provider_models", {
      protocol: "openai",
      baseURL: `${base}/v1`,
      apiKey: "oai-key",
    });
    assert.deepEqual(
      oaiModels.models.map((m) => m.id),
      ["gpt-5.4", "o4-mini"],
    );

    const antModels = await callBridgeAsync("provider_models", {
      protocol: "anthropic",
      baseURL: base,
      apiKey: "ant-key",
    });
    assert.equal(antModels.models[0].id, "claude-sonnet-4-5");

    const gemModels = await callBridgeAsync("provider_models", {
      protocol: "gemini",
      baseURL: base,
      apiKey: "gem-key",
    });
    assert.equal(gemModels.models[0].id, "gemini-2.5-pro");

    // OpenAI max_completion_tokens automatic fallback
    const oaiProbe = await callBridgeAsync("test_model", {
      protocol: "openai",
      baseURL: `${base}/v1`,
      apiKey: "oai-key",
      model: "gpt-5.4",
    });
    assert.equal(oaiProbe.reachable, true);
    assert.equal(oaiProbe.replyPreview, "OK");

    // OpenAI 404 model_not_found
    const failProbe = await callBridgeAsync("test_model", {
      protocol: "openai",
      baseURL: `${base}/v1`,
      apiKey: "oai-key",
      model: "missing-model",
    });
    assert.equal(failProbe.reachable, false);
    assert.match(failProbe.error, /model_not_found/);

    // Anthropic live probe
    const antProbe = await callBridgeAsync("test_model", {
      protocol: "anthropic",
      baseURL: base,
      apiKey: "ant-key",
      model: "claude-sonnet-4-5",
    });
    assert.equal(antProbe.reachable, true);

    // Gemini live probe
    const gemProbe = await callBridgeAsync("test_model", {
      protocol: "gemini",
      baseURL: base,
      apiKey: "gem-key",
      model: "gemini-2.5-pro",
    });
    assert.equal(gemProbe.reachable, true);
  } finally {
    server.close();
  }
});

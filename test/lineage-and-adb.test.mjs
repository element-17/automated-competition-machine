import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  PlaywrightBrowserDriver,
  adbStatus,
  extractOtpCode,
  parseContentQuerySms,
  runBrowserAgent,
  waitForAdbSmsOtp,
} from "../dist/browser/index.js";
import { Store } from "../dist/core/store.js";
import { buildLineage, formatLineageMarkdown } from "../dist/core/lineage.js";
import { loadJobView } from "../dist/core/job-view.js";
import {
  deleteJobCompletely,
  formatCompletionStamp,
  formatJobFolderBase,
  isSafeJobId,
  migrateHashJobFolders,
  stampCompletedJobFolder,
} from "../dist/core/job-names.js";
import { Plan, planProblems } from "../dist/workflows/orchestrator.js";
import { cleanSearchTitle } from "../dist/workflows/formats.js";
import { Brief } from "../dist/core/types.js";
import { parseJSON } from "../dist/core/gateway.js";
import { Work, normalizeMathText, validateWork } from "../dist/artifacts/artifacts.js";
import { renderMermaidSvg } from "../dist/artifacts/diagrams.js";
import { parseImageSpec } from "../dist/artifacts/visual.js";

test("parseContentQuerySms 与 extractOtpCode 准确解析多行短信并规避年份与手机号误判", () => {
  const sample = [
    "Row: 0 _id=101, address=1069012345, date=1796028335000, body=【中国好创意大赛】尊敬的用户，您的登录验证码为 482916，5分钟内有效，请勿泄露。",
    "Row: 1 _id=100, address=1069099999, date=1796028000000, body=2026年11月账单通知：您本月话费58元，客服电话10086。",
    "Row: 2 _id=99, address=10657000, date=1796027000000, body=Your verification code is 7391.\nValid for 10 minutes.",
  ].join("\n");

  const msgs = parseContentQuerySms(sample);
  assert.equal(msgs.length, 3);
  assert.equal(msgs[0].id, "101");
  assert.equal(extractOtpCode(msgs[0].body), "482916");
  assert.equal(extractOtpCode(msgs[1].body), null);
  assert.equal(extractOtpCode(msgs[2].body), "7391");
});

test("waitForAdbSmsOtp 仅读取 sinceMs 之后到达的匹配验证码并对预览脱敏", async () => {
  let calls = 0;
  const mockRunner = async (_adb, args) => {
    if (args[0] === "devices") {
      return { stdout: "List of devices attached\nMOCK123\tdevice\n", stderr: "" };
    }
    calls++;
    if (calls === 1) {
      return { stdout: "No result found.\n", stderr: "" };
    }
    return {
      stdout:
        "Row: 0 _id=202, address=10690001, date=1796028500000, body=【米兰设计周】您的手机验证码：654321，有效期5分钟。",
      stderr: "",
    };
  };

  const st = await adbStatus({ adbPath: "adb", runner: mockRunner });
  assert.equal(st.ready, true);
  assert.equal(st.smsReadable, true);

  const res = await waitForAdbSmsOtp({
    sinceMs: 1796028400000,
    keyword: "米兰",
    timeoutMs: 10_000,
    pollIntervalMs: 500,
    adbPath: "adb",
    runner: mockRunner,
  });
  assert.equal(res.code, "654321");
  assert.equal(res.matchedKeyword, true);
  assert.doesNotMatch(res.maskedPreview, /654321/);
  assert.match(res.maskedPreview, /\*{6}/);
});

test("浏览器代理支持 ADB 短信验证码登录、脱敏记录轨迹、且自动切换 target=_blank 新标签页", async () => {
  let loggedInPhone = "";
  let receivedOtp = "";
  const server = createServer((req, res) => {
    const url = req.url || "/";
    if (url === "/login") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(`<!doctype html><html><head><title>参赛登录</title></head>
      <body>
        <h1>手机号短信登录</h1>
        <input id="phone" name="phone" placeholder="请输入手机号" />
        <button id="sendBtn" type="button" onclick="document.getElementById('status').textContent='验证码已发送'">获取验证码</button>
        <input id="otp" name="otp" placeholder="请输入短信验证码" />
        <button id="loginBtn" type="button" onclick="window.location='/center?phone='+document.getElementById('phone').value+'&otp='+document.getElementById('otp').value">立即登录</button>
        <p id="status"></p>
      </body></html>`);
      return;
    }
    if (url.startsWith("/center")) {
      const u = new URL(`http://127.0.0.1${url}`);
      loggedInPhone = u.searchParams.get("phone") || "";
      receivedOtp = u.searchParams.get("otp") || "";
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(`<!doctype html><html><head><title>参赛中心</title></head>
      <body>
        <h1>欢迎来到参赛中心</h1>
        <a id="newTabLink" href="/submit-page" target="_blank">进入新窗口作品提交页</a>
      </body></html>`);
      return;
    }
    if (url === "/submit-page") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(`<!doctype html><html><head><title>新窗口提交页</title></head>
      <body><h1>已切换到新标签页</h1></body></html>`);
      return;
    }
    res.writeHead(404);
    res.end("not found");
  });

  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const dir = await mkdtemp(join(tmpdir(), "acm-sms-agent-"));
  const driver = new PlaywrightBrowserDriver();
  try {
    const traceDir = join(dir, "trace");
    const actions = [
      JSON.stringify({ action: "fill", ref: "e1", value: "13800138000" }),
      JSON.stringify({ action: "click", ref: "e2" }),
      JSON.stringify({ action: "wait_sms_otp", keyword: "测试大赛", timeoutMs: 10000 }),
      JSON.stringify({ action: "fill", ref: "e3", value: "908172" }),
      JSON.stringify({ action: "click", ref: "e4" }),
      JSON.stringify({ action: "click", ref: "e1" }),
      JSON.stringify({ action: "done", summary: "已登录并成功切换到新窗口提交页" }),
    ];
    let idx = 0;
    const prompts = [];
    const session = await driver.open({ headless: true, downloadDir: dir });
    try {
      const res = await runBrowserAgent(
        session,
        {
          supportsVision: false,
          async decide(prompt) {
            prompts.push(prompt);
            return actions[idx++] || JSON.stringify({ action: "done", summary: "ok" });
          },
        },
        "使用手机验证码登录并打开提交页",
        {
          startUrl: `${baseUrl}/login`,
          maxSteps: 10,
          traceDir,
          allowSmsLogin: true,
          phone: "13800138000",
          smsOtpReader: async () => ({
            code: "908172",
            sender: "10690001",
            receivedAt: new Date().toISOString(),
            maskedPreview: "【测试大赛】验证码 ******",
          }),
        },
      );
      assert.equal(res.status, "completed");
      assert.equal(loggedInPhone, "13800138000");
      assert.equal(receivedOtp, "908172");
      assert.match(res.finalUrl, /\/submit-page$/);
      // 下一步提示词必须带入 OTP，但 trace.jsonl 中必须脱敏不落明文验证码
      assert.ok(prompts.some((p) => p.includes("908172")));
      const traceRaw = await readFile(join(traceDir, "trace.jsonl"), "utf8");
      const fillStep = traceRaw
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l))
        .find((s) => s.step === 4);
      assert.equal(fillStep.action.value, "******");
      assert.match(traceRaw, /\*{6}/);
    } finally {
      await session.close();
    }
  } finally {
    await new Promise((r) => server.close(r));
    await rm(dir, { recursive: true, force: true });
  }
});

test("buildLineage 与 formatLineageMarkdown 完整汇总全链路溯源、SHA256 与审计事件", async () => {
  const dir = await mkdtemp(join(tmpdir(), "acm-lineage-"));
  const store = new Store(dir);
  try {
    const compId = store.addCompetition("https://contest.example.edu.cn/2026", "2026 示例创意大赛");
    store.enqueue(compId);
    store.search(null, "2026 示例创意大赛", [{ url: "https://contest.example.edu.cn/2026", title: "2026 示例创意大赛" }]);
    store.setQueueReview(compId, {
      decision: "valid",
      reason: "明确面向本科生，截止日期未过",
      sourceUrl: "https://contest.example.edu.cn/2026",
      quote: "报名及作品提交截止日期为2026年12月31日",
      deadline: "2026-12-31",
      reviewer: "mock/reviewer",
    });
    store.putEvidence({
      id: "ev-1",
      competitionId: compId,
      url: "https://contest.example.edu.cn/2026",
      title: "2026 示例创意大赛通知",
      text: "报名及作品提交截止日期为2026年12月31日，提交 PDF 方案。",
      fetchedAt: "2026-11-30T08:00:00.000Z",
      kind: "entry",
    });
    const jobId = store.createJob(compId, "automatic", {}, 80);
    store.setJob(jobId, "completed", null, { outputs: [] });
    const jobDir = join(dir, "jobs", jobId);
    await mkdir(join(jobDir, "final"), { recursive: true });
    const finalPdf = join(jobDir, "final", "参赛方案.pdf");
    await writeFile(finalPdf, "PDF_DEMO_BYTES", "utf8");
    await writeFile(
      join(jobDir, "progress.jsonl"),
      JSON.stringify({ stage: "produce", action: "生成方案", at: "2026-11-30T08:05:00.000Z" }) + "\n",
      "utf8",
    );
    const deliveryId = "del-001";
    const delTraceDir = join(jobDir, "deliveries", deliveryId);
    await mkdir(delTraceDir, { recursive: true });
    await writeFile(
      join(delTraceDir, "trace.jsonl"),
      JSON.stringify({
        step: 1,
        url: "https://contest.example.edu.cn/submit",
        title: "提交页",
        action: { action: "upload", ref: "e1", files: [finalPdf] },
        ok: true,
        note: "已选择上传 1 个文件",
        timestamp: "2026-11-30T08:10:00.000Z",
      }) + "\n",
      "utf8",
    );
    store.addDelivery({
      id: deliveryId,
      jobId,
      competitionId: compId,
      channel: "browser",
      status: "delivered",
      target: "https://contest.example.edu.cn/submit",
      files: [finalPdf],
      summary: "已提交成功",
      createdAt: "2026-11-30T08:11:00.000Z",
    });
    store.recordAudit({
      competitionId: compId,
      jobId,
      stage: "auth",
      event: "browser_sms_login",
      actor: "browser-agent",
      status: "completed",
      detail: { summary: "通过 ADB 短信验证码完成登录" },
    });

    // 支持用任务 ID 前缀溯源
    const lineage = await buildLineage(store, dir, jobId.slice(0, 8));
    assert.equal(lineage.competition.id, compId);
    assert.equal(lineage.production.jobId, jobId);
    assert.equal(lineage.screening.current?.decision, "valid");
    assert.equal(lineage.research.evidenceCount, 1);
    assert.equal(lineage.production.finalFiles.length, 1);
    assert.equal(lineage.production.finalFiles[0].exists, true);
    assert.equal(lineage.production.finalFiles[0].sha256?.length, 64);
    assert.equal(lineage.delivery.count, 1);
    assert.equal(lineage.delivery.records[0].steps.length, 1);
    assert.ok(lineage.timeline.length >= 5);

    const md = formatLineageMarkdown(lineage);
    assert.match(md, /全链路溯源报告：2026 示例创意大赛/);
    assert.match(md, /SHA256/);
    assert.match(md, /通过 ADB 短信验证码完成登录/);
    assert.equal(existsSync(finalPdf), true);
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("规划器校验不因“字段规划清晰”误触发 xlsx 视觉验收，但仍拦截真实视觉承诺；cleanSearchTitle 清洗破折号与简章噪音", () => {
  const brief = Brief.parse({
    title: "第21届 — 中国好创意暨全国数字艺术设计大赛参赛简章（免费参赛）",
    deliverables: [
      {
        type: "参赛作品登记表",
        formats: ["xlsx"],
      },
    ],
  });
  const okPlan = Plan.parse({
    tasks: [
      {
        id: "project-spreadsheet",
        deliverable: 0,
        title: "参赛作品信息登记表",
        kind: "spreadsheet",
        format: "xlsx",
        instructions: "按栏目建立数据表",
        acceptance: ["表格字段规划清晰，行列排布规整，输出为标准XLSX格式"],
        acceptanceChecks: [{ criterion: 0, checks: ["file"] }],
      },
    ],
  });
  assert.deepEqual(planProblems(okPlan, brief, false), []);

  const badPlan = Plan.parse({
    tasks: [
      {
        id: "project-spreadsheet",
        deliverable: 0,
        title: "参赛作品信息登记表",
        kind: "spreadsheet",
        format: "xlsx",
        instructions: "按栏目建立数据表",
        acceptance: ["配色美观，画面清晰，输出为标准XLSX格式"],
        acceptanceChecks: [{ criterion: 0, checks: ["file"] }],
      },
    ],
  });
  assert.match(planProblems(badPlan, brief, false).join("\n"), /暂无真实页面视觉验收/);

  assert.equal(
    cleanSearchTitle("第21届 — 中国好创意暨全国数字艺术设计大赛参赛简章（免费参赛）"),
    "第21届 中国好创意暨全国数字艺术设计大赛",
  );
});

test("parseJSON 可修复 JSON 字符串内的单反斜杠 LaTeX；validateWork 拦下裸 [sim-chart-1] 占位符", () => {
  const parsed = parseJSON(
    '{"kind":"text","title":"公式测试","text":"热应力 $\\sigma = E \\Delta \\alpha$，演化 $\\partial \\phi / \\partial t$","sources":[]}',
  );
  assert.equal(parsed.title, "公式测试");
  // 模拟模型漏写双反斜杠导致非法 JSON 转义（\sigma, \Delta, \partial, \ell）
  const rawWithSingleSlash =
    '{"kind":"text","title":"公式测试","text":"热应力 $\\sigma$ 与 \x5csigma = E \x5cDelta \x5calpha，长度 \x5cell","sources":[]}';
  const recovered = parseJSON(rawWithSingleSlash);
  assert.equal(recovered.kind, "text");
  assert.match(recovered.text, /\\sigma/);
  assert.match(recovered.text, /\\Delta/);

  const images = { "sim-chart-1": "/tmp/sim-chart-1.png" };
  const badWork = Work.parse({
    kind: "text",
    title: "说明书",
    text: "详见仿真曲线：[sim-chart-1]",
    sources: [],
  });
  const badIssues = validateWork(badWork, images);
  assert.ok(badIssues.some((x) => x.includes("sim-chart-1")));

  const goodWork = Work.parse({
    kind: "text",
    title: "说明书",
    text: "详见仿真曲线：\n\n![应力演化曲线](sim-chart-1)",
    sources: [],
  });
  assert.deepEqual(validateWork(goodWork, images), []);

  // 含原始换行的 JSON 字符串应被恢复，破损对象不应误截取内部的 "sources":[] 子数组
  const rawWithNewline = '{"kind":"text","title":"代码块测试","text":"第一行\n第二行","sources":[]}';
  const recoveredNl = parseJSON(rawWithNewline);
  assert.equal(recoveredNl.kind, "text");
  assert.equal(recoveredNl.title, "代码块测试");
  assert.throws(() => parseJSON('{"kind":"text","text":"unterminated, "sources":[]}'));

  // LaTeX 下标边界（_ 属于 \w）与常见宏应完整转换，无反斜杠源码残留
  const math1 = normalizeMathText(
    "\\Delta U_e = \\int_{\\Omega_e} \\psi_e^+ d\\Omega + \\sum_{m=1}^M \\exp(-\\frac{t}{\\tau_{rise}}) \\cdot \\mathrm{s^{-1}}",
  );
  assert.doesNotMatch(math1, /\\[A-Za-z]+/);
  assert.match(math1, /Δ/);
  assert.match(math1, /∫/);
  assert.match(math1, /∑/);
  assert.match(math1, /exp/);
  assert.match(math1, /τ/);

  const math2 = normalizeMathText(
    "D_B = \\lim_{\\epsilon \\to 0} \\frac{\\log N(\\epsilon)}{\\log(1/\\epsilon)}, \\boldsymbol{\\varepsilon}, \\mathcal{H}, \\ell_0, 1100^\\circ C, \\big(x\\big), 0.2\\,\\mu\\text{m}, \\dot{d}, R(\\|\\mathbf{x}_i - \\mathbf{x}_o\\|)",
  );
  assert.doesNotMatch(math2, /\\[A-Za-z|]+/);
  assert.match(math2, /lim/);
  assert.match(math2, /ℓ_0/);
  assert.match(math2, /1100℃/);
  assert.match(math2, /μm/);
  assert.match(math2, /d'/);
  assert.match(math2, /‖/);

  // 含环路回边的长链 Mermaid 流程图不能产生 NaN 宽度，且宽高比受控
  const cyclicMermaid = `flowchart TD
    A[输入] --> B[导热]
    B --> C[应力]
    C --> D[分解]
    D --> E[历史场]
    E --> F{门槛?}
    F -- 否 --> G[保持]
    F -- 是 --> H[求解]
    H --> I[重构]
    I --> J[输出]
    G --> B
    J --> B`;
  const svg = renderMermaidSvg(cyclicMermaid);
  assert.doesNotMatch(svg, /\bNaN\b/);
  const dim = /width="(\d+(?:\.\d+)?)" height="(\d+(?:\.\d+)?)"/.exec(svg);
  assert.ok(dim, "SVG 应有明确宽高");
  const ratio = Number(dim[1]) / Number(dim[2]);
  assert.ok(ratio > 0.7 && ratio < 3.5, `折行后宽高比应合理，实际 ${ratio.toFixed(2)}`);

  // parseImageSpec 应识别显式比例（如 4:3横幅）与 300dpi / 10MB 约束
  const spec43 = parseImageSpec(["4:3横幅，300dpi，单张不超过10MB"]);
  assert.deepEqual(spec43.aspectRatio, [4, 3]);
  assert.equal(spec43.orientation, "landscape");
  assert.equal(spec43.dpi, 300);
  assert.ok(spec43.maxBytes && spec43.maxBytes < 10 * 1024 * 1024);
});

test("任务目录以赛事名命名、重名自动递增，支持历史哈希目录迁移与中文任务读取", async () => {
  assert.equal(
    formatJobFolderBase(
      "2026.11.24 【竞赛通知-2026065】米兰设计周-二十四节气文化创意设计与应用专项赛 一、参赛对象及要求",
    ),
    "米兰设计周-二十四节气文化创意设计与应用专项赛",
  );
  assert.equal(
    formatJobFolderBase(
      "第21届 — 中国好创意暨全国数字艺术设计大赛参赛简章（免费参赛）",
    ),
    "第21届-中国好创意暨全国数字艺术设计大赛",
  );
  assert.equal(
    formatJobFolderBase("第十三届东方设计奖", "research"),
    "第十三届东方设计奖-研究",
  );
  assert.equal(isSafeJobId("第21届-中国好创意"), true);
  assert.equal(isSafeJobId("../outside"), false);
  assert.equal(isSafeJobId("CON"), false);

  const dir = await mkdtemp(join(tmpdir(), "job-names-"));
  const store = new Store(dir);
  try {
    const compId = store.addCompetition(
      "https://example.org/cdec",
      "第21届 — 中国好创意暨全国数字艺术设计大赛参赛简章（免费参赛）",
    );
    const j1 = store.createJob(compId, "automatic", {}, 20);
    const j2 = store.createJob(compId, "automatic", {}, 20);
    const jRes = store.createJob(compId, "research", {}, 10);
    assert.equal(j1, "第21届-中国好创意暨全国数字艺术设计大赛");
    assert.equal(j2, "第21届-中国好创意暨全国数字艺术设计大赛-2");
    assert.equal(jRes, "第21届-中国好创意暨全国数字艺术设计大赛-研究");

    // 模拟历史 UUID 任务，验证 migrateHashJobFolders 同步重命名磁盘目录、SQLite 与内部路径
    const oldCompId = store.addCompetition(
      "https://example.org/milan",
      "2027第十一届米兰设计周-中国高校设计学科师生优秀作品展",
    );
    const oldUuid = "11111111-2222-4333-8444-555555555555";
    const now = new Date().toISOString();
    store.db
      .prepare("INSERT INTO jobs VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run(
        oldUuid,
        oldCompId,
        "automatic",
        "completed",
        now,
        now,
        "{}",
        JSON.stringify({ outputs: [join(dir, "jobs", oldUuid, "final", "work.jpg")] }),
        null,
        5,
        20,
      );
    const oldDir = join(dir, "jobs", oldUuid);
    await mkdir(join(oldDir, "final"), { recursive: true });
    await writeFile(join(oldDir, "final", "work.jpg"), "fake-jpg");
    await writeFile(
      join(oldDir, "deliverables.json"),
      JSON.stringify({
        deliverables: [
          {
            id: "img",
            type: "海报",
            status: "submission",
            artifactPaths: [join(oldDir, "final", "work.jpg")],
            checks: [{ id: "file", status: "passed", details: [] }],
          },
        ],
      }),
    );
    store.artifact(oldUuid, "image", join(oldDir, "final", "work.jpg"), "test");

    const migrated = migrateHashJobFolders(store, dir);
    assert.equal(migrated.renamed.length, 1);
    const newId = migrated.renamed[0].newId;
    assert.equal(newId, "2027第十一届米兰设计周-中国高校设计学科师生优秀作品展");
    assert.equal(existsSync(oldDir), false);
    assert.equal(existsSync(join(dir, "jobs", newId, "final", "work.jpg")), true);

    const view = await loadJobView(dir, newId);
    assert.equal(view.manifest, "final");
    assert.equal(view.counts.submission, 1);
    assert.ok(view.deliverables[0].artifactPaths[0].includes(newId));
    assert.equal(store.job(newId).state, "completed");
    assert.ok(store.artifacts(newId)[0].path.includes(newId));
    assert.equal(store.resolveEntityId("米兰设计周")?.id, newId);

    // 完成时间戳前缀（UTC+8）与清理删除验证
    assert.equal(formatCompletionStamp("2026-12-02T02:34:57.269Z"), "20261202-1034");
    const stamped = stampCompletedJobFolder(
      store,
      dir,
      newId,
      "2026-12-02T02:34:57.269Z",
    );
    assert.equal(stamped, `20261202-1034_${newId}`);
    // 再次打戳应幂等不重复加前缀
    assert.equal(stampCompletedJobFolder(store, dir, stamped), stamped);
    assert.equal(existsSync(join(dir, "jobs", stamped, "final", "work.jpg")), true);
    assert.equal((await loadJobView(dir, stamped)).counts.submission, 1);

    // 清理未保留任务：磁盘与数据库同步删除
    deleteJobCompletely(store, dir, j2);
    assert.throws(() => store.job(j2));
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

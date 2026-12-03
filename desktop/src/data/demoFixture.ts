import type {
  AgentsOverviewData,
  AppContext,
  BrowserSessionItem,
  BrowserSettings,
  CompetitionDetailData,
  ConfigGetData,
  DashboardData,
  DeliveryRecord,
  DeliverySettings,
  JobDetailData,
  QueueEntry,
  QueueStats,
  RecentJob,
} from "../types";

export const DEMO_CONTEXT: AppContext = {
  engineDir: "D:\\workshopAll\\workshop41-automated-competition-machine\\automated-competition-machine",
  bridgeScript: "D:\\workshopAll\\workshop41-automated-competition-machine\\desktop\\bridge\\engine-bridge.mjs",
  configPath: null,
  dataDir: null,
  engineExists: true,
  cliBuilt: true,
  bridgeExists: true,
  nodeVersion: "v24.14.0",
};

const DEMO_STATS: QueueStats = {
  candidate: 7,
  queued: 5,
  processing: 1,
  completed: 14,
  failed: 2,
  paused: 1,
  stopped: 1,
  unreviewed: 4,
  valid: 20,
  needs_review: 3,
  invalid: 6,
};

const DEMO_JOBS: RecentJob[] = [
  {
    id: "6c46f3f7-0664-4d26-8915-45b10c3ccfc1",
    competitionId: "comp-1",
    competitionTitle: "第十九届“挑战杯”全国大学生课外学术科技作品竞赛",
    competitionUrl: "https://www.tiaozhanbei.net/notice/2026",
    kind: "automatic",
    state: "running",
    createdAt: "2026-12-01T08:10:00Z",
    updatedAt: "2026-12-01T10:14:22Z",
    error: null,
    calls: 42,
    maxCalls: 80,
    outputsCount: 3,
    control: null,
    progress: {
      stage: "produce",
      action: "排版审查与 DOCX/PDF 逐页核验",
      round: 2,
      maxRounds: 4,
      at: "2026-12-01T10:14:20Z",
      elapsedSeconds: 48,
      budget: { used: 42, limit: 80 },
    },
  },
  {
    id: "b8d3feb2-8a03-4e9c-91ef-e70b6b245eeb",
    competitionId: "comp-2",
    competitionTitle: "全国大学生节能减排社会实践与科技竞赛（第十八届）",
    competitionUrl: "http://www.jienengjianpai.org/2026",
    kind: "automatic",
    state: "completed",
    createdAt: "2026-11-30T11:20:00Z",
    updatedAt: "2026-11-30T15:42:08Z",
    error: null,
    calls: 58,
    maxCalls: 80,
    outputsCount: 4,
    control: null,
    progress: null,
  },
  {
    id: "782edcc1-4fb5-437d-9799-c04508a93ed3",
    competitionId: "comp-3",
    competitionTitle: "中国大学生计算机设计大赛 · 软件应用与开发赛道",
    competitionUrl: "https://jsjds.blcu.edu.cn/notice-2026",
    kind: "automatic",
    state: "failed",
    createdAt: "2026-11-29T09:05:00Z",
    updatedAt: "2026-11-29T12:18:45Z",
    error: "浏览器交互验收第 2 轮发现控制台异常，已保留中间产物",
    calls: 67,
    maxCalls: 80,
    outputsCount: 2,
    control: null,
    progress: null,
  },
  {
    id: "610c34dc-e9af-4abb-91de-b7b0e02cfad7",
    competitionId: "comp-4",
    competitionTitle: "全国大学生统计建模大赛（本科生组）",
    competitionUrl: "http://tjjmds.ai-learning.net/2026",
    kind: "automatic",
    state: "completed",
    createdAt: "2026-11-28T13:00:00Z",
    updatedAt: "2026-11-28T17:11:30Z",
    error: null,
    calls: 51,
    maxCalls: 80,
    outputsCount: 3,
    control: null,
    progress: null,
  },
  {
    id: "dd510845-49b1-4134-a15e-a70668caebe3",
    competitionId: "comp-5",
    competitionTitle: "中国国际大学生创新大赛（2026）高教主赛道",
    competitionUrl: "https://cy.ncss.cn/2026/notice",
    kind: "automatic",
    state: "paused",
    createdAt: "2026-11-27T16:30:00Z",
    updatedAt: "2026-11-27T18:05:19Z",
    error: null,
    calls: 29,
    maxCalls: 80,
    outputsCount: 1,
    control: {
      action: "pause",
      requestedAt: "2026-11-27T18:04:00Z",
      priorState: "running",
    },
    progress: null,
  },
];

const DEMO_DELIVERIES: DeliveryRecord[] = [
  {
    id: "del-1",
    jobId: DEMO_JOBS[1]!.id,
    competitionId: "comp-2",
    channel: "email",
    status: "preview",
    target: "submit@jienengjianpai.org",
    files: ["final/作品说明书.docx", "final/最终提交包.zip"],
    summary: "已生成演练邮件预览 .eml（含 2 个附件，6.4 MB）",
    createdAt: "2026-11-30T16:10:00Z",
  },
  {
    id: "del-2",
    jobId: DEMO_JOBS[3]!.id,
    competitionId: "comp-4",
    channel: "browser",
    status: "ready_to_submit",
    target: "http://tjjmds.ai-learning.net/submit",
    files: ["final/建模论文.pdf", "final/最终提交包.zip"],
    summary: "已自动填写报名信息并上传附件，提交前截图暂停等待人工确认",
    createdAt: "2026-11-28T17:45:00Z",
  },
];

export const DEMO_DASHBOARD: DashboardData = {
  dataDir: "D:\\workshopAll\\workshop41-automated-competition-machine\\automated-competition-machine\\data",
  configFile: "D:\\workshopAll\\workshop41-automated-competition-machine\\automated-competition-machine\\config\\config.json",
  stats: DEMO_STATS,
  credentials: {
    writer: true,
    reviewer: true,
    coder: true,
    image: false,
    search: true,
  },
  agents: [
    { agent: "writer", label: "主笔写作", provider: "google", protocol: "gemini", model: "gemini-2.5-pro", keyConfigured: true, enabled: true },
    { agent: "reviewer", label: "评审与审核", provider: "anthropic", protocol: "anthropic", model: "claude-sonnet-4-5", keyConfigured: true, enabled: true },
    { agent: "planner", label: "调度规划", provider: "anthropic", protocol: "anthropic", model: "claude-sonnet-4-5", inherited: true, keyConfigured: true, enabled: true },
    { agent: "screener", label: "搜索初筛", provider: "anthropic", protocol: "anthropic", model: "claude-sonnet-4-5", inherited: true, keyConfigured: true, enabled: true },
    { agent: "layout", label: "排版审查", provider: "anthropic", protocol: "anthropic", model: "claude-sonnet-4-5", inherited: true, keyConfigured: true, enabled: true },
    { agent: "research", label: "研究代理", provider: "google", protocol: "gemini", model: "gemini-2.5-flash", runtime: "opencode", runtimeReady: true, runtimeState: "使用本机", keyConfigured: true, enabled: true },
    { agent: "coder", label: "软件编码", provider: "openai", protocol: "openai", model: "gpt-5.4", runtime: "codex", runtimeReady: true, runtimeState: "已下载", keyConfigured: true, enabled: true },
    { agent: "image", label: "图片生成", provider: "google", protocol: "gemini", model: "gemini-2.5-flash-image", keyConfigured: false, enabled: true },
  ],
  problems: [],
  warnings: [],
  search: {
    provider: "searxng",
    url: "http://127.0.0.1:8080",
    pages: 2,
    timeRange: "year",
    language: "zh-CN",
    perHost: 4,
    queriesPerRun: 8,
    queries: ["全国大学生 创新大赛 2026 作品征集"],
    screen: true,
    socialPlatforms: false,
  },
  sourcesCount: 6,
  nextQueries: ["全国大学生 人工智能 创新大赛", "高校 学科竞赛 征集通知"],
  searchScope: "SearXNG (127.0.0.1:8080)",
  execution: {
    productionRounds: 4,
    plannerRounds: 3,
    researchRounds: 3,
    requestTimeoutSeconds: 300,
    requestAttempts: 3,
    maxOutputTokens: 32000,
  },
  maxCalls: 80,
  quality: {
    rubricScoring: true,
    minScore: 84,
    polishRounds: 1,
    simulation: true,
    interactiveGates: false,
  },
  browser: {
    availability: { available: true, executable: "chromium" },
    settings: {
      enabled: true,
      autoFallback: true,
      downloadAttachments: true,
      headless: true,
      useVision: true,
      maxSteps: 14,
    },
    sessionsCount: 3,
  },
  delivery: {
    emailReady: true,
    emailUser: "team@nenu.edu.cn",
    defaultChannel: "auto",
    confirmBeforeSubmit: true,
    totalCount: DEMO_DELIVERIES.length,
  },
  runtimes: [
    { name: "claude-code", label: "Claude Code", pkg: "@anthropic-ai/claude-agent-sdk@0.3.312", size: "约 290 MB", sdkSize: "约 55 MB", note: "Anthropic 协议", mode: "system", ready: true, version: "1.0.24", path: "C:\\npm\\claude", stateText: "使用本机", sdkDownloaded: true, protocols: ["anthropic"] },
    { name: "codex", label: "Codex", pkg: "@openai/codex-sdk@0.165.0", size: "约 470 MB", sdkSize: "约 1 MB", note: "OpenAI Responses API", mode: "bundled", ready: true, version: "0.165.0", path: null, stateText: "已下载", sdkDownloaded: true, protocols: ["openai"] },
    { name: "opencode", label: "OpenCode", pkg: "opencode-ai@1.19.5", size: "约 400 MB", sdkSize: null, note: "多协议支持", mode: "missing", ready: false, version: null, path: null, stateText: "未下载", sdkDownloaded: false, protocols: ["anthropic", "openai", "gemini"] },
  ],
  recentJobs: DEMO_JOBS,
  recentDeliveries: DEMO_DELIVERIES,
};

const DEMO_QUEUE_ITEMS: QueueEntry[] = [
  {
    competitionId: "comp-10",
    title: "2026 全国大学生数据统计与分析竞赛（本科生组）",
    url: "https://www.saikr.com/vse/stats2026",
    state: "candidate",
    jobId: null,
    error: null,
    reviewStatus: "needs_review",
    reviewReason: "公告提及需院校统一盖章推荐表，请人工确认校赛时间",
    reviewUrl: "https://www.saikr.com/vse/stats2026",
    reviewQuote: "各高校须于 2026 年 12 月 20 日前完成校级初审盖章",
    reviewDeadline: "2026-12-20",
    reviewedBy: "reviewer",
  },
  {
    competitionId: "comp-11",
    title: "第七届全国高校数字艺术设计大赛 · 交互与可视化赛道",
    url: "https://www.ncda.org.cn/2026/notice",
    state: "candidate",
    jobId: null,
    error: null,
    reviewStatus: "unreviewed",
    reviewReason: null,
    reviewUrl: null,
    reviewQuote: null,
    reviewDeadline: "2027-01-15",
    reviewedBy: null,
  },
  {
    competitionId: "comp-1",
    title: "第十九届“挑战杯”全国大学生课外学术科技作品竞赛",
    url: "https://www.tiaozhanbei.net/notice/2026",
    state: "processing",
    jobId: DEMO_JOBS[0]!.id,
    error: null,
    reviewStatus: "valid",
    reviewReason: "2026 当届本科生可参赛，交付物为申报书 DOCX + 展示 PPTX",
    reviewUrl: "https://www.tiaozhanbei.net/notice/2026",
    reviewQuote: "全日制非成人教育各类高等院校在校专科生、本科生、硕士研究生均可申报",
    reviewDeadline: "2026-12-30",
    reviewedBy: "reviewer",
  },
  {
    competitionId: "comp-2",
    title: "全国大学生节能减排社会实践与科技竞赛（第十八届）",
    url: "http://www.jienengjianpai.org/2026",
    state: "completed",
    jobId: DEMO_JOBS[1]!.id,
    error: null,
    reviewStatus: "valid",
    reviewReason: "本科生科技作品类，已核对官方模板与说明书页数上限",
    reviewUrl: "http://www.jienengjianpai.org/2026",
    reviewQuote: "作品说明书不超过 30 页，须提交 PDF 与申报书 DOCX",
    reviewDeadline: "2026-12-25",
    reviewedBy: "manual",
  },
  {
    competitionId: "comp-3",
    title: "中国大学生计算机设计大赛 · 软件应用与开发赛道",
    url: "https://jsjds.blcu.edu.cn/notice-2026",
    state: "failed",
    jobId: DEMO_JOBS[2]!.id,
    error: "浏览器交互验收第 2 轮发现控制台异常",
    reviewStatus: "valid",
    reviewReason: "2026 年本科生组，需离线可运行 Web 作品包与说明文档",
    reviewUrl: "https://jsjds.blcu.edu.cn/notice-2026",
    reviewQuote: null,
    reviewDeadline: "2027-01-10",
    reviewedBy: "reviewer",
  },
];

const DEMO_JOB_DETAIL: JobDetailData = {
  job: {
    id: DEMO_JOBS[1]!.id,
    competitionId: "comp-2",
    kind: "automatic",
    state: "completed",
    createdAt: DEMO_JOBS[1]!.createdAt,
    updatedAt: DEMO_JOBS[1]!.updatedAt,
    input: {},
    result: { outputs: ["final/作品说明书.docx", "final/答辩展示.pptx", "final/最终提交包.zip"] },
    error: null,
    calls: 58,
    maxCalls: 80,
  },
  competition: {
    id: "comp-2",
    title: DEMO_JOBS[1]!.competitionTitle,
    url: DEMO_JOBS[1]!.competitionUrl,
    brief: null,
  },
  control: null,
  view: {
    jobId: DEMO_JOBS[1]!.id,
    folder: "D:\\workshopAll\\data\\jobs\\b8d3feb2-8a03-4e9c-91ef-e70b6b245eeb",
    manifest: "final",
    deliverables: [
      {
        id: "deliv-doc",
        title: "作品设计与技术说明书",
        type: "document",
        status: "submission",
        rounds: 2,
        artifactPaths: ["final/作品说明书.docx", "final/作品说明书.pdf"],
        gaps: [],
        checks: [],
      },
      {
        id: "deliv-ppt",
        title: "决赛现场答辩演示文稿",
        type: "presentation",
        status: "submission",
        rounds: 2,
        artifactPaths: ["final/答辩展示.pptx"],
        gaps: ["封面队伍签章扫描页需人工核对后替换"],
        checks: [],
      },
    ],
    requirements: [
      {
        deliverable: 1,
        type: "作品说明书 (DOCX / PDF)",
        paths: ["final/作品说明书.docx"],
        checks: [
          { id: "page-limit", status: "passed", requirement: "不超过 30 页", actual: 24, unit: "页", details: ["LibreOffice 渲染实测 24 页，无溢出"] },
          { id: "file-size", status: "passed", requirement: "不超过 20 MB", actual: 4.8, unit: "MB", details: [] },
          { id: "stamp-verify", status: "unverified", requirement: "院系推荐意见签章", details: ["需人工线下盖章扫描"] },
        ],
        sources: [],
      },
    ],
    candidates: [
      { candidate: 1, title: "基于相变微胶囊与余热回收的校园建筑节能调控系统", query: "相变微胶囊 建筑节能 获奖作品", searchStatus: "available", sources: [{ url: "https://example.edu.cn/1", title: "往届特等奖展示", excerpt: "" }], failures: [], gaps: [] },
    ],
    resume: [{ id: "task-doc", reused: true, reason: "SHA256 与输入指纹一致" }],
    reuse: [{ taskId: "task-doc", round: 2, paths: ["final/作品说明书.docx"], checkedAt: "2026-11-30T15:30:00Z", report: { status: "clear", reason: "未发现大段照搬", referenceCount: 8, comparedCharacters: 18240, matchedCharacters: 420, coverage: 0.023, matches: [] } }],
    rounds: [
      {
        taskId: "task-doc",
        round: 2,
        artifactPaths: ["final/作品说明书.docx"],
        review: "passed",
        issues: [],
        layout: { issues: [], suggestions: [], totalPages: 24, checkedPages: Array.from({ length: 24 }, (_, i) => i + 1), failedPages: [], complete: true, textCoverage: "verified", textCoverageDetails: "全文比对一致" },
      },
    ],
    progress: null,
    modelMetrics: { calls: 58, attempts: 61, success: 59, failure: 2, pending: 0, durationMs: 312400, usageKnownAttempts: 59, usageUnknownAttempts: 2 },
    quality: { deliverables: 2, passed: 2, acceptanceRate: 1, savedAttempts: 4, reworkAttempts: 2, passedChecks: 11, failedChecks: 0, unverifiedChecks: 1 },
    counts: { submission: 2, draft: 0, supporting_material: 0, blocked: 0 },
    warnings: [],
    reports: [],
  },
  summaryLines: [
    "产物记录：已有最终清单",
    "投稿候选 2 | 规则检查：通过 11 | 失败 0 | 待人工核实 1",
    "模型调用：58 次调用、61 次请求（累计 312.4 秒）",
  ],
  artifacts: [
    { id: "a1", kind: "docx", path: "final/作品说明书.docx", model: "gemini-2.5-pro" },
    { id: "a2", kind: "pptx", path: "final/答辩展示.pptx", model: "gemini-2.5-pro" },
  ],
  deliveries: [DEMO_DELIVERIES[0]!],
  deliverableFiles: {
    files: ["final/作品说明书.docx", "final/答辩展示.pptx"],
    bundleZipPath: "final/最终提交包.zip",
  },
  detectedTargets: [
    { channel: "email", target: "submit@jienengjianpai.org", reason: "官方通知投稿邮箱" },
  ],
  auditEvents: [],
};

export function isDemoMode(): boolean {
  return (
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("demo") === "1"
  );
}

export function demoBridgeResponse(action: string, payload?: Record<string, unknown>): unknown {
  switch (action) {
    case "dashboard":
      return DEMO_DASHBOARD;
    case "queue_list":
      return { dataDir: DEMO_DASHBOARD.dataDir, stats: DEMO_STATS, items: DEMO_QUEUE_ITEMS, competitionsCount: 28 };
    case "competition_detail": {
      const id = String(payload?.id || DEMO_QUEUE_ITEMS[0]!.competitionId);
      const item = DEMO_QUEUE_ITEMS.find((x) => x.competitionId === id) || DEMO_QUEUE_ITEMS[0]!;
      return {
        competition: { id: item.competitionId, url: item.url, title: item.title, created_at: "2026-11-28T08:00:00Z", brief: null },
        queueItem: item,
        evidence: [],
        searches: [],
        sourceAttempts: [],
        reviewHistory: [],
        jobs: DEMO_JOBS.filter((j) => j.competitionId === item.competitionId),
        detectedTargets: [],
        auditEvents: [],
        dataDir: DEMO_DASHBOARD.dataDir,
      } satisfies CompetitionDetailData;
    }
    case "jobs_list":
      return { dataDir: DEMO_DASHBOARD.dataDir, jobs: DEMO_JOBS };
    case "job_detail": {
      const id = String(payload?.id || DEMO_JOBS[0]!.id);
      const found = DEMO_JOBS.find((j) => j.id === id) || DEMO_JOBS[0]!;
      return {
        ...DEMO_JOB_DETAIL,
        job: {
          ...DEMO_JOB_DETAIL.job,
          id: found.id,
          competitionId: found.competitionId,
          kind: found.kind,
          state: found.state,
          createdAt: found.createdAt,
          updatedAt: found.updatedAt,
          error: found.error,
          calls: found.calls,
          maxCalls: found.maxCalls,
        },
        competition: {
          ...DEMO_JOB_DETAIL.competition,
          id: found.competitionId,
          title: found.competitionTitle,
          url: found.competitionUrl,
        },
        control: found.control,
        view: {
          ...DEMO_JOB_DETAIL.view,
          jobId: found.id,
          progress: found.progress,
        },
      };
    }
    case "deliveries_overview":
      return {
        deliveries: DEMO_DELIVERIES,
        recentJobs: DEMO_JOBS,
        delivery: {
          defaultChannel: "auto",
          confirmBeforeSubmit: true,
          email: { host: "smtp.qq.com", port: 465, secure: true, user: "team@nenu.edu.cn", from: "team@nenu.edu.cn", passwordEnv: "SMTP_PASS", maxAttachmentMb: 25 },
        } satisfies DeliverySettings,
        emailReady: true,
        smtpEnvName: "SMTP_PASS",
        hasSmtpPass: true,
      };
    case "delivery_targets":
      return {
        jobId: DEMO_JOBS[1]!.id,
        competitionId: "comp-2",
        competitionTitle: DEMO_JOBS[1]!.competitionTitle,
        jobDir: DEMO_JOB_DETAIL.view.folder,
        files: DEMO_JOB_DETAIL.deliverableFiles.files,
        bundleZipPath: DEMO_JOB_DETAIL.deliverableFiles.bundleZipPath ?? null,
        detectedTargets: DEMO_JOB_DETAIL.detectedTargets,
      };
    case "browser_overview":
      return {
        availability: { available: true },
        settings: DEMO_DASHBOARD.browser.settings satisfies BrowserSettings,
        rootDir: "data/browser-profiles",
        sessions: [
          { name: "saikr.com", storagePath: "data/browser-profiles/saikr.com.json", sizeBytes: 18432, updatedAt: "2026-11-30T14:20:00Z" },
          { name: "cy.ncss.cn", storagePath: "data/browser-profiles/cy.ncss.cn.json", sizeBytes: 12288, updatedAt: "2026-11-29T09:15:00Z" },
        ] satisfies BrowserSessionItem[],
      };
    case "agents_overview":
      return {
        agents: DEMO_DASHBOARD.agents,
        explicitAgents: {},
        providers: [
          { id: "google", label: "Google Gemini", protocol: "gemini", apiKeyEnv: "GEMINI_API_KEY", builtin: true, keyConfigured: true },
          { id: "anthropic", label: "Anthropic Claude", protocol: "anthropic", apiKeyEnv: "ANTHROPIC_API_KEY", builtin: true, keyConfigured: true },
          { id: "deepseek", label: "DeepSeek", protocol: "anthropic", baseURL: "https://api.deepseek.com/anthropic", apiKeyEnv: "DEEPSEEK_API_KEY", builtin: true, keyConfigured: true },
          { id: "openai", label: "OpenAI", protocol: "openai", apiKeyEnv: "OPENAI_API_KEY", builtin: true, keyConfigured: true },
        ],
        problems: [],
        warnings: [],
        runtimes: DEMO_DASHBOARD.runtimes,
        prompts: DEMO_DASHBOARD.agents.map((a) => ({
          agent: a.agent,
          label: a.label,
          custom: false,
          prompt: `内置 ${a.label} 系统提示词示例。`,
          defaultPrompt: `内置 ${a.label} 系统提示词示例。`,
          inheritsReviewer: Boolean(a.inherited),
        })),
        protocolLabels: { gemini: "Gemini API", anthropic: "Anthropic Messages", openai: "OpenAI 兼容" },
        agentRuntimes: { research: ["claude-code", "opencode"], coder: ["codex", "claude-code", "opencode"] },
        runtimeProtocols: { "claude-code": ["anthropic"], codex: ["openai"], opencode: ["anthropic", "openai", "gemini"] },
      } satisfies AgentsOverviewData;
    case "provider_models": {
      const providerId = String(payload?.providerId || "openai");
      const protocol = (String(payload?.protocol || "") ||
        (providerId === "google"
          ? "gemini"
          : providerId === "anthropic" || providerId === "deepseek"
            ? "anthropic"
            : "openai")) as "gemini" | "anthropic" | "openai";
      const catalog: Record<string, Array<{ id: string; label: string; ownedBy?: string }>> = {
        google: [
          { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
          { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
          { id: "gemini-2.5-flash-image", label: "Gemini 2.5 Flash Image" },
          { id: "gemini-2.0-flash", label: "Gemini 2.0 Flash" },
        ],
        anthropic: [
          { id: "claude-opus-4-5", label: "Claude Opus 4.5" },
          { id: "claude-sonnet-4-5", label: "Claude Sonnet 4.5" },
          { id: "claude-haiku-4-5", label: "Claude Haiku 4.5" },
        ],
        deepseek: [
          { id: "deepseek-chat", label: "DeepSeek Chat" },
          { id: "deepseek-reasoner", label: "DeepSeek Reasoner" },
        ],
        openai: [
          { id: "gpt-5.4", label: "gpt-5.4", ownedBy: "openai" },
          { id: "gpt-5.2", label: "gpt-5.2", ownedBy: "openai" },
          { id: "gpt-4.1", label: "gpt-4.1", ownedBy: "openai" },
          { id: "o4-mini", label: "o4-mini", ownedBy: "openai" },
        ],
      };
      return {
        providerId,
        protocol,
        models: catalog[providerId] || catalog.openai!,
        endpoint: "https://api.example.com/v1/models",
        latencyMs: 248,
      };
    }
    case "test_model": {
      const providerId = String(payload?.providerId || "openai");
      const model = String(payload?.model || "gpt-5.4");
      const protocol = (String(payload?.protocol || "") ||
        (providerId === "google"
          ? "gemini"
          : providerId === "anthropic" || providerId === "deepseek"
            ? "anthropic"
            : "openai")) as "gemini" | "anthropic" | "openai";
      const missingKey = model.includes("image");
      return {
        reachable: !missingKey,
        providerId,
        model,
        protocol,
        latencyMs: missingKey ? 0 : 386,
        replyPreview: missingKey ? null : "OK",
        error: missingKey ? "未配置该供应商的 API 密钥，请先填写密钥" : null,
      };
    }
    case "config_get":
      return {
        configFile: DEMO_DASHBOARD.configFile,
        dataDir: DEMO_DASHBOARD.dataDir,
        profile: { school: "东北师范大学", college: "信息科学与技术学院", major: "计算机科学与技术", identity: "本科生", name: "林知远", studentId: "2024010218", email: "team@nenu.edu.cn", teamName: "星火科创队", advisor: "陈明教授", members: [{ name: "周清禾", studentId: "2024010231", major: "软件工程" }] },
        search: DEMO_DASHBOARD.search,
        sources: ["https://jwc.nenu.edu.cn/tzgg.htm"],
        execution: DEMO_DASHBOARD.execution,
        maxCalls: DEMO_DASHBOARD.maxCalls,
        quality: DEMO_DASHBOARD.quality,
        browser: DEMO_DASHBOARD.browser.settings,
        delivery: { defaultChannel: "auto", confirmBeforeSubmit: true, email: { host: "smtp.qq.com", port: 465, secure: true, user: "team@nenu.edu.cn", passwordEnv: "SMTP_PASS", maxAttachmentMb: 25 } },
        hasBraveKey: false,
        hasSmtpPass: true,
        smtpEnvName: "SMTP_PASS",
        timeRanges: ["any", "day", "week", "month", "year"],
        nextQueries: DEMO_DASHBOARD.nextQueries,
      } satisfies ConfigGetData;
    default:
      return { ok: true };
  }
}

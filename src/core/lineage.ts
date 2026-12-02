import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { Store } from "./store.js";
import { loadJobView, type JobView } from "./job-view.js";

export interface FileProvenance {
  path: string;
  name: string;
  exists: boolean;
  bytes: number | null;
  sha256: string | null;
}

export interface TimelineEntry {
  at: string;
  stage:
    | "discovery"
    | "screening"
    | "research"
    | "auth"
    | "production"
    | "delivery"
    | "audit";
  event: string;
  status: string;
  summary: string;
  ref?: string;
}

export interface DeliveryTraceBundle {
  receipt: Record<string, unknown>;
  tracePath: string | null;
  steps: Record<string, unknown>[];
}

export interface CompetitionLineage {
  generatedAt: string;
  resolvedFrom: { input: string; kind: "job" | "competition"; id: string };
  competition: {
    id: string;
    title: string;
    url: string;
    createdAt: string;
    queue: Record<string, unknown> | null;
  };
  discovery: {
    matchedSearches: {
      scope: "global" | "competition";
      query: string;
      searchedAt: string;
      error: string | null;
    }[];
    sourceAttempts: {
      url: string;
      kind: string;
      attemptedAt: string;
      error: string | null;
    }[];
  };
  screening: {
    current: Record<string, unknown> | null;
    history: Record<string, unknown>[];
  };
  research: {
    evidenceCount: number;
    evidence: {
      id: string;
      kind: string;
      url: string;
      title: string;
      fetchedAt: string;
      chars: number;
      excerpt: string;
    }[];
    brief: Record<string, unknown> | null;
  };
  production: {
    jobId: string | null;
    allJobs: {
      id: string;
      kind: string;
      state: string;
      calls: number;
      maxCalls: number;
      error: string | null;
      createdAt: string;
      updatedAt: string;
    }[];
    job: Record<string, unknown> | null;
    view: JobView | null;
    concepts: Record<string, unknown>[];
    plan: Record<string, unknown> | null;
    progressHistory: Record<string, unknown>[];
    finalFiles: FileProvenance[];
    artifacts: Record<string, unknown>[];
  };
  delivery: {
    count: number;
    records: DeliveryTraceBundle[];
  };
  auditEvents: ReturnType<Store["auditEvents"]>;
  timeline: TimelineEntry[];
}

function fileProvenance(path: string): FileProvenance {
  if (!existsSync(path)) {
    return {
      path,
      name: basename(path),
      exists: false,
      bytes: null,
      sha256: null,
    };
  }
  const st = statSync(path);
  if (!st.isFile()) {
    return {
      path,
      name: basename(path),
      exists: true,
      bytes: null,
      sha256: null,
    };
  }
  const sha256 =
    st.size <= 64 * 1024 * 1024
      ? createHash("sha256").update(readFileSync(path)).digest("hex")
      : null;
  return {
    path,
    name: basename(path),
    exists: true,
    bytes: st.size,
    sha256,
  };
}

function walkFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walkFiles(full));
    else if (st.isFile()) out.push(full);
  }
  return out;
}

async function readJsonSafe(
  path: string,
): Promise<Record<string, unknown> | null> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function readJsonlSafe(path: string): Promise<Record<string, unknown>[]> {
  try {
    const raw = await readFile(path, "utf8");
    const out: Record<string, unknown>[] = [];
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        out.push(JSON.parse(trimmed) as Record<string, unknown>);
      } catch {
        /* 跳过单条损坏行，避免整个溯源中断 */
      }
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * 构建单场赛事或单次任务的端到端本地溯源（发现 → 审核 → 研究 → 选题/制作/验收 → 登录/报名/提交）。
 * 纯只读聚合 SQLite 与任务目录产物，不依赖外部云端追踪服务，适合 CLI 与 Tauri 桌面端直接消费。
 */
export async function buildLineage(
  store: Store,
  dataDir: string,
  idOrPrefix: string,
): Promise<CompetitionLineage> {
  const resolved = store.resolveEntityId(idOrPrefix);
  if (!resolved) {
    throw Error(`找不到对应的赛事或任务 ID：${idOrPrefix}`);
  }

  let competitionId: string;
  let targetJobId: string | null = null;
  if (resolved.kind === "job") {
    const j = store.job(resolved.id);
    competitionId = j.competitionId;
    targetJobId = j.id;
  } else {
    competitionId = resolved.id;
  }

  const comp = store.competition(competitionId);
  const queue = store.queueItem(competitionId);
  const allJobs = store.jobsByCompetition(competitionId);
  if (!targetJobId) {
    targetJobId =
      (typeof queue?.jobId === "string" && queue.jobId) ||
      allJobs[0]?.id ||
      null;
  }

  // 1. 发现与来源抓取记录
  const compSearches = (store.searches(competitionId) as any[]).map((s) => ({
    scope: "competition" as const,
    query: String(s.query),
    searchedAt: String(s.searched_at),
    error: s.error ? String(s.error) : null,
  }));
  const globalSearches = (store.searches(null) as any[])
    .filter((s) => {
      const text = String(s.results || "");
      return text.includes(comp.url) || text.includes(comp.title.slice(0, 24));
    })
    .slice(-10)
    .map((s) => ({
      scope: "global" as const,
      query: String(s.query),
      searchedAt: String(s.searched_at),
      error: s.error ? String(s.error) : null,
    }));

  const sourceAttempts = (store.sourceAttempts(competitionId) as any[]).map(
    (a) => ({
      url: String(a.url),
      kind: String(a.kind),
      attemptedAt: String(a.attempted_at),
      error: a.error ? String(a.error) : null,
    }),
  );

  // 2. 审核记录
  const reviewHistory = store.queueReviewHistory(competitionId) as Record<
    string,
    unknown
  >[];
  const currentReview = queue
    ? {
        decision: queue.reviewStatus,
        reason: queue.reviewReason ?? null,
        sourceUrl: queue.reviewSourceUrl ?? null,
        quote: queue.reviewQuote ?? null,
        deadline: queue.reviewDeadline ?? null,
        reviewer: queue.reviewer ?? null,
        reviewedAt: queue.reviewedAt ?? null,
      }
    : reviewHistory[0] || null;

  // 3. 研究证据与规则档案
  const evidence = store.evidence(competitionId).map((e) => ({
    id: e.id,
    kind: e.kind,
    url: e.url,
    title: e.title,
    fetchedAt: e.fetchedAt,
    chars: e.text.length,
    excerpt: e.text.slice(0, 280),
  }));

  // 4. 制作、验收与成品 SHA256
  let jobRecord: Record<string, unknown> | null = null;
  let view: JobView | null = null;
  const concepts: Record<string, unknown>[] = [];
  let plan: Record<string, unknown> | null = null;
  let progressHistory: Record<string, unknown>[] = [];
  const finalFiles: FileProvenance[] = [];
  let artifacts: Record<string, unknown>[] = [];

  if (targetJobId) {
    const job = store.job(targetJobId);
    jobRecord = job as unknown as Record<string, unknown>;
    view = await loadJobView(dataDir, targetJobId);
    artifacts = store.artifacts(targetJobId) as Record<string, unknown>[];

    const jobDir = join(dataDir, "jobs", targetJobId);
    plan = await readJsonSafe(join(jobDir, "plan.json"));
    progressHistory = await readJsonlSafe(join(jobDir, "progress.jsonl"));

    for (let i = 1; i <= 5; i++) {
      const c = await readJsonSafe(join(jobDir, `concept-${i}.json`));
      if (c) concepts.push({ branch: i, ...c });
    }

    const seenPaths = new Set<string>();
    for (const p of walkFiles(join(jobDir, "final"))) {
      if (!seenPaths.has(p)) {
        seenPaths.add(p);
        finalFiles.push(fileProvenance(p));
      }
    }
    for (const d of view.deliverables) {
      for (const p of d.artifactPaths) {
        if (!seenPaths.has(p)) {
          seenPaths.add(p);
          finalFiles.push(fileProvenance(p));
        }
      }
    }
    if (existsSync(jobDir)) {
      for (const name of readdirSync(jobDir)) {
        if (name.endsWith(".zip") && /提交包|final|submission/i.test(name)) {
          const p = join(jobDir, name);
          if (!seenPaths.has(p)) {
            seenPaths.add(p);
            finalFiles.push(fileProvenance(p));
          }
        }
      }
    }
  }

  // 5. 交付回执与浏览器逐步操作轨迹
  const rawDeliveries = store.deliveriesByCompetition(competitionId);
  const deliveryRecords: DeliveryTraceBundle[] = [];
  for (const receipt of rawDeliveries) {
    const recJobId = String(receipt.jobId || targetJobId || "");
    const recId = String(receipt.id || "");
    const candidateTrace =
      recJobId && recId
        ? join(dataDir, "jobs", recJobId, "deliveries", recId, "trace.jsonl")
        : "";
    const hasTrace = Boolean(candidateTrace && existsSync(candidateTrace));
    const steps = hasTrace ? await readJsonlSafe(candidateTrace) : [];
    deliveryRecords.push({
      receipt,
      tracePath: hasTrace ? candidateTrace : null,
      steps,
    });
  }

  // 6. 审计事件与统一时间线
  const auditEvents = store.auditEvents({
    competitionId,
    jobId: targetJobId || undefined,
    limit: 300,
  });

  const timeline: TimelineEntry[] = [];
  timeline.push({
    at: String(comp.created_at),
    stage: "discovery",
    event: "competition_discovered",
    status: "ok",
    summary: `收录赛事《${comp.title}》(${comp.url})`,
    ref: comp.url,
  });
  for (const s of [...globalSearches, ...compSearches]) {
    timeline.push({
      at: s.searchedAt,
      stage: s.scope === "global" ? "discovery" : "research",
      event: s.scope === "global" ? "search_discovery" : "search_research",
      status: s.error ? "failed" : "ok",
      summary: `搜索「${s.query}」${s.error ? `（失败：${s.error}）` : ""}`,
    });
  }
  for (const r of reviewHistory) {
    timeline.push({
      at: String(r.reviewedAt || r.reviewed_at || ""),
      stage: "screening",
      event: "queue_review",
      status: String(r.decision || "unknown"),
      summary: `审核结论 ${r.decision}（截止 ${r.deadline || "未知"}）：${String(r.reason || "").slice(0, 140)}`,
      ref: r.sourceUrl ? String(r.sourceUrl) : undefined,
    });
  }
  for (const ev of evidence) {
    timeline.push({
      at: ev.fetchedAt,
      stage: "research",
      event: `evidence_${ev.kind}`,
      status: "ok",
      summary: `入库来源[${ev.kind}]《${ev.title.slice(0, 50)}》（${ev.chars} 字）`,
      ref: ev.url,
    });
  }
  for (const p of progressHistory) {
    timeline.push({
      at: String(p.at || ""),
      stage: "production",
      event: String(p.stage || "progress"),
      status: "info",
      summary: `${p.action || ""}${p.taskId ? ` [${p.taskId}]` : ""}${p.round ? ` 第${p.round}/${p.maxRounds ?? "?"}轮` : ""}`,
    });
  }
  for (const d of deliveryRecords) {
    const r = d.receipt;
    timeline.push({
      at: String(r.createdAt || ""),
      stage: "delivery",
      event: `deliver_${r.channel || "unknown"}`,
      status: String(r.status || "unknown"),
      summary: `${r.channel} -> ${r.target}：${String(r.summary || "").slice(0, 140)}`,
      ref: d.tracePath || (r.previewPath ? String(r.previewPath) : undefined),
    });
  }
  for (const a of auditEvents) {
    const stage: TimelineEntry["stage"] =
      a.stage === "discovery" ||
      a.stage === "screening" ||
      a.stage === "research" ||
      a.stage === "auth" ||
      a.stage === "production" ||
      a.stage === "delivery"
        ? a.stage
        : "audit";
    timeline.push({
      at: a.createdAt,
      stage,
      event: a.event,
      status: a.status,
      summary:
        typeof a.detail.summary === "string"
          ? a.detail.summary
          : JSON.stringify(a.detail).slice(0, 160),
    });
  }
  timeline.sort((a, b) => a.at.localeCompare(b.at));

  return {
    generatedAt: new Date().toISOString(),
    resolvedFrom: { input: idOrPrefix, ...resolved },
    competition: {
      id: comp.id,
      title: comp.title,
      url: comp.url,
      createdAt: comp.created_at,
      queue,
    },
    discovery: {
      matchedSearches: [...globalSearches, ...compSearches],
      sourceAttempts,
    },
    screening: {
      current: currentReview,
      history: reviewHistory,
    },
    research: {
      evidenceCount: evidence.length,
      evidence,
      brief: comp.brief,
    },
    production: {
      jobId: targetJobId,
      allJobs: allJobs.map((j) => ({
        id: j.id,
        kind: j.kind,
        state: j.state,
        calls: j.calls,
        maxCalls: j.maxCalls,
        error: j.error,
        createdAt: j.createdAt,
        updatedAt: j.updatedAt,
      })),
      job: jobRecord,
      view,
      concepts,
      plan,
      progressHistory,
      finalFiles,
      artifacts,
    },
    delivery: {
      count: deliveryRecords.length,
      records: deliveryRecords,
    },
    auditEvents,
    timeline,
  };
}

/** 将全链路溯源 JSON 渲染为便于人工审阅的 Markdown 报告。 */
export function formatLineageMarkdown(lineage: CompetitionLineage): string {
  const lines: string[] = [];
  const c = lineage.competition;
  lines.push(`# 全链路溯源报告：${c.title}`);
  lines.push("");
  lines.push(`- **生成时间**：${lineage.generatedAt}`);
  lines.push(`- **赛事 ID**：\`${c.id}\``);
  lines.push(`- **公告地址**：${c.url}`);
  lines.push(`- **任务 ID**：${lineage.production.jobId ? `\`${lineage.production.jobId}\`` : "暂无"}`);
  if (c.queue) {
    lines.push(
      `- **队列与审核状态**：\`${c.queue.state}\` / \`${c.queue.reviewStatus}\`${c.queue.reviewDeadline ? `（截止 ${c.queue.reviewDeadline}）` : ""}`,
    );
  }
  lines.push("");

  lines.push("## 1. 发现与来源抓取");
  lines.push(`- 关联搜索记录：${lineage.discovery.matchedSearches.length} 条`);
  for (const s of lineage.discovery.matchedSearches.slice(0, 10)) {
    lines.push(
      `  - [${s.searchedAt}] (${s.scope}) \`${s.query}\`${s.error ? ` — 错误：${s.error}` : ""}`,
    );
  }
  lines.push(`- 页面/附件抓取尝试：${lineage.discovery.sourceAttempts.length} 次`);
  for (const a of lineage.discovery.sourceAttempts.slice(0, 15)) {
    lines.push(
      `  - [${a.attemptedAt}] [${a.kind}] ${a.url}${a.error ? ` — **失败**：${a.error}` : " — 成功"}`,
    );
  }
  lines.push("");

  lines.push("## 2. 资格审核溯源");
  if (lineage.screening.current) {
    const r = lineage.screening.current;
    lines.push(`- 当前结论：**${r.decision}**（审核者：${r.reviewer || "未知"}）`);
    if (r.deadline) lines.push(`- 识别截止日期：${r.deadline}`);
    if (r.reason) lines.push(`- 判断理由：${r.reason}`);
    if (r.sourceUrl) lines.push(`- 引证来源：${r.sourceUrl}`);
    if (r.quote) lines.push(`- 原文引用：> ${r.quote}`);
  } else {
    lines.push("- 尚无审核记录");
  }
  lines.push("");

  lines.push("## 3. 研究证据与规则抽取");
  lines.push(`- 入库证据：${lineage.research.evidenceCount} 份`);
  for (const ev of lineage.research.evidence.slice(0, 15)) {
    lines.push(
      `  - [${ev.kind}] 《${ev.title}》（${ev.chars} 字）— ${ev.url}`,
    );
  }
  if (lineage.research.brief) {
    const b = lineage.research.brief as any;
    lines.push(`- 规则届次：${b.edition || "未注明"} | 截止：${b.deadline || "未注明"}`);
    if (Array.isArray(b.deliverables)) {
      lines.push(`- 交付物要求：${b.deliverables.length} 项`);
      for (const d of b.deliverables) {
        lines.push(
          `  - ${d.type}（格式：${(d.formats || []).join("/") || "未明确"}；提交：${d.submission || "未明确"}）`,
        );
      }
    }
  }
  lines.push("");

  lines.push("## 4. 制作、验收与成品校验（SHA256）");
  if (lineage.production.job) {
    const j = lineage.production.job as any;
    lines.push(
      `- 任务状态：**${j.state}** | 预算消耗：${j.calls}/${j.maxCalls}${j.error ? ` | 错误：${j.error}` : ""}`,
    );
  }
  if (lineage.production.view) {
    const v = lineage.production.view;
    lines.push(
      `- 验收统计：通过 ${v.quality.passedChecks} / 失败 ${v.quality.failedChecks} / 未核实 ${v.quality.unverifiedChecks} | 制作尝试 ${v.quality.savedAttempts} 轮（返工 ${v.quality.reworkAttempts} 轮）`,
    );
    if (v.modelMetrics) {
      lines.push(
        `- 模型调用：${v.modelMetrics.calls} 次调用 / ${v.modelMetrics.attempts} 次请求（成功 ${v.modelMetrics.success}，失败 ${v.modelMetrics.failure}），累计耗时 ${(v.modelMetrics.durationMs / 1000).toFixed(1)}s`,
      );
    }
    if (v.rounds.length) {
      lines.push("- 逐轮评审与验收：");
      for (const rd of v.rounds) {
        lines.push(
          `  - 任务 \`${rd.taskId}\` 第 ${rd.round} 轮：**${rd.review}**${rd.issues.length ? `（问题：${rd.issues.slice(0, 3).join("；")}）` : ""}`,
        );
      }
    }
  }
  if (lineage.production.finalFiles.length) {
    lines.push("- 最终成品文件与完整性哈希：");
    for (const f of lineage.production.finalFiles) {
      lines.push(
        `  - \`${f.name}\` | ${f.exists ? `${f.bytes} B` : "缺失"} | SHA256: \`${f.sha256?.slice(0, 16) || "N/A"}\` | \`${f.path}\``,
      );
    }
  }
  lines.push("");

  lines.push("## 5. 登录、报名与交付提交溯源");
  if (!lineage.delivery.records.length) {
    lines.push("- 暂无交付回执记录");
  } else {
    for (const d of lineage.delivery.records) {
      const r = d.receipt as any;
      lines.push(
        `- **[${r.createdAt}] ${r.channel} | 状态：${r.status}** -> ${r.target}`,
      );
      lines.push(`  - 摘要：${r.summary}`);
      if (r.finalUrl) lines.push(`  - 最终页：${r.finalUrl}`);
      if (r.messageId) lines.push(`  - Message-ID：\`${r.messageId}\``);
      if (r.humanReason) lines.push(`  - 人工门禁原因：\`${r.humanReason}\``);
      if (d.tracePath) {
        lines.push(`  - 操作轨迹文件：\`${d.tracePath}\`（共 ${d.steps.length} 步）`);
        for (const st of d.steps.slice(0, 25)) {
          const act = (st.action as any) || {};
          lines.push(
            `    - Step ${st.step}: \`${act.action || "?"}\` (${st.ok ? "OK" : "ERR"}) ${st.note || ""}${st.screenshotPath ? ` [截图: ${st.screenshotPath}]` : ""}`,
          );
        }
      }
    }
  }
  lines.push("");

  lines.push(`## 6. 全流程时间线（共 ${lineage.timeline.length} 条）`);
  for (const t of lineage.timeline.slice(-60)) {
    lines.push(`- \`${t.at}\` **[${t.stage}/${t.event}]** (${t.status}) ${t.summary}`);
  }
  lines.push("");
  return lines.join("\n");
}

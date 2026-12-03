/**
 * 作品制作的中心调度入口：规划 → 仿真与主任务分层制作 → 验收复核 → 打包与最终提交包汇总。
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { AppConfig } from "../../core/config.js";
import { executionSettings, qualitySettings } from "../../core/config.js";
import { parseJSON } from "../../core/gateway.js";
import {
  assertJobCanRun,
  controlledGateway,
  isJobControlError,
} from "../../core/job-control.js";
import { coveredByProfile, profileEntries } from "../../core/profile.js";
import type { Store } from "../../core/store.js";
import type { Brief, ModelGateway } from "../../core/types.js";
import { modelLabel } from "../../agents/models.js";
import {
  checkDelivery,
  measureArtifact,
  missingNamingParts,
} from "../../artifacts/delivery-checks.js";
import {
  generateAndRunSimulation,
  needsSimulation,
} from "../../artifacts/simulation.js";
import { discoverFormats } from "../formats.js";
import {
  attachSimulationToSpec,
  createProjectSpec,
  extractPrimaryDigest,
} from "../project-spec.js";
import {
  Guard,
  Idea,
  budgetError,
  contents,
  record,
  type DeliverableResult,
} from "../shared.js";
import {
  atomicWriteJson,
  checkTaskReceipt,
  createTaskReceipt,
} from "../task-receipts.js";
import { buildFinalBundle, buildPackages } from "./package.js";
import { acceptanceAssignments, planWork, type PlanTask } from "./plan.js";
import { runTask } from "./run-task.js";
import {
  Original,
  announce,
  fatal,
  jobDir,
  message,
  selectActiveDeliverables,
  taskInputContext,
  type Ctx,
  type TaskResult,
} from "./shared.js";
import { formBlanks } from "./verify.js";

export {
  strategyPrompt,
  deliveryFormat,
  artifactKinds,
  kindFormats,
  executors,
  selectActiveDeliverables,
  requestedFormats,
  mergeRequests,
  maxRounds,
  type ArtifactKind,
  type TaskResult,
} from "./shared.js";
export {
  PlanTask,
  PlanPackage,
  Plan,
  acceptanceAssignments,
  planProblems,
  planWork,
  type PlanRecord,
} from "./plan.js";
export { targetLength, longDocumentChars } from "./produce.js";
export { splitClauses, type Verdict } from "./verify.js";
export { runTask } from "./run-task.js";

const Progress = z.record(z.string(), z.any());

/** 规划 → 制作与验收 → 打包；只有输入和产物收据均匹配才复用已完成任务。 */
export async function runOrchestration(
  cfg: AppConfig,
  store: Store,
  gateway: ModelGateway,
  input: {
    jobId: string;
    competitionId: string;
    idea: Idea | null;
    selection?: unknown;
  },
) {
  const { jobId, competitionId, idea } = input;
  assertJobCanRun(store, jobId);
  gateway = controlledGateway(store, jobId, gateway);
  const c = store.competition(competitionId);
  const rawBrief = c.brief as Brief;
  const scoped = selectActiveDeliverables(rawBrief);
  const brief = scoped.brief;
  let evidence = contents(store, competitionId);
  const gaps: string[] = [
    ...scoped.skipped,
    ...brief.missing,
    ...(brief.research?.missing || []),
  ];
  let sourceText: string | null = null;
  if (
    brief.deliverables.some((d) => /translation|翻译|译文|译稿/i.test(d.type))
  ) {
    try {
      const original = Original.parse(
        parseJSON(
          await gateway.generate(
            "writer",
            `${Guard}\n从给定资料中寻找比赛指定要翻译的原文。仅输出 JSON {"url":null或来源URL,"text":null或原文,"reason":"说明"}；来源资料里没有时返回 null。来源 ${JSON.stringify(evidence)}`,
          ),
        ),
      );
      if (original.text) sourceText = original.text;
    } catch (e) {
      if (isJobControlError(e) || fatal(message(e))) throw e;
      throw Error(
        `无法确认比赛指定的翻译原文：${message(e)}；没有原文不能生成译文`,
      );
    }
    if (!sourceText)
      throw Error(
        "资料中没有找到比赛指定的翻译原文；请用 compete materials 导入原文后重试，系统不会编造原文或译文",
      );
  }
  // 公告没写格式时先搜索并核对官方要求；核对通过的格式写进赛事档案，作品才能成为投稿件。
  const formatSearch = await discoverFormats(cfg, store, gateway, {
    jobId,
    competitionId,
    title: c.title,
    brief,
  });
  evidence = contents(store, competitionId);
  // 官方格式不明确就不能靠猜生成作品：直接失败，要求补充官方要求。
  if (formatSearch.unresolved.length)
    throw Error(
      formatSearch.unresolved
        .map(
          (i) =>
            `「${brief.deliverables[i]?.type}」的提交文件格式未核实：公告和已抓取页面（${formatSearch.queries.join("；")}）都没有写明。请用 compete materials 导入官方通知或附件后重试`,
        )
        .join("；"),
    );
  for (const r of formatSearch.resolved)
    gaps.push(
      `已从官方资料核实「${brief.deliverables[r.deliverable]?.type}」的格式：${r.formats.join("/")}（${r.url}）`,
    );
  const planned = await planWork(cfg, store, gateway, {
    jobId,
    brief,
    idea,
    evidence,
    hasSource: !!sourceText,
    selection: input.selection,
  });
  gaps.push(...planned.gaps);
  const inputContext: Record<string, unknown> = {
    policy: 10, // 轻量创作 brief 与正常质量评审；不误复用旧合同缓存。
    profile: profileEntries(cfg.profile),
    brief,
    idea,
    evidence,
    sourceText,
    selection: input.selection,
    plan: planned.plan,
    prompts: cfg.prompts,
  };
  const ctx: Ctx = {
    cfg,
    store,
    gateway,
    jobId,
    competitionTitle: c.title,
    brief,
    idea,
    evidence,
    sourceText,
    plan: planned.plan,
    inputContext,
    selection: input.selection,
    images: {},
    projectSpec: createProjectSpec(brief, idea),
  };
  const specPath = join(jobDir(ctx), "project-spec.json");
  // 工科/算法/创客/商业计划类赛事：先运行隔离数值仿真沙箱，产出可复现指标和高清科研图表，注入单一事实源。
  if (
    qualitySettings(cfg).simulation &&
    needsSimulation(brief, idea) &&
    planned.plan.tasks.some((t) => t.kind === "document" || t.kind === "slides")
  ) {
    const simDir = join(jobDir(ctx), "simulation");
    const simReportPath = join(simDir, "simulation-report.json");
    try {
      let sim: Awaited<ReturnType<typeof generateAndRunSimulation>> | null = null;
      try {
        const cachedSim = JSON.parse(await readFile(simReportPath, "utf8"));
        if (cachedSim?.output?.metrics?.length && Array.isArray(cachedSim.charts))
          sim = cachedSim;
      } catch {
        // 尚无缓存仿真结果，正常执行。
      }
      if (!sim) {
        await announce(ctx, {
          stage: "simulation",
          action: "运行数值仿真沙箱并生成可复现定量指标与图表",
        });
        sim = await generateAndRunSimulation(
          gateway,
          {
            brief,
            idea,
            evidenceSummary: evidence
              .slice(0, 4)
              .map((e) => `${e.title}: ${e.text.slice(0, 600)}`)
              .join("\n"),
          },
          simDir,
        );
        store.artifact(jobId, "simulation", sim.reportPath, modelLabel(cfg, "writer"));
      }
      ctx.projectSpec = attachSimulationToSpec(ctx.projectSpec!, sim);
      for (const ch of sim.charts)
        ctx.images[ch.id] = { path: ch.path, title: ch.title, caption: ch.caption };
    } catch (e) {
      if (isJobControlError(e) || budgetError(e)) throw e;
      await record(
        cfg,
        store,
        jobId,
        "simulation-error.json",
        { error: message(e), continued: true },
        null,
      ).catch(() => {});
    }
  }
  await atomicWriteJson(specPath, ctx.projectSpec);
  const progressPath = join(jobDir(ctx), "orchestration.json");
  let progress: Record<string, TaskResult> = {};
  try {
    progress = Progress.parse(
      JSON.parse(await readFile(progressPath, "utf8")),
    ) as Record<string, TaskResult>;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const results: TaskResult[] = [];
  const resumeChecks: { id: string; reused: boolean; reason?: string }[] = [];
  const isPrimaryDoc = (t: PlanTask) =>
    t.kind === "document" &&
    !brief.deliverables[t.deliverable]?.official_template &&
    !/承诺书|声明|报名表|信息表|汇总表|分工/.test(t.title);
  // 执行分层：图片先行（供文档/PPT 嵌入）→ 主文档定稿（沉淀单一事实源）→ PPT/软件/附表对齐主文档。
  const ordered = [
    ...planned.plan.tasks.filter((t) => t.kind === "image"),
    ...planned.plan.tasks.filter((t) => isPrimaryDoc(t)),
    ...planned.plan.tasks.filter((t) => t.kind !== "image" && !isPrimaryDoc(t)),
  ];
  for (const task of ordered) {
    const prior = progress[task.id];
    const perTaskCtx = taskInputContext(cfg, inputContext, task);
    const checked = await checkTaskReceipt(
      prior?.receipt,
      task,
      perTaskCtx,
      prior?.artifactPaths || [],
      jobDir(ctx),
    );
    // 只有“文件收据有效 + 评审通过 + 关键检查无失败（允许无法程序化计数的人工确认项为 unverified）”的结果才能复用；其余一律重做。
    const reusable =
      checked.valid &&
      Array.isArray(prior?.checks) &&
      prior.id === task.id &&
      prior.status === "submission" &&
      prior.review?.pass === true &&
      prior.artifactPaths.length > 0 &&
      prior.checks.some((c) => c.id === "format") &&
      prior.checks.some((c) => c.id === "content" && c.status === "passed") &&
      acceptanceAssignments(task).every(
        (a) =>
          a.checks.length &&
          a.checks.every((kind) =>
            prior.checks.some(
              (c) =>
                c.id === `criterion-${a.criterion}-${kind}` &&
                (kind === "file" ? c.status !== "failed" : c.status === "passed"),
            ),
          ),
      ) &&
      prior.checks.every((c) => c.status !== "failed");
    if (reusable)
      await announce(ctx, {
        stage: "resume",
        action: `${task.title}：输入与产物完整，复用已完成结果`,
        taskId: task.id,
        round: prior.rounds,
        maxRounds: executionSettings(cfg).productionRounds,
      });
    const result = reusable ? prior : await runTask(ctx, task);
    if (
      task.kind === "image" &&
      result.status === "submission" &&
      result.artifactPaths[0]
    )
      ctx.images[task.id] = {
        path: result.artifactPaths[0],
        title: task.title,
        caption: task.instructions.slice(0, 120),
      };
    if (
      isPrimaryDoc(task) &&
      !ctx.projectSpec?.primaryWork &&
      result.status === "submission" &&
      result.artifactPaths[0]
    ) {
      try {
        const { readSource } = await import("../../competition/sources.js");
        const body = await readSource(result.artifactPaths[0]);
        if (body.trim()) {
          ctx.projectSpec!.primaryWork = extractPrimaryDigest(
            task.id,
            result.workTitle || task.title,
            body,
          );
          await atomicWriteJson(specPath, ctx.projectSpec);
        }
      } catch {
        // 读取主文档摘要失败不阻断交付。
      }
    }
    if (!reusable)
      result.receipt = await createTaskReceipt(
        task,
        perTaskCtx,
        result.artifactPaths,
        jobDir(ctx),
      );
    results.push(result);
    resumeChecks.push({
      id: task.id,
      reused: reusable,
      ...(!reusable ? { reason: checked.reason || "验收记录不完整" } : {}),
    });
    progress[task.id] = result;
    await atomicWriteJson(progressPath, progress);
  }
  // 执行顺序为了图片先行而调整过，结果仍按计划顺序输出。
  results.sort(
    (a, b) =>
      planned.plan.tasks.findIndex((t) => t.id === a.id) -
      planned.plan.tasks.findIndex((t) => t.id === b.id),
  );
  await record(cfg, store, jobId, "resume-checks.json", resumeChecks, null);
  const packages = await buildPackages(ctx, planned.plan, results);
  const packaged = new Set(planned.plan.packages.flatMap((p) => p.includes));
  const requirements = [];
  for (const [index, item] of brief.deliverables.entries()) {
    const final = [
      ...results.filter((r) => r.deliverable === index && !packaged.has(r.id)),
      ...packages.filter((p) => p.deliverable === index),
    ];
    const paths = final
      .filter((r) => r.status === "submission")
      .flatMap((r) => r.artifactPaths);
    const metrics = await Promise.all(paths.map(measureArtifact));
    const pkg = planned.plan.packages.find((p) => p.deliverable === index);
    const checks = formBlanks(
      item,
      checkDelivery(item, metrics, {
        name: cfg.profile?.name,
        school: cfg.profile?.school,
        college: cfg.profile?.college,
        teamName: cfg.profile?.teamName,
        advisor: cfg.profile?.advisor,
        studentId: cfg.profile?.studentId,
        workTitle: pkg
          ? ctx.idea?.title || pkg.name.replace(/\.zip$/i, "")
          : final
              .map((r) => ("workTitle" in r ? (r.workTitle as string) : ""))
              .find(Boolean),
      }),
    );
    const issues = checks
      .filter((c) => c.status === "failed")
      .map((c) => `${item.type}：${c.requirement} — ${c.details.join("；")}`);
    // 实测不符合交付规则（格式、数量、命名、附件、字数）就不算完成。
    if (issues.length) throw Error(`交付要求未满足：${issues.join("；")}`);
    // 程序无法自动核对的规则不冒充通过，也不让合格作品作废：逐条列给用户终审。
    gaps.push(
      ...checks
        .filter((c) => c.status === "unverified")
        .map((c) => `${item.type} 需人工终审：${c.requirement} — ${c.details.join("；")}`),
    );
    for (const r of final)
      r.checks = [
        ...(r.checks || []).filter((c) => !c.id.startsWith("delivery-")),
        ...checks.map((c) => ({ ...c, id: `delivery-${c.id}` })),
      ];
    const sources = (brief.citations || []).filter(
      (c) =>
        new RegExp(`^deliverables(?:\\.${index}|\\[${index}\\])(?:\\.|$)`).test(
          c.field,
        ) &&
        c.quote.trim().length > 0 &&
        evidence.some(
          (e) =>
            e.url === c.url &&
            e.text.replace(/\s+/g, " ").includes(c.quote.replace(/\s+/g, " ")),
        ),
    );
    requirements.push({
      deliverable: index,
      type: item.type,
      paths,
      checks,
      metrics,
      sources,
    });
  }
  await record(cfg, store, jobId, "requirements.json", requirements, null);
  await atomicWriteJson(progressPath, progress);
  const outputs = [
    ...results.filter((r) => !packaged.has(r.id)).flatMap((r) => r.artifactPaths),
    ...packages.flatMap((p) => p.artifactPaths),
  ];
  // 待补资料按用户资料过滤：已经能由用户资料回答的条目不再索要。
  const requests = results
    .filter((r) => r.needsInput?.length)
    .map((r) => ({
      title: r.title,
      items: r.needsInput!.filter((x) => !coveredByProfile(x, cfg.profile)),
    }))
    .filter((r) => r.items.length);
  // 规划阶段识别出、且确实需要用户本人决定或提供的事项（组别、赛区、签字盖章、
  // 缺失的官方规则）也要交回用户，否则作品看起来完成了，用户却不知道还有硬性缺口。
  // 只收“缺失/待定”类叙述，避免把规划自己的执行说明也当成用户的待办。
  const needsUser = (n: string) =>
    // “未提供模板/命名规则”这类规划已自行合理处理，不必再问你；只收真正的硬缺口。
    /尚未解决|未显示|未包含|未给出|无法核对|无法确定|需由|需用户|需人工|由用户|请用户|待用户|选哪个|需选择|需确认|空缺|留空待|签字|盖章/.test(
      n,
    ) &&
    // 命名规则缺失时系统已按可识别文件名交付，不重复索要。
    !/未提供.{0,8}(?:模板|命名规则)/.test(n) &&
    !coveredByProfile(n, cfg.profile);
  const planningNotes = planned.plan.notes.filter(needsUser);
  if (planningNotes.length)
    requests.unshift({ title: "只有你能确认的事项", items: planningNotes });
  // 命名规则缺的字段精确列出来，而不是笼统地让用户“自己命名”。
  const namingRequests = brief.deliverables.flatMap((item) => {
    const missing = missingNamingParts(item.naming, {
      name: cfg.profile?.name,
      school: cfg.profile?.school,
      college: cfg.profile?.college,
      teamName: cfg.profile?.teamName,
      advisor: cfg.profile?.advisor,
      studentId: cfg.profile?.studentId,
    });
    return missing.length
      ? [
          {
            title: "文件命名",
            items: [
              `「${item.type}」的命名规则「${item.naming}」还需要：${missing.join("、")}。在“用户资料”里补充后重新生成，系统会自动改成要求的文件名；也可以手动重命名提交`,
            ],
          },
        ]
      : [];
  });
  if (namingRequests.length)
    requests.unshift({
      title: "文件命名",
      items: namingRequests.flatMap((r) => r.items),
    });
  if (requests.length) {
    const text = `# 需要你提供的资料\n\n以下事项只有你能提供或确认，模型无法核实，所以没有写进作品。作品正文是不依赖这些资料的完整成稿；补齐后可以自行加入，或把资料提供给系统后重新生成。\n\n${requests.map((r) => `## ${r.title}\n\n${r.items.map((x) => `- [ ] ${x}`).join("\n")}`).join("\n\n")}\n`;
    outputs.push(
      await record(cfg, store, jobId, "需要你提供的资料.md", text, null),
    );
  }
  // 全部任务完成后，把所有要交付的文件复制到 final/ 并汇总成一个最终提交包，放在输出列表最前面。
  const finalBundle = await buildFinalBundle(ctx, results, packages, packaged);
  outputs.unshift(finalBundle.path, ...finalBundle.files);
  for (const r of [...results, ...packages]) gaps.push(...r.gaps);
  const deliverables: DeliverableResult[] = [...results, ...packages];
  for (const result of deliverables)
    for (const path of result.artifactPaths)
      store.artifact(jobId, result.status, path, null);
  const manifestPath = await record(
    cfg,
    store,
    jobId,
    "deliverables.json",
    {
      competition: c.title,
      requirementsPath: "requirements.json",
      plan: {
        source: planned.source,
        tasks: planned.plan.tasks,
        packages: planned.plan.packages,
        notes: planned.plan.notes,
      },
      deliverables,
    },
    null,
  );
  return { outputs, gaps: [...new Set(gaps)], deliverables, manifestPath };
}

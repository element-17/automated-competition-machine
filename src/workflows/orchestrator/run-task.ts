/**
 * 单任务闭环：制作 → 文件/浏览器/内容/版面验收 → 带意见返工与冲奖精修。
 */
import { mkdir, readdir, readFile, rename } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { z } from "zod";
import { executionSettings, qualitySettings } from "../../core/config.js";
import { isJobControlError } from "../../core/job-control.js";
import type { BrowserReport } from "../../artifacts/browser-checks.js";
import {
  checkDelivery,
  fixedFileName,
  measureArtifact,
  requiredDocumentImages,
  resolveFileName,
  type RequirementCheck,
} from "../../artifacts/delivery-checks.js";
import { checkLayout } from "../../artifacts/layout-check.js";
import { buildPolishFeedback, detectAiCliches } from "../judge-rubric.js";
import { auditTextReuse } from "../reuse-audit.js";
import { budgetError, record, type DeliverableStatus } from "../shared.js";
import { atomicWriteJson, checkTaskReceipt, createTaskReceipt } from "../task-receipts.js";
import { criteriaFor, type PlanTask } from "./plan.js";
import { produce } from "./produce.js";
import { referenceDraft, requiresHumanOriginal, writeRiskNote } from "./produce-template.js";
import {
  Blocked,
  announce,
  executors,
  fatal,
  jobDir,
  mergeRequests,
  message,
  normFormat,
  taskInputContext,
  taskKey,
  type Attempt,
  type Ctx,
  type TaskResult,
} from "./shared.js";
import {
  RoundRecord,
  acceptanceChecks,
  attemptTitle,
  browserVerify,
  checkedCriteria,
  criterionIssues,
  fileAcceptanceChecks,
  formBlanks,
  plannedFileName,
  verify,
  type Verdict,
} from "./verify.js";

/** 制作 → 验收 → 带意见返工；任何一轮失败或验收不通过都直接抛错，交给上层记录并停止。 */
export async function runTask(ctx: Ctx, task: PlanTask): Promise<TaskResult> {
  const item = ctx.brief.deliverables[task.deliverable];
  const rounds = executionSettings(ctx.cfg).productionRounds;
  const base = {
    id: task.id,
    deliverable: task.deliverable,
    title: task.title,
    kind: task.kind,
    format: task.format,
    executor: executors[task.kind],
    type: item?.type || task.title,
    requestedFormats: item?.formats || [],
  };
  let currentBrowser: BrowserReport | undefined;
  const done = (
    status: DeliverableStatus,
    attempt: Attempt,
    review: Verdict | null,
    roundsDone: number,
    gaps: string[],
    requirements: RequirementCheck[] = [],
  ): TaskResult => {
    const checks = [
      ...acceptanceChecks(ctx, task, review, currentBrowser),
      ...requirements,
    ];
    // failed 是明确的缺陷，必须阻塞；unverified 只说明这一项无法自动核对
    // （例如规划自拟的自然语言标准），它不构成作品不合格，交由人工终审并记录。
    const failed = checks.filter((c) => c.status === "failed");
    if (status === "submission" && failed.length)
      throw Error(
        `${task.title} 未通过验收：${failed
          .flatMap((c) => (c.details.length ? c.details : [c.id]))
          .join("；")}`,
      );
    const unverified = checks.filter((c) => c.status === "unverified");
    return {
      ...base,
      status,
      artifactPaths: attempt.paths,
      workTitle: attemptTitle(attempt),
      review,
      rounds: roundsDone,
      checks,
      needsInput: mergeRequests([
        ...(attempt.needsInput || []),
        ...(review?.needs_input || []),
      ]),
      gaps: [
        ...new Set([
          ...attempt.notes,
          ...gaps,
          ...unverified.flatMap((c) =>
            (c.details.length ? c.details : [`${c.id} 未自动核实`]).map(
              (d) => `${c.id} 需人工终审：${d}`,
            ),
          ),
          ...checks
            .filter((c) => c.status !== "passed")
            .flatMap((c) => c.details),
        ]),
      ],
    };
  };

  let feedback: string[] = [];
  let polishUsed = 0;
  let bestPassing: {
    attempt: Attempt;
    review: Verdict;
    requirements: RequirementCheck[];
    rounds: number;
    score: number;
  } | null = null;
  let last: {
    attempt: Attempt;
    review: Verdict;
    requirements: RequirementCheck[];
  } | null = null;

  const archiveFailedRounds = async () => {
    const archiveDir = join(
      jobDir(ctx),
      "failed-attempts",
      `${taskKey(ctx, task)}-${Date.now()}`,
    );
    await mkdir(archiveDir, { recursive: true });
    const prefix = `${taskKey(ctx, task)}-r`;
    const entries = await readdir(jobDir(ctx)).catch(() => [] as string[]);
    for (const name of entries) {
      if (name.startsWith(prefix) && name.endsWith(".json")) {
        await rename(join(jobDir(ctx), name), join(archiveDir, name)).catch(
          () => {},
        );
      }
    }
  };
  // 若该任务此前已用完所有轮次且最终仍失败（最后一轮 state 存在且 review.pass === false），
  // 用户再次 resume 时重放全部失败缓存只会立刻再次失败；先把旧失败轮次归档到 failed-attempts/ 再重新执行。
  try {
    const lastStatePath = join(
      jobDir(ctx),
      `${taskKey(ctx, task)}-r${rounds}-state.json`,
    );
    const prevLast = RoundRecord.parse(
      JSON.parse(await readFile(lastStatePath, "utf8")),
    );
    if (prevLast.review && !prevLast.review.pass) await archiveFailedRounds();
  } catch {
    // 最后一轮尚无有效失败状态（正常首次运行或中途恢复），保留已有轮次缓存。
  }

  for (let round = 0; round < rounds; round++) {
    await announce(ctx, {
      stage: "production",
      action: `${task.title}：${round ? "根据验收反馈继续制作" : "制作作品"}`,
      taskId: task.id,
      round: round + 1,
      maxRounds: rounds,
    });
    const checkpointPath = join(
      jobDir(ctx),
      `${taskKey(ctx, task)}-r${round + 1}-state.json`,
    );
    let checkpoint: z.infer<typeof RoundRecord> | null = null;
    try {
      const parsed = RoundRecord.parse(
        JSON.parse(await readFile(checkpointPath, "utf8")),
      );
      if (
        (
          await checkTaskReceipt(
            parsed.receipt,
            { task, round },
            taskInputContext(ctx.cfg, ctx.inputContext as Record<string, unknown>, task),
            parsed.attempt.paths,
            jobDir(ctx),
          )
        ).valid
      )
        checkpoint = parsed;
    } catch (e) {
      if (
        (e as NodeJS.ErrnoException).code !== "ENOENT" &&
        !(e instanceof SyntaxError) &&
        !(e instanceof z.ZodError)
      )
        throw e;
    }
    let attempt: Attempt;
    try {
      attempt =
        checkpoint?.attempt || (await produce(ctx, task, round, feedback));
    } catch (e) {
      const m = message(e);
      // 图片模型拒绝某个画面是这张图的问题：下一轮改写画面描述重试，不中止整个任务。
      const refused =
        task.kind === "image" && /图片模型调用失败：HTTP 4(?!29)\d\d/.test(m);
      if (refused && round < rounds - 1) {
        feedback = [
          `图片模型拒绝了上一版画面描述（${m.slice(0, 160)}）。保留原任务的题材、核心内容、风格和全部验收要求，只调整可能引起拒绝的描述方式；不得改成无关产品图或删除必要内容，无法满足时明确失败。`,
        ];
        continue;
      }
      if (isJobControlError(e) || budgetError(m) || fatal(m)) throw e;
      // Blocked 是确定性阻塞（官方模板无法保留/无法定位字段等）：重试不可能改变结果，
      // 不空耗制作轮次。终止前生成排版参考稿（手写原件类）与风险点声明，写清差距和必办事项。
      if (e instanceof Blocked) {
        const draftPath =
          e.detail?.draftPath ||
          (requiresHumanOriginal(ctx, task)
            ? await referenceDraft(ctx, task, round, feedback).catch(() => null)
            : null);
        const notePath = await writeRiskNote(ctx, task, m, draftPath).catch(
          () => null,
        );
        if (notePath)
          ctx.store.artifact(ctx.jobId, "risk-note", notePath, null);
        await record(
          ctx.cfg,
          ctx.store,
          ctx.jobId,
          `${taskKey(ctx, task)}-risk.json`,
          { reason: m, draftPath, notePath },
          null,
        ).catch(() => {});
        throw e;
      }
      // 若此前已有完全通过验收的候选版本（当前轮只是冲奖精修），制作异常时单调回退到已通过的最佳版本，不毁掉成稿。
      if (bestPassing) {
        return done(
          "submission",
          bestPassing.attempt,
          bestPassing.review,
          bestPassing.rounds,
          [],
          bestPassing.requirements,
        );
      }
      // 返工轮里其他失败仍然交给下一轮，并保留既有评审意见不覆盖；最后一轮还失败就归档失败轮次并抛错，便于下次 resume 重新尝试。
      if (round === rounds - 1) {
        await archiveFailedRounds().catch(() => {});
        throw Error(
          `${task.title} 制作失败（第 ${round + 1}/${rounds} 轮）：${m}`,
        );
      }
      const priorFeedback = feedback.filter(
        (x) => !x.startsWith("上一次制作失败："),
      );
      feedback = [
        `上一次制作失败：${m.slice(0, 500)}（请确保输出合法 JSON 且修正该错误，同时务必继续解决以下评审意见）`,
        ...priorFeedback,
      ];
      continue;
    }

    const direct =
      ctx.plan.tasks.filter((t) => t.deliverable === task.deliverable)
        .length === 1 &&
      !ctx.plan.packages.some((p) => p.deliverable === task.deliverable);
    const namingValues = {
      name: ctx.cfg.profile?.name,
      school: ctx.cfg.profile?.school,
      college: ctx.cfg.profile?.college,
      teamName: ctx.cfg.profile?.teamName,
      advisor: ctx.cfg.profile?.advisor,
      studentId: ctx.cfg.profile?.studentId,
      workTitle: attemptTitle(attempt),
    };
    const filename = direct
      ? fixedFileName(item?.naming) ||
        resolveFileName(item?.naming, namingValues, task.format) ||
        (item?.naming ? null : plannedFileName(task))
      : plannedFileName(task);
    if (
      filename &&
      normFormat(extname(filename).slice(1)) === normFormat(task.format) &&
      attempt.paths.length === 1
    ) {
      const original = attempt.paths[0]!;
      const target = join(dirname(original), filename);
      if (target !== original) {
        await rename(original, target);
        attempt.paths = [target];
      }
    }
    if (!checkpoint) {
      checkpoint = {
        attempt,
        receipt: await createTaskReceipt(
          { task, round },
          taskInputContext(ctx.cfg, ctx.inputContext as Record<string, unknown>, task),
          attempt.paths,
          jobDir(ctx),
        ),
      };
      await atomicWriteJson(checkpointPath, checkpoint);
    }
    if (task.kind === "software") {
      currentBrowser = checkpoint.browser;
      if (!currentBrowser || currentBrowser.status === "unverified") {
        currentBrowser = await browserVerify(
          ctx,
          task,
          round,
          attempt.paths[0]!,
        );
        checkpoint.browser = currentBrowser;
        await atomicWriteJson(checkpointPath, checkpoint);
      }
    }
    const metrics = await Promise.all(attempt.paths.map(measureArtifact));
    const requirements = formBlanks(item, [
      ...(direct && item
        ? checkDelivery(item, metrics, namingValues)
        : checkDelivery(
            { ...item!, formats: [task.format], quantity: null, naming: null, limits: [], attachments: [] },
            metrics,
            namingValues,
          )),
      ...fileAcceptanceChecks(ctx, task, attempt, metrics),
    ]);
    const blanks = requirements.filter((c) => c.unit === "项字段" && c.status === "unverified");
    if (blanks.length)
      attempt.needsInput = mergeRequests([
        ...(attempt.needsInput || []),
        ...blanks.map(
          (c) =>
            `官方表格「${task.title}」中尚未填写、需要你本人补充的栏目（${c.requirement}）：${c.details.join("；")}`,
        ),
      ]);
    // 正文里留着占位的作品不是成稿，必须返工；只登记在 needs_input 的事项交给用户，不阻塞作品本身。
    const missingInput = mergeRequests(
      [...(attempt.reviewText || "").matchAll(/【待(?:补充|填写)(?:[:：]\s*([^】]*))?】/g)].map(
        (m) => (m[1] || "").trim() || "正文中的【待填写】占位",
      ),
    );
    // TEXT_REPETITION_CHECK_HOOK: keep deterministic comparison outside orchestration.
    // 匹配只作为正常内容评审的线索，不单独触发返工。
    const reuse = await auditTextReuse({
      cfg: ctx.cfg,
      store: ctx.store,
      jobId: ctx.jobId,
      taskId: task.id,
      round: round + 1,
      kind: task.kind,
      format: task.format,
      officialTemplate: item?.official_template,
      paths: attempt.paths,
      evidence: ctx.evidence,
      requiredTexts: ctx.brief.deliverables.map((d) => d.type),
    });
    // 防止纯文字 PDF/DOCX 冒充图片作品集过审：明确要求嵌入图片时按实测嵌入图片数硬核验。
    const imgReq =
      task.kind === "document" && ["pdf", "docx"].includes(task.format)
        ? requiredDocumentImages([
            task.title,
            task.instructions,
            item?.type || "",
            ...task.acceptance,
            ...(item?.limits || []),
          ])
        : null;
    const actualImages = metrics.reduce((n, m) => n + (m.imageCount || 0), 0);
    const imageGateIssues: string[] = [];
    if (imgReq && actualImages < imgReq.minimum)
      imageGateIssues.push(
        `规则「文档需实际嵌入至少 ${imgReq.minimum} 张图片」未通过：实测仅嵌入 ${actualImages} 张图片，不得以 Markdown 文字链接冒充实际图片`,
      );
    if (imgReq?.maximum && actualImages > imgReq.maximum)
      imageGateIssues.push(
        `规则「文档嵌入图片不超过 ${imgReq.maximum} 张」未通过：实测嵌入 ${actualImages} 张图片`,
      );
    const failures = [
      ...imageGateIssues,
      ...missingInput.map((x) => `缺少完成作品所需资料：${x}`),
      ...(missingInput.length
        ? [
            "以上资料本轮无法取得，正文不能留【待补充】【待填写】占位：请改写对应位置，使作品不依赖这些资料——把结果写成设计目标或验证方案、改用给定来源里已有的事实，或删去支撑不了的主张；不得编造。只有官方规则要求必须由用户本人提供的材料才保留在 needs_input。",
          ]
        : []),
      // 只有实测不符才返工；无法自动核对的规则返工也改变不了，记为待人工终审。
      ...requirements
        .filter((c) => c.status === "failed")
        .map((c) => `规则「${c.requirement}」未通过：${c.details.join("；")}`),
      ...(currentBrowser?.status === "failed"
        ? currentBrowser.issues.map((i) => `浏览器实测：${i}`)
        : []),
    ];
    if (attempt.reviewText === null)
      throw Error(`${task.title} 没有可供验收的产物内容，无法确认作品质量`);
    await announce(ctx, {
      stage: "review",
      action: `${task.title}：检查实际文件并评审本轮内容`,
      taskId: task.id,
      round: round + 1,
      maxRounds: rounds,
    });
    let review: Verdict = failures.length
      ? ({
          pass: false,
          issues: failures,
          suggestions: [],
          needs_input: [],
        } satisfies Verdict)
      : checkpoint.review ||
        (await verify(ctx, task, attempt, currentBrowser, reuse, metrics));
    // 内容结论先落盘，版面检查中断后只继续未完成的视觉验收。
    checkpoint.review = review;
    await atomicWriteJson(checkpointPath, checkpoint);
    // 内容评审通过后，再让排版 Agent 看渲染出的真实页面（支持 DOCX、PPTX 与 PDF）；版面缺陷作为阻塞问题交回返工。
    if (
      review.pass &&
      !review.visual &&
      ["docx", "pptx", "pdf"].includes(task.format) &&
      attempt.paths[0]
    ) {
      await announce(ctx, {
        stage: "review",
        action: `${task.title}：渲染文件并逐页检查版面`,
        taskId: task.id,
        round: round + 1,
        maxRounds: rounds,
      });
      const expected = criteriaFor(task, "visual");
      const layoutPath = checkpointPath.replace(/-state\.json$/, "-layout.json");
      let layout: Awaited<ReturnType<typeof checkLayout>>;
      try {
        layout = await checkLayout(ctx.gateway, attempt.paths[0], undefined, expected);
        await atomicWriteJson(layoutPath, layout);
      } catch (e) {
        if (e && typeof e === "object" && "report" in e)
          await atomicWriteJson(layoutPath, e.report);
        throw e;
      }
      if (
        !layout.complete ||
        !layout.totalPages ||
        layout.checkedPages.length !== layout.totalPages ||
        layout.failedPages.length
      )
        throw Error(`${task.title} 未完成全部页面的真实版面验收`);
      const visualCriteria = checkedCriteria(expected, layout.criteria);
      const issues = [
        ...review.issues,
        ...layout.issues,
        ...criterionIssues(visualCriteria, task),
      ];
      review = {
        ...review,
        visual: true,
        visualCriteria,
        issues,
        suggestions: [...review.suggestions, ...layout.suggestions],
        pass: review.pass && issues.length === 0,
      };
    }
    // 评审认为需要用户补充的资料汇总给用户；作品本身的缺陷必须写在 issues 里才触发返工。
    checkpoint.review = review;
    await atomicWriteJson(checkpointPath, checkpoint);
    if (review.pass) {
      const score = review.scorecard?.total;
      if (!bestPassing || (score ?? 100) >= bestPassing.score) {
        bestPassing = {
          attempt,
          review,
          requirements,
          rounds: round + 1,
          score: score ?? 100,
        };
      }
      const q = qualitySettings(ctx.cfg);
      const canPolish =
        q.rubricScoring &&
        q.polishRounds > 0 &&
        polishUsed < q.polishRounds &&
        score !== undefined &&
        score < q.minScore &&
        round < rounds - 1 &&
        !item?.official_template &&
        task.kind !== "translation";
      if (canPolish) {
        polishUsed++;
        const cliches =
          task.kind === "document" ? detectAiCliches(attempt.reviewText || "") : [];
        feedback = [
          ...buildPolishFeedback(review.scorecard!, cliches, q.minScore),
          ...review.suggestions.slice(0, 5).map((x) => `（评委建议）${x}`),
        ];
        continue;
      }
      return done(
        "submission",
        bestPassing.attempt,
        bestPassing.review,
        bestPassing.rounds,
        [],
        bestPassing.requirements,
      );
    }
    last = { attempt, review, requirements };
    feedback = review.issues.length
      ? [
          ...review.issues,
          // 返工时顺带处理评审的改进建议，让每一轮都在提升质量而不只是消除阻塞项。
          ...review.suggestions
            .slice(0, 8)
            .map(
              (x) =>
                `（改进建议，不影响通过，在不引入新问题的前提下尽量采纳）${x}`,
            ),
        ]
      : ["评审未通过但未给出具体问题，请对照验收标准全面检查"];
  }
  // 若之前已有完整通过底线与视觉验收的版本，但定向冲奖精修轮未能通过，单调回退到已通过的最佳版本。
  if (bestPassing)
    return done(
      "submission",
      bestPassing.attempt,
      bestPassing.review,
      bestPassing.rounds,
      [],
      bestPassing.requirements,
    );
  throw Error(
    `${task.title} 经 ${rounds} 轮返工仍未通过验收：${last!.review.issues.join("；")}`,
  );
}

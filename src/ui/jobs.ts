/**
 * 任务进度、验收详情与暂停/恢复/预算控制菜单。
 */
import * as p from "@clack/prompts";
import type { AppConfig } from "../core/config.js";
import { OfficialGateway } from "../core/gateway.js";
import { jobViewSummary, loadJobView } from "../core/job-view.js";
import type { Store } from "../core/store.js";
import { runAutomatic } from "../workflows/autonomous.js";
import { runJob } from "../workflows/workflow.js";
import {
  cancelled,
  checkLabels,
  deliveryLabels,
  jobTitle,
  menuPageSize,
  progressLog,
  showReportLines,
  stateLabels,
  taskKeys,
} from "./shared.js";

/** 从主菜单或赛事详情检查已落盘的任务，不把流程状态混同为作品验收。 */
export async function inspectJob(cfg: AppConfig, store: Store, jobId?: string) {
  if (!jobId) {
    const recent = store.db
      .prepare(
        "SELECT j.id,j.state,c.title FROM jobs j JOIN competitions c ON c.id=j.competition_id ORDER BY j.updated_at DESC,j.rowid DESC LIMIT 30",
      )
      .all() as { id: string; state: string; title: string }[];
    if (!recent.length) {
      p.log.info("还没有任务。");
      return;
    }
    const value = await p.select({
      message: "选择任务（最近 30 项）",
      maxItems: menuPageSize(),
      options: [
        ...recent.map((j) => ({
          value: j.id,
          label: jobTitle(j.title),
          hint: `${j.state} | ${j.id}`,
        })),
        { value: "__id", label: "输入其他任务 ID" },
        { value: "__back", label: "返回" },
      ],
    });
    if (cancelled(value) || value === "__back") return;
    if (value === "__id") {
      const input = await p.text({
        message: "任务 ID",
        validate: (v) => (v?.trim() ? undefined : "请输入任务 ID"),
      });
      if (cancelled(input)) return;
      jobId = input.trim();
    } else jobId = value;
  }
  while (true) {
    const job = store.job(jobId),
      view = await loadJobView(cfg.dataDir, jobId),
      control = store.jobControl(jobId);
    p.note(
      [
        `任务：${job.id}`,
        `执行状态：${job.state === "failed" && /剩余预算不足|已达到模型调用次数上限/.test(job.error || "") ? "预算不足，等待调整" : stateLabels[job.state] || job.state} | 预算 ${job.calls}/${job.maxCalls}`,
        ...(control && job.state === "running"
          ? [
              control.action === "pause"
                ? "等待暂停：当前调用保存后生效"
                : "等待停止：当前调用保存后生效",
            ]
          : []),
        ...(job.error ? [`原因：${job.error}`] : []),
        ...jobViewSummary(view),
      ].join("\n"),
      jobTitle(store.competition(job.competitionId).title),
    );
    const action = await p.select({
      message: "任务记录",
      maxItems: menuPageSize(),
      options: [
        {
          value: "deliveries",
          label: "作品与验收",
          hint: `${view.deliverables.length} 项，含轮次和缺口`,
        },
        { value: "browser", label: "浏览器验收与截图" },
        {
          value: "rounds",
          label: "每轮产物与返工意见",
          hint: `${view.rounds.length} 份已保存记录`,
        },
        {
          value: "requirements",
          label: "规则与实际测量",
          hint: `${view.requirements.length} 项交付要求`,
        },
        {
          value: "evidence",
          label: "选题证据",
          hint: `${view.candidates.length} 个候选`,
        },
        {
          value: "reuse",
          label: "文本复用风险与重复片段",
          hint: `${view.reuse.length} 份检查记录`,
        },
        { value: "resume", label: "恢复记录" },
        { value: "paths", label: "文件与报告路径" },
        { value: "refresh", label: "刷新进度" },
        ...(!["completed", "stopped"].includes(job.state)
          ? [
              { value: "budget", label: "调整任务预算" },
              ...(!control ? [{ value: "pause-job", label: "暂停任务" }] : []),
              { value: "stop-job", label: "停止任务，保留文件" },
              ...(["paused", "failed", "pending"].includes(job.state)
                ? [{ value: "continue-job", label: "继续任务" }]
                : []),
            ]
          : []),
        { value: "back", label: "返回" },
      ],
    });
    if (cancelled(action) || action === "back") return;
    if (action === "refresh") continue;
    if (action === "budget") {
      const value = await p.text({
        message: "任务总预算单位（不能低于已消耗量）",
        initialValue: String(job.maxCalls),
        validate: (v) =>
          /^\d+$/.test(v || "") &&
          Number.isSafeInteger(Number(v)) &&
          Number(v) >= Math.max(1, job.calls)
            ? undefined
            : "请输入不低于已消耗量的正整数",
      });
      if (!cancelled(value)) {
        store.setBudget(jobId, Number(value));
        p.log.success("总预算已更新，已消耗量保留。");
      }
      continue;
    }
    if (action === "pause-job" || action === "stop-job") {
      const result = store.requestJobControl(
        jobId,
        action === "pause-job" ? "pause" : "stop",
      );
      p.log.info(
        result.pending
          ? "请求已保存，当前调用及产物保存后生效。"
          : "已更新任务状态，文件保留。",
      );
      continue;
    }
    if (action === "continue-job") {
      const next = store.resumeJob(jobId);
      if (next.queued) p.log.success("已重新排队，从“处理队列”继续。");
      else {
        const restore = taskKeys(store, () => jobId);
        try {
          const gateway = new OfficialGateway(
            cfg,
            store,
            jobId,
            {},
            progressLog,
          );
          if (job.kind === "automatic")
            await runAutomatic(cfg, store, gateway, jobId, next.resume);
          else await runJob(cfg, store, gateway, jobId, next.resume);
        } catch (e) {
          p.log.warn(e instanceof Error ? e.message : String(e));
        } finally {
          restore();
        }
      }
      continue;
    }
    if (action === "browser")
      await showReportLines(
        "浏览器验收与截图",
        view.rounds.flatMap((r) =>
          r.browser
            ? [
                `${r.taskId} 第 ${r.round} 轮：${checkLabels[r.browser.status]}`,
                ...r.browser.checks.map(
                  (c) =>
                    `  ${c.id}：${checkLabels[c.status]} ${c.details.join("；")}`,
                ),
                ...r.browser.cases.map(
                  (c) =>
                    `  操作：${c.name} · ${checkLabels[c.status]} ${c.details.join("；")}`,
                ),
                ...r.browser.issues.map((x) => `  待处理：${x}`),
                `报告：${r.browser.reportPath}`,
                ...r.browser.screenshots.map((x) => `截图：${x}`),
              ]
            : [],
        ),
      );
    else if (action === "deliveries")
      await showReportLines(
        "作品与验收",
        view.deliverables.flatMap((d) => [
          `${d.title || d.type}：${deliveryLabels[d.status] || d.status}${d.rounds !== undefined ? ` | 已制作 ${d.rounds} 轮` : ""}`,
          ...d.checks.map(
            (c) =>
              `  ${checkLabels[c.status]} · ${c.id}${c.details.length ? `：${c.details.join("；")}` : ""}`,
          ),
          ...d.gaps.map((g) => `  待处理：${g}`),
          ...d.artifactPaths.map((path) => `  文件：${path}`),
        ]),
      );
    else if (action === "rounds")
      await showReportLines(
        "每轮产物与返工意见",
        view.rounds.flatMap((r) => [
          `${r.taskId} · 第 ${r.round} 轮 · ${r.review === "passed" ? "内容评审通过" : r.review === "failed" ? "需要返工" : "等待内容评审"}`,
          ...r.issues.map((x) => `  ${x}`),
          ...(r.layout
            ? [
                `  版面：${r.layout.complete ? "已检查全部页面" : "检查未完成"} | 总页数 ${r.layout.totalPages ?? "未知"} | 已检 ${r.layout.checkedPages.join("、") || "无"} | 失败 ${r.layout.failedPages.join("、") || "无"}`,
                `  文本覆盖：${r.layout.textCoverageDetails}`,
                ...(r.layout.criteria || []).map(
                  (c) =>
                    `  视觉标准 ${c.criterion + 1}：${checkLabels[c.status]} · ${c.evidence}`,
                ),
                `  版面报告：${r.layoutPath}`,
              ]
            : []),
          ...r.artifactPaths.map((x) => `  文件：${x}`),
        ]),
      );
    else if (action === "requirements")
      await showReportLines(
        "规则与实际测量",
        view.requirements.flatMap((r) => [
          `${r.deliverable + 1}. ${r.type}`,
          ...r.checks.map(
            (c) =>
              `  ${checkLabels[c.status]} · ${c.requirement || c.id}${c.actual !== undefined ? ` | 实测 ${c.actual} ${c.unit || ""}` : ""}：${c.details.join("；")}`,
          ),
          ...r.sources.flatMap((s) => [
            `  规则来源：${s.url}`,
            `  原文：${s.quote}`,
          ]),
        ]),
      );
    else if (action === "reuse")
      await showReportLines(
        "文本复用风险（不是原创率或AI检测）",
        view.reuse.flatMap((entry) => [
          `${entry.taskId} 第 ${entry.round} 轮：${entry.report.reason}`,
          `范围：${entry.report.referenceCount} 份参考；${entry.report.complete ? "本次比较完成" : "存在未覆盖内容"}；非排除文本匹配 ${entry.report.matchedCharacters}/${entry.report.comparedCharacters} 字符（${Math.round(entry.report.coverage * 100)}%）`,
          ...entry.report.matches.flatMap((m) => [
            `来源：${m.title} · ${m.referenceId}`,
            `作品位置 ${m.outputStart}–${m.outputEnd}：${m.quote}`,
            `来源原文：${m.sourceQuote}`,
          ]),
          ...entry.report.limitations.map((line) => `检查边界：${line}`),
        ]),
      );
    else if (action === "evidence")
      await showReportLines(
        "选题证据",
        view.candidates.flatMap((c) => [
          `${c.candidate}. ${c.title} | 检索 ${c.searchStatus}`,
          `  查询：${c.query}`,
          ...c.sources.flatMap((s) => [
            `  ${s.title}：${s.url}`,
            `  正文片段：${s.excerpt.slice(0, 240)}${s.excerpt.length > 240 ? "…" : ""}`,
          ]),
          ...c.failures.map((f) => `  读取失败：${f.url} · ${f.error}`),
          ...c.gaps.map((g) => `  待核实：${g}`),
        ]),
      );
    else if (action === "resume")
      await showReportLines(
        "恢复记录",
        view.resume.map(
          (r) =>
            `${r.id}：${r.reused ? "输入与产物核对通过，已复用" : "重新执行"}${r.reason ? ` · ${r.reason}` : ""}`,
        ),
      );
    else if (action === "paths")
      await showReportLines("文件与报告路径", [
        `任务目录：${view.folder}`,
        ...view.reports.map(
          (r) => `${r.available ? "已有" : "未生成"} ${r.name}\n${r.path}`,
        ),
        ...view.deliverables.flatMap((d) => d.artifactPaths),
      ]);
  }
}

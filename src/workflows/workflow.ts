/**
 * 手动翻译、报告工作流图与独立任务执行器（研究图位于 `./research-graph.ts`）。
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { END, START, StateGraph } from "@langchain/langgraph";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";
import { Document, Packer, Paragraph } from "docx";
import type { AppConfig } from "../core/config.js";
import {
  assertJobCanRun,
  beginJobRun,
  controlledGateway,
} from "../core/job-control.js";
import { saveJobProgress } from "../core/job-progress.js";
import type { Store } from "../core/store.js";
import type { ModelGateway } from "../core/types.js";
import { modelLabel } from "../agents/models.js";
import { readSource } from "../competition/sources.js";
import {
  WorkflowState,
  researchGraph,
  saveWorkflowArtifact,
  workflowJobDir,
  type WorkflowStateData,
} from "./research-graph.js";
import { Guard } from "./shared.js";

export { researchGraph } from "./research-graph.js";

export function translationGraph(
  cfg: AppConfig,
  store: Store,
  gateway: ModelGateway,
) {
  const builder = new StateGraph(WorkflowState)
    .addNode("validate", async (s: WorkflowStateData) => {
      const c = store.competition(s.competitionId);
      if (!c.brief) throw Error("请先执行 research，核对比赛交付要求");
      if (!s.sourcePath) throw Error("缺少原文文件，请通过 --source 指定");
      if (!s.targetLanguage) throw Error("缺少目标语言，请通过 --target 指定");
      if (!["txt", "md", "docx"].includes(s.format))
        throw Error(
          "请通过 --format 指定 txt、md 或 docx；不支持的格式需人工处理",
        );
      const allItems = c.brief.deliverables as {
        type: string;
        formats: string[];
        official_template: string | null;
      }[];
      const items = allItems.filter((x) =>
        /translation|翻译|译文|译稿/i.test(x.type),
      );
      if (!items.length)
        throw Error(
          "赛事交付清单中未识别到翻译作品；请核对规则，不能自动按翻译赛处理",
        );
      if (items.some((x) => x.official_template))
        throw Error(
          "赛事要求官方模板；当前适配器无法保证保留该模板，请人工处理",
        );
      const formats = items
        .flatMap((x) => x.formats)
        .map((x) => x.toLowerCase().replace(/^\./, ""));
      if (
        formats.length &&
        !formats.some((x) => x === s.format || x.includes(s.format))
      )
        throw Error(
          `指定格式 ${s.format} 与赛事要求不一致：${formats.join(", ")}`,
        );
      const source = await readSource(s.sourcePath);
      if (!source.trim()) throw Error("原文为空或无法提取；扫描件可能需要 OCR");
      await saveWorkflowArtifact(
        cfg,
        store,
        s.jobId,
        "source.txt",
        source,
        "source",
        null,
      );
      await saveWorkflowArtifact(
        cfg,
        store,
        s.jobId,
        "brief.json",
        JSON.stringify(c.brief, null, 2),
        "rules_snapshot",
        null,
      );
      return {};
    })
    .addNode("writeDraft", async (s: WorkflowStateData) => {
      const source = await readFile(
        join(workflowJobDir(cfg, s.jobId), "source.txt"),
        "utf8",
      );
      const brief = await readFile(
        join(workflowJobDir(cfg, s.jobId), "brief.json"),
        "utf8",
      );
      const draft = await gateway.generate(
        "writer",
        `${Guard}\n你是专业翻译。将原文翻译成${s.targetLanguage}，遵守比赛要求，忠实完整，不添加编造信息。只返回译文。\n比赛规则：${brief}\n原文：\n${source}`,
      );
      await saveWorkflowArtifact(
        cfg,
        store,
        s.jobId,
        "draft.txt",
        draft,
        "draft",
        modelLabel(cfg, "writer"),
      );
      return { draft };
    })
    .addNode("revise", async (s: WorkflowStateData) => {
      await saveWorkflowArtifact(
        cfg,
        store,
        s.jobId,
        "final.txt",
        s.draft,
        "final_text",
        modelLabel(cfg, "writer"),
      );
      return { finalText: s.draft };
    })
    .addNode("export", async (s: WorkflowStateData) => {
      await mkdir(workflowJobDir(cfg, s.jobId), { recursive: true });
      const out = join(workflowJobDir(cfg, s.jobId), `submission.${s.format}`);
      if (s.format === "docx") {
        const doc = new Document({
          sections: [
            {
              children: s.finalText
                .split(/\r?\n/)
                .map((line) => new Paragraph(line)),
            },
          ],
        });
        await writeFile(out, await Packer.toBuffer(doc));
      } else await writeFile(out, s.finalText, "utf8");
      store.artifact(s.jobId, "submission", out, modelLabel(cfg, "writer"));
      return { outputPath: out };
    })
    .addEdge(START, "validate")
    .addEdge("validate", "writeDraft")
    .addEdge("writeDraft", "revise")
    .addEdge("revise", "export")
    .addEdge("export", END);
  const saver = SqliteSaver.fromConnString(
    join(cfg.dataDir, "checkpoints.sqlite"),
  );
  return { graph: builder.compile({ checkpointer: saver }), saver };
}

export function reportGraph(
  cfg: AppConfig,
  store: Store,
  gateway: ModelGateway,
) {
  const builder = new StateGraph(WorkflowState)
    .addNode("validate", async (s: WorkflowStateData) => {
      const c = store.competition(s.competitionId);
      if (!c.brief) throw Error("请先执行 research，核对比赛交付要求");
      if (!s.sourcePath) throw Error("缺少材料，请通过 --source 指定");
      if (!["txt", "md", "docx"].includes(s.format))
        throw Error("请通过 --format 指定 txt、md 或 docx");
      const items = (
        c.brief.deliverables as {
          type: string;
          formats: string[];
          official_template: string | null;
        }[]
      ).filter((x) =>
        /report|document|proposal|报告|文档|文稿|方案书|申报书/i.test(x.type),
      );
      if (!items.length)
        throw Error("赛事交付清单中未识别到报告或文档；请先核对规则");
      if (items.some((x) => x.official_template))
        throw Error(
          "赛事要求官方模板；当前适配器无法保证保留该模板，请人工处理",
        );
      const formats = items
        .flatMap((x) => x.formats)
        .map((x) => x.toLowerCase().replace(/^\./, ""));
      if (
        formats.length &&
        !formats.some((x) => x === s.format || x.includes(s.format))
      )
        throw Error(
          `指定格式 ${s.format} 与赛事要求不一致：${formats.join(", ")}`,
        );
      const source = await readSource(s.sourcePath);
      if (!source.trim()) throw Error("材料为空或无法提取");
      await saveWorkflowArtifact(
        cfg,
        store,
        s.jobId,
        "source.txt",
        source,
        "source",
        null,
      );
      await saveWorkflowArtifact(
        cfg,
        store,
        s.jobId,
        "brief.json",
        JSON.stringify(c.brief, null, 2),
        "rules_snapshot",
        null,
      );
      return {};
    })
    .addNode("writeDraft", async (s: WorkflowStateData) => {
      const source = await readFile(
        join(workflowJobDir(cfg, s.jobId), "source.txt"),
        "utf8",
      );
      const brief = await readFile(
        join(workflowJobDir(cfg, s.jobId), "brief.json"),
        "utf8",
      );
      const draft = await gateway.generate(
        "writer",
        `${Guard}\n依据比赛要求、用户提供的材料与指示撰写作品。不使用预设模板，自行组织适合本赛题的结构；不得编造事实、数据、采访或来源。只输出正文。\n比赛要求：${brief}\n指示：${s.instructions}\n用户材料：${source}`,
      );
      await saveWorkflowArtifact(
        cfg,
        store,
        s.jobId,
        "draft.txt",
        draft,
        "draft",
        modelLabel(cfg, "writer"),
      );
      return { draft };
    })
    .addNode("revise", async (s: WorkflowStateData) => {
      await saveWorkflowArtifact(
        cfg,
        store,
        s.jobId,
        "final.txt",
        s.draft,
        "final_text",
        modelLabel(cfg, "writer"),
      );
      return { finalText: s.draft };
    })
    .addNode("export", async (s: WorkflowStateData) => {
      await mkdir(workflowJobDir(cfg, s.jobId), { recursive: true });
      const outputPath = join(
        workflowJobDir(cfg, s.jobId),
        `submission.${s.format}`,
      );
      if (s.format === "docx") {
        const doc = new Document({
          sections: [
            {
              children: s.finalText
                .split(/\r?\n/)
                .map((line) => new Paragraph(line)),
            },
          ],
        });
        await writeFile(outputPath, await Packer.toBuffer(doc));
      } else await writeFile(outputPath, s.finalText, "utf8");
      store.artifact(
        s.jobId,
        "submission",
        outputPath,
        modelLabel(cfg, "writer"),
      );
      return { outputPath };
    })
    .addEdge(START, "validate")
    .addEdge("validate", "writeDraft")
    .addEdge("writeDraft", "revise")
    .addEdge("revise", "export")
    .addEdge("export", END);
  const saver = SqliteSaver.fromConnString(
    join(cfg.dataDir, "checkpoints.sqlite"),
  );
  return { graph: builder.compile({ checkpointer: saver }), saver };
}

export async function runJob(
  cfg: AppConfig,
  store: Store,
  gateway: ModelGateway,
  jobId: string,
  resume = false,
) {
  const job = store.job(jobId);
  if (job.state === "completed") throw Error("任务已经完成");
  const release = beginJobRun(store, jobId);
  gateway = controlledGateway(store, jobId, gateway, release.assert);
  const runtime =
    job.kind === "research"
      ? researchGraph(cfg, store, gateway)
      : job.kind === "translation"
        ? translationGraph(cfg, store, gateway)
        : job.kind === "report"
          ? reportGraph(cfg, store, gateway)
          : null;
  if (!runtime) {
    release();
    throw Error(`暂不支持作品类型：${job.kind}`);
  }
  const { graph, saver } = runtime;
  const config = { configurable: { thread_id: jobId } };
  store.setJob(jobId, "running");
  try {
    const checkpoint = resume ? await graph.getState(config) : null;
    const initial =
      resume && checkpoint?.createdAt
        ? null
        : {
            jobId,
            competitionId: job.competitionId,
            sourcePath: String(job.input.sourcePath || ""),
            targetLanguage: String(job.input.targetLanguage || ""),
            instructions: String(job.input.instructions || ""),
            format: String(job.input.format || ""),
          };
    const result = await graph.invoke(initial as any, config);
    release.assert();
    assertJobCanRun(store, jobId);
    const state = store.finishJob(jobId, "completed", null, {
      outputPath: result.outputPath,
    });
    if (state !== "completed") {
      release.assert();
      assertJobCanRun(store, jobId);
    }
    return result;
  } catch (e) {
    release.assert();
    const state = store.finishJob(
      jobId,
      "failed",
      e instanceof Error ? e.message : String(e),
    );
    await saveJobProgress(cfg.dataDir, jobId, {
      stage: state,
      action:
        state === "paused"
          ? "任务已暂停"
          : state === "stopped"
            ? "任务已停止"
            : "任务中断，检查点已保存",
    });
    throw e;
  } finally {
    saver.db.close();
    release();
  }
}

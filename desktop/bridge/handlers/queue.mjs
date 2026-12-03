/**
 * 桥接动作：赛事队列管理、赛事详情与用户资料导入。
 */
import { randomUUID } from "node:crypto";
import { basename, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { safeAuditEvents, safeJsonParse } from "../context.mjs";

export function queueHandlers(ctx) {
  const { openContext, mods } = ctx;
  const { deliveryMod, sourcesMod } = mods;

  return {
    queue_list() {
      const { cfg, store } = openContext();
      try {
        const items = store.queue();
        const stats =
          typeof store.queueStats === "function" ? store.queueStats() : null;
        const competitions = store.list();
        return {
          dataDir: cfg.dataDir,
          stats,
          items,
          competitionsCount: competitions.length,
        };
      } finally {
        store.close();
      }
    },

    competition_detail(payload) {
      const id = String(payload?.id || "").trim();
      if (!id) throw new Error("缺少赛事 ID");
      const { cfg, store } = openContext();
      try {
        const competition = store.competition(id);
        const queueItem =
          store.queue().find((x) => x.competitionId === id) || null;
        const rawEvidence = store.evidence(id);
        const evidence = rawEvidence.map((ev) => ({
          id: ev.id,
          url: ev.url,
          title: ev.title,
          kind: ev.kind,
          fetchedAt: ev.fetchedAt,
          chars: ev.text.length,
          excerpt: ev.text.slice(0, 800),
        }));
        const searches = store.searches(id).map((s) => ({
          ...s,
          results: safeJsonParse(s.results, s.results),
        }));
        const sourceAttempts = store.sourceAttempts(id);
        const reviewHistory = store.queueReviewHistory(id);
        const jobs = store.db
          .prepare(
            `SELECT id, kind, state, created_at AS createdAt, updated_at AS updatedAt,
                    error, calls, max_calls AS maxCalls
             FROM jobs WHERE competition_id=? ORDER BY updated_at DESC, rowid DESC`,
          )
          .all(id);
        const detectedTargets = deliveryMod.detectSubmissionTargets(
          competition.brief,
          competition.url,
          rawEvidence,
        );
        const auditEvents = safeAuditEvents(store, { competitionId: id });
        return {
          competition,
          queueItem,
          evidence,
          searches,
          sourceAttempts,
          reviewHistory,
          jobs,
          detectedTargets,
          auditEvents,
          dataDir: cfg.dataDir,
        };
      } finally {
        store.close();
      }
    },

    async queue_add(payload) {
      const urlRaw = String(payload?.url || "").trim();
      if (!urlRaw) throw new Error("请输入公告网址");
      const { store } = openContext();
      try {
        const link = sourcesMod.normalizeUrl(urlRaw);
        let title = String(payload?.title || "").trim();
        if (!title) {
          const doc = await sourcesMod.fetchDocument(link);
          title = doc.title;
        }
        if (!title) throw new Error("赛事名称不能为空");
        const competitionId = store.addCompetition(link, title);
        const enqueued = store.enqueue(competitionId, Boolean(payload?.redo));
        return { competitionId, title, url: link, enqueued };
      } finally {
        store.close();
      }
    },

    queue_edit(payload) {
      const id = String(payload?.id || "").trim();
      if (!id) throw new Error("缺少赛事 ID");
      const { store } = openContext();
      try {
        const c = store.competition(id);
        const nextTitle =
          payload?.title !== undefined ? String(payload.title).trim() : c.title;
        const nextUrl =
          payload?.url !== undefined
            ? sourcesMod.normalizeUrl(String(payload.url).trim())
            : c.url;
        if (!nextTitle) throw new Error("赛事名称不能为空");
        store.updateQueue(id, nextTitle, nextUrl);
        return { competitionId: id, title: nextTitle, url: nextUrl };
      } finally {
        store.close();
      }
    },

    queue_delete(payload) {
      const id = String(payload?.id || "").trim();
      if (!id) throw new Error("缺少赛事 ID");
      const { store } = openContext();
      try {
        store.deleteQueue(id);
        return { competitionId: id, removed: true };
      } finally {
        store.close();
      }
    },

    queue_decision(payload) {
      const id = String(payload?.id || "").trim();
      const decision = String(payload?.decision || "").trim();
      const reason = String(payload?.reason || "").trim();
      if (!id) throw new Error("缺少赛事 ID");
      if (!["valid", "invalid", "needs_review"].includes(decision)) {
        throw new Error("审核结果必须为 valid、invalid 或 needs_review");
      }
      if (!reason) throw new Error("请填写判断理由");
      const { store } = openContext();
      try {
        store.setQueueReview(id, { decision, reason, reviewer: "manual" });
        return { competitionId: id, decision, reason };
      } finally {
        store.close();
      }
    },

    queue_enqueue(payload) {
      const { store } = openContext();
      try {
        const redo = Boolean(payload?.redo);
        const ids = payload?.all
          ? store.list().map((x) => x.id)
          : [String(payload?.id || "").trim()].filter(Boolean);
        if (!ids.length) throw new Error("请提供赛事 ID 或设置 all=true");
        let enqueued = 0;
        for (const item of ids) {
          if (store.enqueue(item, redo)) enqueued++;
        }
        return { enqueued, total: ids.length };
      } finally {
        store.close();
      }
    },

    queue_retry(payload) {
      const { store } = openContext();
      try {
        const id = payload?.id ? String(payload.id).trim() : undefined;
        return { requeued: store.retryQueue(id) };
      } finally {
        store.close();
      }
    },

    async import_materials(payload) {
      const competitionId = String(payload?.competitionId || "").trim();
      const files = Array.isArray(payload?.files) ? payload.files : [];
      if (!competitionId) throw new Error("缺少赛事 ID");
      if (!files.length) throw new Error("请至少选择一个文件");
      const { store } = openContext();
      try {
        store.competition(competitionId);
        const imported = [];
        for (const file of files) {
          const abs = resolve(String(file));
          const text = (await sourcesMod.readSource(abs)).trim();
          if (!text) throw new Error(`${file} 没有可读取的文字`);
          store.putEvidence({
            id: randomUUID(),
            competitionId,
            url: pathToFileURL(abs).href,
            title: `用户提供的资料：${basename(abs)}`,
            text,
            fetchedAt: new Date().toISOString(),
            kind: "user",
          });
          imported.push({ file: abs, name: basename(abs), chars: text.length });
        }
        return { imported };
      } finally {
        store.close();
      }
    },
  };
}

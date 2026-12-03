/**
 * 赛事队列（候选 → 审核 → 处理）、审核历史与工作进程租约操作。
 */
import type { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { competitionCoreKey } from "../../competition/dedupe.js";
import { createJob, getJob, latestJob, setBudget } from "./jobs.js";
import { ownerAlive } from "./lease.js";

function getCompetitionOrThrow(db: DatabaseSync, id: string): { title: string } {
  const c = db.prepare("SELECT title FROM competitions WHERE id=?").get(id) as
    | { title: string }
    | undefined;
  if (!c) throw Error(`找不到赛事：${id}`);
  return c;
}

/** 活跃队列（候选/等待处理/处理中且未被判无效）里同核心名的其他赛事；用于防止同一赛事经不同链接重复入队。 */
function activeCoreConflict(db: DatabaseSync, id: string): string | null {
  const key = competitionCoreKey(getCompetitionOrThrow(db, id).title);
  if (!key) return null;
  const rows = db
    .prepare(
      "SELECT q.competition_id AS cid, c.title FROM competition_queue q JOIN competitions c ON c.id=q.competition_id LEFT JOIN queue_reviews r ON r.competition_id=q.competition_id WHERE q.state IN ('candidate','queued','processing') AND COALESCE(r.decision,'unreviewed')<>'invalid'",
    )
    .all() as { cid: string; title: string }[];
  return (
    rows.find((r) => r.cid !== id && competitionCoreKey(r.title) === key)
      ?.cid || null
  );
}

/** 已收尾（完成/暂停/停止）的同核心名赛事；防止另一链接的转发把已经做完的比赛再次排队。 */
function finishedCoreConflict(db: DatabaseSync, id: string): string | null {
  const key = competitionCoreKey(getCompetitionOrThrow(db, id).title);
  if (!key) return null;
  const rows = db
    .prepare(
      "SELECT q.competition_id AS cid, c.title FROM competition_queue q JOIN competitions c ON c.id=q.competition_id WHERE q.state IN ('completed','paused','stopped')",
    )
    .all() as { cid: string; title: string }[];
  return (
    rows.find((r) => r.cid !== id && competitionCoreKey(r.title) === key)
      ?.cid || null
  );
}

function queueSelect(search?: string, reviewStatus?: string) {
  const clauses: string[] = [],
    params: string[] = [];
  if (search?.trim()) {
    clauses.push("instr(lower(c.title || ' ' || c.url), lower(?)) > 0");
    params.push(search.trim());
  }
  if (reviewStatus) {
    clauses.push("COALESCE(r.decision,'unreviewed') = ?");
    params.push(reviewStatus);
  }
  return {
    sql: `FROM competition_queue q JOIN competitions c ON c.id=q.competition_id LEFT JOIN queue_reviews r ON r.competition_id=q.competition_id${clauses.length ? ` WHERE ${clauses.join(" AND ")}` : ""}`,
    params,
  };
}

export function enqueue(db: DatabaseSync, id: string, redo = false): boolean {
  getCompetitionOrThrow(db, id);
  const existing = db
    .prepare("SELECT state FROM competition_queue WHERE competition_id=?")
    .get(id) as { state: string } | undefined;
  if (existing) {
    if (!redo || existing.state === "processing" || existing.state === "queued")
      return false;
    db.exec("BEGIN IMMEDIATE");
    try {
      const now = new Date().toISOString();
      const changed = !!db
        .prepare(
          "UPDATE competition_queue SET state='queued',job_id=NULL,redo=1,added_at=?,updated_at=?,error=NULL WHERE competition_id=? AND state IN ('completed','failed','stopped')",
        )
        .run(now, now, id).changes;
      if (changed)
        db.prepare("DELETE FROM queue_reviews WHERE competition_id=?").run(id);
      db.exec("COMMIT");
      return changed;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (
    !redo &&
    ["completed", "paused", "stopped"].includes(
      latestJob(db, id, "automatic")?.state || "",
    )
  )
    return false;
  // 不同链接转发的同一场比赛：活跃队列有就不重复排队；已完成的非 redo 也不再排队。
  if (activeCoreConflict(db, id)) return false;
  if (!redo && finishedCoreConflict(db, id)) return false;
  const now = new Date().toISOString();
  return !!db
    .prepare("INSERT OR IGNORE INTO competition_queue VALUES(?,?,?,?,?,?,?)")
    .run(id, "queued", null, redo ? 1 : 0, now, now, null).changes;
}

/** 发现阶段只保存为候选；候选必须审核通过后才会转入可处理队列。 */
export function addCandidate(db: DatabaseSync, id: string): boolean {
  getCompetitionOrThrow(db, id);
  const existing = db
    .prepare("SELECT state FROM competition_queue WHERE competition_id=?")
    .get(id) as { state: string } | undefined;
  if (existing) return false;
  // 同一场比赛常被多所学校转发：标题剥壳后相同就不再重复入候选。
  if (activeCoreConflict(db, id)) return false;
  const now = new Date().toISOString();
  return !!db
    .prepare("INSERT OR IGNORE INTO competition_queue VALUES(?,?,?,?,?,?,?)")
    .run(id, "candidate", null, 0, now, now, null).changes;
}

export function listQueue(db: DatabaseSync) {
  const base = queueSelect();
  return db
    .prepare(
      `SELECT q.competition_id AS competitionId,c.title,c.url,q.state,q.job_id AS jobId,q.added_at AS addedAt,q.updated_at AS updatedAt,q.error,COALESCE(r.decision,'unreviewed') AS reviewStatus,r.reason AS reviewReason,r.source_url AS reviewUrl,r.quote AS reviewQuote,r.deadline AS reviewDeadline,r.reviewer AS reviewedBy,r.reviewed_at AS reviewedAt ${base.sql} ORDER BY q.added_at,q.rowid`,
    )
    .all(...base.params);
}

export function queueStats(db: DatabaseSync) {
  const row = db
    .prepare(
      `SELECT count(*) AS total,sum(q.state='candidate') AS candidate,sum(q.state='queued') AS queued,sum(q.state='processing') AS processing,sum(q.state='completed') AS completed,sum(q.state='failed') AS failed,sum(q.state='paused') AS paused,sum(q.state='stopped') AS stopped,sum(CASE WHEN q.state IN ('candidate','queued') AND r.decision IS NULL THEN 1 ELSE 0 END) AS unreviewed,sum(CASE WHEN q.state='queued' AND r.decision='valid' THEN 1 ELSE 0 END) AS valid,sum(CASE WHEN q.state IN ('candidate','queued') AND r.decision='needs_review' THEN 1 ELSE 0 END) AS needs_review,sum(CASE WHEN q.state IN ('candidate','queued') AND r.decision='invalid' THEN 1 ELSE 0 END) AS invalid FROM competition_queue q LEFT JOIN queue_reviews r ON r.competition_id=q.competition_id`,
    )
    .get() as Record<string, number | null>;
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [key, value || 0]),
  ) as {
    total: number;
    candidate: number;
    queued: number;
    processing: number;
    completed: number;
    failed: number;
    paused: number;
    stopped: number;
    unreviewed: number;
    valid: number;
    needs_review: number;
    invalid: number;
  };
}

export function queueReviewCandidates(
  db: DatabaseSync,
  limit: number,
  id?: string,
  force = false,
) {
  if (!Number.isInteger(limit) || limit < 1)
    throw Error("审核数量必须为正整数");
  const condition = id ? " AND q.competition_id=?" : "";
  const review = force ? "" : " AND r.decision IS NULL";
  const params = id ? [id, limit] : [limit];
  return db
    .prepare(
      `SELECT q.competition_id AS competitionId,c.title,c.url,q.state,COALESCE(r.decision,'unreviewed') AS reviewStatus FROM competition_queue q JOIN competitions c ON c.id=q.competition_id LEFT JOIN queue_reviews r ON r.competition_id=q.competition_id WHERE q.state IN ('candidate','queued')${review}${condition} ORDER BY q.added_at,q.rowid LIMIT ?`,
    )
    .all(...params);
}

export function countQueueForReview(db: DatabaseSync) {
  return Number(
    (
      db
        .prepare(
          "SELECT count(*) AS count FROM competition_queue q JOIN queue_reviews r ON r.competition_id=q.competition_id WHERE q.state='queued' AND r.decision='valid'",
        )
        .get() as { count: number }
    ).count,
  );
}

export function queuePage(
  db: DatabaseSync,
  limit: number,
  offset: number,
  search?: string,
  reviewStatus?: string,
) {
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    !Number.isInteger(offset) ||
    offset < 0
  )
    throw Error("队列分页参数无效");
  const base = queueSelect(search, reviewStatus);
  return db
    .prepare(
      `SELECT q.competition_id AS competitionId,c.title,c.url,q.state,q.job_id AS jobId,q.added_at AS addedAt,q.updated_at AS updatedAt,q.error,COALESCE(r.decision,'unreviewed') AS reviewStatus,r.reason AS reviewReason,r.source_url AS reviewUrl,r.quote AS reviewQuote,r.deadline AS reviewDeadline,r.reviewer AS reviewedBy,r.reviewed_at AS reviewedAt ${base.sql} ORDER BY q.added_at,q.rowid LIMIT ? OFFSET ?`,
    )
    .all(...base.params, limit, offset);
}

export function queueCount(
  db: DatabaseSync,
  search?: string,
  reviewStatus?: string,
) {
  const base = queueSelect(search, reviewStatus);
  return Number(
    (
      db
        .prepare(`SELECT count(*) AS count ${base.sql}`)
        .get(...base.params) as { count: number }
    ).count,
  );
}

export function queueReviewHistory(db: DatabaseSync, id: string) {
  return db
    .prepare(
      "SELECT decision,reason,source_url AS sourceUrl,quote,deadline,reviewer,reviewed_at AS reviewedAt FROM queue_review_history WHERE competition_id=? ORDER BY reviewed_at,rowid",
    )
    .all(id);
}

export function setQueueReview(
  db: DatabaseSync,
  id: string,
  review: {
    decision: "valid" | "invalid" | "needs_review";
    reason: string;
    sourceUrl?: string | null;
    quote?: string | null;
    deadline?: string | null;
    reviewer: string;
  },
  expected?: { url: string; title: string },
) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db
      .prepare(
        "SELECT c.url,c.title,q.state,q.job_id AS jobId FROM competition_queue q JOIN competitions c ON c.id=q.competition_id WHERE q.competition_id=?",
      )
      .get(id) as
      | {
          url: string;
          title: string;
          state: string;
          jobId: string | null;
        }
      | undefined;
    if (!row) throw Error("赛事不在队列中");
    if (row.state === "processing")
      throw Error("赛事正在处理中，不能修改审核结果");
    if (expected && (row.url !== expected.url || row.title !== expected.title))
      throw Error("公告信息已修改，审核结果未保存，请重新审核");
    const now = new Date().toISOString(),
      args = [
        id,
        review.decision,
        review.reason,
        review.sourceUrl || null,
        review.quote || null,
        review.deadline || null,
        review.reviewer,
        now,
      ] as const;
    db.prepare("INSERT OR REPLACE INTO queue_reviews VALUES(?,?,?,?,?,?,?,?)").run(
      ...args,
    );
    db.prepare(
      "INSERT INTO queue_review_history VALUES(?,?,?,?,?,?,?,?,?)",
    ).run(randomUUID(), ...args);
    if (row.state === "candidate" && review.decision === "valid")
      db.prepare(
        "UPDATE competition_queue SET state='queued',updated_at=?,error=NULL WHERE competition_id=?",
      ).run(now, id);
    else if (
      (row.state === "candidate" || row.state === "queued") &&
      !row.jobId &&
      review.decision === "invalid"
    )
      // 审核没过就丢：候选和还没被领取的排队项直接移出队列；
      // 已领取或已结束的保留队列记录，作品与历史不受影响。
      db.prepare("DELETE FROM competition_queue WHERE competition_id=?").run(
        id,
      );
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function expireQueueReviews(db: DatabaseSync, today: string) {
  const rows = db
    .prepare(
      "SELECT r.competition_id,r.deadline,r.source_url,r.quote,r.reason,r.reviewer FROM queue_reviews r JOIN competition_queue q ON q.competition_id=r.competition_id WHERE q.state='queued' AND r.decision='valid'",
    )
    .all() as {
    competition_id: string;
    deadline: string | null;
    source_url: string | null;
    quote: string | null;
    reason: string;
    reviewer: string;
  }[];
  for (const row of rows) {
    if (row.reviewer === "manual") continue;
    if (row.deadline && row.deadline < today)
      setQueueReview(db, row.competition_id, {
        decision: "invalid",
        reason: `已确认的报名或作品提交截止日期 ${row.deadline} 已过`,
        sourceUrl: row.source_url,
        quote: row.quote,
        deadline: row.deadline,
        reviewer: "system:deadline",
      });
    else if (
      !row.deadline ||
      row.deadline === today ||
      // 与 screening 的认可词表一致：截稿时间/征稿截止同样表明这是提交截止日。
      !/报名|投稿|截稿|作品.{0,5}(?:提交|征集)|提交.{0,5}作品|(?:提交|征集).{0,5}截止|征文.{0,6}止/.test(
        row.quote || "",
      ) ||
      /开始前|尚未开放|未开放报名/.test(row.reason)
    )
      setQueueReview(db, row.competition_id, {
        decision: "needs_review",
        reason: `报名或作品提交截止依据不明确，或尚未开放报名：${row.reason}`,
        sourceUrl: row.source_url,
        quote: row.quote,
        deadline: row.deadline,
        reviewer: "system:evidence",
      });
  }
}

export function updateQueue(
  db: DatabaseSync,
  id: string,
  title: string,
  url: string,
) {
  if (!title.trim()) throw Error("赛事名称不能为空");
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw Error("公告地址无效");
  }
  if (!["http:", "https:"].includes(parsed.protocol))
    throw Error("公告地址必须是 HTTP 或 HTTPS");
  parsed.hash = "";
  db.exec("BEGIN IMMEDIATE");
  try {
    const item = db
      .prepare(
        "SELECT q.state,q.job_id,c.url,c.brief,EXISTS(SELECT 1 FROM jobs j WHERE j.competition_id=c.id) AS has_jobs,EXISTS(SELECT 1 FROM evidence e WHERE e.competition_id=c.id) AS has_evidence FROM competition_queue q JOIN competitions c ON c.id=q.competition_id WHERE q.competition_id=?",
      )
      .get(id) as
      | {
          state: string;
          job_id: string | null;
          url: string;
          brief: string | null;
          has_jobs: number;
          has_evidence: number;
        }
      | undefined;
    if (!item) throw Error("赛事不在队列中");
    if (item.state === "processing") throw Error("赛事正在处理中，不能修改");
    if (
      (item.job_id || item.has_jobs || item.has_evidence || item.brief) &&
      item.url !== parsed.toString()
    )
      throw Error("已有任务或来源的赛事不能更改公告地址，请新增一条赛事");
    db.prepare("UPDATE competitions SET title=?,url=? WHERE id=?").run(
      title.trim(),
      parsed.toString(),
      id,
    );
    db.prepare("DELETE FROM queue_reviews WHERE competition_id=?").run(id);
    db.prepare(
      "UPDATE competition_queue SET updated_at=? WHERE competition_id=?",
    ).run(new Date().toISOString(), id);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    if (String(e).includes("UNIQUE constraint"))
      throw Error("该公告地址已存在");
    throw e;
  }
}

export function deleteQueue(db: DatabaseSync, id: string) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db
      .prepare("SELECT state FROM competition_queue WHERE competition_id=?")
      .get(id) as { state: string } | undefined;
    if (!row) throw Error("赛事不在队列中");
    if (row.state === "processing") throw Error("赛事正在处理中，不能删除");
    db.prepare("DELETE FROM queue_reviews WHERE competition_id=?").run(id);
    db.prepare("DELETE FROM competition_queue WHERE competition_id=?").run(id);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function retryQueue(db: DatabaseSync, id?: string) {
  const now = new Date().toISOString();
  return id
    ? db
        .prepare(
          "UPDATE competition_queue SET state='queued',updated_at=?,error=NULL WHERE state='failed' AND NOT EXISTS (SELECT 1 FROM job_controls WHERE job_id=competition_queue.job_id) AND competition_id=?",
        )
        .run(now, id).changes
    : db
        .prepare(
          "UPDATE competition_queue SET state='queued',updated_at=?,error=NULL WHERE state='failed' AND NOT EXISTS (SELECT 1 FROM job_controls WHERE job_id=competition_queue.job_id)",
        )
        .run(now).changes;
}

export function acquireWorker(
  db: DatabaseSync,
  owner: string,
  leaseMs: number,
) {
  const now = new Date().toISOString(),
    expires = new Date(Date.now() + leaseMs).toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    const lock = db
      .prepare("SELECT owner,expires_at FROM queue_worker WHERE id=1")
      .get() as { owner: string; expires_at: string } | undefined;
    // 上次处理进程被强制终止时，租约还没到期也应允许立刻接管，否则只能干等 5 分钟。
    if (lock && lock.expires_at > now && ownerAlive(lock.owner))
      throw Error("已有队列处理进程正在运行");
    db.prepare("INSERT OR REPLACE INTO queue_worker VALUES(1,?,?)").run(
      owner,
      expires,
    );
    db.prepare(
      "UPDATE competition_queue SET state=CASE (SELECT action FROM job_controls WHERE job_id=competition_queue.job_id) WHEN 'pause' THEN 'paused' WHEN 'stop' THEN 'stopped' ELSE 'queued' END,updated_at=?,error='上次处理进程中断，等待从检查点恢复' WHERE state='processing'",
    ).run(now);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function heartbeatWorker(
  db: DatabaseSync,
  owner: string,
  leaseMs: number,
): boolean {
  return !!db
    .prepare(
      "UPDATE queue_worker SET expires_at=? WHERE id=1 AND owner=? AND expires_at>?",
    )
    .run(
      new Date(Date.now() + leaseMs).toISOString(),
      owner,
      new Date().toISOString(),
    ).changes;
}

export function releaseWorker(db: DatabaseSync, owner: string) {
  db.prepare("DELETE FROM queue_worker WHERE id=1 AND owner=?").run(owner);
}

export function claimQueue(
  db: DatabaseSync,
  dir: string,
  owner: string,
  budget: number,
  competitionId?: string,
): { competitionId: string; jobId: string; resume: boolean } | null {
  db.exec("BEGIN IMMEDIATE");
  try {
    const now = new Date().toISOString();
    const lock = db
      .prepare("SELECT owner FROM queue_worker WHERE id=1 AND expires_at>?")
      .get(now) as { owner: string } | undefined;
    if (lock?.owner !== owner) throw Error("队列处理锁已失效");
    const sql = competitionId
      ? "SELECT q.competition_id,q.job_id,q.redo FROM competition_queue q JOIN queue_reviews r ON r.competition_id=q.competition_id WHERE q.competition_id=? AND q.state='queued' AND r.decision='valid' AND NOT EXISTS (SELECT 1 FROM job_controls jc WHERE jc.job_id=q.job_id) AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.id=q.job_id AND j.state IN ('paused','stopped')) ORDER BY q.added_at,q.rowid LIMIT 1"
      : "SELECT q.competition_id,q.job_id,q.redo FROM competition_queue q JOIN queue_reviews r ON r.competition_id=q.competition_id WHERE q.state='queued' AND r.decision='valid' AND NOT EXISTS (SELECT 1 FROM job_controls jc WHERE jc.job_id=q.job_id) AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.id=q.job_id AND j.state IN ('paused','stopped')) ORDER BY q.added_at,q.rowid LIMIT 1";
    const q = (
      competitionId
        ? db.prepare(sql).get(competitionId)
        : db.prepare(sql).get()
    ) as
      | { competition_id: string; job_id: string | null; redo: number }
      | undefined;
    if (!q) {
      db.exec("COMMIT");
      return null;
    }
    const prior = q.job_id
      ? getJob(db, q.job_id)
      : q.redo
        ? null
        : latestJob(db, q.competition_id, "automatic");
    const jobId =
      prior?.id || createJob(db, dir, q.competition_id, "automatic", {}, budget);
    if (prior && budget > prior.maxCalls) setBudget(db, jobId, budget);
    db.prepare(
      "UPDATE competition_queue SET state='processing',job_id=?,updated_at=?,error=NULL WHERE competition_id=?",
    ).run(jobId, now, q.competition_id);
    db.exec("COMMIT");
    return {
      competitionId: q.competition_id,
      jobId,
      resume: !!prior && prior.state !== "pending",
    };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function finishQueue(
  db: DatabaseSync,
  owner: string,
  id: string,
  state: "completed" | "failed" | "paused" | "stopped",
  error: string | null = null,
) {
  const now = new Date().toISOString();
  const result = db
    .prepare(
      "UPDATE competition_queue SET state=?,error=?,updated_at=? WHERE competition_id=? AND state='processing' AND EXISTS (SELECT 1 FROM queue_worker WHERE id=1 AND owner=? AND expires_at>?)",
    )
    .run(state, error, now, id, owner, now);
  if (!result.changes) throw Error("队列处理锁已失效，不能更新任务状态");
}

export function queueItem(
  db: DatabaseSync,
  competitionId: string,
): Record<string, unknown> | null {
  const row = db
    .prepare(
      `SELECT q.competition_id AS competitionId,q.state,q.job_id AS jobId,q.redo,q.added_at AS addedAt,q.updated_at AS updatedAt,q.error,
              COALESCE(r.decision,'unreviewed') AS reviewStatus,r.reason AS reviewReason,r.source_url AS reviewSourceUrl,r.quote AS reviewQuote,r.deadline AS reviewDeadline,r.reviewer,r.reviewed_at AS reviewedAt
       FROM competition_queue q LEFT JOIN queue_reviews r ON r.competition_id=q.competition_id
       WHERE q.competition_id=?`,
    )
    .get(competitionId) as Record<string, unknown> | undefined;
  return row ? { ...row } : null;
}

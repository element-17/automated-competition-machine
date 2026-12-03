/**
 * 任务（jobs）、预算控制、运行租约、产物与历史选题存储操作。
 */
import type { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Job } from "../types.js";
import {
  allocateUniqueJobId,
  formatJobFolderBase,
  isSafeJobId,
} from "../job-names.js";
import { ownerAlive } from "./lease.js";

export function createJob(
  db: DatabaseSync,
  dir: string,
  competitionId: string,
  kind: string,
  input: Record<string, unknown>,
  maxCalls: number,
): string {
  if (!Number.isInteger(maxCalls) || maxCalls < 1)
    throw Error("预算必须为正整数");
  const comp = db
    .prepare("SELECT title FROM competitions WHERE id=?")
    .get(competitionId) as { title?: string } | undefined;
  const base = formatJobFolderBase(comp?.title || "job", kind);
  const id = allocateUniqueJobId(base, (cand) => {
    if (db.prepare("SELECT 1 FROM jobs WHERE lower(id)=lower(?)").get(cand))
      return true;
    if (dir && dir !== ":memory:") {
      if (existsSync(join(dir, "jobs", cand))) return true;
    }
    return false;
  });
  const now = new Date().toISOString();
  db.prepare("INSERT INTO jobs VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(
    id,
    competitionId,
    kind,
    "pending",
    now,
    now,
    JSON.stringify(input),
    null,
    null,
    0,
    maxCalls,
  );
  return id;
}

/** 原子重命名任务 ID 并同步更新所有外键表与序列化路径字符串。 */
export function renameJobId(db: DatabaseSync, oldId: string, newId: string) {
  if (oldId === newId) return;
  if (!isSafeJobId(newId)) throw Error(`目标任务 ID 格式无效：${newId}`);
  const exists = db
    .prepare("SELECT 1 FROM jobs WHERE lower(id)=lower(?)")
    .get(newId);
  if (exists) throw Error(`目标任务 ID 已存在：${newId}`);
  const swapPath = (val: string | null) => {
    if (!val || !val.includes(oldId)) return val;
    return val
      .replaceAll(`jobs\\\\${oldId}`, `jobs\\\\${newId}`)
      .replaceAll(`jobs\\${oldId}`, `jobs\\${newId}`)
      .replaceAll(`jobs/${oldId}`, `jobs/${newId}`)
      .replaceAll(`"jobId":"${oldId}"`, `"jobId":"${newId}"`)
      .replaceAll(`"jobId": "${oldId}"`, `"jobId": "${newId}"`);
  };
  db.exec("PRAGMA foreign_keys=OFF");
  try {
    db.exec("BEGIN IMMEDIATE");
    try {
      const jobRow = db
        .prepare("SELECT result FROM jobs WHERE id=?")
        .get(oldId) as { result: string | null } | undefined;
      if (!jobRow) throw Error(`找不到任务：${oldId}`);
      db.prepare("UPDATE jobs SET id=?, result=? WHERE id=?").run(
        newId,
        swapPath(jobRow.result),
        oldId,
      );
      const artRows = db
        .prepare("SELECT id, path FROM artifacts WHERE job_id=?")
        .all(oldId) as { id: string; path: string }[];
      for (const a of artRows) {
        db.prepare("UPDATE artifacts SET job_id=?, path=? WHERE id=?").run(
          newId,
          swapPath(a.path) ?? a.path,
          a.id,
        );
      }
      db.prepare("UPDATE competition_queue SET job_id=? WHERE job_id=?").run(
        newId,
        oldId,
      );
      db.prepare("UPDATE job_controls SET job_id=? WHERE job_id=?").run(
        newId,
        oldId,
      );
      db.prepare("UPDATE job_runs SET job_id=? WHERE job_id=?").run(
        newId,
        oldId,
      );
      db.prepare("UPDATE concept_history SET job_id=? WHERE job_id=?").run(
        newId,
        oldId,
      );
      const delivRows = db
        .prepare("SELECT id, files, receipt FROM deliveries WHERE job_id=?")
        .all(oldId) as { id: string; files: string; receipt: string }[];
      for (const d of delivRows) {
        db.prepare(
          "UPDATE deliveries SET job_id=?, files=?, receipt=? WHERE id=?",
        ).run(
          newId,
          swapPath(d.files) ?? d.files,
          swapPath(d.receipt) ?? d.receipt,
          d.id,
        );
      }
      const auditRows = db
        .prepare("SELECT id, detail FROM audit_events WHERE job_id=?")
        .all(oldId) as { id: string; detail: string }[];
      for (const a of auditRows) {
        db.prepare("UPDATE audit_events SET job_id=?, detail=? WHERE id=?").run(
          newId,
          swapPath(a.detail) ?? a.detail,
          a.id,
        );
      }
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  } finally {
    db.exec("PRAGMA foreign_keys=ON");
  }
}

/** 删除指定任务记录及其附属产物/审计/交付表项；队列中引用该任务时清空 job_id 并恢复未完成项为 queued。 */
export function deleteJob(db: DatabaseSync, id: string) {
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(
      "UPDATE competition_queue SET job_id=NULL, state=CASE WHEN state IN ('failed','stopped','processing') THEN 'queued' ELSE state END, error=NULL WHERE job_id=?",
    ).run(id);
    db.prepare("DELETE FROM artifacts WHERE job_id=?").run(id);
    db.prepare("DELETE FROM job_controls WHERE job_id=?").run(id);
    db.prepare("DELETE FROM job_runs WHERE job_id=?").run(id);
    db.prepare("DELETE FROM concept_history WHERE job_id=?").run(id);
    db.prepare("DELETE FROM deliveries WHERE job_id=?").run(id);
    db.prepare("DELETE FROM audit_events WHERE job_id=?").run(id);
    db.prepare("DELETE FROM jobs WHERE id=?").run(id);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function getJob(db: DatabaseSync, id: string): Job {
  const x = db.prepare("SELECT * FROM jobs WHERE id=?").get(id) as any;
  if (!x) throw Error(`找不到任务：${id}`);
  return {
    id: x.id,
    competitionId: x.competition_id,
    kind: x.kind,
    state: x.state,
    createdAt: x.created_at,
    updatedAt: x.updated_at,
    input: JSON.parse(x.input),
    result: x.result ? JSON.parse(x.result) : null,
    error: x.error,
    calls: x.calls,
    maxCalls: x.max_calls,
  };
}

export function latestJob(
  db: DatabaseSync,
  competitionId: string,
  kind: string,
): Job | null {
  const x = db
    .prepare(
      "SELECT id FROM jobs WHERE competition_id=? AND kind=? ORDER BY created_at DESC, rowid DESC LIMIT 1",
    )
    .get(competitionId, kind) as { id: string } | undefined;
  return x ? getJob(db, x.id) : null;
}

export function jobsByCompetition(
  db: DatabaseSync,
  competitionId: string,
): Job[] {
  const rows = db
    .prepare(
      "SELECT id FROM jobs WHERE competition_id=? ORDER BY created_at DESC, rowid DESC",
    )
    .all(competitionId) as { id: string }[];
  return rows.map((r) => getJob(db, r.id));
}

export function setJob(
  db: DatabaseSync,
  id: string,
  state: string,
  error: string | null = null,
  result: unknown = null,
) {
  db.prepare(
    "UPDATE jobs SET state=?,error=?,result=COALESCE(?,result),updated_at=? WHERE id=?",
  ).run(
    state,
    error,
    result === null ? null : JSON.stringify(result),
    new Date().toISOString(),
    id,
  );
}

export function consumeCall(db: DatabaseSync, id: string) {
  const r = db
    .prepare("UPDATE jobs SET calls=calls+1 WHERE id=? AND calls<max_calls")
    .run(id);
  if (!r.changes)
    throw Error("已达到模型调用次数上限；任务已保留，可调整预算后恢复");
}

export function reserveCalls(db: DatabaseSync, id: string, count: number) {
  if (!Number.isInteger(count) || count < 1) throw Error("预算必须为正整数");
  const r = db
    .prepare(
      "UPDATE jobs SET calls=calls+? WHERE id=? AND calls+?<=max_calls",
    )
    .run(count, id, count);
  if (!r.changes)
    throw Error(`剩余预算不足，本阶段需要预留 ${count} 个预算单位`);
}

export function setBudget(db: DatabaseSync, id: string, max: number) {
  if (!Number.isSafeInteger(max) || max < 1) throw Error("预算必须为正整数");
  getJob(db, id);
  const changed = db
    .prepare("UPDATE jobs SET max_calls=?,updated_at=? WHERE id=? AND calls<=?")
    .run(max, new Date().toISOString(), id, max);
  if (!changed.changes) throw Error("预算总上限不能低于已消耗量");
}

export function jobControl(db: DatabaseSync, id: string) {
  getJob(db, id);
  return db
    .prepare(
      "SELECT action,requested_at AS requestedAt,prior_state AS priorState FROM job_controls WHERE job_id=?",
    )
    .get(id) as
    | { action: "pause" | "stop"; requestedAt: string; priorState: string }
    | undefined;
}

function activeJob(db: DatabaseSync, id: string) {
  const now = new Date().toISOString();
  const rows = db
    .prepare(
      "SELECT owner FROM job_runs WHERE job_id=? AND expires_at>? UNION ALL SELECT w.owner AS owner FROM competition_queue q,queue_worker w WHERE q.job_id=? AND q.state='processing' AND w.expires_at>?",
    )
    .all(id, now, id, now) as { owner: string }[];
  return rows.some((r) => ownerAlive(r.owner));
}

export function requestJobControl(
  db: DatabaseSync,
  id: string,
  action: "pause" | "stop",
) {
  if (!["pause", "stop"].includes(action)) throw Error("任务控制动作无效");
  db.exec("BEGIN IMMEDIATE");
  try {
    const job = getJob(db, id);
    if (["completed", "stopped"].includes(job.state))
      throw Error("已完成或已停止的任务不能更改；重新制作请创建新任务");
    if (jobControl(db, id)?.action === "stop" && action === "pause")
      throw Error("已请求停止，不能改为暂停");
    const now = new Date().toISOString(),
      prior = jobControl(db, id)?.priorState || job.state;
    db.prepare("INSERT OR REPLACE INTO job_controls VALUES(?,?,?,?)").run(
      id,
      action,
      now,
      prior,
    );
    const pending = activeJob(db, id);
    if (!pending) {
      const state = action === "pause" ? "paused" : "stopped";
      setJob(db, id, state);
      db.prepare(
        "UPDATE competition_queue SET state=?,updated_at=?,error=NULL WHERE job_id=?",
      ).run(state, now, id);
    }
    db.exec("COMMIT");
    return {
      action,
      pending,
      state: pending
        ? action === "pause"
          ? "pause_requested"
          : "stop_requested"
        : action === "pause"
          ? "paused"
          : "stopped",
    };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function resumeJob(db: DatabaseSync, id: string) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const job = getJob(db, id);
    if (
      job.state === "completed" ||
      job.state === "stopped" ||
      jobControl(db, id)?.action === "stop"
    )
      throw Error("已完成或已停止的任务不能继续；重新制作请创建新任务");
    if (activeJob(db, id))
      throw Error("任务仍在执行或等待暂停，请等待安全边界后继续");
    const resume = (jobControl(db, id)?.priorState || job.state) !== "pending";
    db.prepare("DELETE FROM job_controls WHERE job_id=?").run(id);
    const queued = !!db
      .prepare("SELECT 1 FROM competition_queue WHERE job_id=?")
      .get(id);
    if (queued)
      db.prepare(
        "UPDATE competition_queue SET state='queued',updated_at=?,error=NULL WHERE job_id=?",
      ).run(new Date().toISOString(), id);
    setJob(db, id, resume ? "failed" : "pending");
    db.exec("COMMIT");
    return { queued, resume };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function acquireJobRun(
  db: DatabaseSync,
  id: string,
  owner: string,
  leaseMs: number,
) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const now = new Date().toISOString();
    // 上一次执行被强制终止时进程已不存在，租约虽未到期也不能继续拦住恢复。
    const current = db
      .prepare("SELECT owner,expires_at FROM job_runs WHERE job_id=?")
      .get(id) as { owner: string; expires_at: string } | undefined;
    if (current && current.expires_at > now && ownerAlive(current.owner))
      throw Error("该任务已有执行进程，请勿重复恢复");
    const job = getJob(db, id);
    if (
      ["completed", "paused", "stopped"].includes(job.state) ||
      jobControl(db, id)
    )
      throw Error("任务当前不可执行，请先检查状态");
    db.prepare("INSERT OR REPLACE INTO job_runs VALUES(?,?,?)").run(
      id,
      owner,
      new Date(Date.now() + leaseMs).toISOString(),
    );
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function ownsJobRun(db: DatabaseSync, id: string, owner: string) {
  return !!db
    .prepare(
      "SELECT 1 FROM job_runs WHERE job_id=? AND owner=? AND expires_at>?",
    )
    .get(id, owner, new Date().toISOString());
}

export function heartbeatJobRun(
  db: DatabaseSync,
  id: string,
  owner: string,
  leaseMs: number,
) {
  return !!db
    .prepare(
      "UPDATE job_runs SET expires_at=? WHERE job_id=? AND owner=? AND expires_at>?",
    )
    .run(
      new Date(Date.now() + leaseMs).toISOString(),
      id,
      owner,
      new Date().toISOString(),
    ).changes;
}

export function releaseJobRun(db: DatabaseSync, id: string, owner: string) {
  db.prepare("DELETE FROM job_runs WHERE job_id=? AND owner=?").run(id, owner);
}

/** 最终状态与控制请求在同一事务决定，避免完成与暂停请求竞态。 */
export function finishJob(
  db: DatabaseSync,
  id: string,
  state: "completed" | "failed",
  error: string | null = null,
  result: unknown = null,
) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const action = jobControl(db, id)?.action;
    const actual =
      action === "pause" ? "paused" : action === "stop" ? "stopped" : state;
    setJob(db, id, actual, error, result);
    db.exec("COMMIT");
    return actual;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function recordArtifact(
  db: DatabaseSync,
  jobId: string,
  kind: string,
  path: string,
  model: string | null,
) {
  db.prepare("INSERT INTO artifacts VALUES(?,?,?,?,?,?)").run(
    randomUUID(),
    jobId,
    kind,
    path,
    model,
    new Date().toISOString(),
  );
}

export function listArtifacts(db: DatabaseSync, jobId: string) {
  return db
    .prepare(
      "SELECT kind,path,model,created_at FROM artifacts WHERE job_id=? ORDER BY created_at",
    )
    .all(jobId);
}

/** 记录已选定的参赛选题，供后续不同比赛规避重复套路与人群场景。 */
export function recordConcept(
  db: DatabaseSync,
  jobId: string,
  competitionId: string,
  idea: { title: string; audience?: string; problem?: string },
) {
  db.prepare(
    "INSERT OR REPLACE INTO concept_history(job_id,competition_id,title,audience,problem,created_at) VALUES(?,?,?,?,?,?)",
  ).run(
    jobId,
    competitionId,
    idea.title.trim(),
    (idea.audience || "").trim(),
    (idea.problem || "").trim(),
    new Date().toISOString(),
  );
}

/** 读取其他赛事最近选定过的选题列表，用于跨赛事反套路去重。 */
export function recentConcepts(
  db: DatabaseSync,
  excludeCompetitionId: string,
  limit = 12,
) {
  return db
    .prepare(
      "SELECT title,audience,problem,created_at AS createdAt FROM concept_history WHERE competition_id<>? ORDER BY created_at DESC LIMIT ?",
    )
    .all(excludeCompetitionId, Math.max(1, Math.min(50, Math.floor(limit)))) as {
    title: string;
    audience: string;
    problem: string;
    createdAt: string;
  }[];
}

export function recentSubmissionArtifacts(
  db: DatabaseSync,
  jobId: string,
  limit = 21,
) {
  const job = getJob(db, jobId);
  return db
    .prepare(
      `SELECT a.job_id AS jobId,a.path,a.created_at AS createdAt,c.title
       FROM artifacts a JOIN jobs j ON j.id=a.job_id
       JOIN competitions c ON c.id=j.competition_id
       WHERE a.kind='submission' AND j.state='completed'
         AND j.competition_id<>?
       GROUP BY a.job_id,a.path
       ORDER BY MAX(a.created_at) DESC,a.path LIMIT ?`,
    )
    .all(job.competitionId, Math.max(1, Math.min(100, Math.floor(limit)))) as {
    jobId: string;
    path: string;
    createdAt: string;
    title: string;
  }[];
}

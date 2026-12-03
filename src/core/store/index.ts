/**
 * SQLite 持久化数据层统一门面（聚合赛事档案、证据、任务、队列、交付与审计表操作）。
 */
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { Evidence, Job } from "../types.js";
import * as jobsRepo from "./jobs.js";
import * as queueRepo from "./queue.js";
import { initializeSchema } from "./schema.js";

export { leaseOwner, trackLeaseOnExit } from "./lease.js";
export { SCHEMA_VERSION } from "./schema.js";

export class Store {
  db: DatabaseSync;
  private readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
    this.db = new DatabaseSync(join(dir, "competition.sqlite"));
    initializeSchema(this.db);
  }

  /* ---------- 赛事、证据与来源记录 ---------- */
  addCompetition(url: string, title: string): string {
    const id = randomUUID(),
      now = new Date().toISOString();
    this.db
      .prepare(
        "INSERT OR IGNORE INTO competitions(id,url,title,created_at) VALUES(?,?,?,?)",
      )
      .run(id, url, title, now);
    return String(
      (
        this.db
          .prepare("SELECT id FROM competitions WHERE url=?")
          .get(url) as any
      ).id,
    );
  }
  competition(id: string): any {
    const c = this.db
      .prepare("SELECT * FROM competitions WHERE id=?")
      .get(id) as any;
    if (!c) throw Error(`找不到赛事：${id}`);
    return { ...c, brief: c.brief ? JSON.parse(c.brief) : null };
  }
  list(): any[] {
    return this.db
      .prepare(
        "SELECT id,title,url,created_at,brief FROM competitions ORDER BY created_at DESC",
      )
      .all()
      .map((c: any) => ({ ...c, brief: c.brief ? JSON.parse(c.brief) : null }));
  }
  setBrief(id: string, brief: unknown) {
    this.db
      .prepare("UPDATE competitions SET brief=? WHERE id=?")
      .run(JSON.stringify(brief), id);
  }
  putEvidence(e: Evidence) {
    this.db
      .prepare(
        `INSERT INTO evidence VALUES(?,?,?,?,?,?,?) ON CONFLICT(competition_id,url,kind) DO UPDATE SET title=excluded.title,text=excluded.text,fetched_at=excluded.fetched_at`,
      )
      .run(e.id, e.competitionId, e.url, e.title, e.text, e.fetchedAt, e.kind);
  }
  evidence(id: string): Evidence[] {
    return (
      this.db
        .prepare(
          "SELECT * FROM evidence WHERE competition_id=? ORDER BY fetched_at",
        )
        .all(id) as any[]
    ).map((x) => ({
      id: x.id,
      competitionId: x.competition_id,
      url: x.url,
      title: x.title,
      text: x.text,
      fetchedAt: x.fetched_at,
      kind: x.kind,
    }));
  }
  search(
    competitionId: string | null,
    query: string,
    results: unknown,
    error: string | null = null,
  ) {
    this.db
      .prepare("INSERT INTO searches VALUES(?,?,?,?,?,?)")
      .run(
        randomUUID(),
        competitionId,
        query,
        JSON.stringify(results),
        new Date().toISOString(),
        error,
      );
  }
  searches(id: string | null) {
    return this.db
      .prepare(
        "SELECT query,results,searched_at,error FROM searches WHERE competition_id IS ? ORDER BY searched_at",
      )
      .all(id);
  }
  sourceAttempt(
    id: string,
    url: string,
    kind: string,
    error: string | null = null,
  ) {
    this.db
      .prepare("INSERT INTO source_attempts VALUES(?,?,?,?,?,?)")
      .run(randomUUID(), id, url, kind, new Date().toISOString(), error);
  }
  sourceAttempts(id: string) {
    return this.db
      .prepare(
        "SELECT url,kind,attempted_at,error FROM source_attempts WHERE competition_id=? ORDER BY attempted_at",
      )
      .all(id);
  }

  /* ---------- 任务、预算、控制与产物（委托 jobs.ts） ---------- */
  createJob(
    competitionId: string,
    kind: string,
    input: Record<string, unknown>,
    maxCalls: number,
  ): string {
    return jobsRepo.createJob(
      this.db,
      this.dir,
      competitionId,
      kind,
      input,
      maxCalls,
    );
  }
  renameJobId(oldId: string, newId: string) {
    return jobsRepo.renameJobId(this.db, oldId, newId);
  }
  deleteJob(id: string) {
    return jobsRepo.deleteJob(this.db, id);
  }
  job(id: string): Job {
    return jobsRepo.getJob(this.db, id);
  }
  latestJob(competitionId: string, kind: string): Job | null {
    return jobsRepo.latestJob(this.db, competitionId, kind);
  }
  jobsByCompetition(competitionId: string): Job[] {
    return jobsRepo.jobsByCompetition(this.db, competitionId);
  }
  setJob(
    id: string,
    state: string,
    error: string | null = null,
    result: unknown = null,
  ) {
    return jobsRepo.setJob(this.db, id, state, error, result);
  }
  consumeCall(id: string) {
    return jobsRepo.consumeCall(this.db, id);
  }
  reserveCalls(id: string, count: number) {
    return jobsRepo.reserveCalls(this.db, id, count);
  }
  setBudget(id: string, max: number) {
    return jobsRepo.setBudget(this.db, id, max);
  }
  jobControl(id: string) {
    return jobsRepo.jobControl(this.db, id);
  }
  requestJobControl(id: string, action: "pause" | "stop") {
    return jobsRepo.requestJobControl(this.db, id, action);
  }
  resumeJob(id: string) {
    return jobsRepo.resumeJob(this.db, id);
  }
  acquireJobRun(id: string, owner: string, leaseMs: number) {
    return jobsRepo.acquireJobRun(this.db, id, owner, leaseMs);
  }
  ownsJobRun(id: string, owner: string) {
    return jobsRepo.ownsJobRun(this.db, id, owner);
  }
  heartbeatJobRun(id: string, owner: string, leaseMs: number) {
    return jobsRepo.heartbeatJobRun(this.db, id, owner, leaseMs);
  }
  releaseJobRun(id: string, owner: string) {
    return jobsRepo.releaseJobRun(this.db, id, owner);
  }
  finishJob(
    id: string,
    state: "completed" | "failed",
    error: string | null = null,
    result: unknown = null,
  ) {
    return jobsRepo.finishJob(this.db, id, state, error, result);
  }
  artifact(jobId: string, kind: string, path: string, model: string | null) {
    return jobsRepo.recordArtifact(this.db, jobId, kind, path, model);
  }
  artifacts(jobId: string) {
    return jobsRepo.listArtifacts(this.db, jobId);
  }
  recordConcept(
    jobId: string,
    competitionId: string,
    idea: { title: string; audience?: string; problem?: string },
  ) {
    return jobsRepo.recordConcept(this.db, jobId, competitionId, idea);
  }
  recentConcepts(excludeCompetitionId: string, limit = 12) {
    return jobsRepo.recentConcepts(this.db, excludeCompetitionId, limit);
  }
  recentSubmissionArtifacts(jobId: string, limit = 21) {
    return jobsRepo.recentSubmissionArtifacts(this.db, jobId, limit);
  }

  /* ---------- 队列、审核与工作进程租约（委托 queue.ts） ---------- */
  enqueue(id: string, redo = false): boolean {
    return queueRepo.enqueue(this.db, id, redo);
  }
  addCandidate(id: string): boolean {
    return queueRepo.addCandidate(this.db, id);
  }
  queue() {
    return queueRepo.listQueue(this.db);
  }
  queueStats() {
    return queueRepo.queueStats(this.db);
  }
  queueReviewCandidates(limit: number, id?: string, force = false) {
    return queueRepo.queueReviewCandidates(this.db, limit, id, force);
  }
  countQueueForReview() {
    return queueRepo.countQueueForReview(this.db);
  }
  queuePage(
    limit: number,
    offset: number,
    search?: string,
    reviewStatus?: string,
  ) {
    return queueRepo.queuePage(this.db, limit, offset, search, reviewStatus);
  }
  queueCount(search?: string, reviewStatus?: string) {
    return queueRepo.queueCount(this.db, search, reviewStatus);
  }
  queueReviewHistory(id: string) {
    return queueRepo.queueReviewHistory(this.db, id);
  }
  expireQueueReviews(today: string) {
    return queueRepo.expireQueueReviews(this.db, today);
  }
  setQueueReview(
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
    return queueRepo.setQueueReview(this.db, id, review, expected);
  }
  updateQueue(id: string, title: string, url: string) {
    return queueRepo.updateQueue(this.db, id, title, url);
  }
  deleteQueue(id: string) {
    return queueRepo.deleteQueue(this.db, id);
  }
  retryQueue(id?: string) {
    return queueRepo.retryQueue(this.db, id);
  }
  acquireWorker(owner: string, leaseMs: number) {
    return queueRepo.acquireWorker(this.db, owner, leaseMs);
  }
  heartbeatWorker(owner: string, leaseMs: number): boolean {
    return queueRepo.heartbeatWorker(this.db, owner, leaseMs);
  }
  releaseWorker(owner: string) {
    return queueRepo.releaseWorker(this.db, owner);
  }
  claimQueue(owner: string, budget: number, competitionId?: string) {
    return queueRepo.claimQueue(
      this.db,
      this.dir,
      owner,
      budget,
      competitionId,
    );
  }
  finishQueue(
    owner: string,
    id: string,
    state: "completed" | "failed" | "paused" | "stopped",
    error: string | null = null,
  ) {
    return queueRepo.finishQueue(this.db, owner, id, state, error);
  }
  queueItem(competitionId: string): Record<string, unknown> | null {
    return queueRepo.queueItem(this.db, competitionId);
  }

  /* ---------- 交付记录、审计溯源与实体前缀解析 ---------- */
  addDelivery(receipt: {
    id: string;
    jobId: string;
    competitionId: string;
    channel: string;
    status: string;
    target: string;
    files: string[];
    summary: string;
    createdAt: string;
  }) {
    this.db
      .prepare(
        "INSERT OR REPLACE INTO deliveries(id,job_id,competition_id,channel,status,target,files,summary,receipt,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      .run(
        receipt.id,
        receipt.jobId,
        receipt.competitionId,
        receipt.channel,
        receipt.status,
        receipt.target,
        JSON.stringify(receipt.files),
        receipt.summary,
        JSON.stringify(receipt),
        receipt.createdAt,
      );
  }
  deliveries(jobId?: string): Record<string, unknown>[] {
    const rows = (
      jobId
        ? this.db
            .prepare(
              "SELECT receipt FROM deliveries WHERE job_id=? ORDER BY created_at DESC",
            )
            .all(jobId)
        : this.db
            .prepare(
              "SELECT receipt FROM deliveries ORDER BY created_at DESC LIMIT 50",
            )
            .all()
    ) as { receipt: string }[];
    return rows.map((r) => JSON.parse(r.receipt));
  }
  deliveriesByCompetition(competitionId: string): Record<string, unknown>[] {
    const rows = this.db
      .prepare(
        "SELECT receipt FROM deliveries WHERE competition_id=? ORDER BY created_at DESC",
      )
      .all(competitionId) as { receipt: string }[];
    return rows.map((r) => JSON.parse(r.receipt));
  }
  recordAudit(entry: {
    competitionId?: string | null;
    jobId?: string | null;
    stage: string;
    event: string;
    actor?: string | null;
    status: string;
    detail?: Record<string, unknown>;
    createdAt?: string;
  }): string {
    const id = randomUUID();
    const createdAt = entry.createdAt || new Date().toISOString();
    this.db
      .prepare(
        "INSERT INTO audit_events(id,competition_id,job_id,stage,event,actor,status,detail,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
      )
      .run(
        id,
        entry.competitionId ?? null,
        entry.jobId ?? null,
        entry.stage,
        entry.event,
        entry.actor ?? null,
        entry.status,
        JSON.stringify(entry.detail ?? {}),
        createdAt,
      );
    return id;
  }
  auditEvents(
    filter: {
      competitionId?: string;
      jobId?: string;
      limit?: number;
    } = {},
  ): {
    id: string;
    competitionId: string | null;
    jobId: string | null;
    stage: string;
    event: string;
    actor: string | null;
    status: string;
    detail: Record<string, unknown>;
    createdAt: string;
  }[] {
    const limit = Math.max(1, Math.min(500, Math.floor(filter.limit ?? 200)));
    let rows: any[];
    if (filter.competitionId && filter.jobId) {
      rows = this.db
        .prepare(
          "SELECT * FROM audit_events WHERE competition_id=? OR job_id=? ORDER BY created_at ASC, rowid ASC LIMIT ?",
        )
        .all(filter.competitionId, filter.jobId, limit);
    } else if (filter.competitionId) {
      rows = this.db
        .prepare(
          "SELECT * FROM audit_events WHERE competition_id=? ORDER BY created_at ASC, rowid ASC LIMIT ?",
        )
        .all(filter.competitionId, limit);
    } else if (filter.jobId) {
      rows = this.db
        .prepare(
          "SELECT * FROM audit_events WHERE job_id=? ORDER BY created_at ASC, rowid ASC LIMIT ?",
        )
        .all(filter.jobId, limit);
    } else {
      rows = this.db
        .prepare(
          "SELECT * FROM audit_events ORDER BY created_at DESC, rowid DESC LIMIT ?",
        )
        .all(limit);
    }
    return rows.map((r) => ({
      id: r.id,
      competitionId: r.competition_id,
      jobId: r.job_id,
      stage: r.stage,
      event: r.event,
      actor: r.actor,
      status: r.status,
      detail: JSON.parse(r.detail || "{}"),
      createdAt: r.created_at,
    }));
  }
  resolveEntityId(
    idOrPrefix: string,
  ): { kind: "job" | "competition"; id: string } | null {
    const q = idOrPrefix.trim();
    if (!q) return null;
    if (this.db.prepare("SELECT 1 FROM jobs WHERE id=?").get(q)) {
      return { kind: "job", id: q };
    }
    if (this.db.prepare("SELECT 1 FROM competitions WHERE id=?").get(q)) {
      return { kind: "competition", id: q };
    }
    if (q.length >= 2) {
      const jobs = this.db
        .prepare("SELECT id FROM jobs WHERE id LIKE ? LIMIT 2")
        .all(`${q}%`) as { id: string }[];
      if (jobs.length === 1) return { kind: "job", id: jobs[0]!.id };
      const comps = this.db
        .prepare("SELECT id FROM competitions WHERE id LIKE ? LIMIT 2")
        .all(`${q}%`) as { id: string }[];
      if (comps.length === 1) return { kind: "competition", id: comps[0]!.id };
      const fuzzyJobs = this.db
        .prepare("SELECT id FROM jobs WHERE id LIKE ? LIMIT 2")
        .all(`%${q}%`) as { id: string }[];
      if (fuzzyJobs.length === 1) return { kind: "job", id: fuzzyJobs[0]!.id };
    }
    return null;
  }
  close() {
    this.db.close();
  }
}

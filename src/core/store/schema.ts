/**
 * SQLite 表结构初始化与基于 PRAGMA user_version 的递增迁移。
 */
import type { DatabaseSync } from "node:sqlite";

type Migration = {
  version: number;
  name: string;
  up(db: DatabaseSync): void;
};

const BASE_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS competitions(id TEXT PRIMARY KEY,url TEXT NOT NULL UNIQUE,title TEXT NOT NULL,created_at TEXT NOT NULL,brief TEXT);
  CREATE TABLE IF NOT EXISTS evidence(id TEXT PRIMARY KEY,competition_id TEXT NOT NULL,url TEXT NOT NULL,title TEXT NOT NULL,text TEXT NOT NULL,fetched_at TEXT NOT NULL,kind TEXT NOT NULL, UNIQUE(competition_id,url,kind));
  CREATE TABLE IF NOT EXISTS searches(id TEXT PRIMARY KEY,competition_id TEXT,query TEXT NOT NULL,results TEXT NOT NULL,searched_at TEXT NOT NULL,error TEXT);
  CREATE TABLE IF NOT EXISTS source_attempts(id TEXT PRIMARY KEY,competition_id TEXT NOT NULL,url TEXT NOT NULL,kind TEXT NOT NULL,attempted_at TEXT NOT NULL,error TEXT);
  CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,competition_id TEXT NOT NULL,kind TEXT NOT NULL,state TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,input TEXT NOT NULL,result TEXT,error TEXT,calls INTEGER NOT NULL DEFAULT 0,max_calls INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS artifacts(id TEXT PRIMARY KEY,job_id TEXT NOT NULL,kind TEXT NOT NULL,path TEXT NOT NULL,model TEXT,created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS competition_queue(competition_id TEXT PRIMARY KEY REFERENCES competitions(id),state TEXT NOT NULL,job_id TEXT REFERENCES jobs(id),redo INTEGER NOT NULL DEFAULT 0,added_at TEXT NOT NULL,updated_at TEXT NOT NULL,error TEXT);
  CREATE TABLE IF NOT EXISTS queue_worker(id INTEGER PRIMARY KEY CHECK(id=1),owner TEXT NOT NULL,expires_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS job_controls(job_id TEXT PRIMARY KEY REFERENCES jobs(id),action TEXT NOT NULL,requested_at TEXT NOT NULL,prior_state TEXT NOT NULL DEFAULT 'failed');
  CREATE TABLE IF NOT EXISTS job_runs(job_id TEXT PRIMARY KEY REFERENCES jobs(id),owner TEXT NOT NULL,expires_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS queue_reviews(competition_id TEXT PRIMARY KEY REFERENCES competitions(id),decision TEXT NOT NULL,reason TEXT NOT NULL,source_url TEXT,quote TEXT,deadline TEXT,reviewer TEXT NOT NULL,reviewed_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS queue_review_history(id TEXT PRIMARY KEY,competition_id TEXT NOT NULL,decision TEXT NOT NULL,reason TEXT NOT NULL,source_url TEXT,quote TEXT,deadline TEXT,reviewer TEXT NOT NULL,reviewed_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS concept_history(job_id TEXT PRIMARY KEY,competition_id TEXT NOT NULL,title TEXT NOT NULL,audience TEXT NOT NULL DEFAULT '',problem TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS deliveries(id TEXT PRIMARY KEY,job_id TEXT NOT NULL,competition_id TEXT NOT NULL,channel TEXT NOT NULL,status TEXT NOT NULL,target TEXT NOT NULL,files TEXT NOT NULL,summary TEXT NOT NULL,receipt TEXT NOT NULL,created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS audit_events(id TEXT PRIMARY KEY,competition_id TEXT,job_id TEXT,stage TEXT NOT NULL,event TEXT NOT NULL,actor TEXT,status TEXT NOT NULL,detail TEXT NOT NULL,created_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_audit_comp ON audit_events(competition_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_audit_job ON audit_events(job_id, created_at);
`;

const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: "initial_schema",
    up(db) {
      db.exec(BASE_SCHEMA_SQL);
    },
  },
  {
    version: 2,
    name: "add_job_controls_prior_state",
    up(db) {
      const cols = db.prepare("PRAGMA table_info(job_controls)").all() as {
        name: string;
      }[];
      if (!cols.some((c) => c.name === "prior_state")) {
        db.exec(
          "ALTER TABLE job_controls ADD COLUMN prior_state TEXT NOT NULL DEFAULT 'failed'",
        );
      }
    },
  },
];

export const SCHEMA_VERSION = MIGRATIONS.at(-1)!.version;

/** 应用基础 PRAGMA 并按 user_version 顺序执行尚未落地的数据库迁移。 */
export function initializeSchema(db: DatabaseSync): void {
  db.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
  const row = db.prepare("PRAGMA user_version").get() as {
    user_version?: number;
  };
  let current = Number(row?.user_version ?? 0);
  for (const m of MIGRATIONS) {
    if (current >= m.version) continue;
    db.exec("BEGIN IMMEDIATE");
    try {
      m.up(db);
      db.exec(`PRAGMA user_version = ${m.version}`);
      db.exec("COMMIT");
      current = m.version;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
}

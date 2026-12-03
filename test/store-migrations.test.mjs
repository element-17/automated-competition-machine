import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SCHEMA_VERSION, Store } from "../dist/core/store.js";

test("旧库（user_version=0 且缺少 prior_state 列）可幂等升级到最新版本", () => {
  const dir = mkdtempSync(join(tmpdir(), "compete-migrate-"));
  try {
    const dbPath = join(dir, "competition.sqlite");
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      CREATE TABLE competitions(id TEXT PRIMARY KEY,url TEXT NOT NULL UNIQUE,title TEXT NOT NULL,created_at TEXT NOT NULL,brief TEXT);
      CREATE TABLE jobs(id TEXT PRIMARY KEY,competition_id TEXT NOT NULL,kind TEXT NOT NULL,state TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,input TEXT NOT NULL,result TEXT,error TEXT,calls INTEGER NOT NULL DEFAULT 0,max_calls INTEGER NOT NULL);
      CREATE TABLE job_controls(job_id TEXT PRIMARY KEY REFERENCES jobs(id),action TEXT NOT NULL,requested_at TEXT NOT NULL);
    `);
    legacy
      .prepare("INSERT INTO competitions VALUES(?,?,?,?,NULL)")
      .run("c1", "https://example.edu.cn/1", "旧版测试赛事", "2025-01-01T00:00:00Z");
    legacy
      .prepare("INSERT INTO jobs VALUES(?,?,?,?,?,?,?,NULL,NULL,0,20)")
      .run("j1", "c1", "automatic", "running", "2025-01-01T00:00:00Z", "2025-01-01T00:00:00Z", "{}");
    legacy
      .prepare("INSERT INTO job_controls VALUES(?,?,?)")
      .run("j1", "pause", "2025-01-01T00:01:00Z");
    assert.equal(legacy.prepare("PRAGMA user_version").get().user_version, 0);
    legacy.close();

    const store = new Store(dir);
    try {
      const ver = store.db.prepare("PRAGMA user_version").get().user_version;
      assert.equal(ver, SCHEMA_VERSION);
      const ctrl = store.jobControl("j1");
      assert.equal(ctrl?.action, "pause");
      assert.equal(ctrl?.priorState, "failed");
      // 确认补建的新表均可正常读写
      assert.deepEqual(store.auditEvents({ competitionId: "c1" }), []);
      assert.deepEqual(store.deliveries("j1"), []);
    } finally {
      store.close();
    }

    // 再次打开已升级数据库应保持幂等无报错
    const reopened = new Store(dir);
    try {
      assert.equal(reopened.db.prepare("PRAGMA user_version").get().user_version, SCHEMA_VERSION);
      assert.equal(reopened.competition("c1").title, "旧版测试赛事");
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

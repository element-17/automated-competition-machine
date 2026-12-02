import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../dist/core/store.js";
import { processQueue } from "../dist/competition/queue.js";

function setupQueue(count) {
  const dir = mkdtempSync(join(tmpdir(), "queue-concurrency-"));
  const store = new Store(dir);
  const ids = [];
  for (let i = 0; i < count; i++) {
    const id = store.addCompetition(
      `https://example.test/comp-${i}`,
      `测试竞赛-${i}`,
    );
    store.enqueue(id);
    store.setQueueReview(id, {
      decision: "valid",
      reason: "测试通过",
      reviewer: "manual",
    });
    ids.push(id);
  }
  return { dir, store, ids };
}

test("processQueue runs multiple competitions concurrently when concurrency > 1", async () => {
  const { dir, store, ids } = setupQueue(3);
  try {
    let active = 0;
    let peak = 0;
    const processed = await processQueue(store, {
      limit: 3,
      budget: 10,
      concurrency: 3,
      dataDir: dir,
      run: async (task) => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 80));
        active--;
        return { ok: true, id: task.competitionId };
      },
    });
    assert.equal(processed.length, 3);
    assert.equal(peak, 3, `expected peak concurrency 3, got ${peak}`);
    assert.ok(processed.every((x) => !x.error));
    assert.deepEqual(
      new Set(processed.map((x) => x.competitionId)),
      new Set(ids),
    );
    for (const row of store.queue()) {
      assert.equal(row.state, "completed");
    }
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("processQueue competitionIds targets only specified items in parallel", async () => {
  const { dir, store, ids } = setupQueue(4);
  try {
    const target = [ids[1], ids[3]];
    let active = 0;
    let peak = 0;
    const processed = await processQueue(store, {
      limit: 4,
      budget: 10,
      concurrency: 2,
      competitionIds: target,
      run: async (task) => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 60));
        active--;
        return { ok: true, id: task.competitionId };
      },
    });
    assert.equal(processed.length, 2);
    assert.equal(peak, 2);
    assert.deepEqual(
      new Set(processed.map((x) => x.competitionId)),
      new Set(target),
    );
    const byId = new Map(store.queue().map((x) => [x.competitionId, x.state]));
    assert.equal(byId.get(ids[0]), "queued");
    assert.equal(byId.get(ids[1]), "completed");
    assert.equal(byId.get(ids[2]), "queued");
    assert.equal(byId.get(ids[3]), "completed");
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

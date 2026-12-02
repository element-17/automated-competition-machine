import type { Store } from "../core/store.js";
import { leaseOwner, trackLeaseOnExit } from "../core/store.js";
import { stampCompletedJobFolder } from "../core/job-names.js";
import { todayChina } from "./screening.js";

const LEASE_MS = 5 * 60_000;
type Task = { competitionId: string; jobId: string; resume: boolean };
export async function processQueue(
  store: Store,
  options: {
    limit: number;
    budget: number;
    concurrency?: number;
    competitionId?: string;
    competitionIds?: string[];
    dataDir?: string;
    run: (task: Task) => Promise<unknown>;
    onStart?: (task: Task) => void;
    onError?: (task: Task, error: string) => void;
  },
) {
  const concurrency = options.concurrency ?? 1;
  if (
    !Number.isInteger(options.limit) ||
    options.limit < 1 ||
    !Number.isInteger(options.budget) ||
    options.budget < 1 ||
    !Number.isInteger(concurrency) ||
    concurrency < 1
  )
    throw Error("limit、budget 和 concurrency 必须为正整数");
  const targetList =
    options.competitionIds && options.competitionIds.length
      ? [...new Set(options.competitionIds)]
      : options.competitionId
        ? [options.competitionId]
        : null;
  const owner = leaseOwner();
  store.acquireWorker(owner, LEASE_MS);
  const heartbeat = setInterval(() => {
    try {
      if (!store.heartbeatWorker(owner, LEASE_MS))
        console.error("队列处理锁已失效，当前任务结束后将停止");
    } catch (e) {
      console.error(`队列处理锁续期失败：${String(e)}`);
    }
  }, 15_000);
  heartbeat.unref();
  // Ctrl+C 或关窗口时立刻释放队列锁，否则下一次 work 要等 5 分钟租约过期。
  const detach = trackLeaseOnExit(() => {
    clearInterval(heartbeat);
    store.releaseWorker(owner);
  });
  const processed: {
    competitionId: string;
    jobId: string;
    result?: unknown;
    error?: string;
  }[] = [];
  let claimed = 0;
  let targetCursor = 0;
  let stopClaiming = false;
  let fatalError: unknown = null;

  const claimNext = (): Task | null => {
    if (stopClaiming || claimed >= options.limit) return null;
    if (targetList) {
      while (targetCursor < targetList.length) {
        const cid = targetList[targetCursor++]!;
        const task = store.claimQueue(owner, options.budget, cid);
        if (task) {
          claimed++;
          return task;
        }
      }
      return null;
    }
    const task = store.claimQueue(owner, options.budget);
    if (task) claimed++;
    return task;
  };

  const workerLoop = async () => {
    while (true) {
      let task: Task | null;
      try {
        task = claimNext();
      } catch (e) {
        stopClaiming = true;
        fatalError ??= e;
        return;
      }
      if (!task) return;
      options.onStart?.(task);
      try {
        const result =
          store.job(task.jobId).state === "completed"
            ? store.job(task.jobId).result
            : await options.run(task);
        if (!store.heartbeatWorker(owner, LEASE_MS))
          throw Error("队列处理锁已失效");
        const state = store.finishJob(task.jobId, "completed");
        store.finishQueue(owner, task.competitionId, state);
        const finalJobId =
          state === "completed" && options.dataDir
            ? stampCompletedJobFolder(store, options.dataDir, task.jobId)
            : task.jobId;
        processed.push({
          competitionId: task.competitionId,
          jobId: finalJobId,
          ...(state === "completed"
            ? { result }
            : { error: state === "paused" ? "任务已暂停" : "任务已停止" }),
        });
        if (state === "paused" || state === "stopped") {
          stopClaiming = true;
          return;
        }
      } catch (e) {
        if (!store.heartbeatWorker(owner, LEASE_MS)) {
          stopClaiming = true;
          fatalError ??= e;
          return;
        }
        const error = e instanceof Error ? e.message : String(e);
        const state = store.finishJob(task.jobId, "failed", error);
        store.finishQueue(owner, task.competitionId, state, error);
        processed.push({
          competitionId: task.competitionId,
          jobId: task.jobId,
          error,
        });
        options.onError?.(task, error);
        if (state === "paused" || state === "stopped") {
          stopClaiming = true;
          return;
        }
      }
    }
  };

  try {
    store.expireQueueReviews(todayChina());
    const workerCount = Math.min(
      concurrency,
      options.limit,
      targetList ? Math.max(1, targetList.length) : options.limit,
    );
    await Promise.all(Array.from({ length: workerCount }, () => workerLoop()));
    if (fatalError) throw fatalError;
    return processed;
  } finally {
    detach();
  }
}

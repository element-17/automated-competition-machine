/**
 * 进程租约标识、存活探测与退出清理。
 */
import { randomUUID } from "node:crypto";

/** 租约所有者带进程号：进程已退出时租约立即失效，不必等满 5 分钟。 */
export const leaseOwner = () => `${randomUUID()}:${process.pid}`;

/** 所有者进程是否还活着；没有进程号的旧记录无法判断，按存活处理。 */
export function ownerAlive(owner: string) {
  const pid = Number(owner.split(":").at(-1));
  if (!Number.isInteger(pid) || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * 退出时释放租约：Ctrl+C、关窗口或被 kill 时，租约不清理会让下一次 work/resume 白等 5 分钟。
 * 处理函数只做同步数据库删除，跑完立即按信号退出。
 */
const exitCleanups = new Set<() => void>();
let exitHandlersInstalled = false;

export function trackLeaseOnExit(release: () => void): () => void {
  if (!exitHandlersInstalled) {
    exitHandlersInstalled = true;
    const run = () => {
      for (const cleanup of [...exitCleanups]) {
        try {
          cleanup();
        } catch {
          // 数据库可能已关闭，忽略退出清理时的二次异常
        }
      }
      exitCleanups.clear();
    };
    process.once("exit", run);
    for (const [signal, code] of [
      ["SIGINT", 130],
      ["SIGTERM", 143],
      ["SIGHUP", 129],
    ] as const)
      process.once(signal, () => {
        run();
        process.exit(code);
      });
  }
  exitCleanups.add(release);
  return () => {
    exitCleanups.delete(release);
    release();
  };
}

import {
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { extname, join } from "node:path";
import type { Store } from "./store.js";

const RESERVED_WIN_NAME = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?$/i;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STAMP_PREFIX_RE = /^\d{8}-\d{4}_/;
const TEXT_META_EXTS = new Set([".json", ".jsonl", ".md", ".txt", ".eml"]);

/** 校验任务 ID / 目录名是否可安全作为单级文件夹名（支持中文赛事名，拒绝路径穿越与 Windows 非法字符）。 */
export function isSafeJobId(id: string): boolean {
  if (!id || id.length > 120) return false;
  if (id === "." || id === ".." || id.includes("..")) return false;
  if (/[\\/:*?"<>|\x00-\x1f]/.test(id)) return false;
  if (/^\s|\s$|\.$/.test(id)) return false;
  if (RESERVED_WIN_NAME.test(id)) return false;
  return true;
}

export function isHashLikeJobId(id: string): boolean {
  return UUID_RE.test(id);
}

export function hasTimestampPrefix(id: string): boolean {
  return STAMP_PREFIX_RE.test(id);
}

/** 按中国时间（UTC+8）格式化完成时间戳前缀，如 20261202-1034，便于资源管理器按时间排序。 */
export function formatCompletionStamp(at: string | Date = new Date()): string {
  const date = at instanceof Date ? at : new Date(at);
  const ms = Number.isNaN(date.getTime()) ? Date.now() : date.getTime();
  // 使用固定 UTC+8，避免受主机时区环境变量差异影响
  const bj = new Date(ms + 8 * 3600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${bj.getUTCFullYear()}${pad(bj.getUTCMonth() + 1)}${pad(bj.getUTCDate())}-${pad(bj.getUTCHours())}${pad(bj.getUTCMinutes())}`;
}

/**
 * 将赛事标题整理为简洁可读、Windows 路径安全的目录基础名（≤42 字，无空格，保留核心届次与赛事名）。
 * 非 automatic 类型附加中文后缀（如 -研究、-翻译、-报告），避免与主制作任务争用纯净赛事名。
 */
export function formatJobFolderBase(title: string, kind = "automatic"): string {
  let s = String(title || "").normalize("NFKC").trim();
  // 去掉抓取自高校通知列表的日期与编号前缀（如 "2026.11.24 "、"09-18 .2026 "、"【竞赛通知-2026065】"）
  for (let i = 0; i < 4; i++) {
    const next = s
      .replace(/^\d{4}[./-]\d{1,2}[./-]\d{1,2}\s*/u, "")
      .replace(/^\d{2}-\d{2}\s*\.\s*\d{4}\s*/u, "")
      .replace(/^【(?:竞赛通知[^】]*|免费参赛|权威主办|国赛\/省赛[^】]*)】\s*/u, "")
      .replace(/^(?:上海交通大学中文主页_|创意星球\s*[-—–]\s*)/u, "")
      .replace(/^关于(?:举办|组织参加|开展)\s*/u, "")
      .trim();
    if (next === s) break;
    s = next;
  }
  // 截去混入标题里的正文片段（如 " 一、参赛对象及要求..."）与站点后缀
  s = s
    .replace(/\s+一、[\s\S]*$/u, "")
    .replace(
      /\s*[-—–_|]+\s*(?:大学生竞赛|赛氪竞赛网|创意星球命题详情|中国人工智能学会|外国语学院|英文巴士|活动--中国作家网|创新创业学院|创新创业教育与指导中心|共青团[^\s]+|教务处|传媒学院|艺术学院)[\s\S]*$/u,
      "",
    )
    .replace(/[，,]\s*CANN开源社区[\s\S]*$/u, "")
    .trim();
  // 去掉冗长尾部“参赛简章（免费参赛）”“报名通知”“征稿启事（一号）”“的通知”等（仅在剩余足够长时剥离）
  const strippedTail = s
    .replace(
      /(?:参赛简章|报名通知|征稿启事|作品征集通知|校内选拔赛的通知|的通知|官网)(?:[（(][^）)]*[）)])?\s*_?$/u,
      "",
    )
    .trim();
  if (strippedTail.length >= 6) s = strippedTail;

  // 替换路径非法字符与空白为连字符
  s = s
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, "-")
    .replace(/[“”"'《》【】\[\]]/g, "")
    .replace(/[—–｜|]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-_.·\s]+|[-_.·\s]+$/g, "");

  // 限制基础长度，确保嵌套 task/round/filename 在 Windows 260 字符路径限制内
  const maxBase = 42;
  if ([...s].length > maxBase) {
    s = [...s].slice(0, maxBase).join("").replace(/[-_.·\s]+$/g, "");
  }
  if (!s || RESERVED_WIN_NAME.test(s)) s = "job";

  const kindSuffix: Record<string, string> = {
    research: "-研究",
    translation: "-翻译",
    report: "-报告",
  };
  const suffix = kindSuffix[kind] || "";
  const full = `${s}${suffix}`;
  return isSafeJobId(full) ? full : "job";
}

/** 分配唯一任务目录名：优先不带数字后缀；若重名则依次追加 -2、-3… */
export function allocateUniqueJobId(
  base: string,
  isTaken: (candidate: string) => boolean,
): string {
  const clean = isSafeJobId(base) ? base : "job";
  if (!isTaken(clean)) return clean;
  for (let n = 2; n < 10_000; n++) {
    const candidate = `${clean}-${n}`;
    if (!isTaken(candidate)) return candidate;
  }
  return `${clean}-${Date.now()}`;
}

function hasFinalDeliverables(jobDir: string): boolean {
  const finalDir = join(jobDir, "final");
  if (!existsSync(finalDir)) return false;
  const stack = [finalDir];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const name of readdirSync(cur)) {
      const full = join(cur, name);
      const st = statSync(full);
      if (st.isDirectory()) stack.push(full);
      else if (st.isFile() && st.size > 0) return true;
    }
  }
  return false;
}

function replaceJobIdInText(text: string, oldId: string, newId: string): string {
  if (!text.includes(oldId)) return text;
  // 依次替换常见路径形态（JSON 双反斜杠、Windows 单反斜杠、POSIX 斜杠）以及直接引用的 jobId
  return text
    .replaceAll(`jobs\\\\${oldId}`, `jobs\\\\${newId}`)
    .replaceAll(`jobs\\${oldId}`, `jobs\\${newId}`)
    .replaceAll(`jobs/${oldId}`, `jobs/${newId}`)
    .replaceAll(`"jobId":"${oldId}"`, `"jobId":"${newId}"`)
    .replaceAll(`"jobId": "${oldId}"`, `"jobId": "${newId}"`)
    .replaceAll(`\`${oldId}\``, `\`${newId}\``);
}

function rewriteJobDirMetadata(jobDir: string, oldId: string, newId: string) {
  if (!existsSync(jobDir)) return;
  const visit = (dir: string, depth: number) => {
    if (depth > 3) return;
    for (const name of readdirSync(dir)) {
      // 不改动 final/ 成品内容或大二进制目录
      if (depth === 0 && (name === "final" || name === "agent-runtime")) continue;
      const full = join(dir, name);
      const st = statSync(full);
      if (st.isDirectory()) {
        if (name === "deliveries" || depth >= 1) visit(full, depth + 1);
        continue;
      }
      if (!st.isFile() || st.size > 16 * 1024 * 1024) continue;
      if (!TEXT_META_EXTS.has(extname(name).toLowerCase())) continue;
      const raw = readFileSync(full, "utf8");
      const updated = replaceJobIdInText(raw, oldId, newId);
      if (updated !== raw) writeFileSync(full, updated, "utf8");
    }
  };
  visit(jobDir, 0);
}

export interface RenamedJobRecord {
  oldId: string;
  newId: string;
  title: string;
  state: string;
  hasFinal: boolean;
}

/**
 * 将现有哈希/UUID 任务目录批量重命名为对应赛事名称，并同步更新 SQLite 外键与任务内元数据路径。
 * 优先级：含有效 final/ 成品的已完成任务优先获得不带序号的纯净赛事名，历史失败/旧任务自动追加 -2、-3。
 */
export function migrateHashJobFolders(
  store: Store,
  dataDir: string,
): { renamed: RenamedJobRecord[]; skipped: number } {
  const jobsRoot = join(dataDir, "jobs");
  const rows = store.db
    .prepare(
      `SELECT j.id, j.competition_id, j.kind, j.state, j.updated_at, j.created_at, c.title
       FROM jobs j
       LEFT JOIN competitions c ON c.id = j.competition_id`,
    )
    .all() as {
    id: string;
    competition_id: string;
    kind: string;
    state: string;
    updated_at: string;
    created_at: string;
    title: string | null;
  }[];

  const existingIds = new Set(rows.map((r) => r.id));
  const diskDirs = new Set(existsSync(jobsRoot) ? readdirSync(jobsRoot) : []);
  const targets = rows
    .filter((r) => isHashLikeJobId(r.id))
    .map((r) => ({
      ...r,
      hasFinal: hasFinalDeliverables(join(jobsRoot, r.id)),
    }));

  // 含有效成品的 completed 任务排最前（最新优先），确保拿走最干净的无序号目录名
  targets.sort((a, b) => {
    const score = (x: typeof a) =>
      (x.state === "completed" && x.hasFinal ? 4 : 0) +
      (x.state === "completed" ? 2 : 0) +
      (x.hasFinal ? 1 : 0);
    const diff = score(b) - score(a);
    if (diff !== 0) return diff;
    return String(b.updated_at).localeCompare(String(a.updated_at));
  });

  const renamed: RenamedJobRecord[] = [];
  for (const row of targets) {
    const base = formatJobFolderBase(row.title || row.id, row.kind);
    const newId = allocateUniqueJobId(
      base,
      (cand) => existingIds.has(cand) || diskDirs.has(cand),
    );
    const oldDir = join(jobsRoot, row.id);
    const newDir = join(jobsRoot, newId);
    const hadDir = existsSync(oldDir);

    if (hadDir) renameSync(oldDir, newDir);
    try {
      store.renameJobId(row.id, newId);
    } catch (e) {
      if (hadDir && existsSync(newDir) && !existsSync(oldDir)) {
        renameSync(newDir, oldDir);
      }
      throw e;
    }
    if (hadDir) rewriteJobDirMetadata(newDir, row.id, newId);

    existingIds.delete(row.id);
    existingIds.add(newId);
    diskDirs.delete(row.id);
    diskDirs.add(newId);
    renamed.push({
      oldId: row.id,
      newId,
      title: row.title || "",
      state: row.state,
      hasFinal: row.hasFinal,
    });
  }
  return { renamed, skipped: rows.length - targets.length };
}

/**
 * 为已完成（或指定保留）的任务目录在名称前加上完成时间戳前缀（YYYYMMDD-HHmm_比赛名），
 * 并同步更新 SQLite 与任务目录内的路径引用；已带时间戳前缀时幂等跳过。
 */
export function stampCompletedJobFolder(
  store: Store,
  dataDir: string,
  jobId: string,
  completedAt?: string | Date,
): string {
  if (hasTimestampPrefix(jobId)) return jobId;
  const job = store.job(jobId);
  const stamp = formatCompletionStamp(completedAt || job.updatedAt || new Date());
  const cleanName = jobId.replace(STAMP_PREFIX_RE, "");
  const jobsRoot = join(dataDir, "jobs");
  const newId = allocateUniqueJobId(`${stamp}_${cleanName}`, (cand) => {
    if (
      store.db
        .prepare("SELECT 1 FROM jobs WHERE lower(id)=lower(?)")
        .get(cand)
    )
      return true;
    return existsSync(join(jobsRoot, cand));
  });

  const oldDir = join(jobsRoot, jobId);
  const newDir = join(jobsRoot, newId);
  const hadDir = existsSync(oldDir);
  if (hadDir) renameSync(oldDir, newDir);
  try {
    store.renameJobId(jobId, newId);
  } catch (e) {
    if (hadDir && existsSync(newDir) && !existsSync(oldDir)) {
      renameSync(newDir, oldDir);
    }
    throw e;
  }
  if (hadDir) rewriteJobDirMetadata(newDir, jobId, newId);
  return newId;
}

/** 彻底删除单个任务目录及数据库内关联任务记录（保留赛事档案与队列项本身以便后续重跑）。 */
export function deleteJobCompletely(
  store: Store,
  dataDir: string,
  jobId: string,
) {
  store.deleteJob(jobId);
  const dir = join(dataDir, "jobs", jobId);
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
}

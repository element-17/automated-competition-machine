/**
 * 打包与最终提交包汇编。
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import JSZip from "jszip";
import { fixedFileName, resolveFileName } from "../../artifacts/delivery-checks.js";
import type { DeliverableResult } from "../shared.js";
import type { Plan } from "./plan.js";
import { jobDir, type Ctx, type TaskResult } from "./shared.js";

const safeName = (x: string) =>
  x
    .replace(/[\\/:*?"<>|\r\n]/g, "_")
    .trim()
    .slice(0, 80)
    .replace(/^\.+$/, "") || "file";

/** 把计划中指定的任务产物打成压缩包；软件放入源码目录，不嵌套压缩包。 */
export async function buildPackages(
  ctx: Ctx,
  plan: Plan,
  results: TaskResult[],
): Promise<(DeliverableResult & { deliverable: number })[]> {
  const out: (DeliverableResult & { deliverable: number })[] = [];
  for (const [i, pkg] of plan.packages.entries()) {
    const zip = new JSZip();
    for (const id of pkg.includes) {
      const r = results.find((x) => x.id === id);
      // 缺件不能靠“草稿压缩包”掩盖：打包对象必须全部通过验收。
      if (
        !r ||
        r.status !== "submission" ||
        !r.artifactPaths.length ||
        !r.checks.length ||
        r.checks.some((c) => c.status !== "passed")
      )
        throw Error(`压缩包 ${pkg.name} 引用的任务 ${id} 没有通过完整验收`);
      for (const p of r.artifactPaths) {
        // 只使用已经生成并核对的归档，不能重新读取可能变化的工作区。
        if (r.kind === "software" && extname(p) === ".zip") {
          const archive = await JSZip.loadAsync(await readFile(p));
          const prefix = zip.files[`${safeName(r.title)}/`]
            ? `${safeName(r.title)}-${r.id}`
            : safeName(r.title);
          for (const file of Object.values(archive.files))
            if (!file.dir)
              zip.file(
                `${prefix}/${file.name}`,
                await file.async("nodebuffer"),
              );
        } else {
          const name = `${safeName(r.title)}${extname(p)}`;
          zip.file(
            zip.file(name) ? `${safeName(r.title)}-${r.id}${extname(p)}` : name,
            await readFile(p),
          );
        }
      }
    }
    const officialName =
      fixedFileName(ctx.brief.deliverables[pkg.deliverable]?.naming) ||
      resolveFileName(
        ctx.brief.deliverables[pkg.deliverable]?.naming,
        {
          ...ctx.cfg.profile,
          workTitle: ctx.idea?.title || pkg.name.replace(/\.zip$/i, ""),
        },
        "zip",
      );
    const name = officialName?.toLowerCase().endsWith(".zip")
      ? officialName
      : safeName(pkg.name).replace(/\.zip$/i, "") + ".zip";
    const folder = join(jobDir(ctx), `package-${i + 1}`);
    await mkdir(folder, { recursive: true });
    const path = join(folder, name);
    await writeFile(path, await zip.generateAsync({ type: "nodebuffer" }));
    const item = ctx.brief.deliverables[pkg.deliverable];
    out.push({
      deliverable: pkg.deliverable,
      type: item?.type || pkg.name,
      requestedFormats: item?.formats || [],
      status: "submission",
      artifactPaths: [path],
      gaps: [],
    });
  }
  return out;
}

/**
 * 最后一步：把所有要提交的文件按交付物分目录复制到 `final/`，再打成一个最终提交包。
 * 只有一个文件时也照样生成——用户拿到的永远是可直接提交的文件，而不是任务目录里的中间产物。
 * 待补资料、受阻说明等辅助材料不进入提交包。
 */
export async function buildFinalBundle(
  ctx: Ctx,
  results: TaskResult[],
  packages: (DeliverableResult & { deliverable: number })[],
  packaged: Set<string>,
): Promise<{ path: string; files: string[] }> {
  const items = [...results.filter((r) => !packaged.has(r.id)), ...packages];
  if (!items.length) throw Error("没有任何通过验收的交付物，无法生成提交包");
  if (!items.some((r) => r.artifactPaths.length))
    throw Error("交付物没有实际文件，无法生成提交包");
  const folder = join(jobDir(ctx), "final");
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  const zip = new JSZip();
  const names = new Set<string>();
  const files: string[] = [];
  for (const r of items) {
    const dir = `${r.deliverable + 1}-${safeName(ctx.brief.deliverables[r.deliverable]?.type || "作品")}`;
    for (const p of r.artifactPaths) {
      const base = p.split(/[\\/]/).pop()!;
      let name = `${dir}/${base}`;
      for (let n = 2; names.has(name); n++) name = `${dir}/${n}-${base}`;
      names.add(name);
      const data = await readFile(p);
      zip.file(name, data);
      const copy = join(folder, ...name.split("/"));
      await mkdir(dirname(copy), { recursive: true });
      await writeFile(copy, data);
      files.push(copy);
    }
  }
  const path = join(
    folder,
    `${safeName(ctx.competitionTitle).slice(0, 40)}-最终提交包.zip`,
  );
  await writeFile(path, await zip.generateAsync({ type: "nodebuffer" }));
  return { path, files };
}

/**
 * 交付物硬约束校验：字数、页数、体积、分辨率、格式、数量、命名与附件。
 */
import { basename, extname } from "node:path";
import type { Brief } from "../../core/types.js";
import {
  fixedFileName,
  parseBounds,
  resolveFileName,
  statedInfoRule,
} from "./rules.js";
import type {
  ArtifactMetrics,
  Bounds,
  NamingValues,
  RequirementCheck,
} from "./types.js";

export type {
  ArtifactMetrics,
  NamingValues,
  RequirementCheck,
} from "./types.js";
export { measureArtifact } from "./measure.js";
export {
  fieldsInRule,
  fixedFileName,
  formatArtifactMetadata,
  missingNamingParts,
  parseBounds,
  requiredDocumentImages,
  resolveFileName,
} from "./rules.js";

function checked(
  id: string,
  requirement: string,
  actual: number | undefined,
  bounds: Bounds,
  unit: string,
  detail: string,
): RequirementCheck {
  return {
    id,
    requirement,
    actual,
    ...bounds,
    unit,
    status:
      actual === undefined
        ? "unverified"
        : (bounds.minimum !== undefined && actual < bounds.minimum) ||
            (bounds.maximum !== undefined && actual > bounds.maximum)
          ? "failed"
          : "passed",
    details: [
      actual === undefined
        ? `无法测量${unit}；${detail}`
        : `实测 ${actual} ${unit}；${detail}`,
    ],
  };
}

const unknown = (
  id: string,
  requirement: string,
  reason: string,
): RequirementCheck => ({
  id,
  requirement,
  status: "unverified",
  details: [reason],
});

export function checkLimits(
  limits: string[],
  metrics: ArtifactMetrics[],
): RequirementCheck[] {
  return limits.flatMap((raw, index) => {
    const id = `limit-${index + 1}`,
      trimmed = raw.trim();
    const single = metrics.length === 1 ? metrics[0] : undefined;
    // 字数：明确口径的按该口径算；只写“不少于 X 字”时按正文汉字+标点计，并在说明里写清口径。
    const chars =
      /^(?:全文)?(?:含标点不含空白字符数|含标点不含空格字数)[：:]?\s*(.*)$/.exec(
        trimmed,
      );
    if (chars) {
      const bounds = parseBounds(chars[1]!, "(?:字|字符)");
      if (bounds)
        return [
          checked(
            id,
            raw,
            single?.characters,
            bounds,
            "字符",
            "从导出文件提取全文，包含标题和标点，排除空白",
          ),
        ];
    }
    // “正文不少于3000字”“正文1800至3000汉字”“字数3000-5000字”这类常见要求，按口径直接用实测汉字数/字符数核对。
    const plainChars = parseBounds(
      trimmed.replace(/^(?:正文|全文|作品|稿件)?(?:汉字数|字数|字符数)?[：:]?\s*/i, ""),
      "(?:汉字|字|字符)",
    );
    if (plainChars && /字/.test(trimmed)) {
      const wantHan = /汉字/.test(trimmed);
      return [
        checked(
          id,
          raw,
          wantHan ? single?.hanCharacters : single?.characters,
          plainChars,
          wantHan ? "汉字" : "字符",
          wantHan
            ? "从导出文件提取全文后按中文汉字（Script=Han）精确计数"
            : "从导出文件提取全文（含标题和标点、不含空白）后计数；未标注口径时以此为准",
        ),
      ];
    }
    const words = /^(?:全文)?英文单词数[：:]?\s*(.*)$/.exec(trimmed);
    if (words) {
      const bounds = parseBounds(words[1]!, "(?:词|words?)");
      if (bounds)
        return [
          checked(
            id,
            raw,
            single?.words,
            bounds,
            "词",
            "按连续字母/数字计词，包含标题，连字符和撇号连接的词计为一词",
          ),
        ];
    }
    const pages = parseBounds(
      trimmed.replace(/^(?:页数|幻灯片数|PPT页数)[：:]?\s*/i, ""),
      "(?:页|张幻灯片)",
    );
    if (pages)
      return [
        checked(
          id,
          raw,
          single?.pages,
          pages,
          "页",
          "PDF/PPTX 读取实际页数；Word 尚无渲染页数",
        ),
      ];
    const size =
      /^(?:每个)?(?:文件大小|文件体积|大小)?[：:]?\s*(.*?)(KiB|MiB|KB|MB|字节|bytes?)$/i.exec(
        trimmed,
      );
    if (size) {
      const bounds = parseBounds(size[1]!.trim(), "");
      if (bounds) {
        const scale = /^(MiB|MB)$/i.test(size[2]!)
          ? /MiB/i.test(size[2]!)
            ? 1024 ** 2
            : 1e6
          : /^(KiB|KB)$/i.test(size[2]!)
            ? /KiB/i.test(size[2]!)
              ? 1024
              : 1000
            : 1;
        return metrics.length
          ? metrics.map((m, i) =>
              checked(
                `${id}-${i + 1}`,
                raw,
                m.bytes / scale,
                bounds,
                size[2]!,
                basename(m.path),
              ),
            )
          : [unknown(id, raw, "没有实际文件可检查")];
      }
    }
    const dimensions =
      /^(?:图片)?(?:尺寸|分辨率)[：:]?\s*(\d+)\s*[x×*]\s*(\d+)\s*(?:px|像素)$/i.exec(
        trimmed,
      );
    if (dimensions)
      return [
        checked(
          `${id}-width`,
          raw,
          single?.width,
          { minimum: Number(dimensions[1]), maximum: Number(dimensions[1]) },
          "像素宽",
          "读取图片元数据",
        ),
        checked(
          `${id}-height`,
          raw,
          single?.height,
          { minimum: Number(dimensions[2]), maximum: Number(dimensions[2]) },
          "像素高",
          "读取图片元数据",
        ),
      ];
    // “稿末注明作者姓名、学校、联系电话”这类要求：检查全文里这些信息确实出现了。
    const stated = statedInfoRule(trimmed, metrics);
    if (stated) return [{ ...stated, id }];
    return [
      unknown(
        id,
        raw,
        "规则未转换为可靠的自动检查；需要人工确认适用范围和计数口径",
      ),
    ];
  });
}

export function checkDelivery(
  item: Brief["deliverables"][number],
  metrics: ArtifactMetrics[],
  values: NamingValues = {},
): RequirementCheck[] {
  const checks = checkLimits(item.limits, metrics);
  // 公告常写中文说法（“Word文档”“PDF文件”“Excel表格”），先按中文词归一，再按别名归一到实际扩展名。
  const chinese: Record<string, string> = {
    word文档: "docx",
    word文件: "docx",
    word版: "docx",
    "word 文档": "docx",
    excel表格: "xlsx",
    excel文件: "xlsx",
    pdf文件: "pdf",
    pdf文档: "pdf",
    ppt演示文稿: "pptx",
    压缩包: "zip",
    纯文本: "txt",
  };
  const aliases: Record<string, string> = {
    word: "docx",
    excel: "xlsx",
    powerpoint: "pptx",
    ppt: "pptx",
    jpeg: "jpg",
    markdown: "md",
  };
  const formats = item.formats.flatMap((x) =>
    x
      .toLowerCase()
      .split(/\s*(?:\/|或|、|,)\s*/)
      .map((f) => {
        const norm = f.trim().replace(/^\./, "");
        const zh = chinese[norm.replace(/\s+/g, "")];
        return aliases[zh || norm] || zh || norm;
      }),
  );
  checks.unshift({
    id: "files",
    requirement: "至少存在一个实际产物",
    status: metrics.length ? "passed" : "failed",
    details: [`实际产物 ${metrics.length} 个`],
  });
  for (const [index, metric] of metrics.entries())
    if (metric.errors.length)
      checks.push({
        id: `read-${index + 1}`,
        requirement: "文件可读取",
        status: "failed",
        details: [
          `${basename(metric.path)} 无法完整读取：${metric.errors.join("；")}`,
        ],
      });
  checks.push({
    id: "format",
    requirement: `交付格式：${item.formats.join("/") || "未明确"}`,
    status: !formats.length
      ? "unverified"
      : !metrics.length ||
          metrics.some(
            (m) =>
              !formats.includes(
                extname(m.path)
                  .slice(1)
                  .toLowerCase()
                  .replace(/^jpeg$/, "jpg"),
              ),
          )
        ? "failed"
        : "passed",
    details: [
      `实际格式：${metrics.map((m) => extname(m.path)).join("、") || "无文件"}`,
    ],
  });
  if (item.quantity) {
    const bounds = parseBounds(item.quantity, "(?:份|个|件|张|套|文件)?");
    checks.push(
      bounds
        ? checked(
            "quantity",
            item.quantity,
            metrics.length,
            bounds,
            "份",
            "统计该交付物的最终独立文件；压缩包计一份",
          )
        : unknown(
            "quantity",
            item.quantity,
            "数量规则含范围或对象歧义，需人工核对",
          ),
    );
  }
  if (item.naming) {
    // 命名规则里带姓名、学校等占位词时，用用户资料和作品标题解析成真实文件名。
    const extensions = [
      ...new Set(
        metrics.map((metric) => extname(metric.path).slice(1).toLowerCase()),
      ),
    ];
    const extension = extensions.length === 1 ? extensions[0] : undefined;
    const name =
      fixedFileName(item.naming) ||
      resolveFileName(item.naming, values, extension);
    checks.push(
      name
        ? {
            id: "naming",
            requirement: item.naming,
            status:
              metrics.length === 1 && basename(metrics[0]!.path) === name
                ? "passed"
                : "failed",
            details: [
              `要求文件名 ${name}；实际 ${metrics.map((m) => basename(m.path)).join("、") || "无文件"}`,
            ],
          }
        : unknown(
            "naming",
            item.naming,
            "命名规则需要未提供的作者/学校信息，尚未自动核实",
          ),
    );
  }
  for (const [index, attachment] of item.attachments.entries()) {
    const name = fixedFileName(attachment);
    checks.push(
      name
        ? {
            id: `attachment-${index + 1}`,
            requirement: attachment,
            status: metrics.some(
              (m) =>
                basename(m.path) === name ||
                m.entries?.some((p) => p.split("/").at(-1) === name),
            )
              ? "passed"
              : "failed",
            details: [
              `检查实际文件及 ZIP 内文件名：${name}；内容真实性仍需审核`,
            ],
          }
        : unknown(
            `attachment-${index + 1}`,
            attachment,
            "附件要求没有明确文件名，尚未验证对应文件及内容",
          ),
    );
  }
  return checks;
}

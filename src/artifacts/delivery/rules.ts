/**
 * 交付规则解析：数值上下限、命名规则、表单字段与客观指标摘要。
 */
import { basename } from "node:path";
import { hasFieldValue } from "../templates.js";
import type {
  ArtifactMetrics,
  Bounds,
  NamingValues,
  RequirementCheck,
} from "./types.js";

/** 完整匹配短句，避免把“摘要 200 字、全文 3000 字”等局部规则当作整件规则。 */
export function parseBounds(raw: string, unit: string): Bounds | null {
  const text = raw
    .trim()
    .replace(/[。.]$/, "")
    .replace(/\s+/g, "")
    .replace(/[，,](?=\d{3}(?:\D|$))/g, "");
  const range = new RegExp(
    `^(\\d+(?:\\.\\d+)?)[~～—–-](\\d+(?:\\.\\d+)?)${unit}$`,
    "i",
  ).exec(text);
  if (range) {
    const minimum = Number(range[1]),
      maximum = Number(range[2]);
    return minimum <= maximum ? { minimum, maximum } : null;
  }
  const prefix = new RegExp(
    `^(不超过|不得超过|最多|至多|不多于|不少于|不得少于|至少|不低于|等于|恰好)?(\\d+(?:\\.\\d+)?)${unit}(以内|以下|以上)?$`,
    "i",
  ).exec(text);
  if (!prefix) return null;
  const n = Number(prefix[2]),
    pre = prefix[1] || "",
    post = prefix[3] || "";
  const min = /不少于|不得少于|至少|不低于/.test(pre) || post === "以上",
    max =
      /不超过|不得超过|最多|至多|不多于/.test(pre) || /以内|以下/.test(post);
  if (min && max) return null;
  return min
    ? { minimum: n }
    : max
      ? { maximum: n }
      : { minimum: n, maximum: n };
}

export function fixedFileName(
  naming: string | null | undefined,
): string | null {
  if (!naming) return null;
  const text = naming
    .trim()
    .replace(/^(?:文件名|命名)(?:必须)?(?:为|：|:)\s*/, "")
    // 反引号/书名号内引用的字面文件名：剥掉包裹符号再校验。
    .replace(/^[\`「“"']|[」\`”"']$/g, "")
    .replace(/^[\`\`]+|[\`\`]+$/g, "");
  if (
    /[\\/:*?"<>|\r\n{}\[\]]/.test(text) ||
    /姓名|作者|学校|学号|作品名称|赛道名称|项目名称|团队|待填/.test(text) ||
    /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])\./i.test(text) ||
    text.startsWith(".") ||
    text.length > 120
  )
    return null;
  // 官方文件名常带空格（“附件2 校内选拔赛报名表.docx”），空格本身不是非法字符。
  return /^[^\\/:*?"<>|\r\n]{1,110}\.[a-z0-9]{1,10}$/i.test(text)
    ? text
    : null;
}

/** 命名规则里可以由用户资料和作品标题确定的占位词。 */
const namingFields: [RegExp, string][] = [
  [/作者姓名|参赛者姓名|学生姓名|姓名/g, "name"],
  [/学校名称|学校/g, "school"],
  [/学院/g, "college"],
  [/团队名称|队伍名称|队名/g, "teamName"],
  [/指导教师|指导老师/g, "advisor"],
  [/学号/g, "studentId"],
  // 赛道名称来自赛事分组，程序无法可靠推断，留给人工命名。
  [/赛道名称|参赛赛道/g, "__track"],
  [/项目名称|作品名称|作品标题/g, "workTitle"],
];

/** 命名规则里仍然缺值的占位词，用来向用户精确要点信息，而不是让他自己猜文件名。 */
export function missingNamingParts(
  naming: string | null | undefined,
  values: NamingValues,
): string[] {
  if (!naming) return [];
  const text = naming
    .trim()
    .replace(/^(?:文件名|命名)(?:必须)?(?:为|：|:)\s*/, "")
    .replace(/[（(][^）)]*例[：:][^）)]*[）)]/g, "");
  return [
    ...new Set(
      namingFields.flatMap(([re, key]) =>
        new RegExp(re.source).test(text) && !values[key as keyof NamingValues]?.trim()
          ? [re.source.split("|")[0]!]
          : [],
      ),
    ),
  ];
}

/**
 * 把“赛道名称_作品名称_作者姓名”这类命名规则变成真实文件名。
 * 规则本身没写扩展名时用实际产物格式补上；仍有未确定的个人信息时返回 null，交给人工命名。
 */
export function resolveFileName(
  naming: string | null | undefined,
  values: NamingValues,
  extension?: string,
): string | null {
  if (!naming) return null;
  // 规则里用反引号/书名号外引用完整字面文件名时直接取用（“文件名精确为 `xxx.docx`”）。
  const literal = /[`「“"']((?:[^`」”"']|\.[A-Za-z0-9]{1,10}?)*)[`」”"']/i.exec(
    naming,
  );
  if (literal && /\.[a-z0-9]{1,10}$/i.test(literal[1]!)) {
    let literalText = literal[1]!;
    let literalUnresolved = false;
    for (const [re, key] of namingFields) {
      literalText = literalText.replace(re, () => {
        const v = values[key as keyof NamingValues]?.trim();
        if (!v) {
          literalUnresolved = true;
          return "\u0000";
        }
        return v.replace(/[\\/:*?"<>|\r\n]/g, "_");
      });
    }
    if (literalUnresolved) return null;
    return fixedFileName(literalText);
  }
  let text = naming
    .trim()
    .replace(/^(?:文件名|命名)(?:必须)?(?:为|：|:)\s*/, "")
    .replace(/^[「“"']|[」”"']$/g, "")
    .replace(/[（(][^）)]*例[：:][^）)]*[）)]/g, "")
    // 命名规则后面的补充说明（“团队作品须注明成员分工”）不是文件名的一部分。
    .replace(/[，,；;].*$/, "")
    .trim();
  if (!text) return null;
  let unresolved = false;
  for (const [re, key] of namingFields) {
    text = text.replace(re, () => {
      const v = values[key as keyof NamingValues]?.trim();
      if (!v) {
        unresolved = true;
        return "\u0000";
      }
      return v.replace(/[\\/:*?"<>|\r\n]/g, "_");
    });
  }
  if (unresolved || /\u0000/.test(text)) return null;
  // 中文规则里的“_”分隔符要保留，但重复和首尾的分隔符要去掉。
  text = text.replace(/_+/g, "_").replace(/^[_\-\s]+|[_\-\s]+$/g, "");
  if (!text) return null;
  if (!/\.[a-z0-9]{1,10}$/i.test(text)) {
    const ext = extension?.toLowerCase().replace(/^\./, "");
    if (!ext) return null;
    text = `${text}.${ext}`;
  }
  return fixedFileName(text);
}

/** 表单栏目常见的结尾词；用于区分“报名表要填哪些栏目”和“论文要有哪些章节”。 */
const formFieldTail =
  /(?:名称|姓名|学号|工号|证号|编号|电话|手机|邮箱|地址|日期|时间|签字|签名|盖章|意见|备注|身份|身份证号|专业|学院|学校|单位|类别|组别|团队|赛题|赛区|方向|职务|职称|号码|邮件|院系|[状式表])$/;

/**
 * “报名表需填写团队名称、参赛赛题和所在赛区”这类规则，可以用文档里实际存在的栏目标签核对。
 * 只认能逐项定位到的字段；无法拆解的规则仍然交人工确认。
 */
export function fieldsInRule(rule: string, available: string[]): string[] | null {
  return parseFieldRules(rule, available)?.map((field) => field.name) || null;
}

type FieldRule = { name: string; mode: "present" | "value" | "optional" };
const fieldVerb = /(?:必须|需要|需|须|应|要)?(填写|注明|标注|写明|列出|附上|包含|包括|设置|设有|列有|具有)/;
const negatedBeforeVerb = /(?:不得|不可|不能|不要|不应|无须|无需|不必|严禁|禁止|切勿|忌|不|无|未)\s*$/;
const optionalField = /(?:可(?:以)?|允许)(?:留空|留白|为空|不填)|选填|非必填/;

function parseFieldRules(rule: string, available: string[]): FieldRule[] | null {
  const result: FieldRule[] = [];
  let mode: FieldRule["mode"] = "value",
    started = false;
  for (const clause of rule.split(/[。；;]/).filter((x) => x.trim())) {
    const first = fieldVerb.exec(clause);
    let body = clause;
    if (first) {
      // 匿名要求（“不包含参赛者身份信息”“不得注明作者姓名”）是否定约束，不是必填栏目。
      if (negatedBeforeVerb.test(clause.slice(0, first.index))) continue;
      mode = /设置|设有|列有|具有/.test(first[1]!) ? "present" : "value";
      if (/包含|包括/.test(first[1]!) && /栏目|字段|栏$/.test(clause)) mode = "present";
      body = clause.slice(first.index + first[0].length);
      started = true;
    } else if (!started && !optionalField.test(clause)) return null;
    for (let item of body
      .split(/[、，,]|以及|和|及|与|并/)
      .map((x) => x.trim())
      .filter(Boolean)) {
      const verb = fieldVerb.exec(item);
      if (verb) {
        if (negatedBeforeVerb.test(item.slice(0, verb.index))) continue;
        if (verb.index === 0) {
          mode = /设置|设有|列有|具有/.test(verb[1]!) ? "present" : "value";
          item = item.slice(verb[0].length);
        }
      }
      const allowEmpty = optionalField.test(item);
      item = item
        .replace(/[（(][^）)]*(?:选填|留空|留白|非必填)[^）)]*[）)]/g, "")
        .replace(/(?:可(?:以)?|允许)(?:留空|留白|为空|不填)|选填|非必填/g, "")
        .replace(/(?:栏目|字段|信息|等内容|栏|等)$/, "")
        .trim();
      const range =
        /^(.*?)(\d+)(?:的)?(.*?)(?:至|到|—|–|－|-)(.*?)(\d+)(?:的)?(.*)$/.exec(
          item,
        );
      const names: string[] = [];
      if (range) {
        const from = Number(range[2]),
          to = Number(range[5]);
        if (from > to || to - from > 30) return null;
        for (let n = from; n <= to; n++)
          names.push(`${range[1] || range[4]}${n}${range[6] || range[3]}`);
      } else names.push(item);
      for (const name of names) {
        if (
          !name ||
          name.length > 30 ||
          (!formFieldTail.test(name) && !available.includes(name))
        )
          return null;
        result.push({ name, mode: allowEmpty ? "optional" : mode });
      }
    }
  }
  if (!result.length) return null;
  const optional = new Set(
    result.filter((x) => x.mode === "optional").map((x) => x.name),
  );
  return [
    ...new Map(
      result.map((x) => [
        x.name,
        { ...x, mode: optional.has(x.name) ? ("optional" as const) : x.mode },
      ]),
    ).values(),
  ];
}

const fieldAliases = [
  ["姓名", "作者姓名", "参赛者姓名", "学生姓名", "作者", "参赛者", "署名"],
  ["联系电话", "电话", "手机", "手机号", "手机号码", "联系方式"],
  ["学校", "所在学校", "学校名称", "就读学校", "院校"],
  ["邮箱", "电子邮箱", "邮件"],
  ["通讯地址", "联系地址", "地址"],
];
const normalizeField = (name: string) => {
  const text = name.replace(/\s|的/g, "");
  return fieldAliases.find((group) => group.includes(text))?.[0] || text;
};
const sameField = (a: string, b: string) => normalizeField(a) === normalizeField(b);
const escapePattern = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 冒号不可被当成值，后一个标签也不可被跨行吞进前一个字段。 */
function textFieldValues(text: string, names: string[]): Record<string, string[]> {
  const labels = [
    ...new Set([
      ...names,
      ...fieldAliases.flat(),
      "学号",
      "身份证号",
      "学校",
      "学院",
      "单位",
      "日期",
      "备注",
    ]),
  ];
  const pattern = new RegExp(
    `(${labels
      .sort((a, b) => b.length - a.length)
      .map(escapePattern)
      .join("|")})[ \\t]*[：:]`,
    "g",
  );
  const matches = [...text.matchAll(pattern)];
  const values: Record<string, string[]> = {};
  matches.forEach((match, index) => {
    const rest = text
      .slice(match.index! + match[0].length, matches[index + 1]?.index)
      .trim();
    const value = rest
      .split(/\r?\n|[；;]/)[0]!
      .replace(/[、，,]\s*$/, "")
      .trim();
    (values[match[1]!] ||= []).push(value);
  });
  return values;
}

function validFieldValue(name: string, value: string): boolean {
  if (
    !hasFieldValue(value) ||
    sameField(name, value) ||
    /^[^：:]{1,30}[：:]/.test(value)
  )
    return false;
  if (/电话|手机/.test(name))
    return (
      /^\+?[\d()（） -]+$/.test(value) && value.replace(/\D/g, "").length >= 6
    );
  if (/邮箱|邮件/.test(name))
    return /^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/.test(value);
  return true;
}

export function statedInfoRule(
  rule: string,
  metrics: ArtifactMetrics[],
): RequirementCheck | null {
  const labels = metrics.flatMap((m) => m.fields || []);
  const asked = parseFieldRules(rule, labels);
  if (!asked) return null;
  const textValues = metrics.map((m) =>
    textFieldValues(m.text || "", [...labels, ...asked.map((x) => x.name)]),
  );
  const failures: string[] = [],
    details: string[] = [];
  let actual = 0;
  for (const field of asked) {
    const values = metrics.flatMap((m, index) => {
      const structured = Object.entries(m.fieldValues || {}).filter(([key]) =>
        sameField(key, field.name),
      );
      return (
        structured.length
          ? structured
          : Object.entries(textValues[index]!).filter(([key]) =>
              sameField(key, field.name),
            )
      ).flatMap(([, value]) => value);
    });
    const present =
      labels.some((label) => sameField(label, field.name)) || values.length > 0;
    const filled =
      values.length > 0 &&
      values.every((value) => validFieldValue(field.name, value));
    const passed =
      field.mode === "optional" ||
      (field.mode === "present" ? present : filled);
    if (passed) actual++;
    else failures.push(field.name);
    details.push(
      `${field.name}：${field.mode === "optional" ? "允许留空" : field.mode === "present" ? (present ? "栏目存在" : "缺少栏目") : filled ? "已核验实际值" : present ? "缺少实际值（仅标签、空白或占位）" : "缺少栏目及实际值"}`,
    );
  }
  return {
    id: "",
    requirement: rule,
    actual,
    minimum: asked.length,
    unit: "项字段",
    status: failures.length ? "failed" : "passed",
    details: [
      `逐项核对 ${asked.map((x) => x.name).join("、")}；${details.join("；")}`,
    ],
  };
}

/** 识别文档/PDF 交付物是否明确要求实际嵌入图片（防止纯文字 PDF 冒充图片作品集过审）。 */
export function requiredDocumentImages(
  texts: string[],
): { minimum: number; maximum?: number } | null {
  const joined = texts.filter(Boolean).join(" ");
  const exact =
    /(?:收录|包含|嵌入|展示|整合)[^。\n，,]{0,12}?(?:严格为|为|共)?\s*(\d+)\s*(?:张|幅)(?:[^。\n，,]{0,8}?(?:图|图片|作品|成品|照片|效果图))/.exec(
      joined,
    ) ||
    /(?:图片|插图|成图|渲染图)[^。\n，,]{0,10}?(?:总数|数量)?(?:严格为|精确为|须为|为|共)\s*(\d+)\s*(?:张|幅)/.exec(
      joined,
    );
  if (exact) {
    const n = Number(exact[1]);
    if (n >= 1 && n <= 50) return { minimum: n, maximum: n };
  }
  const minOnly =
    /(?:至少|不少于)\s*(\d+)\s*(?:张|幅)(?:[^。\n，,]{0,8}?(?:图|图片|插图|效果图|照片))/.exec(
      joined,
    );
  if (minOnly) {
    const n = Number(minOnly[1]);
    if (n >= 1 && n <= 50) return { minimum: n };
  }
  const maxOnly =
    /(?:不超过|不得超过|最多|至多)\s*(\d+)\s*(?:张|幅)(?:[^。\n，,]{0,8}?(?:图|图片|作品))/.exec(
      joined,
    );
  if (
    maxOnly &&
    /图片作品|画册|作品集|图集|三联图|海报合集|AI生成图片/i.test(joined)
  ) {
    const max = Number(maxOnly[1]);
    if (max >= 1 && max <= 50) return { minimum: 1, maximum: max };
  }
  if (
    /图片作品（PDF|PDF整合文档.*图|三页图片PDF|图片PDF合集|画册式图文/i.test(
      joined,
    )
  )
    return { minimum: 1 };
  return null;
}

/** 生成实际导出文件的客观实测摘要，喂给评审模型避免“看不到 Word 排版属性”的误判。 */
export function formatArtifactMetadata(metrics: ArtifactMetrics[]): string {
  if (!metrics.length) return "无已导出文件";
  return metrics
    .map((m) => {
      const parts = [
        `文件=${basename(m.path)}`,
        `体积=${Math.round(m.bytes / 1024)}KB`,
        `可读性=${m.errors.length ? `异常(${m.errors.join("；")})` : "正常打开解析"}`,
      ];
      if (m.pages !== undefined) parts.push(`页数=${m.pages}`);
      if (m.hanCharacters !== undefined) parts.push(`汉字数=${m.hanCharacters}`);
      if (m.characters !== undefined) parts.push(`非空白字符=${m.characters}`);
      if (m.tableCount !== undefined) parts.push(`表格数=${m.tableCount}`);
      if (m.imageCount !== undefined) parts.push(`实测嵌入图片数=${m.imageCount}`);
      if (m.sheets !== undefined)
        parts.push(`工作表=${m.sheets}（总行=${m.rows ?? 0}）`);
      if (m.width && m.height)
        parts.push(
          `分辨率=${m.width}x${m.height}${m.dpi ? `（${m.dpi}DPI）` : ""}，高宽比=${(m.height / m.width).toFixed(3)}:1`,
        );
      if (m.typography) {
        const t = [
          m.typography.bodyFont ? `正文字体=${m.typography.bodyFont}` : "",
          m.typography.bodySizePt ? `字号=${m.typography.bodySizePt}pt` : "",
          m.typography.lineSpacing ? `行距=${m.typography.lineSpacing}倍` : "",
        ].filter(Boolean);
        if (t.length) parts.push(`DOCX样式(${t.join("，")})`);
      }
      return parts.join("，");
    })
    .join("；");
}

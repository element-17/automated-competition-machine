/**
 * 模型 JSON 容错解析与搜索查询词归一化。
 */

/** 修复 JSON 字符串字面量中的非法单反斜杠（如 LaTeX 公式 \sigma、\Delta）与未转义原始换行，不改动合法 JSON 转义。 */
function repairInvalidJsonStrings(text: string): string {
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (!inString) {
      if (ch === '"') inString = true;
      out += ch;
      continue;
    }
    if (ch === '"') {
      inString = false;
      out += ch;
      continue;
    }
    if (ch === "\n") {
      out += "\\n";
      continue;
    }
    if (ch === "\r") {
      out += "\\r";
      continue;
    }
    if (ch === "\t") {
      out += "\\t";
      continue;
    }
    if (ch === "\\") {
      const next = text[i + 1];
      if (next === undefined) {
        out += "\\\\";
        continue;
      }
      if (
        next === '"' ||
        next === "\\" ||
        next === "/" ||
        next === "b" ||
        next === "f" ||
        next === "n" ||
        next === "r" ||
        next === "t"
      ) {
        out += "\\" + next;
        i++;
        continue;
      }
      if (next === "u" && /^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) {
        out += text.slice(i, i + 6);
        i += 5;
        continue;
      }
      // 非法 JSON 转义（常见于 LaTeX 反斜杠命令）：补成双反斜杠，保留原字符。
      out += "\\\\" + next;
      i++;
      continue;
    }
    out += ch;
  }
  return out;
}

/** 从夹带说明文字的返回里取出第一段完整 JSON 对象/数组；截断或损坏的 JSON 不会被修补。 */
function embeddedJSON(text: string): unknown {
  const trimmed = text.trim();
  // 若原文明显以对象开头（"{"），不接受从破损对象内部误截取出的子数组（如 "sources":[]）。
  const preferObjectOnly = trimmed.startsWith("{");
  let best: unknown = undefined;
  let bestLen = -1;
  for (let start = 0; start < text.length; start++) {
    const open = text[start];
    if (open !== "{" && open !== "[") continue;
    if (preferObjectOnly && open === "[") continue;
    let depth = 0,
      quoted = false,
      escaped = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i]!;
      if (quoted) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') quoted = false;
        continue;
      }
      if (ch === '"') quoted = true;
      else if (ch === "{" || ch === "[") depth++;
      else if (ch === "}" || ch === "]") {
        if (--depth) continue;
        const len = i + 1 - start;
        if (len > bestLen) {
          try {
            const value = JSON.parse(text.slice(start, i + 1));
            if (value && typeof value === "object") {
              best = value;
              bestLen = len;
            }
          } catch {
            // 不是有效 JSON，继续找下一段
          }
        }
        break;
      }
    }
  }
  return best;
}

/** 解析模型结构化输出；失败时保留模型原文，便于定位模型到底返回了什么。 */
export function parseJSON(raw: string): unknown {
  let s = raw.trim();
  if (s.startsWith("```"))
    s = s.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(s);
  } catch {
    // 含 LaTeX 公式或代码块时模型常漏写双反斜杠或嵌入原始换行：优先修复完整 JSON，避免 embeddedJSON 误截取内部子数组（如 "sources":[]）。
    const repaired = repairInvalidJsonStrings(s);
    if (repaired !== s) {
      try {
        return JSON.parse(repaired);
      } catch {
        // 继续尝试抽取内嵌 JSON
      }
    }
    // 模型有时在 JSON 前后附带思考或说明：只要其中有一段完整、可解析的 JSON 就取用它。
    const embedded = embeddedJSON(s);
    if (embedded !== undefined) return embedded;
    if (repaired !== s) {
      const embeddedRepaired = embeddedJSON(repaired);
      if (embeddedRepaired !== undefined) return embeddedRepaired;
    }
    const shown =
      s.length > 12000
        ? `${s.slice(0, 12000)}\n…（原始返回过长，已截断；完整内容长度 ${s.length} 字符）`
        : s;
    throw Error(
      `模型返回的结构化数据不是有效 JSON；原始内容如下（未被当作事实保存）：\n--- 模型原始返回开始 ---\n${shown}\n--- 模型原始返回结束 ---`,
    );
  }
}

/**
 * 搜索接口按关键词工作：把过长的模型输出压缩成可检索的短查询。
 * 只保留前若干关键词，去掉标点与换行；正常短查询原样返回。
 */
export function normalizeQuery(raw: string): string {
  const compact = raw.replace(/\s+/g, " ").trim();
  if (compact.length <= 120) return compact;
  // 超长时取开头与结尾的关键名词性片段，避免只剩“现有方案”这类泛词。
  const head = compact.slice(0, 80);
  const tokens = compact
    .split(/[\s，,。.；;：:、()（）【】\[\]"'“”]+/)
    .filter((x) => x.length >= 2);
  const picked: string[] = [];
  for (const token of tokens) {
    if (picked.join(" ").length >= 100) break;
    if (!picked.includes(token)) picked.push(token);
  }
  return (picked.length ? picked.join(" ") : head).slice(0, 120);
}

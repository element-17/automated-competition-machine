/**
 * LaTeX 数学公式标准化、Word 上下标文本段与 Markdown 表格/署名行识别工具。
 */
import { TextRun } from "docx";

const latexSymbols: [RegExp, string][] = [
  // 常见温度单位 ^\circ C / ^{\circ}C → ℃
  [/\^\{\s*\\(?:circ|degree)\s*\}\s*C|\^\\(?:circ|degree)\s*C|\^°\s*C/g, "℃"],
  [/\\(?:leq|le)(?![A-Za-z])/g, "≤"],
  [/\\(?:geq|ge)(?![A-Za-z])/g, "≥"],
  [/\\(?:neq|ne)(?![A-Za-z])/g, "≠"],
  [/\\approx(?![A-Za-z])/g, "≈"],
  [/\\equiv(?![A-Za-z])/g, "≡"],
  [/\\simeq(?![A-Za-z])/g, "≃"],
  [/\\cong(?![A-Za-z])/g, "≅"],
  [/\\propto(?![A-Za-z])/g, "∝"],
  [/\\sim(?![A-Za-z])/g, "∼"],
  [/\\ll(?![A-Za-z])/g, "≪"],
  [/\\gg(?![A-Za-z])/g, "≫"],
  [/\\times(?![A-Za-z])/g, "×"],
  [/\\cdot(?![A-Za-z])/g, "·"],
  [/\\pm(?![A-Za-z])/g, "±"],
  [/\\mp(?![A-Za-z])/g, "∓"],
  [/\\div(?![A-Za-z])/g, "÷"],
  [/\\infty(?![A-Za-z])/g, "∞"],
  [/\\(?:degree|circ)(?![A-Za-z])/g, "°"],
  [/\\(?:leftrightarrow|iff)(?![A-Za-z])/g, "↔"],
  [/\\Leftrightarrow(?![A-Za-z])/g, "⇔"],
  [/\\(?:rightarrow|to|mapsto)(?![A-Za-z])/g, "→"],
  [/\\leftarrow(?![A-Za-z])/g, "←"],
  [/\\(?:Rightarrow|implies)(?![A-Za-z])/g, "⇒"],
  [/\\(?:cdots|ldots|dots)(?![A-Za-z])/g, "…"],
  [/\\sum(?![A-Za-z])/g, "∑"],
  [/\\prod(?![A-Za-z])/g, "∏"],
  [/\\oint(?![A-Za-z])/g, "∮"],
  [/\\iint(?![A-Za-z])/g, "∬"],
  [/\\int(?![A-Za-z])/g, "∫"],
  [/\\partial(?![A-Za-z])/g, "∂"],
  [/\\nabla(?![A-Za-z])/g, "∇"],
  [/\\forall(?![A-Za-z])/g, "∀"],
  [/\\exists(?![A-Za-z])/g, "∃"],
  [/\\in(?![A-Za-z])/g, "∈"],
  [/\\notin(?![A-Za-z])/g, "∉"],
  [/\\subseteq(?![A-Za-z])/g, "⊆"],
  [/\\subset(?![A-Za-z])/g, "⊂"],
  [/\\cup(?![A-Za-z])/g, "∪"],
  [/\\cap(?![A-Za-z])/g, "∩"],
  [/\\emptyset(?![A-Za-z])/g, "∅"],
  [/\\perp(?![A-Za-z])/g, "⊥"],
  [/\\parallel(?![A-Za-z])/g, "∥"],
  [/\\angle(?![A-Za-z])/g, "∠"],
  [/\\ell(?![A-Za-z])/g, "ℓ"],
  [/\\Gamma(?![A-Za-z])/g, "Γ"],
  [/\\Delta(?![A-Za-z])/g, "Δ"],
  [/\\Sigma(?![A-Za-z])/g, "Σ"],
  [/\\Omega(?![A-Za-z])/g, "Ω"],
  [/\\Theta(?![A-Za-z])/g, "Θ"],
  [/\\Lambda(?![A-Za-z])/g, "Λ"],
  [/\\Pi(?![A-Za-z])/g, "Π"],
  [/\\Phi(?![A-Za-z])/g, "Φ"],
  [/\\Psi(?![A-Za-z])/g, "Ψ"],
  [/\\alpha(?![A-Za-z])/g, "α"],
  [/\\beta(?![A-Za-z])/g, "β"],
  [/\\gamma(?![A-Za-z])/g, "γ"],
  [/\\delta(?![A-Za-z])/g, "δ"],
  [/\\(?:varepsilon|epsilon)(?![A-Za-z])/g, "ε"],
  [/\\zeta(?![A-Za-z])/g, "ζ"],
  [/\\eta(?![A-Za-z])/g, "η"],
  [/\\(?:vartheta|theta)(?![A-Za-z])/g, "θ"],
  [/\\iota(?![A-Za-z])/g, "ι"],
  [/\\kappa(?![A-Za-z])/g, "κ"],
  [/\\lambda(?![A-Za-z])/g, "λ"],
  [/\\mu(?![A-Za-z])/g, "μ"],
  [/\\nu(?![A-Za-z])/g, "ν"],
  [/\\xi(?![A-Za-z])/g, "ξ"],
  [/\\pi(?![A-Za-z])/g, "π"],
  [/\\(?:varrho|rho)(?![A-Za-z])/g, "ρ"],
  [/\\(?:varsigma|sigma)(?![A-Za-z])/g, "σ"],
  [/\\tau(?![A-Za-z])/g, "τ"],
  [/\\upsilon(?![A-Za-z])/g, "υ"],
  [/\\(?:varphi|phi)(?![A-Za-z])/g, "φ"],
  [/\\chi(?![A-Za-z])/g, "χ"],
  [/\\psi(?![A-Za-z])/g, "ψ"],
  [/\\omega(?![A-Za-z])/g, "ω"],
  [
    /\\(exp|lim|log|ln|lg|sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|sinh|cosh|tanh|max|min|sup|inf|arg|det|dim|ker|deg|gcd|Pr)(?![A-Za-z])/g,
    "$1",
  ],
  [/\\(?:big|Big|bigg|Bigg|left|right)(?![A-Za-z])/g, ""],
  [/\\q?quad(?![A-Za-z])/g, " "],
  [/\\[,;:! ]/g, " "],
  [/\\\|/g, "‖"],
  [/\\([{}%$&_#])/g, "$1"],
];

/** 读取从 start（必须是 '{'）开始的配对大括号内容，支持任意嵌套层数。 */
function readBraceGroup(
  s: string,
  start: number,
): { content: string; end: number } | undefined {
  if (s[start] !== "{") return undefined;
  let depth = 0;
  for (let i = start; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === "\\" && i + 1 < s.length) {
      i++;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return { content: s.slice(start + 1, i), end: i + 1 };
    }
  }
  return undefined;
}

/** 展开带任意嵌套大括号的 LaTeX 宏命令（如 \frac{t}{\tau_{rise}}、\mathrm{s^{-1}}、\sqrt{...}、\dot{d}）。 */
function expandBalancedLatex(input: string): string {
  const twoArg = /^(?:\\(?:frac|dfrac|tfrac)|\x0crac)(?![A-Za-z])/;
  const sqrtCmd = /^\\sqrt(?:\[[^\]]*\])?(?![A-Za-z])/;
  const ddotCmd = /^\\ddot(?![A-Za-z])/;
  const dotCmd = /^\\dot(?![A-Za-z])/;
  const oneArg =
    /^\\(?:text|textrm|textbf|textit|mathrm|mathbf|mathit|boldsymbol|mathbfit|mathcal|mathbb|mathsf|mathtt|operatorname|vec|hat|bar|tilde|overline|underline|boxed)(?![A-Za-z])/;
  let out = "";
  let i = 0;
  while (i < input.length) {
    const rest = input.slice(i);
    const m2 = twoArg.exec(rest);
    if (m2) {
      let p = i + m2[0].length;
      while (p < input.length && /\s/.test(input[p]!)) p++;
      const g1 = readBraceGroup(input, p);
      if (g1) {
        let p2 = g1.end;
        while (p2 < input.length && /\s/.test(input[p2]!)) p2++;
        const g2 = readBraceGroup(input, p2);
        if (g2) {
          out += `(${expandBalancedLatex(g1.content)})/(${expandBalancedLatex(g2.content)})`;
          i = g2.end;
          continue;
        }
      }
    }
    const ms = sqrtCmd.exec(rest);
    if (ms) {
      let p = i + ms[0].length;
      while (p < input.length && /\s/.test(input[p]!)) p++;
      const g = readBraceGroup(input, p);
      if (g) {
        out += `√(${expandBalancedLatex(g.content)})`;
        i = g.end;
        continue;
      }
    }
    const mdd = ddotCmd.exec(rest);
    if (mdd) {
      let p = i + mdd[0].length;
      while (p < input.length && /\s/.test(input[p]!)) p++;
      const g = readBraceGroup(input, p);
      if (g) {
        out += `${expandBalancedLatex(g.content)}''`;
        i = g.end;
        continue;
      }
    }
    const md = dotCmd.exec(rest);
    if (md) {
      let p = i + md[0].length;
      while (p < input.length && /\s/.test(input[p]!)) p++;
      const g = readBraceGroup(input, p);
      if (g) {
        out += `${expandBalancedLatex(g.content)}'`;
        i = g.end;
        continue;
      }
    }
    const m1 = oneArg.exec(rest);
    if (m1) {
      let p = i + m1[0].length;
      while (p < input.length && /\s/.test(input[p]!)) p++;
      const g = readBraceGroup(input, p);
      if (g) {
        out += expandBalancedLatex(g.content);
        i = g.end;
        continue;
      }
    }
    out += input[i]!;
    i++;
  }
  return out;
}

/** 把 LaTeX 数学表达式转为可读符号，保留 _{x}/^{x} 供上下标渲染。 */
export function normalizeMathText(expr: string): string {
  let s = expr.trim();
  for (let pass = 0; pass < 5; pass++) {
    // 先替换希腊字母与符号（避免 \mu\text{m} 先拆 \text 变成 \mum 导致 \mu 边界失效），再展开带嵌套大括号的宏
    for (const [re, rep] of latexSymbols) s = s.replace(re, rep);
    s = expandBalancedLatex(s);
  }
  for (const [re, rep] of latexSymbols) s = s.replace(re, rep);
  return s
    .replace(/\\(?:begin|end)\{[^}]*\}/g, " ")
    .replace(/\\\\/g, " ; ")
    .replace(/([ΔΣΩαβγδεζηθλμπρστφχωℓ])\s+([A-Za-z])/g, "$1$2")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function cleanScriptContent(s: string): string {
  return s
    .replace(/[_^]\{([^{}]+)\}/g, "$1")
    .replace(/[_^]([A-Za-z0-9Α-Ωα-ω+\-]+)/g, "$1");
}

export function mathRuns(
  expr: string,
  base: { font?: string; size?: number; bold?: boolean },
): TextRun[] {
  const clean = normalizeMathText(expr);
  // 数学符号与希腊字母使用比例数学字体 Cambria Math（中文仍回落正文字体），避免宋体全角符号间距过散/错位
  const mathFont = {
    ascii: "Cambria Math",
    hAnsi: "Cambria Math",
    cs: "Cambria Math",
    eastAsia: base.font || "宋体",
  };
  const runStyle = { ...base, font: mathFont };
  const out: TextRun[] = [];
  const re =
    /_\{([^{}]+)\}|\^\{([^{}]+)\}|_([A-Za-z0-9Α-Ωα-ω∞ℓ∂∇])|\^([A-Za-z0-9Α-Ωα-ω°∞*+\-′'])/g;
  let last = 0;
  for (const m of clean.matchAll(re)) {
    if (m.index! > last)
      out.push(new TextRun({ text: clean.slice(last, m.index!), ...runStyle }));
    const sub = m[1] || m[3];
    const sup = m[2] || m[4];
    if (sub)
      out.push(
        new TextRun({
          text: cleanScriptContent(sub),
          ...runStyle,
          subScript: true,
        }),
      );
    else if (sup)
      out.push(
        new TextRun({
          text: cleanScriptContent(sup),
          ...runStyle,
          superScript: true,
        }),
      );
    last = m.index! + m[0].length;
  }
  if (last < clean.length)
    out.push(new TextRun({ text: clean.slice(last), ...runStyle }));
  return out;
}

/** 清理裸露在普通正文里的温度/希腊字母 LaTeX 残留（如 1100^\circC）。 */
export function cleanBareLatexInProse(line: string): string {
  return line
    .replace(/\^\{\s*\\(?:circ|degree)\s*\}\s*C|\^\\(?:circ|degree)\s*C/g, "℃")
    .replace(/\\(?:circ|degree)(?![A-Za-z])\s*C/g, "℃");
}

export const isTableRow = (line: string) => /^\s*\|.+\|\s*$/.test(line);
export const isTableSep = (line: string) =>
  /^\s*\|[\s:|-]+\|\s*$/.test(line) && /---/.test(line);
export const splitTableCells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

/** 署名与个人信息短行（不首行缩进）。 */
export const isSignatureLine = (line: string) =>
  /^(?:\*\*)?(?:作者|参赛作者|作者姓名|姓名|申报人|学校|就读学校|所在学校|院校|学院|就读院系|所属学院|专业|攻读专业|修读专业|学历身份|身份类别|身份|年级|班级|学号|联系电话|电话|手机|电子邮箱|邮箱|指导教师|指导老师|团队名称|所属团队|参赛赛道|作品名称|作品标题|日期|提交日期|赛氪报名编号)(?:\*\*)?\s*[：:]/.test(
    line.trim(),
  );

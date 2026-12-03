/**
 * 离线 Mermaid 图表渲染器（flowchart / graph / stateDiagram / sequenceDiagram）。
 */
import sharp from "sharp";
import { FONT, charUnits, esc, wrapText } from "./charts.js";

type NodeShape = "rect" | "round" | "stadium" | "diamond" | "db" | "circle";
type FlowNode = { id: string; label: string; shape: NodeShape; group?: string };
type FlowEdge = { from: string; to: string; label?: string; dashed?: boolean };

function parseNodeToken(raw: string): FlowNode {
  const s = raw.trim();
  const patterns: [RegExp, NodeShape][] = [
    [/^([A-Za-z0-9_.-]+)\s*\(\[([^\]]+)\]\)$/, "stadium"],
    [/^([A-Za-z0-9_.-]+)\s*\[\(([^)]+)\)\]$/, "db"],
    [/^([A-Za-z0-9_.-]+)\s*\(\(([^)]+)\)\)$/, "circle"],
    [/^([A-Za-z0-9_.-]+)\s*\{([^}]+)\}$/, "diamond"],
    [/^([A-Za-z0-9_.-]+)\s*\(([^)]+)\)$/, "round"],
    [/^([A-Za-z0-9_.-]+)\s*\[([^\]]+)\]$/, "rect"],
  ];
  for (const [re, shape] of patterns) {
    const m = re.exec(s);
    if (m)
      return {
        id: m[1]!,
        label: m[2]!.replace(/^["']|["']$/g, "").trim(),
        shape,
      };
  }
  const id = s.replace(/[^A-Za-z0-9_\u4e00-\u9fa5.-]/g, "") || "node";
  return { id, label: s.replace(/^["']|["']$/g, "").trim() || id, shape: "rect" };
}

function renderSequenceSvg(lines: string[], title?: string): string {
  const actors: { id: string; label: string }[] = [];
  const ensure = (id: string, label?: string) => {
    let found = actors.find((a) => a.id === id);
    if (!found) {
      found = { id, label: label || id };
      actors.push(found);
    } else if (label) found.label = label;
    return found;
  };
  const msgs: { from: string; to: string; text: string; dashed: boolean }[] = [];
  for (const raw of lines.slice(1)) {
    const line = raw.trim();
    if (!line || line.startsWith("%%")) continue;
    const part = /^(?:participant|actor)\s+([^\s]+)(?:\s+as\s+(.+))?$/i.exec(line);
    if (part) {
      ensure(part[1]!, part[2]?.trim());
      continue;
    }
    const msg = /^([^\s-]+?)\s*(--?>>?)\s*([^\s:]+)\s*:\s*(.*)$/.exec(line);
    if (msg) {
      ensure(msg[1]!);
      ensure(msg[3]!);
      msgs.push({
        from: msg[1]!,
        to: msg[3]!,
        text: msg[4]!.trim(),
        dashed: msg[2]!.startsWith("--"),
      });
    }
  }
  if (!actors.length) actors.push({ id: "A", label: "系统" });
  const colW = 210;
  const W = Math.max(640, actors.length * colW + 80);
  const topY = title ? 74 : 36;
  const rowH = 54;
  const H = Math.max(300, topY + 90 + msgs.length * rowH);
  const xOf = (id: string) =>
    40 + (actors.findIndex((a) => a.id === id) + 0.5) * colW;
  const parts: string[] = [
    `<defs><marker id="seq-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#1B4F72"/></marker></defs>`,
    `<rect width="${W}" height="${H}" fill="#FFFFFF" rx="8"/>`,
  ];
  if (title)
    parts.push(
      `<text x="${W / 2}" y="38" text-anchor="middle" font-family="${FONT}" font-size="20" font-weight="700" fill="#1A252F">${esc(title)}</text>`,
    );
  for (const a of actors) {
    const cx = xOf(a.id);
    parts.push(
      `<line x1="${cx}" y1="${topY + 42}" x2="${cx}" y2="${H - 28}" stroke="#BFC9CA" stroke-width="1.5" stroke-dasharray="5 5"/>`,
      `<rect x="${cx - 78}" y="${topY}" width="156" height="42" rx="6" fill="#EBF5FB" stroke="#1B4F72" stroke-width="1.8"/>`,
      `<text x="${cx}" y="${topY + 26}" text-anchor="middle" font-family="${FONT}" font-size="14" font-weight="700" fill="#1B4F72">${esc(a.label)}</text>`,
    );
  }
  msgs.forEach((m, idx) => {
    const y = topY + 76 + idx * rowH;
    const x1 = xOf(m.from),
      x2 = xOf(m.to);
    if (x1 === x2) {
      parts.push(
        `<path d="M${x1},${y - 8} H${x1 + 52} V${y + 12} H${x1 + 6}" fill="none" stroke="#1B4F72" stroke-width="1.8" ${m.dashed ? 'stroke-dasharray="5 4"' : ""} marker-end="url(#seq-arrow)"/>`,
        `<text x="${x1 + 58}" y="${y + 4}" font-family="${FONT}" font-size="12" fill="#2C3E50">${esc(m.text)}</text>`,
      );
    } else {
      const dir = x2 > x1 ? 1 : -1;
      parts.push(
        `<line x1="${x1}" y1="${y}" x2="${x2 - dir * 6}" y2="${y}" stroke="#1B4F72" stroke-width="1.8" ${m.dashed ? 'stroke-dasharray="6 4"' : ""} marker-end="url(#seq-arrow)"/>`,
        `<text x="${(x1 + x2) / 2}" y="${y - 8}" text-anchor="middle" font-family="${FONT}" font-size="12" fill="#2C3E50">${esc(m.text)}</text>`,
      );
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${parts.join("")}</svg>`;
}

export function renderMermaidSvg(code: string, title?: string): string {
  const rawLines = code
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("%%"));
  if (!rawLines.length) throw Error("Mermaid 图表内容为空");
  const header = rawLines[0]!;
  if (/^sequenceDiagram/i.test(header))
    return renderSequenceSvg(rawLines, title);

  const isState = /^stateDiagram/i.test(header);
  const horizontal = /\b(LR|RL)\b/i.test(header);
  const nodes = new Map<string, FlowNode>();
  const edges: FlowEdge[] = [];
  let currentGroup: string | undefined;
  let startCount = 0;

  const upsert = (node: FlowNode) => {
    const prev = nodes.get(node.id);
    if (!prev) nodes.set(node.id, { ...node, group: currentGroup });
    else if (prev.label === prev.id && node.label !== node.id) {
      prev.label = node.label;
      prev.shape = node.shape;
    }
  };

  for (const raw of rawLines.slice(1)) {
    if (/^(?:style|classDef|class|linkStyle|click)\b/i.test(raw)) continue;
    const sub =
      /^subgraph\s+(?:[A-Za-z0-9_.-]+\s*\[([^\]]+)\]|(.+))$/i.exec(raw);
    if (sub) {
      currentGroup = (sub[1] || sub[2] || "").replace(/^["']|["']$/g, "").trim();
      continue;
    }
    if (/^end$/i.test(raw)) {
      currentGroup = undefined;
      continue;
    }
    if (isState) {
      const m =
        /^(\[\*\]|[A-Za-z0-9_\u4e00-\u9fa5.-]+)\s*-->\s*(\[\*\]|[A-Za-z0-9_\u4e00-\u9fa5.-]+)(?:\s*:\s*(.+))?$/.exec(
          raw,
        );
      if (m) {
        const fromId = m[1] === "[*]" ? `__start_${++startCount}` : m[1]!;
        const toId = m[2] === "[*]" ? `__end_${++startCount}` : m[2]!;
        upsert({
          id: fromId,
          label: m[1] === "[*]" ? "开始" : fromId,
          shape: m[1] === "[*]" ? "stadium" : "round",
        });
        upsert({
          id: toId,
          label: m[2] === "[*]" ? "结束" : toId,
          shape: m[2] === "[*]" ? "stadium" : "round",
        });
        edges.push({ from: fromId, to: toId, label: m[3]?.trim() });
      }
      continue;
    }
    // 支持链式边：A[输入] --> B[处理] -->|成功| C[输出]
    const edgeRe = /\s*(-\.->|==>|--\s+([^->]+?)\s+-->|-->)(?:\|([^|]+)\|)?\s*/g;
    const matches = [...raw.matchAll(edgeRe)];
    if (matches.length) {
      const segs: string[] = [];
      let pos = 0;
      for (const m of matches) {
        segs.push(raw.slice(pos, m.index!));
        pos = m.index! + m[0].length;
      }
      segs.push(raw.slice(pos));
      const parsed = segs.map((s) => parseNodeToken(s));
      parsed.forEach(upsert);
      for (let i = 0; i < matches.length; i++) {
        const m = matches[i]!;
        edges.push({
          from: parsed[i]!.id,
          to: parsed[i + 1]!.id,
          label: (m[3] || m[2] || "").trim() || undefined,
          dashed: m[1]!.startsWith("-."),
        });
      }
    } else if (/^[A-Za-z0-9_.-]+\s*[\[\(\{]/.test(raw)) {
      upsert(parseNodeToken(raw));
    }
  }

  if (!nodes.size) throw Error("未能从 Mermaid 代码中解析出节点");

  // 拓扑分层布局（先识别并跳过回边/环路，避免环把上游节点推后造成空层与 NaN）
  const nodeIds = [...nodes.keys()];
  const adj = new Map<string, string[]>(nodeIds.map((id) => [id, []]));
  const indeg = new Map<string, number>(nodeIds.map((id) => [id, 0]));
  for (const e of edges) {
    if (e.from === e.to || !nodes.has(e.from) || !nodes.has(e.to)) continue;
    adj.get(e.from)!.push(e.to);
    indeg.set(e.to, (indeg.get(e.to) || 0) + 1);
  }
  const color = new Map<string, 0 | 1 | 2>(nodeIds.map((id) => [id, 0]));
  const backEdgeSet = new Set<string>();
  const dfsCycle = (u: string) => {
    color.set(u, 1);
    for (const v of adj.get(u) || []) {
      const c = color.get(v) || 0;
      if (c === 1) backEdgeSet.add(`${u}\u0000${v}`);
      else if (c === 0) dfsCycle(v);
    }
    color.set(u, 2);
  };
  const roots = nodeIds.filter((id) => (indeg.get(id) || 0) === 0);
  for (const id of [...roots, ...nodeIds])
    if (color.get(id) === 0) dfsCycle(id);

  // 在去除回边后的 DAG 上做最长路径分层
  const dagAdj = new Map<string, string[]>(nodeIds.map((id) => [id, []]));
  const dagIndeg = new Map<string, number>(nodeIds.map((id) => [id, 0]));
  for (const e of edges) {
    if (e.from === e.to || !nodes.has(e.from) || !nodes.has(e.to)) continue;
    if (backEdgeSet.has(`${e.from}\u0000${e.to}`)) continue;
    dagAdj.get(e.from)!.push(e.to);
    dagIndeg.set(e.to, (dagIndeg.get(e.to) || 0) + 1);
  }
  const layer = new Map<string, number>();
  const queue = nodeIds.filter((id) => (dagIndeg.get(id) || 0) === 0);
  if (!queue.length) queue.push(nodeIds[0]!);
  for (const id of queue) layer.set(id, 0);
  let head = 0;
  while (head < queue.length) {
    const u = queue[head++]!;
    const lu = layer.get(u) || 0;
    for (const v of dagAdj.get(u) || []) {
      layer.set(v, Math.max(layer.get(v) || 0, lu + 1));
      const nextIn = (dagIndeg.get(v) || 1) - 1;
      dagIndeg.set(v, nextIn);
      if (nextIn <= 0) queue.push(v);
    }
  }
  for (const id of nodeIds) if (!layer.has(id)) layer.set(id, 0);

  const rawLayers: FlowNode[][] = [];
  for (const node of nodes.values()) {
    const l = layer.get(node.id) || 0;
    (rawLayers[l] ||= []).push(node);
  }
  const layers = rawLayers.filter(
    (g): g is FlowNode[] => Array.isArray(g) && g.length > 0,
  );

  const maxLabelUnits = Math.max(
    8,
    ...[...nodes.values()].map((n) => charUnits(n.label)),
  );
  const nodeW = Math.min(268, Math.max(204, Math.round(maxLabelUnits * 15 + 34)));
  const maxEdgeLabelW = edges.reduce(
    (mx, e) => (e.label ? Math.max(mx, Math.round(charUnits(e.label) * 13 + 20)) : mx),
    0,
  );
  const nodeH = 68;
  const gapX = horizontal ? Math.max(52, maxEdgeLabelW + 24) : 48;
  const gapY = horizontal ? 44 : Math.max(46, maxEdgeLabelW ? 64 : 46);
  const maxPerLayer = Math.max(1, ...layers.map((l) => l.length));
  const titleOffset = title ? 44 : 0;
  const pad = 44;

  // 防止过长单链（TD >= 6 层或 LR >= 5 层）导致画幅极端狭长、插图字号缩微：自动折成双栏/双行蛇形排布
  const foldTD = !horizontal && layers.length >= 6 && maxPerLayer <= 2;
  const foldLR = horizontal && layers.length >= 5 && maxPerLayer <= 2;

  const coords = new Map<string, { x: number; y: number; w: number; h: number }>();
  let W: number;
  let H: number;
  let foldGutterX = 0;
  let foldGutterY = 0;

  if (foldTD) {
    const split = Math.ceil(layers.length / 2);
    const leftLayers = layers.slice(0, split);
    const rightLayers = layers.slice(split);
    const leftCols = Math.max(1, ...leftLayers.map((g) => g.length));
    const rightCols = Math.max(1, ...rightLayers.map((g) => g.length));
    const leftBandW = leftCols * nodeW + (leftCols - 1) * gapX;
    const rightBandW = rightCols * nodeW + (rightCols - 1) * gapX;
    const bandGap = Math.max(96, maxEdgeLabelW + 32);
    const rows = Math.max(leftLayers.length, rightLayers.length);
    const contentW = leftBandW + bandGap + rightBandW;
    const contentH = rows * nodeH + Math.max(0, rows - 1) * gapY;
    W = Math.max(760, contentW + pad * 2);
    H = Math.max(320, contentH + pad * 2 + titleOffset);
    const leftStartX = (W - contentW) / 2;
    const rightStartX = leftStartX + leftBandW + bandGap;
    foldGutterX = leftStartX + leftBandW + bandGap / 2;
    leftLayers.forEach((group, li) => {
      const span = group.length * nodeW + (group.length - 1) * gapX;
      group.forEach((node, gi) => {
        coords.set(node.id, {
          x: leftStartX + (leftBandW - span) / 2 + gi * (nodeW + gapX),
          y: pad + titleOffset + li * (nodeH + gapY),
          w: nodeW,
          h: nodeH,
        });
      });
    });
    rightLayers.forEach((group, li) => {
      const span = group.length * nodeW + (group.length - 1) * gapX;
      group.forEach((node, gi) => {
        coords.set(node.id, {
          x: rightStartX + (rightBandW - span) / 2 + gi * (nodeW + gapX),
          y: pad + titleOffset + li * (nodeH + gapY),
          w: nodeW,
          h: nodeH,
        });
      });
    });
  } else if (foldLR) {
    const split = Math.ceil(layers.length / 2);
    const topLayers = layers.slice(0, split);
    const botLayers = layers.slice(split);
    const topRows = Math.max(1, ...topLayers.map((g) => g.length));
    const botRows = Math.max(1, ...botLayers.map((g) => g.length));
    const topBandH = topRows * nodeH + (topRows - 1) * gapY;
    const botBandH = botRows * nodeH + (botRows - 1) * gapY;
    const rowGap = 76;
    const cols = Math.max(topLayers.length, botLayers.length);
    const contentW = cols * nodeW + Math.max(0, cols - 1) * gapX;
    const contentH = topBandH + rowGap + botBandH;
    W = Math.max(760, contentW + pad * 2);
    H = Math.max(300, contentH + pad * 2 + titleOffset);
    const topStartY = pad + titleOffset;
    const botStartY = topStartY + topBandH + rowGap;
    foldGutterY = topStartY + topBandH + rowGap / 2;
    const topW =
      topLayers.length * nodeW + Math.max(0, topLayers.length - 1) * gapX;
    const botW =
      botLayers.length * nodeW + Math.max(0, botLayers.length - 1) * gapX;
    const topStartX = (W - topW) / 2;
    const botStartX = (W - botW) / 2;
    topLayers.forEach((group, li) => {
      const span = group.length * nodeH + (group.length - 1) * gapY;
      group.forEach((node, gi) => {
        coords.set(node.id, {
          x: topStartX + li * (nodeW + gapX),
          y: topStartY + (topBandH - span) / 2 + gi * (nodeH + gapY),
          w: nodeW,
          h: nodeH,
        });
      });
    });
    botLayers.forEach((group, li) => {
      const span = group.length * nodeH + (group.length - 1) * gapY;
      group.forEach((node, gi) => {
        coords.set(node.id, {
          x: botStartX + li * (nodeW + gapX),
          y: botStartY + (botBandH - span) / 2 + gi * (nodeH + gapY),
          w: nodeW,
          h: nodeH,
        });
      });
    });
  } else {
    const contentW = horizontal
      ? layers.length * nodeW + Math.max(0, layers.length - 1) * gapX
      : maxPerLayer * nodeW + Math.max(0, maxPerLayer - 1) * gapX;
    const contentH = horizontal
      ? maxPerLayer * nodeH + Math.max(0, maxPerLayer - 1) * gapY
      : layers.length * nodeH + Math.max(0, layers.length - 1) * gapY;
    W = Math.max(640, contentW + pad * 2);
    H = Math.max(260, contentH + pad * 2 + titleOffset);
    layers.forEach((group, li) => {
      const span = horizontal
        ? group.length * nodeH + (group.length - 1) * gapY
        : group.length * nodeW + (group.length - 1) * gapX;
      group.forEach((node, gi) => {
        const x = horizontal
          ? pad + li * (nodeW + gapX)
          : (W - span) / 2 + gi * (nodeW + gapX);
        const y = horizontal
          ? titleOffset + (H - titleOffset - span) / 2 + gi * (nodeH + gapY)
          : pad + titleOffset + li * (nodeH + gapY);
        coords.set(node.id, { x, y, w: nodeW, h: nodeH });
      });
    });
  }

  const parts: string[] = [
    `<defs><marker id="mm-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="#2E86C1"/></marker></defs>`,
    `<rect width="${W}" height="${H}" fill="#FFFFFF" rx="8"/>`,
  ];
  if (title)
    parts.push(
      `<text x="${W / 2}" y="34" text-anchor="middle" font-family="${FONT}" font-size="19" font-weight="700" fill="#1A252F">${esc(title)}</text>`,
    );

  // 分组底框
  const groupBoxes = new Map<
    string,
    { x1: number; y1: number; x2: number; y2: number }
  >();
  for (const node of nodes.values()) {
    if (!node.group) continue;
    const c = coords.get(node.id)!;
    const box = groupBoxes.get(node.group);
    if (!box)
      groupBoxes.set(node.group, {
        x1: c.x - 14,
        y1: c.y - 26,
        x2: c.x + c.w + 14,
        y2: c.y + c.h + 14,
      });
    else {
      box.x1 = Math.min(box.x1, c.x - 14);
      box.y1 = Math.min(box.y1, c.y - 26);
      box.x2 = Math.max(box.x2, c.x + c.w + 14);
      box.y2 = Math.max(box.y2, c.y + c.h + 14);
    }
  }
  for (const [name, b] of groupBoxes) {
    parts.push(
      `<rect x="${b.x1}" y="${b.y1}" width="${b.x2 - b.x1}" height="${b.y2 - b.y1}" rx="10" fill="#F8FAFC" stroke="#AED6F1" stroke-width="1.6" stroke-dasharray="6 4"/>`,
      `<text x="${b.x1 + 12}" y="${b.y1 + 19}" font-family="${FONT}" font-size="15" font-weight="700" fill="#1B4F72">${esc(name)}</text>`,
    );
  }

  // 边（连线先画，边标签放到节点之后绘制避免被节点盖住）
  const edgeLabelParts: string[] = [];
  for (const e of edges) {
    const a = coords.get(e.from),
      b = coords.get(e.to);
    if (!a || !b) continue;
    const isBack = backEdgeSet.has(`${e.from}\u0000${e.to}`);
    let x1: number,
      y1: number,
      x2: number,
      y2: number,
      path: string,
      lx: number,
      ly: number;
    if (isBack) {
      // 回边沿外侧弧线绕行，避免折返直线穿越中间节点
      if (horizontal) {
        x1 = a.x + a.w / 2;
        y1 = a.y + a.h;
        x2 = b.x + b.w / 2;
        y2 = b.y + b.h;
        const railY = Math.max(y1, y2) + 26;
        path = `M${x1},${y1} C${x1},${railY} ${x2},${railY} ${x2},${y2}`;
        lx = (x1 + x2) / 2;
        ly = railY - 4;
      } else {
        const goRight = a.x + a.w / 2 >= W / 2;
        x1 = goRight ? a.x + a.w : a.x;
        y1 = a.y + a.h / 2;
        x2 = goRight ? b.x + b.w : b.x;
        y2 = b.y + b.h / 2;
        const railX = goRight
          ? Math.min(W - 14, Math.max(x1, x2) + 28)
          : Math.max(14, Math.min(x1, x2) - 28);
        path = `M${x1},${y1} C${railX},${y1} ${railX},${y2} ${x2},${y2}`;
        lx = railX;
        ly = (y1 + y2) / 2;
      }
    } else if (foldTD && a.x + a.w < foldGutterX && b.x > foldGutterX) {
      // 双栏折行跨栏连线：严格沿中间竖向通道走折线并把标签居中放在通道内，避免斜穿右栏节点重叠文字
      x1 = a.x + a.w;
      y1 = a.y + a.h / 2;
      x2 = b.x;
      y2 = b.y + b.h / 2;
      path = `M${x1},${y1} L${foldGutterX},${y1} L${foldGutterX},${y2} L${x2},${y2}`;
      lx = foldGutterX;
      ly = (y1 + y2) / 2;
    } else if (foldLR && a.y + a.h < foldGutterY && b.y > foldGutterY) {
      // 双行折行跨行连线：严格沿中间横向通道走折线并把标签放在通道内，避免斜穿节点
      x1 = a.x + a.w / 2;
      y1 = a.y + a.h;
      x2 = b.x + b.w / 2;
      y2 = b.y;
      path = `M${x1},${y1} L${x1},${foldGutterY} L${x2},${foldGutterY} L${x2},${y2}`;
      lx = (x1 + x2) / 2;
      ly = foldGutterY;
    } else if (horizontal) {
      x1 = a.x + a.w;
      y1 = a.y + a.h / 2;
      x2 = b.x;
      y2 = b.y + b.h / 2;
      if (x2 < x1) {
        x1 = a.x;
        x2 = b.x + b.w;
      }
      const mx = (x1 + x2) / 2;
      path = `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
      lx = mx;
      ly = (y1 + y2) / 2;
    } else {
      x1 = a.x + a.w / 2;
      y1 = a.y + a.h;
      x2 = b.x + b.w / 2;
      y2 = b.y;
      if (y2 < y1) {
        y1 = a.y;
        y2 = b.y + b.h;
      }
      const my = (y1 + y2) / 2;
      path = `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`;
      lx = (x1 + x2) / 2;
      ly = my;
    }
    parts.push(
      `<path d="${path}" fill="none" stroke="${isBack ? "#5DADE2" : "#2E86C1"}" stroke-width="2" ${e.dashed || isBack ? 'stroke-dasharray="6 4"' : ""} marker-end="url(#mm-arrow)"/>`,
    );
    if (e.label) {
      const lw = Math.max(44, Math.round(charUnits(e.label) * 13 + 18));
      edgeLabelParts.push(
        `<rect x="${lx - lw / 2}" y="${ly - 13}" width="${lw}" height="26" rx="5" fill="#FFFFFF" stroke="#AED6F1" stroke-width="1.2"/>`,
        `<text x="${lx}" y="${ly + 5}" text-anchor="middle" font-family="${FONT}" font-size="13" font-weight="600" fill="#1B4F72">${esc(e.label)}</text>`,
      );
    }
  }

  // 节点
  for (const node of nodes.values()) {
    const c = coords.get(node.id)!;
    const cx = c.x + c.w / 2,
      cy = c.y + c.h / 2;
    const isTerminal = node.shape === "stadium" || node.shape === "circle";
    const fill =
      node.shape === "diamond"
        ? "#FEF9E7"
        : isTerminal
          ? "#1B4F72"
          : "#EBF5FB";
    const stroke = node.shape === "diamond" ? "#D68910" : "#1B4F72";
    const textFill = isTerminal ? "#FFFFFF" : "#1A252F";
    if (node.shape === "diamond") {
      const pts = `${cx},${c.y - 4} ${c.x + c.w + 4},${cy} ${cx},${c.y + c.h + 4} ${c.x - 4},${cy}`;
      parts.push(
        `<polygon points="${pts}" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>`,
      );
    } else {
      const rx = isTerminal ? c.h / 2 : node.shape === "round" ? 14 : 6;
      parts.push(
        `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>`,
      );
    }
    const lines = wrapText(node.label, 12).slice(0, 2);
    const startY = cy - ((lines.length - 1) * 21) / 2 + 6;
    lines.forEach((ln, li) =>
      parts.push(
        `<text x="${cx}" y="${startY + li * 21}" text-anchor="middle" font-family="${FONT}" font-size="17" font-weight="700" fill="${textFill}">${esc(ln)}</text>`,
      ),
    );
  }
  parts.push(...edgeLabelParts);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${parts.join("")}</svg>`;
}

export async function renderMermaidPng(
  code: string,
  title?: string,
): Promise<{ data: Buffer; width: number; height: number }> {
  const svg = renderMermaidSvg(code, title);
  const data = await sharp(Buffer.from(svg), { density: 240 }).png().toBuffer();
  const meta = await sharp(data).metadata();
  return { data, width: meta.width || 800, height: meta.height || 400 };
}

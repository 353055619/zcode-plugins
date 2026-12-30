#!/usr/bin/env node
// 把 Excalidraw 图稿转换成原型看板（atlas-prototype/architecture）的架构图数据：
// 所有图共用一张网（graph.json，节点 = 实体，边 = 关系），每张图只是一个视图的布局（<id>.json）。
// 用法：node convert.mjs <图.excalidraw> [--id ict-deployment] [--title 部署视图]
//       [--view deployment] [--scenario S1] [--mapping <映射.json>] [--out <输出目录>] [--dry-run]
//       node convert.mjs --apply-bundle <原型导出的.json>   把原型里维护过的网和布局写回文件
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SHAPE = new Set(["rectangle", "ellipse", "diamond"]);
const DEFAULT_OUT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../atlas-prototype/architecture/public/diagrams",
);
const VIEWS = [
  ["logical", /逻辑/],
  ["process", /进程/],
  ["development", /开发/],
  ["deployment", /部署/],
  ["scenario", /场景|用例/],
  ["journey", /旅程/],
];
// 端点离图形多远算接上，以及最近的图形要比第二名近多少才算确定
const MAX_GAP = 28;
const MARGIN = 12;
const STEM_GAP = 8;
const LABEL_GAP = 24;
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const round = (v) => Math.round(v * 1000) / 1000;

export function bounds(el) {
  const w = Math.abs(num(el.width)),
    h = Math.abs(num(el.height)),
    a = num(el.angle);
  // Excalidraw 旋转时中心点不动，外接矩形按中心重算
  const cx = num(el.x) + w / 2,
    cy = num(el.y) + h / 2,
    c = Math.abs(Math.cos(a)),
    s = Math.abs(Math.sin(a)),
    W = w * c + h * s,
    H = w * s + h * c;
  return {
    x: cx - W / 2,
    y: cy - H / 2,
    w: W,
    h: H,
    right: cx + W / 2,
    bottom: cy + H / 2,
    cx,
    cy,
  };
}
export function polyline(el) {
  const x = num(el.x),
    y = num(el.y),
    c = Math.cos(num(el.angle)),
    s = Math.sin(num(el.angle));
  return (el.points ?? [
    [0, 0],
    [num(el.width), num(el.height)],
  ]).map(([px, py]) => ({ x: x + px * c - py * s, y: y + px * s + py * c }));
}
const pathLength = (pts) =>
  pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);
function distToRect(p, r) {
  const dx = Math.max(r.x - p.x, 0, p.x - r.right),
    dy = Math.max(r.y - p.y, 0, p.y - r.bottom);
  return Math.hypot(dx, dy);
}
function segDist(p, a, b) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    l2 = dx * dx + dy * dy;
  const t = l2
    ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2))
    : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
const crosses = (p, q, u, v) => {
  const side = (o, a, b) => (o.x - a.x) * (b.y - a.y) - (o.y - a.y) * (b.x - a.x),
    d1 = side(p, u, v),
    d2 = side(q, u, v),
    d3 = side(u, p, q),
    d4 = side(v, p, q);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
};
// 线段到矩形的距离；线段从矩形中间穿过时端点和四个角都在外面，要单独判
function rectSegDist(r, a, b) {
  const inside = (p) => p.x > r.x && p.x < r.right && p.y > r.y && p.y < r.bottom;
  const c = [
    { x: r.x, y: r.y },
    { x: r.right, y: r.y },
    { x: r.right, y: r.bottom },
    { x: r.x, y: r.bottom },
  ];
  if (inside(a) || inside(b) || c.some((u, i) => crosses(a, b, u, c[(i + 1) % 4]))) return 0;
  return Math.min(
    distToRect(a, r),
    distToRect(b, r),
    ...c.map((u) => segDist(u, a, b)),
  );
}
const pathRectDist = (r, pts) =>
  Math.min(...pts.slice(1).map((b, i) => rectSegDist(r, pts[i], b)));
function coverage(inner, outer) {
  const w = Math.max(
      0,
      Math.min(inner.right, outer.right) - Math.max(inner.x, outer.x),
    ),
    h = Math.max(
      0,
      Math.min(inner.bottom, outer.bottom) - Math.max(inner.y, outer.y),
    );
  return (w * h) / Math.max(1e-6, inner.w * inner.h);
}
const centerIn = (b, r) =>
  b.cx >= r.x && b.cx <= r.right && b.cy >= r.y && b.cy <= r.bottom;

// 端点落在矩形的哪条边、边的什么位置；端点在矩形内部时沿箭头方向找到离开的边
export function anchorAt(rect, p, dir) {
  const clamp = (t) => Math.min(0.98, Math.max(0.02, t));
  const inside =
    p.x > rect.x && p.x < rect.right && p.y > rect.y && p.y < rect.bottom;
  if (inside && dir && (dir.x || dir.y)) {
    const exits = [];
    if (dir.x > 0)
      exits.push([
        (rect.right - p.x) / dir.x,
        "right",
        (p.y + (dir.y * (rect.right - p.x)) / dir.x - rect.y) / rect.h,
      ]);
    if (dir.x < 0)
      exits.push([
        (rect.x - p.x) / dir.x,
        "left",
        (p.y + (dir.y * (rect.x - p.x)) / dir.x - rect.y) / rect.h,
      ]);
    if (dir.y > 0)
      exits.push([
        (rect.bottom - p.y) / dir.y,
        "bottom",
        (p.x + (dir.x * (rect.bottom - p.y)) / dir.y - rect.x) / rect.w,
      ]);
    if (dir.y < 0)
      exits.push([
        (rect.y - p.y) / dir.y,
        "top",
        (p.x + (dir.x * (rect.y - p.y)) / dir.y - rect.x) / rect.w,
      ]);
    exits.sort((a, b) => a[0] - b[0]);
    return { side: exits[0][1], t: clamp(exits[0][2]) };
  }
  const sides = [
    ["left", { x: rect.x, y: rect.y }, { x: rect.x, y: rect.bottom }, (p.y - rect.y) / rect.h],
    ["right", { x: rect.right, y: rect.y }, { x: rect.right, y: rect.bottom }, (p.y - rect.y) / rect.h],
    ["top", { x: rect.x, y: rect.y }, { x: rect.right, y: rect.y }, (p.x - rect.x) / rect.w],
    ["bottom", { x: rect.x, y: rect.bottom }, { x: rect.right, y: rect.bottom }, (p.x - rect.x) / rect.w],
  ].map(([side, a, b, t]) => ({ side, d: segDist(p, a, b), t: clamp(t) }));
  sides.sort((a, b) => a.d - b.d);
  return { side: sides[0].side, t: sides[0].t };
}
export function anchorPoint(rect, { side, t }) {
  const u = Math.min(0.98, Math.max(0.02, num(t)));
  return side === "left"
    ? { x: rect.x, y: rect.y + rect.h * u }
    : side === "right"
      ? { x: rect.x + rect.w, y: rect.y + rect.h * u }
      : side === "top"
        ? { x: rect.x + rect.w * u, y: rect.y }
        : { x: rect.x + rect.w * u, y: rect.y + rect.h };
}

const KINDS = [
  ["artifact", /镜像|静态包|构建产物|交付物/],
  ["loadBalancer", /ALB|负载均衡|\bSLB\b|\bLB\b/i],
  ["gateway", /网关|Gateway|Ingress/i],
  ["database", /\bDB\b|数据库|持久层|缓存/i],
  ["browser", /浏览器|终端/i],
  ["cms", /WCM|CMS|内容管理/i],
  ["contract", /契约|YAML|OpenAPI|数据模型/i],
  ["repository", /代码仓|仓库|repo|git/i],
  ["middleware", /SDK|中间件|Kafka|Redis|消息队列|对象存储/i],
  ["external", /伙伴系统|用户中心|学习平台|外部|第三方/],
  ["actor", /人员|教师|学生|访客|师生|运营/],
  ["service", /API|服务|Service|模块|Admin/i],
];
export function inferKind(name, detail = "") {
  // 先按名称判断，名称看不出来再看说明
  const pick = (text) => KINDS.find(([, re]) => re.test(text))?.[0];
  return pick(name) ?? pick(detail) ?? "node";
}
const lines = (t) =>
  String(t ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
// 多段文字：字号最大的是名称，其余按阅读顺序作说明；
// 单段文字里用多个空格隔开的「·」或「/」分开名称和说明
export function labelFrom(texts) {
  const sorted = texts
    .slice()
    .sort(
      (a, b) =>
        (num(b.fontSize) || 20) - (num(a.fontSize) || 20) ||
        a.box.cy - b.box.cy ||
        a.box.cx - b.box.cx,
    );
  const [name, ...rest] = sorted;
  if (!name) return { name: "未命名", detail: "" };
  const all = lines(name.text),
    head = all[0] ?? "",
    tail = [...all.slice(1), ...rest.flatMap((t) => lines(t.text))];
  const parts = head.split(/\s{3,}[·・/]\s{3,}/);
  return {
    name: parts[0].trim() || "未命名",
    detail: [...parts.slice(1).map((s) => s.trim()), ...tail].join(" · "),
  };
}
const color = (v, neutral = []) =>
  v && v !== "transparent" && !neutral.includes(v.toLowerCase()) ? v : null;

export function convert(scene, { mapping = {} } = {}) {
  const review = {
    unresolved: [],
    ambiguousLabels: [],
    unnamed: [],
    unsupported: [],
    zones: [],
    titleBars: [],
    stems: 0,
    ignoredLines: 0,
    zoneEnds: [],
  };
  const live = (scene.elements ?? []).filter((e) => !e.isDeleted);
  for (const e of live) e.box = bounds(e);
  const ignored = new Set(mapping.ignored ?? []);
  const used = live.filter((e) => !ignored.has(e.id));
  const byId = new Map(used.map((e) => [e.id, e]));
  const is = (type) => used.filter((e) => e.type === type);
  const texts = is("text"),
    shapes = used.filter((e) => SHAPE.has(e.type)),
    arrows = is("arrow"),
    strokes = is("line");
  review.unsupported.push(
    ...used
      .filter((e) => !texts.includes(e) && !shapes.includes(e) && !arrows.includes(e) && !strokes.includes(e))
      .map((e) => e.id + "(" + e.type + ")"),
  );
  const contains = (outer, inner) =>
    inner !== outer && coverage(inner.box, outer.box) >= 0.8;
  const arrowPaths = arrows.map((a) => ({ a, pts: polyline(a) }));
  // 细条、小圆点只是装饰，永远不当节点
  const decoration = new Set(
    shapes.filter((s) => Math.min(s.box.w, s.box.h) <= 6).map((s) => s.id),
  );
  // 贴在箭头旁边的透明边框矮条是箭头上的白底标签，不是图形
  const background = new Set(
    shapes
      .filter(
        (s) =>
          s.strokeColor === "transparent" &&
          s.box.h <= 40 &&
          !decoration.has(s.id) &&
          arrowPaths.some(({ pts }) => pathRectDist(s.box, pts) <= 6),
      )
      .map((s) => s.id),
  );
  const body = shapes.filter((s) => !decoration.has(s.id) && !background.has(s.id));
  const container = new Set(
    body.filter((s) => shapes.some((o) => contains(s, o))).map((s) => s.id),
  );
  for (const id of Object.keys(mapping.zones ?? {})) container.add(id);
  const parent = new Map();
  for (const s of body) {
    const holders = body
      .filter((o) => container.has(o.id) && contains(o, s))
      .sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h);
    if (holders.length) parent.set(s.id, holders[0].id);
  }
  // 文字归属：原生绑定优先，其次找包住文字中心的最小图形
  const owner = new Map();
  for (const t of texts) {
    const bound = byId.get(t.containerId);
    if (bound && body.includes(bound)) {
      owner.set(t.id, bound.id);
      continue;
    }
    const holder = body
      .filter((s) => centerIn(t.box, s.box))
      .sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h)[0];
    if (holder) owner.set(t.id, holder.id);
  }
  const owned = (id) =>
    id ? texts.filter((t) => owner.get(t.id) === id) : [];
  const mappingNode = (id) => mapping.nodes?.[id] ?? {};
  // 分区顶上的标题条：贴着容器顶边、几乎同宽的带字矩形，当作容器标题
  const titleBar = new Map();
  for (const c of body.filter((s) => container.has(s.id))) {
    const bar = body.find(
      (n) =>
        !container.has(n.id) &&
        parent.get(n.id) === c.id &&
        owned(n.id).length &&
        Math.abs(n.box.y - c.box.y) <= 6 &&
        n.box.w >= c.box.w * 0.85,
    );
    if (bar) {
      titleBar.set(c.id, bar.id);
      review.titleBars.push(bar.id + " → " + c.id);
    }
  }
  const bars = [...titleBar.values()];
  const nodes = [],
    dashedNodes = new Set(),
    consumedLater = new Set();
  for (const s of body) {
    if (container.has(s.id) || bars.includes(s.id)) continue;
    const m = mappingNode(s.id);
    let label = labelFrom(owned(s.id));
    // 映射里的名称 / 说明可以指向一段或多段文字（数组时按顺序拼起来）
    const pick = (ids, joiner) =>
      [ids].flat().filter(Boolean).map((id) => lines(byId.get(id)?.text).join(" ")).filter(Boolean).join(joiner);
    if (m.title || m.detail) {
      label = {
        name: m.title ? pick(m.title, " ") || label.name : label.name,
        detail: m.detail ? pick(m.detail, " · ") : label.detail,
      };
      for (const id of [m.title, m.detail].flat()) if (id) consumedLater.add(id);
    }
    if (!owned(s.id).length && !m.title) review.unnamed.push(s.id);
    nodes.push({
      id: s.id,
      name: label.name,
      detail: label.detail,
      kind: m.role ?? inferKind(label.name, label.detail),
      zone: m.zone !== undefined ? m.zone : (parent.get(s.id) ?? null),
      props: {},
    });
    if (s.strokeStyle === "dashed") dashedNodes.add(s.id);
  }
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const box = (id) => byId.get(id)?.box;
  // 分区：标题取顶上那条文字，但要等箭头先挑完标签（时序图的阶段底色带里也有消息标签）
  const zones = [];
  const insideOf = (c) =>
    texts.filter(
      (t) =>
        centerIn(t.box, c.box) &&
        (!owner.has(t.id) || owner.get(t.id) === c.id || owner.get(t.id) === titleBar.get(c.id)),
    );
  for (const c of body.filter((s) => container.has(s.id))) {
    const m = mappingNode(c.id);
    zones.push({
      id: c.id,
      name: "",
      parent: m.zone !== undefined ? m.zone : (parent.get(c.id) ?? null),
      title: byId.get(mapping.zones?.[c.id])?.id ?? owned(titleBar.get(c.id))[0]?.id ?? null,
      notes: [],
    });
  }
  const consumed = new Set([
    ...consumedLater,
    ...zones.map((z) => z.title),
    ...bars.flatMap((id) => owned(id).map((t) => t.id)),
    ...nodes.flatMap((n) => owned(n.id).map((t) => t.id)),
  ]);

  // 生命线：一端接在节点边上、另一端悬空的线，当作节点向外的延伸
  const stems = [],
    lineEdges = [],
    usedLines = new Set();
  for (const l of strokes) {
    const pts = polyline(l);
    if (pts.length < 2 || pts.length > 4) continue;
    const ends = [pts[0], pts[pts.length - 1]].map((p, i) => {
      const dir = i
        ? { x: pts[pts.length - 2].x - p.x, y: pts[pts.length - 2].y - p.y }
        : { x: pts[1].x - p.x, y: pts[1].y - p.y };
      const near = nodes
        .map((n) => ({ n, d: distToRect(p, box(n.id)) }))
        .sort((a, b) => a.d - b.d)[0];
      return near && near.d <= STEM_GAP ? { node: near.n.id, dir } : null;
    });
    const length = pathLength(pts);
    if (ends[0] && ends[1] && ends[0].node !== ends[1].node) {
      lineEdges.push({ el: l, pts, from: ends[0], to: ends[1] });
      usedLines.add(l.id);
    } else if ((ends[0] || ends[1]) && length >= 40) {
      const end = ends[0] ?? ends[1];
      const at = anchorAt(box(end.node), ends[0] ? pts[0] : pts[pts.length - 1], end.dir);
      stems.push({
        node: end.node,
        side: at.side,
        t: round(at.t),
        length: Math.round(length),
        ...(l.strokeStyle === "dashed" ? { dashed: true } : {}),
        a: anchorPoint(box(end.node), at),
        b: ends[0] ? pts[pts.length - 1] : pts[0],
      });
      usedLines.add(l.id);
    } else review.ignoredLines++;
  }
  review.stems = stems.length;

  // 页眉页脚：两端都不接图形的长横线是分隔线
  const right = Math.max(...used.map((e) => e.box.right)),
    left = Math.min(...used.map((e) => e.box.x));
  const separators = strokes
    .filter((l) => !usedLines.has(l.id))
    .map((l) => polyline(l))
    .filter(
      (pts) =>
        pts.length === 2 &&
        Math.abs(pts[0].y - pts[1].y) <= 2 &&
        Math.abs(pts[1].x - pts[0].x) >= (right - left) * 0.5,
    )
    .map((pts) => pts[0].y);
  const headerY = separators.length ? Math.min(...separators) : -Infinity;
  const header = texts.filter((t) => t.box.cy < headerY);
  const title =
    header
      .filter((t) => !/^\s*[+×]?\d+\s*$/.test(t.text ?? ""))
      .sort((a, b) => (num(b.fontSize) || 0) - (num(a.fontSize) || 0))[0] ?? null;
  const subtitle =
    title &&
    header
      .filter(
        (t) =>
          t !== title &&
          Math.abs(t.box.cy - title.box.cy) <= 24 &&
          t.box.x > title.box.right &&
          (num(t.fontSize) || 0) < (num(title.fontSize) || 0),
      )
      .sort((a, b) => a.box.x - b.box.x)[0];
  consumed.add(title?.id);
  consumed.add(subtitle?.id);
  // 页眉左上角的视图编号（04、+1）只是装饰，标签页已经写了视图名
  for (const t of header) if (/^\s*[+×]?\d+\s*$/.test(t.text ?? "")) consumed.add(t.id);

  // 箭头端点：原生绑定 > 生命线 > 就近找节点 > 就近找分区；就近的结果必须明显更近才算确定
  const candidates = (p) =>
    nodes
      .map((n) => ({ id: n.id, d: Math.round(distToRect(p, box(n.id))) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 3);
  function resolveEnd(p, dir) {
    const stem = stems
      .map((s) => ({ s, d: segDist(p, s.a, s.b) }))
      .filter((x) => x.d <= STEM_GAP)
      .sort((a, b) => a.d - b.d)[0]?.s;
    if (stem) return { node: stem.node, side: stem.side, t: stem.t, stem: true };
    const ranked = candidates(p);
    const [first, second] = ranked;
    if (first && first.d <= MAX_GAP) {
      if (second && second.d - first.d < MARGIN && second.d <= MAX_GAP)
        return { node: null, reason: "端点落在几个图形之间", candidates: ranked };
      return { node: first.id, ...anchorAt(box(first.id), p, dir) };
    }
    // 从分区边上看出去的箭头（比如“仓库 → 构建产物”），接在分区上
    const zone = zones
      .map((z) => ({ z, d: distToRect(p, box(z.id)) }))
      .sort((a, b) => a.d - b.d)[0];
    if (zone && zone.d <= MAX_GAP)
      return { node: zone.z.id, ...anchorAt(box(zone.z.id), p, dir), zone: true };
    return {
      node: null,
      reason: "端点 " + Math.round(p.x) + "," + Math.round(p.y) + " 附近没有图形",
      candidates: ranked,
    };
  }
  const edges = [],
    layoutEdges = {};
  const edge = (id, extra, layout) => {
    edges.push({
      id,
      from: null,
      to: null,
      label: "",
      dashed: false,
      bidirectional: false,
      arrow: true,
      unresolved: false,
      props: {},
      ...extra,
    });
    layoutEdges[id] = layout;
  };
  for (const a of arrows) {
    const pts = polyline(a);
    const last = pts[pts.length - 1];
    const dirIn = { x: pts[1].x - pts[0].x, y: pts[1].y - pts[0].y };
    const dirOut = { x: last.x - pts[pts.length - 2].x, y: last.y - pts[pts.length - 2].y };
    const bound = (id) => id && nodeById.has(id);
    const start = bound(a.startBinding?.elementId)
      ? { node: a.startBinding.elementId, ...anchorAt(box(a.startBinding.elementId), pts[0], dirIn) }
      : resolveEnd(pts[0], dirIn);
    const end = bound(a.endBinding?.elementId)
      ? { node: a.endBinding.elementId, ...anchorAt(box(a.endBinding.elementId), last, dirOut) }
      : resolveEnd(last, dirOut);
    const reviewed = mapping.reviewedEdges?.[a.id];
    const from = reviewed?.[0] ?? start.node,
      to = reviewed?.[1] ?? end.node;
    const known = (id) => nodeById.has(id) || box(id) && container.has(id);
    let reason = null;
    if (reviewed) {
      if (!known(from) || !known(to)) reason = "映射里的端点 " + JSON.stringify(reviewed) + " 不是节点或分区";
    } else if (!from || !to)
      reason = [!start.node && start.reason, !end.node && end.reason].filter(Boolean).join("；");
    else if (from === to) reason = "两端落在同一个图形上";
    const via = [];
    if (!reviewed && start.stem) via.push({ x: Math.round(pts[0].x), y: Math.round(pts[0].y), end: "from" });
    pts.slice(1, -1).forEach((p, i, inner) =>
      via.push({ x: Math.round(p.x), y: Math.round(p.y), end: i < inner.length / 2 ? "from" : "to" }),
    );
    if (!reviewed && end.stem) via.push({ x: Math.round(last.x), y: Math.round(last.y), end: "to" });
    const ends = {};
    for (const [key, point, res, dir] of [["from", pts[0], start, dirIn], ["to", last, end, dirOut]]) {
      const id = key === "from" ? from : to;
      if (!id) continue;
      const at = reviewed ? anchorAt(box(id), point, dir) : res;
      ends[key] = { side: at.side, t: round(at.t) };
    }
    edge(
      a.id,
      {
        from,
        to,
        dashed: a.strokeStyle === "dashed",
        bidirectional: a.startArrowhead === "arrow",
        unresolved: !!reason,
        ...(reason ? { note: reason } : {}),
      },
      {
        from: ends.from ?? null,
        to: ends.to ?? null,
        straight: via.length === 0,
        via,
        // 接在生命线上的消息只画横线，生命线由原型单独画
        stem: !reviewed && (start.stem || end.stem),
        stroke: color(a.strokeColor),
        width: num(a.strokeWidth) || 2,
        ...(reason ? { points: pts.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })) } : {}),
      },
    );
    if (reason)
      review.unresolved.push({
        id: a.id,
        reason,
        candidates: [...(start.candidates ?? []), ...(end.candidates ?? [])]
          .filter((c, i, arr) => arr.findIndex((x) => x.id === c.id) === i)
          .map((c) => c.id + "(" + c.d + "px)")
          .slice(0, 4),
      });
    else if (start.zone || end.zone)
      review.zoneEnds.push(a.id + "：" + (start.zone ? "起点接在分区 " + start.node : "") + (start.zone && end.zone ? "，" : "") + (end.zone ? "终点接在分区 " + end.node : ""));
  }
  for (const { el, pts, from, to } of lineEdges) {
    const last = pts[pts.length - 1];
    const at = anchorAt(box(from.node), pts[0], { x: pts[1].x - pts[0].x, y: pts[1].y - pts[0].y });
    const end = anchorAt(box(to.node), last, { x: last.x - pts[pts.length - 2].x, y: last.y - pts[pts.length - 2].y });
    edge(
      el.id,
      { from: from.node, to: to.node, arrow: false, dashed: el.strokeStyle === "dashed" },
      {
        from: { side: at.side, t: round(at.t) },
        to: { side: end.side, t: round(end.t) },
        straight: pts.length === 2,
        via: pts.slice(1, -1).map((p, i, inner) => ({ x: Math.round(p.x), y: Math.round(p.y), end: i < inner.length / 2 ? "from" : "to" })),
        stroke: color(el.strokeColor),
        width: num(el.strokeWidth) || 2,
      },
    );
  }
  // 箭头标签：贴近箭头、且明显只贴近这一条的游离文字
  const free = texts.filter((t) => !consumed.has(t.id) && t !== title && t !== subtitle);
  const labelOf = {},
    forcedLabels = mapping.edgeLabels ?? {};
  for (const t of free) {
    const forced = Object.entries(forcedLabels).find(([, id]) => id === t.id);
    if (forced) {
      labelOf[forced[0]] = t;
      continue;
    }
    const ranked = arrowPaths
      .map(({ a, pts }) => ({ a, d: pathRectDist(t.box, pts) }))
      .filter((x) => x.d <= LABEL_GAP)
      .sort((x, y) => x.d - y.d);
    if (ranked[0] && (!ranked[1] || ranked[1].d - ranked[0].d >= 10)) labelOf[ranked[0].a.id] = t;
    else if (ranked[1])
      review.ambiguousLabels.push(lines(t.text)[0] + "（" + t.id + "）贴着 " + ranked.map((r) => r.a.id).join("、"));
  }
  for (const e of edges) {
    const t = labelOf[e.id];
    if (!t) continue;
    consumed.add(t.id);
    e.label = lines(t.text).join(" ");
    layoutEdges[e.id].label = {
      x: Math.round(t.box.x),
      y: Math.round(t.box.y),
      w: Math.round(t.box.w),
      h: Math.round(t.box.h),
      align: t.textAlign ?? "left",
    };
  }
  const annotations = mapping.annotations ?? {};
  // 分区标题：离分区左上角最近的那条文字（分区名通常写在左上角）
  for (const z of zones) {
    const c = byId.get(z.id);
    if (!z.title)
      z.title =
        insideOf(c)
          .filter((t) => !consumed.has(t.id))
          .sort(
            (a, b) =>
              a.box.x + a.box.y - c.box.x - c.box.y - (b.box.x + b.box.y - c.box.x - c.box.y),
          )[0]?.id ?? null;
    if (!z.title) review.zones.push(z.id + "（分区没有标题）");
    z.name = lines(byId.get(z.title)?.text).join(" ");
    consumed.add(z.title);
    z.notes = insideOf(c)
      .filter((t) => t.id !== z.title && !consumed.has(t.id))
      .map((t) => t.id);
  }
  const smallestZone = (t) =>
    zones
      .filter((z) => centerIn(t.box, box(z.id)))
      .sort((a, b) => box(a.id).w * box(a.id).h - box(b.id).w * box(b.id).h)[0]?.id ?? null;
  const note = (t, zone) => ({
    id: t.id,
    x: Math.round(t.box.x),
    y: Math.round(t.box.y),
    w: Math.round(t.box.w),
    h: Math.round(t.box.h),
    text: lines(t.text).join("\n"),
    align: t.textAlign ?? "left",
    size: num(t.fontSize) || 20,
    color: color(t.strokeColor),
    zone: t.id in annotations ? annotations[t.id] : zone,
  });
  const notes = [
    ...zones.flatMap((z) => z.notes.map((id) => note(byId.get(id), z.id))),
    ...free.filter((t) => !consumed.has(t.id) && !zones.some((z) => z.notes.includes(t.id))).map((t) => note(t, smallestZone(t))),
  ];
  const layoutNodes = {};
  for (const n of nodes) {
    const b = box(n.id),
      s = byId.get(n.id),
      m = mappingNode(n.id);
    // 映射里可以放大图形（size: [宽, 高]）或挪位置（at: [x, y]），比如把小徽标撑成能放下文字的卡片
    const [w, h] = Array.isArray(m.size) ? m.size.map(num) : [b.w, b.h],
      [x, y] = Array.isArray(m.at) ? m.at.map(num) : [b.x, b.y];
    layoutNodes[n.id] = {
      x: Math.round(x),
      y: Math.round(y),
      w: Math.round(w),
      h: Math.round(h),
      stroke: color(s.strokeColor, ["#ffffff", "#fff"]),
      fill: color(s.backgroundColor),
      ...(dashedNodes.has(n.id) ? { dashed: true } : {}),
    };
  }
  const layoutZones = {};
  for (const z of zones) {
    const b = box(z.id),
      t = byId.get(z.title)?.box,
      s = byId.get(z.id);
    layoutZones[z.id] = {
      x: Math.round(b.x),
      y: Math.round(b.y),
      w: Math.round(b.w),
      h: Math.round(b.h),
      label: t
        ? { x: Math.round(t.x), y: Math.round(t.y), w: Math.round(t.w), h: Math.round(t.h), size: num(byId.get(z.title)?.fontSize) || 20 }
        : null,
      stroke: color(s.strokeColor, ["#ffffff", "#fff", "transparent"]),
      fill: color(s.backgroundColor),
    };
  }
  return {
    model: { zones, nodes, edges },
    layout: {
      zones: layoutZones,
      nodes: layoutNodes,
      edges: layoutEdges,
      stems: stems.map(({ node, side, t, length, dashed }) => ({ node, side, t, length, ...(dashed ? { dashed } : {}) })),
      notes,
    },
    meta: {
      title: title ? lines(title.text).join(" ") : "",
      subtitle: subtitle ? lines(subtitle.text).join(" ") : "",
    },
    review,
  };
}

export function canvasSize(layout) {
  const nodes = layout.nodes ?? {};
  const boxes = [
    ...Object.values(layout.zones ?? {}),
    ...Object.values(nodes),
    ...(layout.notes ?? []),
    ...Object.values(layout.edges ?? {}).flatMap((e) => [
      ...[e.label].filter(Boolean),
      ...(e.points ?? []).map((p) => ({ ...p, w: 0, h: 0 })),
    ]),
    ...(layout.stems ?? []).flatMap((s) => {
      const n = nodes[s.node];
      return n && s.side === "bottom" ? [{ x: n.x, y: n.y + n.h, w: n.w, h: s.length }] : [];
    }),
  ];
  const right = Math.max(0, ...boxes.map((b) => (b.x ?? 0) + (b.w ?? 0))),
    bottom = Math.max(0, ...boxes.map((b) => (b.y ?? 0) + (b.h ?? 0)));
  return { width: Math.ceil(right + 24), height: Math.ceil(bottom + 24) };
}

// 一张网 + 多个视图：单张图的转换结果并进 graph.json，视图文件只剩布局。
// 节点归属网里的哪个实体：映射 nodes.<id>.entity > 上次记录的对应关系 > 同名同类的已有实体 > 新建（用图里的 id）。
// 连线用 "视图:箭头" 做 id；泳道可用映射 lanes 绑定实体，泳道里的步骤（类型 step）自动生成"执行"关系。
export function buildGraph({ graph, previous, id, model, layout, mapping = {}, order = [] }) {
  const g = graph ?? { schema: "atlas-graph/1", nodes: [], edges: [] };
  const nodes = new Map(g.nodes.map((n) => [n.id, n])),
    edges = new Map(g.edges.map((e) => [e.id, e]));
  const locals = { nodes: {}, edges: {} };
  const review = { merged: [], lanes: [] };
  const used = new Set();
  const remembered = previous?.locals?.nodes ?? {};
  const rank = (v) => {
    const i = order.indexOf(v);
    return i < 0 ? order.length : i;
  };
  const override = (n) => {
    const o = mapping.entities?.[n.id];
    return o ? { ...n, name: o.name ?? n.name, detail: o.detail ?? n.detail, kind: o.kind ?? n.kind } : n;
  };
  // 这张图不再包含、以前又挂在它名下的实体：从它的视图列表里去掉这张图，哪儿都不剩了才删。
  // 原型里新增的实体、用户手工放进这张图的其他视图的实体，都不受图稿影响，原样保留
  // 上次不是从这张图稿来的、却在上次布局里：那就是用户手工放进来的
  const userPlaced = (gid) => !!previous?.layout?.nodes?.[gid] && !Object.values(remembered).includes(gid);
  for (const [gid, n] of nodes) {
    if (n.origin === "edit" || userPlaced(gid) || !(n.views ?? []).includes(id) || model.nodes.some((m) => remembered[m.id] === gid))
      continue;
    const rest = n.views.filter((v) => v !== id);
    if (rest.length || n.lanes?.length) nodes.set(gid, { ...n, views: rest });
    else nodes.delete(gid);
  }
  const byName = new Map(
    [...nodes.values()].map((n) => [normName(n.name) + " " + n.kind, n.id]),
  );
  const freshId = (local) => {
    let candidate = nodes.has(local) || used.has(local) ? id + "-" + local : local;
    for (let k = 2; nodes.has(candidate) || used.has(candidate); k++) candidate = id + "-" + local + "-" + k;
    return candidate;
  };
  const layoutNodes = {};
  for (const n of model.nodes) {
    const m = mapping.nodes?.[n.id] ?? {};
    const name = byName.get(normName(n.name) + " " + n.kind);
    let gid =
      m.entity ??
      (remembered[n.id] && nodes.has(remembered[n.id]) ? remembered[n.id] : null) ??
      (name && !used.has(name) ? name : null) ??
      freshId(n.id);
    used.add(gid);
    locals.nodes[n.id] = gid;
    const before = nodes.get(gid);
    const views = [...new Set([...(before?.views ?? []).filter((v) => v !== id), id])];
    // 实体的名称、说明、类型以它排在前面的那个视图为准（index.json 的顺序），映射 entities 可覆盖
    const primary = [...views].sort((a, b) => rank(a) - rank(b))[0] === id || !before;
    const fresh = override({
      id: gid,
      name: primary ? n.name : before.name,
      detail: primary ? n.detail : before.detail,
      kind: primary ? n.kind : before.kind,
      props: before?.props ?? {},
      views,
      ...(before?.lanes?.length ? { lanes: before.lanes } : {}),
      ...(before?.origin ? { origin: before.origin } : {}),
    });
    nodes.set(gid, fresh);
    if (before && (before.views ?? []).some((v) => v !== id))
      review.merged.push({
        id: n.id,
        entity: gid,
        name: fresh.name,
        views: before.views.filter((v) => v !== id),
      });
    layoutNodes[gid] = { ...layout.nodes[n.id], ...(n.zone ? { zone: n.zone } : {}) };
  }
  const zones = {};
  for (const z of model.zones) {
    zones[z.id] = { ...layout.zones[z.id], name: z.name, parent: z.parent ?? null };
    const lane = mapping.lanes?.[z.id];
    if (!lane) continue;
    zones[z.id].entity = lane;
    const before = nodes.get(lane);
    nodes.set(
      lane,
      override({
        id: lane,
        name: before?.name ?? z.name,
        detail: before?.detail ?? "",
        kind: before?.kind ?? "node",
        props: before?.props ?? {},
        views: before?.views ?? [],
        lanes: [...new Set([...(before?.lanes ?? []).filter((v) => v !== id), id])],
        ...(before?.origin ? { origin: before.origin } : {}),
      }),
    );
    review.lanes.push(z.id + " → " + lane);
  }
  // 连线：这张图名下的旧连线整体换掉，属性按 id 带过来
  for (const eid of [...edges.keys()]) if (eid.startsWith(id + ":")) edges.delete(eid);
  const end = (ref) => {
    if (ref == null) return null;
    if (locals.nodes[ref]) return locals.nodes[ref];
    return model.zones.some((z) => z.id === ref) ? "zone:" + id + ":" + ref : ref;
  };
  const layoutEdges = {};
  for (const e of model.edges) {
    const gid = id + ":" + e.id;
    locals.edges[e.id] = gid;
    const before = edges.get(gid);
    edges.set(gid, {
      ...e,
      id: gid,
      from: end(e.from),
      to: end(e.to),
      props: before?.props ?? {},
      ...(before?.origin ? { origin: before.origin } : {}),
      views: [id],
    });
    if (layout.edges[e.id]) layoutEdges[gid] = layout.edges[e.id];
  }
  for (const [local, gid] of Object.entries(locals.nodes)) {
    const n = model.nodes.find((m) => m.id === local),
      lane = zones[n.zone]?.entity;
    if (n.kind !== "step" || !lane) continue;
    const eid = id + ":" + local + ":exec";
    locals.edges[local + ":exec"] = eid;
    edges.set(eid, {
      id: eid,
      from: lane,
      to: gid,
      label: "执行",
      dashed: false,
      bidirectional: false,
      arrow: true,
      unresolved: false,
      props: {},
      views: [],
    });
  }
  // 端点指向已删实体的连线一并删掉
  for (const [eid, e] of edges)
    if ([e.from, e.to].some((v) => v && !String(v).startsWith("zone:") && !nodes.has(v))) edges.delete(eid);
  // 不是来自这张图稿、却画在这张图里的实体和关系（原型里新增的，或用户从别的视图拿进来的）：
  // 布局从上次的视图文件里带过来
  const before = previous?.layout ?? {};
  for (const n of nodes.values())
    if (n.views.includes(id) && !Object.values(locals.nodes).includes(n.id) && before.nodes?.[n.id])
      layoutNodes[n.id] = before.nodes[n.id];
  for (const e of edges.values())
    if (e.views.includes(id) && !Object.values(locals.edges).includes(e.id) && before.edges?.[e.id])
      layoutEdges[e.id] = before.edges[e.id];
  return {
    graph: { schema: "atlas-graph/1", nodes: [...nodes.values()], edges: [...edges.values()] },
    view: {
      schema: "atlas-view/1",
      locals,
      layout: {
        zones,
        nodes: layoutNodes,
        edges: layoutEdges,
        stems: (layout.stems ?? []).map((s) => ({ ...s, node: locals.nodes[s.node] ?? s.node })),
        notes: layout.notes ?? [],
      },
    },
    review,
  };
}

const normName = (s) => String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
// 网的内容指纹：原型用它判断本地保存的网是不是基于旧文件改的
export const graphRevision = (graph) =>
  createHash("sha1").update(JSON.stringify([graph?.nodes ?? [], graph?.edges ?? []])).digest("hex").slice(0, 12);

export function validateGraph(graph) {
  const errors = [];
  const need = (ok, message) => {
    if (!ok) errors.push(message);
  };
  need(graph?.schema === "atlas-graph/1", "schema 必须是 atlas-graph/1");
  const ids = new Set();
  for (const n of graph?.nodes ?? []) {
    need(typeof n.id === "string" && n.id, "实体缺少 id");
    if (ids.has(n.id)) errors.push("实体 " + n.id + " 重复");
    ids.add(n.id);
    need(typeof n.name === "string" && n.name.trim(), "实体 " + n.id + " 没有名称");
    need(
      n.origin === "edit" || (n.views ?? []).length || (n.lanes ?? []).length,
      "实体 " + n.id + " 没有出现在任何视图里",
    );
  }
  const eids = new Set();
  for (const e of graph?.edges ?? []) {
    need(typeof e.id === "string" && e.id, "关系缺少 id");
    if (eids.has(e.id)) errors.push("关系 " + e.id + " 重复");
    eids.add(e.id);
    if (e.unresolved) continue;
    for (const v of [e.from, e.to])
      need(v == null || ids.has(v) || String(v).startsWith("zone:"), "关系 " + e.id + " 的端点 " + v + " 不是实体");
    need(e.from !== e.to, "关系 " + e.id + " 两端是同一个实体");
  }
  return errors;
}

export function validateView(graph, view) {
  const errors = [];
  const need = (ok, message) => {
    if (!ok) errors.push(message);
  };
  need(view?.schema === "atlas-view/1", "schema 必须是 atlas-view/1");
  need(/^[a-z0-9][a-z0-9-]*$/.test(view?.id ?? ""), "id 只能用小写字母、数字和连字符");
  need(typeof view?.title === "string" && view.title.trim(), "title 不能为空");
  const entities = new Set((graph?.nodes ?? []).map((n) => n.id));
  const relations = new Map((graph?.edges ?? []).map((e) => [e.id, e]));
  const zones = view?.layout?.zones ?? {};
  for (const [zid, z] of Object.entries(zones)) {
    need(!z.parent || zones[z.parent], "分区 " + zid + " 的上级 " + z.parent + " 不存在");
    need(!z.entity || entities.has(z.entity), "分区 " + zid + " 绑定的实体 " + z.entity + " 不在网里");
  }
  for (const [gid, b] of Object.entries(view?.layout?.nodes ?? {})) {
    need(entities.has(gid), "布局里的节点 " + gid + " 不在网里");
    need(((graph?.nodes ?? []).find((n) => n.id === gid)?.views ?? []).includes(view.id), "实体 " + gid + " 没有登记在这个视图里");
    need(b?.w > 0 && b?.h > 0, "节点 " + gid + " 缺少布局");
    need(!b.zone || zones[b.zone], "节点 " + gid + " 的分区 " + b.zone + " 不存在");
  }
  for (const [eid, l] of Object.entries(view?.layout?.edges ?? {})) {
    const e = relations.get(eid);
    need(e && e.views.includes(view.id), "布局里的连线 " + eid + " 没有对应关系");
    if (!e) continue;
    for (const end of ["from", "to"])
      if (l[end]) need(["left", "right", "top", "bottom"].includes(l[end].side), "连线 " + eid + " 的锚点边无效");
    if (e.unresolved) continue;
    const ok = (v) => entities.has(v) || (String(v).startsWith("zone:" + view.id + ":") && zones[v.slice(("zone:" + view.id + ":").length)]);
    need(ok(e.from) && ok(e.to), "连线 " + eid + " 的端点不是这个视图里的实体或分区");
    need(!!l.from && !!l.to, "连线 " + eid + " 缺少锚点");
  }
  for (const e of (graph?.edges ?? []).filter((x) => (x.views ?? []).includes(view?.id)))
    need(!!view?.layout?.edges?.[e.id], "关系 " + e.id + " 登记在这个视图里却没有布局");
  for (const s of view?.layout?.stems ?? []) need(view.layout.nodes[s.node], "生命线 " + s.node + " 没有对应节点");
  const { width, height } = view?.size ?? {};
  need(width > 0 && height > 0, "size 必须是正数");
  return errors;
}

// 原型「导出」的整包（网 + 各视图布局）写回文件：导出是用户维护过的最新状态，整体替换
export function applyBundle(bundle, outDir) {
  const errors = validateGraph(bundle?.graph);
  if (errors.length) return { errors, written: [] };
  const written = [];
  const views = bundle.views ?? {};
  for (const [id, layout] of Object.entries(views)) {
    const file = join(outDir, id + ".json");
    if (!existsSync(file)) {
      errors.push("没有视图 " + id + "，无法写回布局");
      continue;
    }
    const view = { ...JSON.parse(readFileSync(file, "utf8")), layout };
    const problems = validateView(bundle.graph, view);
    if (problems.length) {
      errors.push(...problems);
      continue;
    }
    writeFileSync(file, JSON.stringify(view, null, 2) + "\n");
    written.push(file);
  }
  if (!errors.length) {
    const file = join(outDir, "graph.json");
    writeFileSync(file, JSON.stringify({ ...bundle.graph, revision: graphRevision(bundle.graph) }, null, 2) + "\n");
    written.push(file);
  }
  return { errors, written };
}

export function renderReview(doc) {
  const r = doc.review ?? {},
    m = doc.model;
  const out = [
    "# 转换复核 · " + doc.title,
    "",
    "- 节点 " + m.nodes.length + " 个，分区 " + m.zones.length + " 个，连线 " + m.edges.length + " 条，说明文字 " + doc.layout.notes.length + " 条",
    "- 标题：「" + doc.title + "」" + (doc.subtitle ? "，副标题：" + doc.subtitle : ""),
    "- 生命线（时序图里从节点垂下的线）" + (r.stems ?? 0) + " 条",
    "",
  ];
  const section = (title, items) => {
    if (!items?.length) return;
    out.push("## " + title, "");
    for (const item of items)
      out.push(
        "- " +
          (typeof item === "string"
            ? item
            : item.id + "：" + item.reason + (item.candidates?.length ? "；附近图形 " + item.candidates.join("、") : "")),
      );
    out.push("");
  };
  section("需要确认的箭头", r.unresolved);
  section("接在分区上的箭头（从分区边上看出去，已按分区连接）", r.zoneEnds);
  section("贴近多条箭头的文字（已按说明文字保留）", r.ambiguousLabels);
  section(
    "并到同一实体的节点（其他视图里已有）",
    (r.merged ?? []).map((x) => x.id + " → " + x.entity + "（" + x.name + "，也出现在 " + x.views.join("、") + "）"),
  );
  section("绑定了实体的泳道（泳道里的步骤自动生成「执行」关系）", r.lanes);
  section("没有文字的图形（已按「未命名」收进节点）", r.unnamed);
  section("没有标题的分区", r.zones);
  section("并进分区标题的标题条", r.titleBars);
  section("不支持的元素（已忽略）", r.unsupported);
  if (r.ignoredLines) out.push("忽略了 " + r.ignoredLines + " 条既不接图形、也不当生命线的线条（分隔线等）。", "");
  if ((r.unresolved?.length ?? 0) + (r.ambiguousLabels?.length ?? 0))
    out.push(
      "把确认结果写进图旁边的 `" + doc.id + ".mapping.json`（同名、加 .mapping）后重新转换：",
      "",
      "- `reviewedEdges`：`{\"箭头 id\": [\"起点节点 id\", \"终点节点 id\"]}`",
      "- `edgeLabels`：`{\"箭头 id\": \"文字 id\"}`，给离箭头较远的标签手动配对",
      "- `nodes`：`{\"图形 id\": {\"zone\": \"分区 id 或 null\", \"role\": \"类型\", \"title\": \"名称文字 id\", \"detail\": \"说明文字 id\"}}`",
      "- `zones`：`{\"图形 id\": \"标题文字 id\"}`，强制某个图形成为分区并指定标题",
      "- `annotations`：`{\"文字 id\": \"分区 id 或 null\"}`，把说明文字归到某个分区",
      "- `ignored`：完全不需要的元素 id",
      "",
    );
  return out.join("\n");
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) args._.push(a);
    else if (a === "--dry-run") args.dryRun = true;
    else args[a.slice(2)] = argv[++i];
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const outDir = resolve(args.out ?? DEFAULT_OUT);
  // 原型「导出」的整包写回：node convert.mjs --apply-bundle <导出.json>
  if (args["apply-bundle"]) {
    if (!existsSync(args["apply-bundle"])) {
      console.error("找不到文件：" + args["apply-bundle"]);
      process.exit(2);
    }
    const { errors, written } = applyBundle(JSON.parse(readFileSync(args["apply-bundle"], "utf8")), outDir);
    console.log(errors.length ? "没有写回：\n" + errors.join("\n") : "已写回 graph.json 和 " + (written.length - 1) + " 个视图的布局");
    if (errors.length) process.exit(1);
    return;
  }
  const input = args._[0];
  if (!input || !existsSync(input)) {
    console.error("用法：node convert.mjs <图.excalidraw> [--id] [--title] [--view] [--scenario] [--mapping] [--out] [--dry-run]");
    console.error("      node convert.mjs --apply-bundle <原型导出的.json>");
    process.exit(2);
  }
  const bytes = readFileSync(input);
  const scene = JSON.parse(bytes.toString("utf8"));
  const base = basename(input, extname(input)),
    title = args.title ?? base.replace(/^\d+[-_\s]*/, "").trim();
  const mappingPath = resolve(args.mapping ?? join(dirname(resolve(input)), base + ".mapping.json"));
  const mapping = existsSync(mappingPath) ? JSON.parse(readFileSync(mappingPath, "utf8")) : {};
  const view = args.view ?? (VIEWS.find(([, re]) => re.test(title)) ?? ["custom"])[0];
  const id =
    args.id ??
    (title.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "") || "diagram-" + view);
  const { review, meta, ...rest } = convert(scene, { mapping });
  // 仓库里的文件记相对路径，换台机器也能对上
  const repo = resolve(DEFAULT_OUT, "../../../../");
  const rel = (p) => {
    const r = relative(repo, resolve(p));
    return r.startsWith("..") ? resolve(p) : r;
  };
  const viewPath = join(outDir, id + ".json"),
    graphPath = join(outDir, "graph.json"),
    indexPath = join(outDir, "index.json");
  const read = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null);
  const previous = read(viewPath),
    index = read(indexPath) ?? { diagrams: [] },
    scenario = args.scenario ?? mapping.scenario ?? null,
    subtitle = mapping.subtitle ?? meta.subtitle;
  const built = buildGraph({
    graph: read(graphPath),
    previous: previous?.schema === "atlas-view/1" ? previous : null,
    id,
    model: rest.model,
    layout: rest.layout,
    mapping,
    order: index.diagrams.map((d) => d.id),
  });
  const next = {
    schema: "atlas-view/1",
    id,
    title: args.title ?? mapping.title ?? title,
    view,
    subtitle,
    group: view === "journey" ? "用户旅程" : "4+1 视图",
    ...(scenario ? { scenario } : {}),
    source: {
      file: rel(input),
      revision: createHash("sha1").update(bytes).digest("hex").slice(0, 12),
      mapping: existsSync(mappingPath) ? rel(mappingPath) : null,
    },
    size: canvasSize(rest.layout),
    locals: built.view.locals,
    layout: built.view.layout,
  };
  const errors = [...validateGraph(built.graph), ...validateView(built.graph, next)];
  const report = renderReview({ ...rest, id, title: next.title, subtitle, review: { ...review, ...built.review } });
  if (args.dryRun) {
    console.log(report);
    if (errors.length) console.error("数据有问题：\n" + errors.join("\n"));
    return;
  }
  mkdirSync(outDir, { recursive: true });
  writeFileSync(graphPath, JSON.stringify({ ...built.graph, revision: graphRevision(built.graph) }, null, 2) + "\n");
  writeFileSync(viewPath, JSON.stringify(next, null, 2) + "\n");
  const reportPath = join(dirname(resolve(input)), id + ".review.md");
  writeFileSync(reportPath, report);
  // 一张旅程图对应场景视图里的哪条场景（S1…S5），用来在原型里互相跳转
  const entry = {
    id,
    title: next.title,
    view,
    file: id + ".json",
    source: next.source.file,
    subtitle: subtitle ?? "",
    group: next.group,
    ...(scenario ? { scenario } : {}),
  };
  const at = index.diagrams.findIndex((d) => d.id === id);
  if (at < 0) index.diagrams.push(entry);
  else index.diagrams[at] = entry;
  writeFileSync(indexPath, JSON.stringify(index, null, 2) + "\n");
  const entities = built.graph.nodes.length,
    relations = built.graph.edges.length;
  console.log(
    "已写入 " + viewPath + "\n节点 " + rest.model.nodes.length + " · 分区 " + rest.model.zones.length + " · 连线 " + rest.model.edges.length +
      "（待确认 " + review.unresolved.length + "）\n网里共 " + entities + " 个实体 · " + relations + " 条关系\n复核清单：" + reportPath,
  );
  if (errors.length) {
    console.error("数据有问题：\n" + errors.join("\n"));
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });

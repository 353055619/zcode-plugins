#!/usr/bin/env node
// 把 Excalidraw 图稿转换成原型看板（atlas-prototype/architecture）的架构图数据：
// 所有图共用一张网（graph.json，节点 = 实体，边 = 关系），每张图只是一个视图的布局（<id>.json）。
// 用法：node convert.mjs <图.excalidraw> [--id ict-deployment] [--title 部署视图]
//       [--view deployment] [--scenario S1] [--mapping <映射.json>] [--out <输出目录>] [--dry-run]
//       node convert.mjs --apply-bundle <原型导出的.json>   把原型里维护过的网和布局写回文件
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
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
    // 映射 reviewedEdges 和图稿里的明确绑定对不上（阻断：两个都是人写的，不能悄悄选一个）
    conflicts: [],
    // 箭头还绑在已经删掉的图形上
    stale: [],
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
  // 装着别的图形的大矩形是分区：里面要有真正的图形（卡片、徽标），或一条细长的装饰（分区左侧的色带、角色框里的分隔线）。
  // 卡片里画的一个小圆点（两头都不超过 6px）不算——那只是卡片的装饰，不会把整张卡变成分区、把实体丢掉
  const dot = (s) => Math.max(s.box.w, s.box.h) <= 6;
  const container = new Set(
    body.filter((s) => shapes.some((o) => contains(s, o) && !(decoration.has(o.id) && dot(o)))).map((s) => s.id),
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
  const hasHead = (h) => h != null && h !== "none";
  for (const a of arrows) {
    const pts = polyline(a);
    const last = pts[pts.length - 1];
    const dirIn = { x: pts[1].x - pts[0].x, y: pts[1].y - pts[0].y };
    const dirOut = { x: last.x - pts[pts.length - 2].x, y: last.y - pts[pts.length - 2].y };
    // 箭头在哪头，关系就朝哪头：只有终点有箭头是正常方向；只有起点有箭头是反向；两头都有是双向；两头都没有是没方向的线
    const headStart = hasHead(a.startArrowhead),
      headEnd = hasHead(a.endArrowhead);
    // 原生绑定只认绑在节点上的。绑在图稿里已经没有的图形上（删了图形，线还留着）：当没绑，按就近找，并把是哪条线、哪个图形记下来
    const stale = [];
    // 绑在节点上的端点：坐标要真的落在那个图形边上（≤ MAX_GAP）；绑的是 A、坐标画到 B 上，两个都不可信，留作待确认并说清楚
    const boundEnd = (b, point, dir, where) => {
      const target = b?.elementId;
      if (!target || !nodeById.has(target)) return null;
      const gap = distToRect(point, box(target));
      if (gap > MAX_GAP) stale.push(where + "绑在图形 " + target + " 上，坐标却离它 " + Math.round(gap) + "px（超过 " + MAX_GAP + "px）——绑定和坐标得改成一致的");
      return { node: target, bound: true, ...anchorAt(box(target), point, dir) };
    };
    const boundTo = (b, where) => {
      const target = b?.elementId;
      if (target && !nodeById.has(target) && !byId.has(target)) stale.push(where + "原来绑在图形 " + target + " 上，这个图形已经不在图稿里");
      return null;
    };
    const start = boundEnd(a.startBinding, pts[0], dirIn, "起点") ?? (boundTo(a.startBinding, "起点"), resolveEnd(pts[0], dirIn));
    const end = boundEnd(a.endBinding, last, dirOut, "终点") ?? (boundTo(a.endBinding, "终点"), resolveEnd(last, dirOut));
    for (const s of stale) review.stale.push(a.id + "：" + s);
    const reviewed = mapping.reviewedEdges?.[a.id];
    // 映射里确认过的端点和图稿里明确的绑定对不上：两个都是人写的，不能悄悄选一个。记下来，最后作为错误报出、什么都不写
    if (reviewed)
      for (const [where, res, confirmed] of [["起点", start, reviewed[0]], ["终点", end, reviewed[1]]])
        if (res.bound && res.node !== confirmed)
          review.conflicts.push({ id: a.id, end: where, bound: res.node, reviewed: confirmed });
    const from = reviewed?.[0] ?? start.node,
      to = reviewed?.[1] ?? end.node;
    const known = (id) => nodeById.has(id) || (box(id) && container.has(id));
    let reason = null;
    if (reviewed) {
      const missing = [from, to].filter((v) => !known(v));
      // 映射确认的端点在图稿里没有了（图形删掉了，或 id 写错了）：说清楚是哪个 id，这条线留作待确认
      if (missing.length)
        reason =
          "映射 reviewedEdges 把它接到 " + JSON.stringify(reviewed) + "，其中 " + missing.map((v) => String(v)).join("、") + " 不是这张图里的节点或分区（图形删掉了，或 id 写错了）；把线接到别的图形上，或改掉 / 删掉这条映射";
    }
    // 绑定和坐标对不上、绑在已删图形上的：也留作待确认（映射确认过端点的按映射，只在清单里提示）
    else if (!from || !to || stale.length) reason = [!start.node && start.reason, !end.node && end.reason, ...(reviewed ? [] : stale)].filter(Boolean).join("；");
    else if (from === to) reason = "两端落在同一个图形上";
    // 只有起点有箭头的线，关系方向是终点 → 起点（映射确认过端点的按映射）；画出来的锚点和拐点跟着掉头
    const flip = headStart && !headEnd && !reviewed;
    const via = [];
    if (!reviewed && start.stem) via.push({ x: Math.round(pts[0].x), y: Math.round(pts[0].y), end: "from" });
    pts.slice(1, -1).forEach((p, i, inner) =>
      via.push({ x: Math.round(p.x), y: Math.round(p.y), end: i < inner.length / 2 ? "from" : "to" }),
    );
    if (!reviewed && end.stem) via.push({ x: Math.round(last.x), y: Math.round(last.y), end: "to" });
    if (flip) {
      via.reverse();
      for (const v of via) v.end = v.end === "from" ? "to" : "from";
    }
    const ends = {};
    // 端点在图稿里没有了（映射指到已删的图形）：不算锚点，留空；这条线是待确认，原型画成红虚线
    for (const [key, point, res, dir, id] of [["from", pts[0], start, dirIn, from], ["to", last, end, dirOut, to]]) {
      if (!id || !box(id)) continue;
      const at = reviewed ? anchorAt(box(id), point, dir) : res;
      ends[key] = { side: at.side, t: round(at.t) };
    }
    edge(
      a.id,
      {
        from: flip ? to : from,
        to: flip ? from : to,
        dashed: a.strokeStyle === "dashed",
        bidirectional: headStart && headEnd,
        arrow: headStart || headEnd,
        unresolved: !!reason,
        ...(reason ? { note: reason } : {}),
      },
      {
        from: (flip ? ends.to : ends.from) ?? null,
        to: (flip ? ends.from : ends.to) ?? null,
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
  // 箭头标签：先是 Excalidraw 里原生绑在箭头上的文字（containerId 指向箭头），再是映射指定的，最后才按贴近程度找游离文字
  const free = texts.filter((t) => !consumed.has(t.id) && t !== title && t !== subtitle);
  const labelOf = {},
    forcedLabels = mapping.edgeLabels ?? {};
  const boundLabel = new Map();
  for (const t of free) {
    if (arrows.some((a) => a.id === t.containerId)) (boundLabel.get(t.containerId) ?? boundLabel.set(t.containerId, []).get(t.containerId)).push(t);
  }
  for (const t of free) {
    if (t.containerId && boundLabel.has(t.containerId)) {
      // 两条挨得近的平行箭头各有自己的原生标签：不再按距离猜，直接归各自的箭头
      labelOf[t.containerId] = t;
      consumed.add(t.id);
      continue;
    }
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
// 节点归属网里的哪个实体：映射 nodes.<id>.entity > 上次记录的对应关系 > 新建（用图里的 id）。不按名字自动合并，要并就在映射里写明。
// 连线用 "视图:箭头" 做 id；分区可用映射 lanes 绑定实体（泳道、代码仓），分区里的成员自动生成一条从实体出发的关系（旅程里是「执行」）；
// 接在分区上的连线记在绑定的实体上——分区只是摆放，不能当端点；没绑定的分区留作待确认。
// 名称、说明、类型以实体的主视图为准（index.json 里排在前面的那个），映射 entities 可改；
// 别的视图措辞不同的，把那个视图自己的文字记在它的布局里（text），画出来还是原图的话。
// 看板里的人工改动和图稿改动分开看（三方比对）。基线 = 上次从这份图稿转出来的样子，记在视图文件的 baseline 里
// （每个条目、每组字段一个指纹，连同图稿版本）。磁盘上现在的样子 = 基线 → 没人动过，用图稿新的；图稿新的 = 基线 → 图稿
// 没动，留看板里的；两边都动了 → 冲突，默认不写，--prefer local / source 二选一
const REMOVED = "__removed__"; // 看板里被移出本图 / 不再画在这张图上的条目
const LEGACY = "__legacy__"; // 没有基线的旧数据，图稿版本又没变：磁盘上的样子就当是人工改动后的，留着
const NOBASE = "__nobase__"; // 这一项没有基线
const stable = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));
const hash = (v) => (v === undefined ? null : createHash("sha1").update(stable(v)).digest("hex").slice(0, 10));
const pick = (o, keys) => {
  if (!o) return undefined;
  const out = {};
  let any = false;
  for (const k of keys) if (o[k] !== undefined) (out[k] = o[k]), (any = true);
  return any ? out : {};
};
const noText = (t) => (t && Object.keys(t).length ? t : undefined);
// 冲突清单里怎么写一个值
const showAt = (b) => (b === REMOVED ? "已移出本图" : b ? "(" + b.x + ", " + b.y + ")" + (b.w !== undefined ? " · " + b.w + "×" + b.h : "") : "（没有）");
const showText = (v) => (v === REMOVED ? "已移出本图" : v === undefined || v === "" ? "（空）" : "「" + v + "」");
const showFlags = (f) =>
  f === REMOVED ? "已移出本图" : f ? [f.dashed ? "虚线" : "实线", f.bidirectional ? "双向" : "单向", f.arrow === false ? "无箭头" : "带箭头"].join("、") : "（没有）";
const showRoute = (E) =>
  E === REMOVED ? "已移出本图" : E ? (E.stem ? "生命线消息" : "锚点 " + (E.from ? E.from.side + ":" + E.from.t : "?") + " → " + (E.to ? E.to.side + ":" + E.to.t : "?")) + (E.via?.length ? "，" + E.via.length + " 个拐点" : "") : "（没有）";
const GEO_NODE = ["x", "y", "w", "h", "stroke", "fill", "dashed", "zone"];
const GEO_ZONE = ["x", "y", "w", "h", "label", "stroke", "fill"];
const GEO_EDGE = ["from", "to", "straight", "via", "stem", "label", "stroke", "width", "points", "dashed"]; // dashed：声明复用别图关系的线，本图画法的虚线

export function buildGraph({ graph, previous, id, model, layout, mapping = {}, order = [], revision = null, prefer = null, reused = new Map() }) {
  const g = graph ?? { schema: "atlas-graph/1", nodes: [], edges: [] };
  // 这张图名下的旧连线在下面的工作表里会被整体换掉，属性要从进来时的网里按 id 带过来
  const oldEdges = new Map(g.edges.map((e) => [e.id, e]));
  // 重复的 id 不能静默覆盖：先记下来，最后作为错误报出、什么都不写
  const dup = (list, what) => {
    const seen = new Set();
    return list.filter((x) => seen.has(x.id) || !seen.add(x.id)).map((x) => what + " " + x.id + " 重复");
  };
  const review = {
    merged: [],
    lanes: [],
    loose: [],
    standalone: [],
    mergeConflicts: [],
    kept: [],
    taken: [],
    overwritten: [],
    migrated: [],
    unmatched: [],
    lost: [],
    reused: [],
    moved: [],
    errors: [...dup(g.nodes, "实体"), ...dup(g.edges, "关系"), ...dup(model.nodes, "图形"), ...dup(model.edges, "箭头")],
  };
  const nodes = new Map(g.nodes.map((n) => [n.id, n])),
    edges = new Map(g.edges.map((e) => [e.id, e]));
  const locals = { nodes: {}, edges: {} };
  const used = new Set();
  const remembered = previous?.locals?.nodes ?? {};
  const rank = (v) => {
    const i = order.indexOf(v);
    return i < 0 ? order.length : i;
  };
  // 基线要和视图文件记的图稿版本对得上才算数；对不上、或者根本没有（旧数据）时：
  // 图稿版本没变 → 磁盘上的样子当人工改动留着（legacy）；变了 → 分不出人工改动，以图稿为准，但把盖掉的逐条列出来
  const saved = previous?.baseline;
  const based = !!previous && !!saved && typeof saved === "object" && (saved.revision ?? previous.source?.revision) === (previous.source?.revision ?? saved.revision);
  const legacy = !!previous && !based && !!revision && previous.source?.revision === revision;
  const unbased = !!previous && !based && !legacy;
  if (unbased) review.overwritten.push("这张图上次转换时还没有基线（旧版脚本转的），分不出哪些是看板里改的：这次以图稿为准，下面列出被图稿盖回去的条目；以后再转就有基线了");
  const base = based ? saved : null;
  // 取这一项的基线指纹：没有基线对象的旧数据（legacy）用 LEGACY 占位，基线里没有这一项就留给 decide 当 NOBASE；null 是合法的基线（图稿这里是空的）
  const bhash = (v) => (v === undefined ? (legacy ? LEGACY : undefined) : v);
  // 三方比对：返回用哪个值、为什么（source 图稿新的 / current 留看板里的 / kept、taken 按 --prefer / conflict 两边都改了）
  const decide = (what, show, current, baseHash, source) => {
    // 这张图第一次转：没有看板里的改动可比，一切都是图稿的
    if (!previous) return { value: source, state: "source" };
    const hC = hash(current),
      hN = hash(source),
      // 没有这一项的基线（新条目，或旧数据）用 NOBASE 占着，别和"图稿这里是空的"（null）混在一起
      hB = baseHash === LEGACY ? hN : baseHash === undefined ? NOBASE : baseHash;
    if (hC === hN) return { value: source, state: "source" }; // 两边一样：谁也没改出差别来
    if (hC === hB) return { value: source, state: "source" }; // 看板里没人动过：用图稿新的
    if (hN === hB) return { value: current, state: "current" }; // 图稿没动：留看板里的
    // 分不出是谁改的（旧数据没有基线，或这一项没有基线）：以图稿为准，但把盖回去的逐条列出来；移出本图是明确动作，照留
    if (unbased || hB === NOBASE) {
      if (current === REMOVED) return { value: current, state: "current" };
      if (current === undefined) return { value: source, state: "source" };
      review.overwritten.push(what + "：" + show(current) + " → " + show(source));
      return { value: source, state: "overwritten" };
    }
    const conflict = { what, source: show(source), current: show(current) };
    if (prefer === "local") {
      review.kept.push(conflict);
      return { value: current, state: "kept" };
    }
    if (prefer === "source") {
      review.taken.push(conflict);
      return { value: source, state: "taken" };
    }
    review.mergeConflicts.push(conflict);
    return { value: source, state: "conflict" };
  };
  // 映射 entities 覆盖名称、说明、类型；props 是默认值：网里已有的（用户在原型里改过的）优先，只补缺的
  const override = (n) => {
    const o = mapping.entities?.[n.id];
    if (!o) return n;
    const props = o.props ? { ...o.props, ...(n.props ?? {}) } : n.props;
    return { ...n, name: o.name ?? n.name, detail: o.detail ?? n.detail, kind: o.kind ?? n.kind, ...(props ? { props } : {}) };
  };
  // 每个图形这次归到哪个实体：映射指定 > 上次记录
  const target = (m) => mapping.nodes?.[m.id]?.entity ?? remembered[m.id] ?? null;
  const keptEntities = new Set(model.nodes.map(target));
  const bindings = Object.fromEntries(
    Object.entries(mapping.lanes ?? {}).map(([zid, lane]) => [zid, typeof lane === "string" ? { id: lane } : lane]),
  );
  // 这张图不再包含、以前又挂在它名下的实体：从它的视图列表里去掉这张图，哪儿都不剩了才删。
  // 原型里新增的实体、用户手工放进这张图的其他视图的实体，都不受图稿影响，原样保留
  // 上次不是从这张图稿来的、却在上次布局里：那就是用户手工放进来的
  const userPlaced = (gid) => !!previous?.layout?.nodes?.[gid] && !Object.values(remembered).includes(gid);
  const drop = (gid, n, viewId) => {
    const views = (n.views ?? []).filter((v) => v !== viewId),
      lanes = (n.lanes ?? []).filter((v) => v !== viewId);
    if (views.length || lanes.length) nodes.set(gid, { ...n, views, lanes });
    else nodes.delete(gid);
  };
  for (const [gid, n] of nodes) {
    if (n.origin === "edit" || userPlaced(gid)) continue;
    if ((n.views ?? []).includes(id) && !keptEntities.has(gid)) {
      // 上次记在它名下、这次映射改指别的实体（并成了同一个步骤）：原型里给它加的属性带到新实体上，别丢
      const succ = [...new Set(model.nodes.filter((m) => remembered[m.id] === gid).map(target).filter((t) => t && t !== gid && nodes.has(t)))];
      for (const to of succ) nodes.set(to, { ...nodes.get(to), props: { ...(n.props ?? {}), ...(nodes.get(to).props ?? {}) } });
      drop(gid, nodes.get(gid), id);
      // 旧实体整个没了（并进了后继实体）：原型里从它连出去、连进来的关系改指到后继上；改完和已有关系一模一样的就不复制
      if (!nodes.has(gid) && succ.length === 1) {
        const to = succ[0];
        for (const [eid, e] of edges) {
          if (e.from !== gid && e.to !== gid) continue;
          const from = e.from === gid ? to : e.from,
            end = e.to === gid ? to : e.to;
          if (from === end) edges.delete(eid);
          else if ([...edges.values()].some((x) => x !== e && x.from === from && x.to === end && (x.label ?? "") === (e.label ?? ""))) edges.delete(eid);
          else edges.set(eid, { ...e, from, to: end });
        }
      }
    }
    // 不再是这张图里的泳道 / 代码仓（映射里绑着的分区这次在图稿里没有了，比如图被清空）
    const n2 = nodes.get(gid);
    const zoneIds = new Set(model.zones.map((z) => z.id));
    if (n2 && (n2.lanes ?? []).includes(id) && !Object.entries(bindings).some(([zid, b]) => zoneIds.has(zid) && b.id === gid)) drop(gid, n2, id);
  }
  const freshId = (local) => {
    let candidate = nodes.has(local) || used.has(local) ? id + "-" + local : local;
    for (let k = 2; nodes.has(candidate) || used.has(candidate); k++) candidate = id + "-" + local + "-" + k;
    return candidate;
  };
  // 端点：图形归到的实体；接在分区上的，记在分区绑定的实体上；没绑定就不是实体
  const zoneOf = (ref) => model.zones.find((z) => z.id === ref);
  const zones = {};
  const end = (ref) => {
    if (ref == null) return null;
    if (locals.nodes[ref]) return locals.nodes[ref];
    const zone = zoneOf(ref);
    return zone ? zones[zone.id]?.entity ?? null : ref;
  };
  const layoutNodes = {};
  const baseline = { revision, nodes: {}, edges: {}, zones: {}, notes: {} };
  // 看板里移出本图、图稿又没改的卡片：继续不画（实体和关系留着），连着它的线也不画
  const keepOut = new Set();
  for (const n of model.nodes) {
    const m = mapping.nodes?.[n.id] ?? {};
    let gid = m.entity ?? (nodes.has(remembered[n.id]) ? remembered[n.id] : null) ?? freshId(n.id);
    // 这张图里两个图形指到同一个实体：一张图里一个实体只能有一张卡片
    if (used.has(gid)) {
      review.errors.push("图形 " + n.id + " 和另一个图形指到同一个实体 " + gid + "（一张图里一个实体只能有一张卡片）");
      gid = freshId(n.id);
    }
    used.add(gid);
    locals.nodes[n.id] = gid;
    const before = nodes.get(gid);
    const views = [...new Set([...(before?.views ?? []).filter((v) => v !== id), id])];
    // 实体的名称、说明、类型以它排在前面的那个视图为准（index.json 的顺序），映射 entities 可覆盖
    const primary = [...views].sort((a, b) => rank(a) - rank(b))[0] === id || !before;
    const was = previous?.layout?.nodes?.[gid];
    // 磁盘上：卡片还在就是它现在的样子；实体在、上次这张图也认得它（基线或上次的对应表里有）、却不登记在这张图里也没有卡片，
    // 就是在看板里被移出了本图。映射这次才把它指过来的不算（那是新来的，按图稿画）
    const current = () =>
      was ? pick(was, GEO_NODE) : before && !(before.views ?? []).includes(id) && (base?.nodes?.[gid] || Object.values(remembered).includes(gid)) ? REMOVED : undefined;
    const title = before?.name ?? n.name;
    const srcGeo = { ...pick(layout.nodes[n.id], GEO_NODE), ...(n.zone ? { zone: n.zone } : {}) };
    const geo = decide("卡片 " + gid + "（" + title + "）的位置和大小", showAt, current(), bhash(base?.nodes?.[gid]?.geo), srcGeo);
    const o = mapping.entities?.[gid] ?? {};
    const src = { name: o.name ?? n.name, detail: o.detail ?? n.detail, kind: o.kind ?? n.kind };
    // 名称 / 说明 / 类型只在这张图是实体的"主视图"时才归这张图稿管；别的时候用网里已有的
    const word = (key, label) =>
      primary
        ? decide("卡片 " + gid + "（" + title + "）的" + label, showText, before?.[key], bhash(base?.nodes?.[gid]?.[key]), src[key])
        : { value: before?.[key] ?? src[key], state: "current" };
    const name = word("name", "名称"),
      detail = word("detail", "说明"),
      kind = word("kind", "类型");
    const fresh = override({
      id: gid,
      name: name.value,
      detail: detail.value,
      kind: kind.value,
      props: before?.props ?? {},
      views,
      ...(before?.lanes?.length ? { lanes: before.lanes } : {}),
      ...(before?.origin ? { origin: before.origin } : {}),
    });
    // 名称 / 说明是在这张图里手工改的（主视图留了看板的值）时，图稿的旧叫法不记成本图说法——那会把改名盖掉。
    // 卡片本来就带着本图说法、又在看板里改过（说明可以清空）：说法也走三方比对
    const manualName = primary && name.state !== "source",
      manualDetail = primary && detail.state !== "source";
    // 本图说法拿图稿的原话（n.name / n.detail）和实体最后的名称比：映射 entities 改了叫法时，卡片上仍是图稿的原话
    const srcText = noText({
      ...(n.name !== fresh.name && !manualName ? { name: n.name } : {}),
      ...(n.detail !== fresh.detail && !manualDetail ? { detail: n.detail } : {}),
    });
    baseline.nodes[gid] = { geo: hash(srcGeo), ...(primary ? { name: hash(src.name), detail: hash(src.detail), kind: hash(src.kind) } : {}), text: hash(srcText) };
    if (geo.state === "current" && geo.value === REMOVED) {
      keepOut.add(gid);
      continue;
    }
    nodes.set(gid, fresh);
    if (before && (before.views ?? []).some((v) => v !== id))
      review.merged.push({
        id: n.id,
        entity: gid,
        name: fresh.name,
        views: before.views.filter((v) => v !== id),
      });
    // 这个视图的说法和实体不一样（同一步骤在场景表和旅程里措辞不同）：把这一视图的文字记在它的布局里
    const wording = decide("卡片 " + gid + "（" + title + "）在这张图里的叫法", (t) => showText(t && (t.name ?? t.detail)), noText(was?.text), bhash(base?.nodes?.[gid]?.text), srcText);
    const text = noText(wording.value);
    layoutNodes[gid] = { ...(geo.value ?? srcGeo), ...(text ? { text } : {}) };
    // textFor 记下写这句叫法时的实体名称：实体改了名，这张图的叫法就让位给新名称；重转时沿用上次的记录，不会又把旧叫法绑到新名称上
    if (text?.name !== undefined) layoutNodes[gid].textFor = was?.text?.name === text.name ? (was.textFor ?? fresh.name) : fresh.name;
  }
  // 映射 entities 里标了 standalone: true、网里还没有的：新建一个不在任何图里的实体（比如目标入口这种页眉里的地址），
  // 只在侧栏和关系里出现。必须给 kind；原型里已有同 id 的实体时只是覆盖，不重复建
  for (const [gid, o] of Object.entries(mapping.entities ?? {})) {
    if (!o.standalone) continue;
    if (nodes.has(gid)) {
      if (!(nodes.get(gid).views ?? []).length && !(nodes.get(gid).lanes ?? []).length) review.standalone.push(gid + "（" + nodes.get(gid).name + "，已有）");
      continue;
    }
    if (!o.kind || !o.name) {
      review.errors.push("映射 entities 里 " + gid + " 标了 standalone 但没给 name / kind");
      continue;
    }
    nodes.set(gid, override({ id: gid, name: o.name, detail: o.detail ?? "", kind: o.kind, props: {}, views: [] }));
    review.standalone.push(gid + "（" + o.name + "）");
  }
  for (const z of model.zones) {
    const was = previous?.layout?.zones?.[z.id];
    const srcGeo = pick(layout.zones[z.id], GEO_ZONE);
    const geo = decide("分区 " + z.id + "（" + z.name + "）的位置", showAt, pick(was, GEO_ZONE), bhash(base?.zones?.[z.id]?.geo), srcGeo);
    const name = decide("分区 " + z.id + " 的名称", showText, was?.name, bhash(base?.zones?.[z.id]?.name), z.name);
    baseline.zones[z.id] = { geo: hash(srcGeo), name: hash(z.name) };
    zones[z.id] = { ...(geo.value ?? srcGeo), name: name.value, parent: z.parent ?? null };
    const bound = bindings[z.id];
    if (!bound) continue;
    const before = nodes.get(bound.id);
    nodes.set(
      bound.id,
      override({
        id: bound.id,
        name: before?.name ?? bound.name ?? z.name,
        detail: before?.detail ?? bound.detail ?? "",
        kind: before?.kind ?? bound.kind ?? "node",
        props: before?.props ?? {},
        views: before?.views ?? [],
        lanes: [...new Set([...(before?.lanes ?? []).filter((v) => v !== id), id])],
        ...(before?.origin ? { origin: before.origin } : {}),
      }),
    );
    zones[z.id].entity = bound.id;
    // 分区标题跟着实体的名称走；图里的叫法和实体名称不同时，记成这张图自己的叫法
    const name2 = nodes.get(bound.id).name;
    if (z.name !== name2) {
      const was2 = previous?.layout?.zones?.[z.id];
      zones[z.id].text = z.name;
      zones[z.id].textFor = was2?.text === z.name ? (was2.textFor ?? name2) : name2;
    }
    review.lanes.push(z.id + " → " + bound.id + (bound.label ? "（成员关系「" + bound.label + "」）" : ""));
  }
  // 连线：这张图名下的旧连线整体换掉，属性按 id 带过来（声明复用别图关系的箭头，自己名下那条 id 就算不再出现，属性跟着走到复用的关系上）
  const newIds = new Set(model.edges.filter((e) => !mapping.edges?.[e.id]?.relation || mapping.edges[e.id].relation === id + ":" + e.id).map((e) => id + ":" + e.id));
  // 分区成员关系（视图:实体:exec）下面会按同样的 id 重建，不算"不再出现"
  // 卡片现在在哪个分区：看板里留着的位置里记着分区（人工挪出泳道的 zone 是 null），没有才按图稿
  const zoneNow = (local) => {
    const gid = locals.nodes[local],
      b = layoutNodes[gid];
    return b && b.zone !== undefined ? b.zone : model.nodes.find((m) => m.id === local)?.zone;
  };
  const execIds = new Set(
    model.nodes.filter((n) => zones[zoneNow(n.id)]?.entity && !keepOut.has(locals.nodes[n.id])).map((n) => id + ":" + locals.nodes[n.id] + ":exec"),
  );
  // 这次不再出现的旧连线（生成器换了箭头 id、图稿里箭头重建了）：带人工属性的要跟着走到新连线上，见下面
  const retired = [...edges.values()].filter((e) => e.id.startsWith(id + ":") && !newIds.has(e.id) && !execIds.has(e.id));
  for (const eid of [...edges.keys()]) if (eid.startsWith(id + ":")) edges.delete(eid);
  const layoutEdges = {};
  for (const e of model.edges) {
    const decl = mapping.edges?.[e.id] ?? {};
    // 映射声明这条箭头就是网里已有的某条关系（同一事实画在两张图里）：复用那条关系，这张图只加自己的布局
    const reuse = decl.relation && decl.relation !== id + ":" + e.id ? decl.relation : null;
    const gid = reuse ?? id + ":" + e.id;
    locals.edges[e.id] = gid;
    const before = oldEdges.get(gid);
    const was = previous?.layout?.edges?.[gid];
    // 端点落在没绑定实体的分区上：分区不是实体，这条线留作待确认，也不画
    const loose = [e.from, e.to].some((r) => zoneOf(r) && !zones[r].entity);
    if (loose) review.loose.push(e.id + "：接在没绑定实体的分区 " + [e.from, e.to].filter((r) => zoneOf(r) && !zones[r].entity).map((r) => zones[r].name).join("、") + " 上");
    // 待确认的线，图稿里没有的端点不算实体（映射指到已删图形那种）
    const known = (ref) => {
      const r = end(ref);
      return r && nodes.has(r) ? r : null;
    };
    const from = loose || e.unresolved ? known(e.from) : end(e.from),
      to = loose || e.unresolved ? known(e.to) : end(e.to);
    const srcLabel = decl.label ?? e.label ?? "";
    const srcFlags = { dashed: e.dashed, bidirectional: e.bidirectional, arrow: e.arrow };
    // 声明复用别图关系的箭头，虚线按本图画法记在布局里（关系的虚线是主人那张图的）
    const srcGeo = loose ? undefined : { ...layout.edges[e.id], ...(reuse ? { dashed: e.dashed } : {}) };
    const current = () =>
      was ? pick(was, GEO_EDGE) : before && !(before.views ?? []).includes(id) && (base?.edges?.[gid] || Object.values(previous?.locals?.edges ?? {}).includes(gid)) ? REMOVED : undefined;
    // 映射声明这条箭头就是网里已有的某条关系（同一事实画在两张图里）：复用那条关系，这张图只加自己的布局；
    // 反过来，这张图名下的关系被别的图声明复用了，也按同一条关系的规矩办
    // 关系挂着这张图的名、网里已经有了、却不是这张图画的（这张图的 locals 里没有它）：别的图声明复用时先建出来的
    const foreign = !!before && !reuse && !(before.views ?? []).includes(id) && !Object.values(previous?.locals?.edges ?? {}).includes(gid);
    const shared = reused.get(gid) ?? (foreign ? { view: null, decl: {} } : undefined),
      decl2 = shared?.decl ?? decl;
    let label, flags;
    if (reuse || shared) {
      const side = reuse ? "箭头 " + e.id + " 复用关系 " + gid : "箭头 " + e.id + " 的关系 " + gid + " 被别的图声明复用";
      if (before && (before.from !== from || before.to !== to))
        review.errors.push(side + "，但端点不一致：关系是 " + before.from + " → " + before.to + "，这条箭头是 " + from + " → " + to);
      // 方向（箭头、双向）是关系的含义：几张图必须画得一样，或者由声明写明
      const direction = { bidirectional: decl2.bidirectional ?? before?.bidirectional ?? e.bidirectional, arrow: decl2.arrow ?? before?.arrow ?? e.arrow };
      if (before && (direction.bidirectional !== e.bidirectional || direction.arrow !== e.arrow) && decl2.bidirectional === undefined && decl2.arrow === undefined)
        review.errors.push("关系 " + gid + " 两张图画的方向不一样（箭头 / 双向）：在映射 edges 的复用声明里写明 arrow / bidirectional");
      // 标签是关系的叫法，几张图共用一个：这张图没写字，不抹掉别的图写的；这张图上的字和上次同步时一样、
      // 和网里不同的，是看板里人工改的，不算两张图吵架
      if (before?.label && srcLabel && before.label !== srcLabel && decl2.label === undefined && hash(srcLabel) !== bhash(base?.edges?.[gid]?.label))
        review.errors.push("关系 " + gid + " 两张图的叫法不同（「" + before.label + "」 / 「" + srcLabel + "」）：在映射 edges 的复用声明里写明 label");
      label =
        !srcLabel && decl2.label === undefined
          ? { value: before?.label ?? "", state: "current" }
          : decide("连线 " + gid + " 的标签", showText, before?.label ?? "", bhash(base?.edges?.[gid]?.label), decl2.label ?? srcLabel);
      // 虚线是各图自己的画法，不是关系的含义：关系记主人那张图的画法；声明复用的图把自己的画法记进本图布局
      const style = reuse
        ? { value: { dashed: before?.dashed ?? e.dashed, ...direction }, state: "reused" }
        : decide("连线 " + gid + "（" + (srcLabel || before?.label || "") + "）的线型", showFlags, before ? pick(before, ["dashed", "bidirectional", "arrow"]) : undefined, bhash(base?.edges?.[gid]?.flags), srcFlags);
      flags = { value: { ...style.value, ...direction }, state: style.state };
      if (reuse)
        review.reused.push("箭头 " + e.id + " 就是关系 " + gid + "：同一事实，这张图加自己的布局" + (before && e.dashed !== before.dashed ? "，线型按本图画法（" + (e.dashed ? "虚线" : "实线") + "）" : ""));
    } else {
      label = decide("连线 " + gid + (srcLabel ? "（" + srcLabel + "）" : "") + "的标签", showText, before?.label ?? "", bhash(base?.edges?.[gid]?.label), srcLabel);
      flags = decide("连线 " + gid + "（" + (srcLabel || before?.label || "") + "）的线型", showFlags, before ? pick(before, ["dashed", "bidirectional", "arrow"]) : undefined, bhash(base?.edges?.[gid]?.flags), srcFlags);
    }
    const geo = decide("连线 " + gid + "（" + (srcLabel || before?.label || "") + "）的走向", showRoute, current(), bhash(base?.edges?.[gid]?.geo), srcGeo);
    baseline.edges[gid] = { label: hash(srcLabel), flags: hash(srcFlags), geo: hash(srcGeo) };
    // 画不画：留看板里的（没改动或 --prefer local）就看磁盘上画没画；用图稿的就看图稿有没有（待确认但接上了的线画成红虚线）
    const drawn = !loose && !(geo.state === "current" || geo.state === "kept" ? !was : !srcGeo);
    // 连到被移出本图的卡片的线不画，关系留着
    const hit = [e.from, e.to].some((r) => keepOut.has(end(r)));
    edges.set(gid, {
      ...e,
      id: gid,
      from,
      to,
      label: label.value,
      ...flags.value,
      props: before?.props ?? {},
      ...(before?.origin ? { origin: before.origin } : {}),
      ...(loose ? { unresolved: true, note: "连线的端点接在没绑定实体的分区上；在映射 lanes 里给这个分区指定实体后重新转换" } : {}),
      // 只动这张图的登记，别的图里画着的不碰：同一条关系可以画在几张图里，各画各的布局
      views: [...(before?.views ?? []).filter((v) => v !== id), ...(drawn && !hit ? [id] : [])],
    });
    if (drawn && !hit) layoutEdges[gid] = geo.state === "current" || geo.state === "kept" ? was : srcGeo;
  }
  // 分区（泳道、代码仓）里的成员：从绑定的实体出发一条关系，不画出来，侧栏里能看到。
  // id 用网里的实体 id（视图:实体:exec），和原型里拖卡片进泳道、移出卡片时找的同一条；本地图的局部 id 只记在 locals 里
  for (const [local, gid] of Object.entries(locals.nodes)) {
    const n = model.nodes.find((m) => m.id === local),
      zid = zoneNow(local),
      zone = zid && zones[zid];
    // 看板里人工挪出了分区（或挪进了别的分区）：成员关系按看板里的摆放走，不按图稿重建；挪出分区的，这条就没有了
    if (n && zid !== n.zone) review.moved.push("卡片 " + gid + "：图稿在分区 " + (zones[n.zone]?.name ?? n.zone) + "，看板里" + (zone ? "挪到了分区 " + zone.name : "挪出了分区") + "，成员关系按看板里的算");
    if (!zone?.entity || keepOut.has(gid)) continue;
    const eid = id + ":" + gid + ":exec";
    locals.edges[local + ":exec"] = eid;
    const before = oldEdges.get(eid);
    edges.set(eid, {
      id: eid,
      from: zone.entity,
      to: gid,
      label: bindings[zid]?.label ?? "执行",
      dashed: false,
      bidirectional: false,
      arrow: true,
      unresolved: false,
      // 绑定里写的依据和默认属性带到成员关系上（部署图分区 → 托管）；网里已有的属性优先
      ...(before?.basis ?? bindings[zid].basis ? { basis: before?.basis ?? bindings[zid].basis } : {}),
      props: { ...(bindings[zid].props ?? {}), ...(before?.props ?? {}) },
      // 在看板里被「画到本图」过的成员关系，画在哪几张图里照旧
      views: before?.views ?? [],
    });
  }
  // 旧连线 id 对上了新连线：把人工属性带过去。证据只认起点、终点、标签都一样而且唯一；平行消息（同一对节点、
  // 同样标签的多条线）再按两头锚点的位置对；对不上、或分不清的，属性留在旧连线上（不再画出来）并列出来，不按名字或顺序猜
  const migrations = [...(previous?.migrations ?? [])];
  {
    const hand = (e) => Object.keys(e.props ?? {}).length > 0;
    const labelOf = (e) => mapping.edges?.[e.id]?.label ?? e.label ?? "";
    const claim = new Map();
    const matches = new Map();
    for (const r of retired.filter(hand)) {
      const same = model.edges.filter((e) => end(e.from) === r.from && end(e.to) === r.to && labelOf(e) === (r.label ?? ""));
      let one = same.length === 1 ? same[0] : null,
        how = "起点、终点、标签相同，而且只有这一条";
      if (!one && same.length > 1) {
        // 同一对节点间的多条线：按上次的锚点（哪条边、什么位置）对，两条都对上同一条新的就算分不清
        const wasE = previous?.layout?.edges?.[r.id];
        const near = same.filter((e) => {
          const E = layout.edges[e.id];
          return !!wasE && !!E && !!wasE.from && !!E.from && !!wasE.to && !!E.to && wasE.from.side === E.from.side && wasE.to.side === E.to.side && Math.abs(wasE.from.t - E.from.t) <= 0.03 && Math.abs(wasE.to.t - E.to.t) <= 0.03;
        });
        if (near.length === 1) (one = near[0]), (how = "同一对节点、同样标签的多条线里，按两头锚点的位置对上");
      }
      if (!one) continue;
      // 这条箭头声明复用了别图的关系时，属性跟着走到那条关系上
      const gid = mapping.edges?.[one.id]?.relation ?? id + ":" + one.id;
      matches.set(r.id, { gid, how });
      claim.set(gid, [...(claim.get(gid) ?? []), r.id]);
    }
    for (const [rid, { gid, how }] of matches) {
      const r = oldEdges.get(rid);
      if (claim.get(gid).length > 1) continue; // 两条旧的抢同一条新的：分不清
      const e = edges.get(gid);
      if (!e) continue;
      edges.set(gid, { ...e, props: { ...r.props, ...(e.props ?? {}) } });
      review.migrated.push({ from: rid, to: gid, how });
      if (!migrations.some((m) => m.from === rid)) migrations.push({ from: rid, to: gid, how, revision });
    }
    for (const r of retired.filter(hand)) {
      if (matches.has(r.id) && claim.get(matches.get(r.id).gid).length === 1) continue;
      const cands = model.edges.filter((e) => end(e.from) === r.from && end(e.to) === r.to).map((e) => id + ":" + e.id);
      const gone = !nodes.has(r.from) || !nodes.has(r.to);
      const info = { id: r.id, from: r.from, to: r.to, label: r.label, props: r.props, candidates: cands };
      if (gone) review.lost.push(info);
      else {
        edges.set(r.id, { ...r, views: [] });
        review.unmatched.push(info);
      }
    }
  }
  // 端点指向已删实体的连线一并删掉
  for (const [eid, e] of edges)
    if (!e.unresolved && [e.from, e.to].some((v) => !nodes.has(v))) edges.delete(eid);
  // 不是来自这张图稿、却画在这张图里的实体和关系（原型里新增的，或用户从别的视图拿进来的）：
  // 布局从上次的视图文件里带过来
  const before = previous?.layout ?? {};
  for (const n of nodes.values())
    if (n.views.includes(id) && !Object.values(locals.nodes).includes(n.id) && before.nodes?.[n.id])
      layoutNodes[n.id] = before.nodes[n.id];
  for (const e of edges.values())
    // （原型里新增的、从别的视图拿进来画着的、被「画到本图」的成员关系）
    if (e.views.includes(id) && !layoutEdges[e.id] && before.edges?.[e.id]) layoutEdges[e.id] = before.edges[e.id];
  // 说明文字：位置可以拖，文字可以改，也走三方比对（看板里删不了说明文字，磁盘上没有的就是图稿新加的）
  const notes = (layout.notes ?? []).map((t) => {
    const was = (before.notes ?? []).find((x) => x.id === t.id);
    const geo = decide("说明文字 " + t.id + "（" + t.text.slice(0, 12) + "）的位置", showAt, pick(was, ["x", "y"]), bhash(base?.notes?.[t.id]?.geo), pick(t, ["x", "y"]));
    const text = decide("说明文字 " + t.id + " 的文字", showText, was?.text, bhash(base?.notes?.[t.id]?.text), t.text);
    baseline.notes[t.id] = { geo: hash(pick(t, ["x", "y"])), text: hash(t.text) };
    return { ...t, ...(was && (geo.state === "current" || geo.state === "kept") ? pick(was, ["x", "y"]) : {}), text: was ? text.value : t.text };
  });
  return {
    graph: canonicalGraph({ schema: "atlas-graph/1", nodes: [...nodes.values()], edges: [...edges.values()] }, order),
    view: {
      schema: "atlas-view/1",
      locals,
      layout: {
        zones,
        nodes: layoutNodes,
        edges: layoutEdges,
        stems: (layout.stems ?? []).map((s) => ({ ...s, node: locals.nodes[s.node] ?? s.node })),
        notes,
      },
      // 基线：这次从这份图稿转出来的样子（指纹），下次重转时用来分清人工改动和图稿改动
      ...(revision ? { baseline } : {}),
      ...(migrations.length ? { migrations } : {}),
    },
    review,
  };
}

// 网里的实体、关系按固定顺序输出：实体按它最早出现的视图（index.json 的顺序）再按 id，关系按所属视图再按 id、声明的放后面。
// 这样从头转、在旧数据上重转、转第二遍，写出来的文件一个字节都不差
export function canonicalGraph(graph, order = []) {
  const rank = (v) => {
    const i = order.indexOf(v);
    return i < 0 ? order.length : i;
  };
  const viewOf = (id) => id.slice(id.startsWith("rel:") ? 4 : 0, id.indexOf(":", id.startsWith("rel:") ? 4 : 0));
  const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  // 实体里的 views / lanes 也按索引顺序排：先转哪张图不影响写出来的样子（重转、补转、整包交回都一个字节不差）
  const byView = (a, b) => rank(a) - rank(b);
  const sorted = (list) => {
    const out = [...(list ?? [])].sort(byView);
    return out.length === (list ?? []).length && out.every((v, i) => v === list[i]) ? list : out;
  };
  const nodes = [...(graph.nodes ?? [])]
    .sort((a, b) => {
      const va = [...(a.views ?? []), ...(a.lanes ?? [])].map(rank),
        vb = [...(b.views ?? []), ...(b.lanes ?? [])].map(rank);
      return Math.min(...(va.length ? va : [Infinity])) - Math.min(...(vb.length ? vb : [Infinity])) || byText(a.id, b.id);
    })
    .map((n) => {
      const views = sorted(n.views),
        lanes = sorted(n.lanes);
      return views === n.views && lanes === n.lanes ? n : { ...n, views, lanes };
    });
  const edges = [...(graph.edges ?? [])]
    .sort((a, b) => rank(viewOf(a.id)) - rank(viewOf(b.id)) || Number(a.id.startsWith("rel:")) - Number(b.id.startsWith("rel:")) || byText(a.id, b.id))
    .map((e) => (e.views?.length > 1 ? { ...e, views: sorted(e.views) } : e)); // 同一条关系画在几张图里：登记顺序也按索引
  return { ...graph, nodes, edges };
}

// 映射里声明的关系（relations）：不是图上画的，是不同层之间有依据的联系，比如"创建教学班级 → 教学班级 · 创建"。
// 每次转换都按声明重建（按 id 整体替换），所以不依赖转换顺序、重复同步也不会多出来；
// 端点可以写声明它的那张图里的图形 id，也可以写网里的实体 id。basis 记依据，原型侧栏里能看到。
export function declareRelations(graph, { id, locals = {}, relations = [] }) {
  const g = graph ?? { schema: "atlas-graph/1", nodes: [], edges: [] };
  const edges = new Map(g.edges.map((e) => [e.id, e]));
  const known = new Set(g.nodes.map((n) => n.id));
  const end = (ref) => locals.nodes?.[ref] ?? ref;
  const made = [],
    pending = [],
    errors = [],
    dropped = [],
    seen = new Set();
  for (const r of relations) {
    const eid = "rel:" + id + ":" + (r.id ?? r.from + "-" + r.to);
    if (seen.has(eid)) {
      errors.push("声明的关系重复：" + eid);
      continue;
    }
    seen.add(eid);
    // 端点所在的图还没转出来（从头转的时候前面的图会引用后面的图）：先记着，等那张图转出来后下一次转换自动补上。
    // 端点后来没了（比如删了实体）：上一轮留下的那条也去掉，免得网里挂着一条指向不存在实体的关系
    if ([r.from, r.to].some((x) => !known.has(end(x)))) {
      pending.push(eid + "：" + [r.from, r.to].filter((x) => !known.has(end(x))).map((x) => x + (end(x) !== x ? "（" + end(x) + "）" : "")).join("、"));
      if (edges.delete(eid)) dropped.push(eid + "（端点已不在网里）");
      continue;
    }
    const before = edges.get(eid);
    const e = {
      id: eid,
      from: end(r.from),
      to: end(r.to),
      label: r.label ?? "",
      dashed: false,
      bidirectional: false,
      arrow: true,
      unresolved: false,
      props: { ...(r.props ?? {}), ...(before?.props ?? {}) },
      views: [],
      ...(r.basis ? { basis: r.basis } : {}),
      ...(before?.origin ? { origin: before.origin } : {}),
    };
    edges.set(eid, e);
    made.push(e);
  }
  // 声明里删掉的关系：网里上一轮建的那条一并删——声明的关系每次按声明重建，不会留下没人声明的
  for (const eid of [...edges.keys()])
    if (eid.startsWith("rel:" + id + ":") && !seen.has(eid)) {
      edges.delete(eid);
      dropped.push(eid);
    }
  return { graph: { ...g, edges: [...edges.values()] }, made, pending, errors, dropped };
}

// 读出每张图的映射里声明的关系：当前这张用内存里的，其余的从输出目录里的视图文件找来源
// 每张图都要过一遍声明（没有声明的按空声明算）：映射里删掉的声明、映射文件没了，网里上一轮建的关系才会被清掉
export function declaredRelations(index, outDir, current) {
  const out = [];
  let listed = false;
  for (const d of index.diagrams ?? []) {
    if (d.id === current.id) {
      listed = true;
      out.push({ id: d.id, locals: current.locals, relations: current.relations ?? [] });
      continue;
    }
    // 还没转出来的图：网里不可能有它声明的关系
    if (!existsSync(join(outDir, d.file))) continue;
    const view = JSON.parse(readFileSync(join(outDir, d.file), "utf8"));
    // 视图文件里的来源路径是相对仓库根目录的（在仓库外转换时是绝对路径）
    const file = view.source?.mapping;
    const at = file && resolve(resolve(DEFAULT_OUT, "../../../../"), file);
    const relations = at && existsSync(at) ? JSON.parse(readFileSync(at, "utf8")).relations : [];
    out.push({ id: d.id, locals: view.locals ?? {}, relations: relations ?? [] });
  }
  if (!listed) out.push({ id: current.id, locals: current.locals, relations: current.relations ?? [] });
  return out;
}

const normName = (s) => String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
// 网的内容指纹：原型用它判断本地保存的网是不是基于旧文件改的
export const graphRevision = (graph) =>
  createHash("sha1").update(JSON.stringify([graph?.nodes ?? [], graph?.edges ?? []])).digest("hex").slice(0, 12);

const finite = (n) => typeof n === "number" && Number.isFinite(n);
const boxOk = (b) => !!b && finite(b.x) && finite(b.y) && finite(b.w) && finite(b.h);
const unique = (errors, list, what) => {
  const seen = new Set();
  for (const x of list ?? []) {
    if (typeof x.id !== "string" || !x.id) errors.push(what + "缺少 id");
    if (seen.has(x.id)) errors.push(what + " " + x.id + " 重复");
    seen.add(x.id);
  }
};
// 各张图映射 edges 里声明"这条箭头就是网里已有的某条关系"（relation）：同一事实画在两张图里，复用同一条关系。
// 返回 关系 id → { view, arrow, decl }，不管先转哪张图，两边看到的声明一样
export function reusedEdges(index, outDir, current) {
  const out = new Map();
  const take = (view, edges) => {
    for (const [arrow, decl] of Object.entries(edges ?? {})) if (decl?.relation) out.set(decl.relation, { view, arrow, decl });
  };
  let listed = false;
  for (const d of index.diagrams ?? []) {
    if (d.id === current.id) {
      listed = true;
      take(d.id, current.edges);
      continue;
    }
    if (!existsSync(join(outDir, d.file))) continue;
    const view = JSON.parse(readFileSync(join(outDir, d.file), "utf8"));
    const file = view.source?.mapping,
      at = file && resolve(resolve(DEFAULT_OUT, "../../../../"), file);
    const edges = at && existsSync(at) ? JSON.parse(readFileSync(at, "utf8")).edges : undefined;
    if (edges) take(d.id, edges);
  }
  if (!listed) take(current.id, current.edges);
  return out;
}

export function validateGraph(graph) {
  const errors = [];
  const need = (ok, message) => {
    if (!ok) errors.push(message);
  };
  need(graph?.schema === "atlas-graph/1", "schema 必须是 atlas-graph/1");
  const ids = new Set();
  unique(errors, graph?.nodes, "实体");
  for (const n of graph?.nodes ?? []) {
    ids.add(n.id);
    need(typeof n.name === "string" && n.name.trim(), "实体 " + n.id + " 没有名称");
    // 哪张图里都没放的实体（移出了最后一张图）是合法的：实体和它的关系都在，搜得到、放得回来
    need(Array.isArray(n.views ?? []) && Array.isArray(n.lanes ?? []), "实体 " + n.id + " 的 views / lanes 要是数组");
  }
  unique(errors, graph?.edges, "关系");
  for (const e of graph?.edges ?? []) {
    need(Array.isArray(e.views ?? []), "关系 " + e.id + " 的 views 要是数组");
    // 待确认的连线端点可以还不知道；已确认的连线两端都必须是实体——分区只是摆放，不能当端点
    for (const v of [e.from, e.to])
      if (e.unresolved) need(v == null || ids.has(v), "待确认的关系 " + e.id + " 的端点 " + v + " 不是实体");
      else need(v != null && ids.has(v), "关系 " + e.id + " 的端点 " + v + " 不是实体");
    need(e.from !== e.to || e.unresolved, "关系 " + e.id + " 两端是同一个实体");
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
  const L = view?.layout ?? {};
  const zones = L.zones ?? {},
    nodes = L.nodes ?? {};
  const entities = new Map((graph?.nodes ?? []).map((n) => [n.id, n]));
  const relations = new Map((graph?.edges ?? []).map((e) => [e.id, e]));
  const bound = new Set(Object.values(zones).map((z) => z.entity).filter(Boolean));
  const placed = (id) => !!nodes[id] || bound.has(id);
  for (const [zid, z] of Object.entries(zones)) {
    need(!z.parent || zones[z.parent], "分区 " + zid + " 的上级 " + z.parent + " 不存在");
    need(!z.entity || entities.has(z.entity), "分区 " + zid + " 绑定的实体 " + z.entity + " 不在网里");
    need(boxOk(z) && z.w > 0 && z.h > 0, "分区 " + zid + " 的坐标不是有限数或大小不是正数");
    need(z.text === undefined || (typeof z.text === "string" && z.text.trim()), "分区 " + zid + " 的 text 要是非空文字");
    need(z.textFor === undefined || (typeof z.textFor === "string" && z.textFor.trim()), "分区 " + zid + " 的 textFor 要是非空文字");
  }
  for (const [gid, b] of Object.entries(nodes)) {
    need(entities.has(gid), "布局里的节点 " + gid + " 不在网里");
    need(entities.get(gid)?.views?.includes(view.id), "实体 " + gid + " 没有登记在这个视图里却有卡片");
    need(boxOk(b) && b.w > 0 && b.h > 0, "节点 " + gid + " 的坐标不是有限数或大小不是正数");
    need(!b.zone || zones[b.zone], "节点 " + gid + " 的分区 " + b.zone + " 不存在");
    // 这张图自己的说法：name 得有字；detail 可以是空串（这张图故意不写说明，或用户把说明清空了）
    need(
      b.text === undefined || (typeof b.text === "object" && Object.keys(b.text).every((k) => k === "name" || k === "detail") && (b.text.name === undefined || typeof b.text.name === "string") && (b.text.detail === undefined || typeof b.text.detail === "string")),
      "节点 " + gid + " 的 text 只能是 name / detail 文字",
    );
    need(b.text?.name === undefined || (typeof b.text.name === "string" && b.text.name.trim()), "节点 " + gid + " 的 text.name 不能为空");
    need(b.textFor === undefined || (typeof b.textFor === "string" && b.textFor.trim()), "节点 " + gid + " 的 textFor 要是非空文字");
  }
  // 反过来：登记在这张图里的实体要有卡片；作为分区出现的，这张图里要有分区绑定它，它的 lanes 里也要有这张图
  for (const n of graph?.nodes ?? []) {
    if (n.views?.includes(view.id)) need(nodes[n.id], "实体 " + n.id + " 登记在这个视图里却没有卡片");
    if (bound.has(n.id)) need(n.lanes?.includes(view.id), "分区绑定的实体 " + n.id + " 的 lanes 里没有这个视图");
    if (n.lanes?.includes(view.id)) need(bound.has(n.id), "实体 " + n.id + " 记着在这个视图里作为分区出现，却没有分区绑定它");
  }
  const drawn = new Set();
  for (const [eid, E] of Object.entries(L.edges ?? {})) {
    const e = relations.get(eid);
    need(!!e, "布局里的连线 " + eid + " 没有对应关系");
    if (!e) continue;
    need(e.views?.includes(view.id), "关系 " + eid + " 画在这个视图里却没有登记");
    drawn.add(eid);
    for (const end of ["from", "to"]) {
      if (E[end]) need(["left", "right", "top", "bottom"].includes(E[end].side) && finite(E[end].t), "连线 " + eid + " 的锚点无效");
      need(!!E[end] || e.unresolved, "连线 " + eid + " 缺少锚点");
    }
    need((E.via ?? []).every((v) => finite(v?.x) && finite(v?.y)), "连线 " + eid + " 的中间点坐标不是有限数");
    need(!E.label || boxOk(E.label), "连线 " + eid + " 的标签坐标不是有限数");
    need(E.dashed === undefined || typeof E.dashed === "boolean", "连线 " + eid + " 的 dashed（本图画法的虚线）要是布尔");
    need((E.points ?? []).every((p) => finite(p?.x) && finite(p?.y)), "连线 " + eid + " 的折线坐标不是有限数");
    if (e.unresolved) continue;
    // 画出来的线，两端都要在这张图里（有卡片，或是绑定了实体的分区）
    need(placed(e.from) && placed(e.to), "连线 " + eid + " 画在这个视图里，但端点 " + [e.from, e.to].filter((v) => !placed(v)).join("、") + " 不在这个视图里");
    need(!e.bidirectional || e.arrow !== false, "连线 " + eid + " 标成双向却没有箭头");
    // 生成器产出的连线 id 写着方向（arrow-起点--终点）：画出来的方向要和它一致。反了就是图稿里这条箭头被反向画了
    const aimed = /^(.+):arrow-(.+)--(.+)$/.exec(eid);
    const local = (v) => view.locals?.nodes?.[v] ?? v;
    if (aimed) need(e.from === local(aimed[2]) && e.to === local(aimed[3]), "连线 " + eid + " 实际是 " + e.from + " → " + e.to + "，和 id 里写的方向不一致（图稿里这条箭头被反向画了？生成器产出的图要改表重跑）");
  }
  for (const e of graph?.edges ?? []) if ((e.views ?? []).includes(view?.id)) need(drawn.has(e.id), "关系 " + e.id + " 登记在这个视图里却没有布局");
  // 视图—泳道—成员关系两头对得上（和原型里的同一条规则）：绑定了实体的分区里有卡片，就得有、而且只有一条从这个实体出发的
  // 成员关系（视图:卡片:exec）；成员关系的卡片得在这张图里、在从它的实体出发的那个分区里。缺边、错人、重复都拦
  const members = new Map();
  for (const e of graph?.edges ?? [])
    if (e.id.startsWith(view.id + ":") && e.id.endsWith(":exec")) members.set(e.to, [...(members.get(e.to) ?? []), e]);
  for (const [gid, b] of Object.entries(nodes)) {
    const lane = zones[b.zone]?.entity;
    if (!lane) continue;
    const mine = (members.get(gid) ?? []).filter((e) => e.id === view.id + ":" + gid + ":exec");
    need(mine.length === 1 && mine[0].from === lane, "卡片 " + gid + " 在绑定了实体 " + lane + " 的分区 " + b.zone + " 里，成员关系 " + view.id + ":" + gid + ":exec" + (mine.length ? " 却从 " + mine[0].from + " 出发" : " 不存在"));
  }
  for (const [gid, list] of members) {
    need(list.length === 1, "卡片 " + gid + " 有 " + list.length + " 条这张图的成员关系：" + list.map((e) => e.id).join("、"));
    for (const e of list) need(nodes[gid] && zones[nodes[gid].zone]?.entity === e.from, "成员关系 " + e.id + " 的卡片不在这张图里，或不在从 " + e.from + " 出发的那个分区里");
  }
  for (const s of L.stems ?? []) need(nodes[s.node], "生命线 " + s.node + " 没有对应节点");
  need((L.notes ?? []).every((n) => boxOk(n) && typeof n.text === "string"), "说明文字的坐标不是有限数或缺文字");
  const { width, height } = view?.size ?? {};
  need(finite(width) && finite(height) && width > 0 && height > 0, "size 必须是正数");
  return errors;
}

// 索引和视图文件双向一致：每条索引都有文件、文件里的 id / 标题 / 类型 / 分组 / 场景和索引一样；每个视图文件都在索引里
// allowMissing：一张一张转的时候，索引里登记了、还没转出来的图不算错（整包写回时所有图都该在）
export function validateIndex(index, views, { allowMissing = false } = {}) {
  const errors = [];
  const entries = index?.diagrams ?? [];
  const seen = new Set();
  for (const d of entries) {
    if (seen.has(d.id)) errors.push("索引里 " + d.id + " 出现两次");
    seen.add(d.id);
    const v = views[d.id];
    if (!v) {
      if (!allowMissing) errors.push("索引里的 " + d.id + " 没有视图文件（" + d.file + "）");
      continue;
    }
    for (const k of ["id", "title", "view", "group"]) if (d[k] !== v[k]) errors.push("索引里的 " + d.id + "." + k + "（" + d[k] + "）和视图文件里的（" + v[k] + "）不一致");
    if ((d.scenario ?? null) !== (v.scenario ?? null)) errors.push("索引里的 " + d.id + ".scenario 和视图文件里的不一致");
  }
  for (const id of Object.keys(views)) if (!seen.has(id)) errors.push("视图文件 " + id + ".json 没有登记在索引里");
  return errors;
}

// 实体 / 关系登记的视图都得是索引里有的
export function viewsReferenced(graph, known) {
  const errors = [];
  for (const n of graph?.nodes ?? [])
    for (const v of [...(n.views ?? []), ...(n.lanes ?? [])]) if (!known.has(v)) errors.push("实体 " + n.id + " 登记在不存在的视图 " + v + " 里");
  for (const e of graph?.edges ?? []) for (const v of e.views ?? []) if (!known.has(v)) errors.push("关系 " + e.id + " 登记在不存在的视图 " + v + " 里");
  return errors;
}

// 把原型「导出」的整包写回磁盘。默认只接受一份完整的、基于当前文件导出的整包；有任何对不上的地方就一个字节都不写，并说清楚问题在哪。
// 整包的网是用户维护过的最新状态：网整体替换，整包里有布局的视图整体替换布局。
// 唯一允许的"整理"是有依据的跨图删除：上一个网里有、整包里没有的实体 / 关系，在各视图布局里留下的卡片、连线、泳道绑定顺手清掉，并列出来。
// 其余对不上的地方都算来包损坏或过期，拒绝：schema 不认识、引用了索引里没有的视图、布局里有网里从来没有过的节点 / 连线、
// 登记了却没有卡片 / 布局（或反过来）、分区绑定和登记对不上、索引和视图文件对不上、没有 baseRevision 或基于旧版本导出、空网。
// --force 只放过最后两条（没有 / 过期的 baseRevision、空网），别的一样要合格。
// 写入：先把要被替换的文件原样备份到输出目录旁边的 .<名字>-backup，再写临时文件、逐个改名；中途失败就用备份恢复成写之前的样子。
// 内容没变的文件不重写。onStep(path) 只给测试用：在改名某個文件之前调用，用来模拟中途失败
// 视图文件里布局的指纹：只拖了卡片、没改网时网的 revision 不变，靠它分得出"这份布局是哪一版的"
export const layoutRevision = (layout) => hash(layout);
// 写回时的备份放在不随构建发布的位置：从输出目录往上找最近的项目根（有 package.json 的目录），放在它下面的 .diagrams-backup；
// 找不到（临时目录）就放在输出目录旁边。以前放在 public/.diagrams-backup（会随构建发布），遇到就搬到新位置
export function backupDirFor(outDir) {
  let dir = resolve(outDir);
  for (let i = 0; i < 8; i++) {
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
    if (existsSync(join(dir, "package.json"))) return join(dir, ".diagrams-backup");
  }
  return join(dirname(resolve(outDir)), "." + basename(resolve(outDir)) + "-backup");
}
export function applyBundle(bundle, outDir, { force = false, onStep, prefer = null } = {}) {
  const fail = (errors) => ({ errors, written: [], tidied: [] });
  if (bundle?.schema !== "atlas-graph-bundle/1") return fail(["整包的 schema 是 " + JSON.stringify(bundle?.schema) + "，只认 atlas-graph-bundle/1"]);
  const errors = validateGraph(bundle.graph).map((e) => "网：" + e);
  const indexPath = join(outDir, "index.json");
  if (!existsSync(indexPath)) return fail([...errors, "找不到 " + indexPath]);
  if (errors.length) return fail(errors);
  const index = JSON.parse(readFileSync(indexPath, "utf8"));
  const known = new Set((index.diagrams ?? []).map((d) => d.id));
  errors.push(...viewsReferenced(bundle.graph, known));
  const mine = bundle.views ?? {};
  for (const id of Object.keys(mine)) if (!known.has(id)) errors.push("整包里有索引没登记的视图 " + id + " 的布局");
  // 磁盘上的每个视图（在不在整包里都一样）和上一个网。视图文件读不出来就没法往下核对，先停；读得出来就接着查，把问题一次报全
  const views = {};
  const diskViews = {},
    diskRevisions = {};
  let unreadable = false;
  for (const d of index.diagrams ?? []) {
    const path = join(outDir, d.file);
    if (!existsSync(path)) {
      errors.push("索引登记的 " + d.id + " 没有视图文件 " + d.file);
      unreadable = true;
      continue;
    }
    const disk = JSON.parse(readFileSync(path, "utf8"));
    if (disk.id !== d.id) {
      errors.push(d.file + " 里的 id 是 " + disk.id + "，和索引不一致");
      unreadable = true;
    }
    diskViews[d.id] = disk;
    diskRevisions[d.id] = disk.layoutRevision ?? null;
    views[d.id] = d.id in mine ? { ...disk, layout: structuredClone(mine[d.id]) } : disk; // 复制一份：整理只动要写出去的，不改调用方的整包
  }
  const graphPath = join(outDir, "graph.json");
  const previous = existsSync(graphPath) ? JSON.parse(readFileSync(graphPath, "utf8")) : null;
  if (unreadable) return fail(errors);
  // 过期、或不像一份完整的导出：默认拒绝
  const layoutChosen = [];
  if (!force) {
    if (!bundle.baseRevision) errors.push("整包没有 baseRevision：不知道它是基于哪一版文件导出的");
    else if (bundle.baseRevision !== previous?.revision)
      errors.push("整包基于旧版本的文件导出（" + bundle.baseRevision + "），文件现在是 " + (previous?.revision ?? "空") + "：先用最新文件打开原型再导出；确认要覆盖就加 --force");
    if (!bundle.graph.nodes.length && previous?.nodes.length)
      errors.push("整包里一个实体都没有（文件里有 " + previous.nodes.length + " 个）：这不像一份完整的导出；确认就加 --force");
    // 布局版本：整包里每张布局带着它基于的那一版文件布局（视图文件的 layoutRevision）。文件里的布局在导出之后变过
    // （交回过另一个包、或图稿重新转换过），这份包不知道那次改动——只拖过卡片、没改网的旧包会悄悄盖掉新布局。
    // 默认拒绝并说清哪几张图；--prefer local 用整包里的布局、--prefer source 留文件里的布局（网照写）；--force 全部覆盖
    for (const id of Object.keys(mine)) {
      if (!(id in views)) continue;
      const base = bundle.layoutRevisions?.[id] ?? null,
        disk = diskRevisions[id] ?? null;
      if (base === disk) continue;
      const what =
        base === null
          ? "整包没带视图 " + id + " 的布局版本（旧版原型导出的）：用当前原型重新导出"
          : disk === null
            ? "文件里的视图 " + id + " 没有布局版本（旧版转换脚本写的）：重新转换一次再交回"
            : "视图 " + id + " 的布局在导出之后变过（整包基于 " + base + "，文件现在是 " + disk + "）：先用最新的文件打开原型再导出";
      if (prefer === "local") layoutChosen.push(what + "：按 --prefer local 用整包里的布局");
      else if (prefer === "source") {
        views[id] = diskViews[id];
        layoutChosen.push(what + "：按 --prefer source 留文件里的布局");
      } else errors.push(what + "；确认就加 --prefer local（整包的布局为准）或 --prefer source（文件的布局为准）");
    }
  }
  // 这里不急着停：接着查每张布局，把问题一次报全
  // 有依据的跨图删除：上一个网里有、整包里没有的
  const goneNodes = new Set((previous?.nodes ?? []).filter((n) => !bundle.graph.nodes.some((x) => x.id === n.id)).map((n) => n.id));
  const goneEdges = new Set((previous?.edges ?? []).filter((e) => !bundle.graph.edges.some((x) => x.id === e.id)).map((e) => e.id));
  const g = canonicalGraph(structuredClone(bundle.graph), (index.diagrams ?? []).map((d) => d.id));
  const tidied = [];
  const node = (id) => g.nodes.find((n) => n.id === id);
  const edge = (id) => g.edges.find((e) => e.id === id);
  for (const [id, view] of Object.entries(views)) {
    const where = "视图 " + id + "（" + (id in mine ? "整包里的布局" : "磁盘上的布局") + "）";
    const L = (view.layout ??= {});
    // 凭空多出的：整包的网里没有、上一个网里也没有
    for (const gid of Object.keys(L.nodes ?? {})) if (!node(gid) && !goneNodes.has(gid)) errors.push(where + "里有网里从来没有过的节点 " + gid);
    for (const eid of Object.keys(L.edges ?? {})) if (!edge(eid) && !goneEdges.has(eid)) errors.push(where + "里有网里从来没有过的连线 " + eid);
    if (errors.length) continue;
    // 跨图删除留下的：卡片、连线、泳道绑定、生命线清掉
    for (const gid of Object.keys(L.nodes ?? {}))
      if (goneNodes.has(gid)) {
        delete L.nodes[gid];
        tidied.push(id + "：卡片 " + gid + " 的实体已删，移出布局");
      }
    for (const eid of Object.keys(L.edges ?? {}))
      if (goneEdges.has(eid) || [edge(eid)?.from, edge(eid)?.to].some((v) => goneNodes.has(v))) {
        delete L.edges[eid];
        tidied.push(id + "：连线 " + eid + " 已删或端点已删，不再画");
      }
    for (const [zid, z] of Object.entries(L.zones ?? {}))
      if (z.entity && goneNodes.has(z.entity)) {
        tidied.push(id + "：分区 " + zid + " 绑定的实体 " + z.entity + " 已删，解绑");
        delete z.entity;
        delete z.text;
        delete z.textFor;
      }
    L.stems = (L.stems ?? []).filter((s) => L.nodes?.[s.node]);
    // 两头一致：登记了就得有卡片 / 布局，有卡片 / 布局就得登记
    const bound = new Set(Object.values(L.zones ?? {}).map((z) => z.entity).filter(Boolean));
    for (const gid of Object.keys(L.nodes ?? {})) if (node(gid) && !node(gid).views?.includes(id)) errors.push(where + "有卡片 " + gid + "，网里却没有登记在这个视图里");
    for (const eid of Object.keys(L.edges ?? {})) if (edge(eid) && !edge(eid).views?.includes(id)) errors.push(where + "画了连线 " + eid + "，网里却没有登记在这个视图里");
    for (const n of g.nodes) {
      if (n.views?.includes(id) && !L.nodes?.[n.id]) errors.push(where + "：实体 " + n.id + " 登记在这个视图里却没有卡片");
      if (bound.has(n.id) && !n.lanes?.includes(id)) errors.push(where + "：分区绑定的实体 " + n.id + " 的 lanes 里没有这个视图");
      if (n.lanes?.includes(id) && !bound.has(n.id)) errors.push(where + "：实体 " + n.id + " 记着在这个视图里作为分区出现，却没有分区绑定它");
    }
    for (const e of g.edges) if (e.views?.includes(id) && !L.edges?.[e.id]) errors.push(where + "：关系 " + e.id + " 登记在这个视图里却没有布局");
  }
  if (errors.length) return fail(errors);
  for (const view of Object.values(views)) errors.push(...validateView(g, view).map((e) => "视图 " + view.id + "：" + e));
  errors.push(...validateIndex(index, views));
  if (errors.length) return fail(errors);
  // 只写内容变了的文件；每张视图带上的布局版本按写出去的布局重算
  for (const view of Object.values(views)) view.layoutRevision = layoutRevision(view.layout);
  const next = { ...views, graph: { ...g, revision: graphRevision(g) } };
  const diskText = (path) => (existsSync(path) ? readFileSync(path, "utf8") : null);
  const contents = [...index.diagrams.map((d) => [join(outDir, d.file), next[d.id]]), [graphPath, next.graph]]
    .map(([path, value]) => [path, JSON.stringify(value, null, 2) + "\n"])
    .filter(([path, text]) => diskText(path) !== text);
  if (!contents.length) return { errors: [], written: [], tidied, layoutChosen, backupDir: backupDirFor(outDir) };
  // 全部合格：备份 → 临时文件 → 逐个改名（网最后）；中途失败用备份恢复
  const backupDir = backupDirFor(outDir);
  mkdirSync(backupDir, { recursive: true });
  // 以前备份放在 public/.diagrams-backup（会随构建发布）：搬到新位置的 from-public/ 子目录，一个都不丢，也不和这次换下来的备份重名
  const legacyDir = join(dirname(resolve(outDir)), "." + basename(resolve(outDir)) + "-backup");
  let movedFrom = null;
  if (legacyDir !== backupDir && existsSync(legacyDir)) {
    const to = join(backupDir, "from-public");
    const names = readdirSync(legacyDir).filter((name) => !existsSync(join(to, name)));
    if (names.length) {
      mkdirSync(to, { recursive: true });
      for (const name of names) renameSync(join(legacyDir, name), join(to, name));
    }
    if (!readdirSync(legacyDir).length) rmSync(legacyDir, { recursive: true, force: true });
    if (names.length) movedFrom = { from: legacyDir, to, count: names.length };
  }
  const before = new Map();
  for (const [path] of contents) {
    const text = diskText(path);
    before.set(path, text);
    if (text !== null) writeFileSync(join(backupDir, basename(path)), text);
  }
  for (const [path, text] of contents) writeFileSync(path + ".tmp", text);
  const written = [];
  try {
    for (const [path] of contents) {
      onStep?.(path);
      renameSync(path + ".tmp", path);
      written.push(basename(path));
    }
  } catch (error) {
    // 恢复成写之前的样子：换过的用备份换回去，新建的删掉，没换到的临时文件删掉
    for (const [path, text] of before) {
      rmSync(path + ".tmp", { force: true });
      if (!written.includes(basename(path))) continue;
      if (text === null) rmSync(path, { force: true });
      else {
        writeFileSync(path + ".tmp", text);
        renameSync(path + ".tmp", path);
      }
    }
    return fail(["写入失败，已恢复成写之前的样子：" + error.message]);
  }
  return { errors: [], written, tidied, layoutChosen, backupDir, movedFrom };
}

// 复核清单（写在图旁边的 <id>.review.md）：转换时拿不准的、按映射处理过的，逐条列出来让人过目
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
  const section = (title, items, render) => {
    if (!items?.length) return;
    out.push("## " + title, "");
    for (const item of items)
      out.push("- " + (render ? render(item) : typeof item === "string" ? item : item.id + "：" + item.reason + (item.candidates?.length ? "；附近图形 " + item.candidates.join("、") : "")));
    out.push("");
  };
  section("需要确认的箭头", r.unresolved);
  section(
    "映射和图稿对不上的箭头（没有写，先二选一）",
    r.conflicts,
    (c) => c.id + "：图稿里" + c.end + "明确绑在 " + c.bound + " 上，映射 reviewedEdges 却指到 " + c.reviewed + "。以图稿为准就删掉映射里的这条；以映射为准就把图稿的绑定改回去",
  );
  section("箭头的绑定有问题（绑在已删的图形上，或绑定的图形和坐标对不上；没确认的在上面的待确认里）", r.stale);
  section("图稿改了、看板里也改了（没有写；二选一：--prefer local 留看板里的，--prefer source 用图稿的）", (r.mergeConflicts ?? []).map((c) => c.what + "：图稿 " + c.source + "，看板 " + c.current));
  section("没有基线的旧数据，这次以图稿为准（被盖回去的条目；以后再转就有基线，人工改动会留着）", r.overwritten);
  section("旧连线的端点已经不在网里，属性带不过去（需确认：要留的话手工加到对应的新连线上）", (r.lost ?? []).map((u) => u.id + "：" + u.from + " → " + u.to + "，属性 " + JSON.stringify(u.props)));
  section("图稿改了、看板里也改了（--prefer local：留了看板里的）", (r.kept ?? []).map((c) => c.what + "：图稿 " + c.source + "，看板 " + c.current));
  section("图稿改了、看板里也改了（--prefer source：用了图稿的）", (r.taken ?? []).map((c) => c.what + "：图稿 " + c.source + "，看板 " + c.current));
  section("复用了网里已有的关系（同一事实画在几张图里，各画各的布局和标签位置）", r.reused);
  section("看板里把卡片挪进了别的分区、或挪出了分区（成员关系按看板里的摆放算，不按图稿重建）", r.moved);
  section("旧连线 id 对上了新连线，属性已带过去", (r.migrated ?? []).map((m) => m.from + " → " + m.to + "（" + m.how + "）"));
  section(
    "旧连线对不上新连线，属性还留在原处、没有画出来（需确认：手工把属性加到对应的新连线上，再删掉旧的）",
    (r.unmatched ?? []).map((u) => u.id + "：" + u.from + " → " + u.to + (u.label ? " · " + u.label : "") + "，属性 " + JSON.stringify(u.props) + "；候选 " + (u.candidates.length ? u.candidates.join("、") : "无")),
  );
  section("贴近多条箭头的文字（已按说明文字保留）", r.ambiguousLabels);
  section("接在分区上的箭头（已记到分区绑定的实体上）", r.zoneEnds);
  section("映射里声明的关系（不画在图上，每次转换按声明重建）", r.declared, (e) => e.id + "：" + e.from + " → " + e.to + (e.label ? " · " + e.label : "") + (e.basis ? "（依据：" + e.basis + "）" : ""));
  section("声明了但端点还不在网里的关系（端点所在的图还没转出来时会出现，转完最后一张应全部补上；一直在的就是 id 写错了）", r.pending);
  section("声明里删掉的关系（网里上一轮建的那条也删掉了）", r.dropped);
  section("同一对实体之间的多条关系（看看是不是重复）", r.duplicates, (d) => d.pairs.join("；"));
  section(
    "并到同一实体的节点（其他视图里已有）",
    (r.merged ?? []).map((x) => x.id + " → " + x.entity + "（" + x.name + "，也出现在 " + x.views.join("、") + "）"),
  );
  section("绑定了实体的分区（泳道、代码仓；分区里的成员自动生成一条从实体出发的关系）", r.lanes);
  section("映射里新建的实体（不在任何图里，只在侧栏和关系里出现）", r.standalone);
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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const outDir = resolve(args.out ?? DEFAULT_OUT);
  // 原型「导出」的整包写回：node convert.mjs --apply-bundle <导出.json>
  if (args["apply-bundle"]) {
    if (!existsSync(args["apply-bundle"])) {
      console.error("找不到文件：" + args["apply-bundle"]);
      process.exit(2);
    }
    if (args.prefer && !["local", "source"].includes(args.prefer)) {
      console.error("--prefer 只认 local（整包里的布局为准）或 source（文件里的布局为准）");
      process.exit(2);
    }
    const { errors, written, tidied, layoutChosen, backupDir, movedFrom } = applyBundle(JSON.parse(readFileSync(args["apply-bundle"], "utf8")), outDir, {
      force: !!args.force,
      prefer: args.prefer ?? null,
    });
    if (errors.length) {
      // 问题走标准错误（命令行里好接），一个文件都没动
      console.error("没有写回，文件都没动：\n" + errors.join("\n"));
      process.exit(1);
    }
    console.log(written.length ? "已写回 " + written.length + " 个文件：" + written.join("、") + "（替换下来的旧文件备份在 " + backupDir + "，不随构建发布）" : "文件已经是整包里的样子，没有写");
    if (movedFrom) console.log("旧备份已从 " + movedFrom.from + " 搬到 " + backupDir + "（" + movedFrom.count + " 个文件；旧位置随构建会发布出去）");
    if (layoutChosen.length) console.log("布局版本对不上的视图，按 --prefer " + args.prefer + " 处理了：\n" + layoutChosen.join("\n"));
    if (tidied.length) console.log("整理了跨图删除留下的引用：\n" + tidied.join("\n"));
    return;
  }
  if (args.prefer && !["local", "source"].includes(args.prefer)) {
    console.error("--prefer 只认 local（留看板里的改动）或 source（用图稿的）");
    process.exit(2);
  }
  const input = args._[0];
  if (!input || !existsSync(input)) {
    console.error("用法：node convert.mjs <图.excalidraw> [--id] [--title] [--view] [--scenario] [--mapping] [--out] [--dry-run] [--prefer local|source] [--allow-empty]");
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
  // 图稿版本的指纹：记进视图文件，也是基线的版本（重转时分清人工改动和图稿改动）
  const revision = createHash("sha1").update(bytes).digest("hex").slice(0, 12);
  const built = buildGraph({
    graph: read(graphPath),
    previous: previous?.schema === "atlas-view/1" ? previous : null,
    id,
    model: rest.model,
    layout: rest.layout,
    mapping,
    order: index.diagrams.map((d) => d.id),
    revision,
    prefer: args.prefer ?? null,
    reused: reusedEdges(index, outDir, { id, edges: mapping.edges }),
  });
  // 各张图映射里声明的关系（不画在图上的跨层联系）：每次转换都按声明重建，所以别的图声明的也在这里补上
  const order = index.diagrams.map((d) => d.id);
  let graph = built.graph;
  const declared = [],
    pending = [],
    dropped = [],
    declaredErrors = [];
  for (const d of declaredRelations(index, outDir, { id, locals: built.view.locals, relations: mapping.relations })) {
    const done = declareRelations(graph, d);
    graph = done.graph;
    if (d.id === id) declared.push(...done.made);
    pending.push(...done.pending);
    if (done.dropped.length) dropped.push(...done.dropped);
    declaredErrors.push(...done.errors);
  }
  graph = canonicalGraph(graph, order);
  // 同一对实体之间有多条关系：不一定错（场景表的阶段顺序和旅程的步骤先后可以落在同一对上），列出来看看
  const pairs = new Map(),
    byId = new Map(graph.edges.map((e) => [e.id, e]));
  for (const e of graph.edges)
    if (!e.unresolved && e.from && e.to) pairs.set(e.from + " → " + e.to, [...(pairs.get(e.from + " → " + e.to) ?? []), e.id]);
  // 只列标签也相同的（时序图里一来一回的多条消息各有标签，不算）
  const duplicates = [...pairs]
    .filter(([, ids]) => new Set(ids.map((i) => byId.get(i).label ?? "")).size < ids.length)
    .map(([k, ids]) => ({ pairs: ids.map((x) => k + "：" + x + (byId.get(x).label ? "·" + byId.get(x).label : "")) }));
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
      revision,
      mapping: existsSync(mappingPath) ? rel(mappingPath) : null,
    },
    size: canvasSize(rest.layout),
    locals: built.view.locals,
    layout: built.view.layout,
    // 基线：这次从这份图稿转出来的样子；旧连线 id 迁移的记录。整包写回时原样留着
    ...(built.view.baseline ? { baseline: built.view.baseline } : {}),
    ...(built.view.migrations ? { migrations: built.view.migrations } : {}),
    // 布局的指纹：原型导出的整包带着它，交回时核对"这份布局基于哪一版"
    layoutRevision: layoutRevision(built.view.layout),
  };
  // 索引条目和视图文件要双向对得上：这张图的新条目，加上磁盘上其他视图文件，逐项比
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
  const atIndex = index.diagrams.findIndex((d) => d.id === id);
  const nextIndex = { diagrams: atIndex < 0 ? [...index.diagrams, entry] : index.diagrams.map((d, i) => (i === atIndex ? entry : d)) };
  const allViews = {};
  for (const d of index.diagrams) {
    const p = join(outDir, d.file);
    if (existsSync(p)) allViews[d.id] = JSON.parse(readFileSync(p, "utf8"));
  }
  allViews[id] = next;
  // 错误先攒齐：网、这张图、索引和其他视图文件、重复的 id、重复声明的关系。有任何一条就不写
  const errors = [
    ...built.review.errors,
    // 映射 reviewedEdges 和图稿里的明确绑定对不上：两个都是人写的，不悄悄选一个
    ...review.conflicts.map((c) => "箭头 " + c.id + "：图稿里" + c.end + "明确绑在 " + c.bound + " 上，映射 reviewedEdges 却指到 " + c.reviewed + "。以图稿为准就删掉映射里的这条；以映射为准就把图稿的绑定改回去"),
    // 图稿和看板里都改了同一处：默认不写，--prefer local / source 二选一
    ...built.review.mergeConflicts.map((c) => "图稿改了、看板里也改了：" + c.what + "，图稿 " + c.source + "，看板 " + c.current + "。二选一：--prefer local（留看板里的）或 --prefer source（用图稿的）"),
    // 空图（或一个图形都没识别出来）会把这张图整个换掉、把只在这张图里的实体从网里去掉：默认拦住
    ...(!rest.model.nodes.length && !args["allow-empty"] ? ["这张图里一个节点都没有（空图，或者没识别出任何图形），没有写；确认是有意的就加 --allow-empty"] : []),
    ...declaredErrors,
    ...validateGraph(graph),
    ...viewsReferenced(graph, new Set(nextIndex.diagrams.map((d) => d.id))),
    ...validateView(graph, next),
    ...validateIndex(nextIndex, allViews, { allowMissing: true }).map((e) => "索引：" + e),
  ];
  const reportPath = join(dirname(resolve(input)), id + ".review.md");
  const report = renderReview({
    ...rest,
    id,
    title: next.title,
    subtitle,
    review: { ...review, ...built.review, declared, duplicates, pending, dropped },
  });
  if (args.dryRun) {
    console.log(report);
    console.log("（--dry-run：只看，什么都没写）");
    // 只读，但阻断性的问题和实跑一样报出来、一样非零退出
    if (errors.length) {
      console.error("数据有问题（dry-run，什么都没写）：\n" + errors.join("\n"));
      process.exit(1);
    }
    return;
  }
  if (errors.length) {
    console.error("数据有问题，什么都没写：\n" + errors.join("\n"));
    process.exit(1);
  }
  // 先都写成临时文件再改名，每个文件一步到位
  const outputs = [
    [graphPath, JSON.stringify({ ...graph, revision: graphRevision(graph) }, null, 2) + "\n"],
    [viewPath, JSON.stringify(next, null, 2) + "\n"],
    [reportPath, report],
    [indexPath, JSON.stringify(nextIndex, null, 2) + "\n"],
  ];
  mkdirSync(outDir, { recursive: true });
  for (const [path, text] of outputs) writeFileSync(path + ".tmp", text);
  for (const [path] of outputs) renameSync(path + ".tmp", path);
  const notYet = nextIndex.diagrams.filter((d) => !existsSync(join(outDir, d.file)));
  console.log(
    "已写入 " + viewPath + "\n节点 " + rest.model.nodes.length + " · 分区 " + rest.model.zones.length + " · 连线 " + rest.model.edges.length +
      "（待确认 " + review.unresolved.length + "）\n网里共 " + graph.nodes.length + " 个实体 · " + graph.edges.length + " 条关系\n复核清单：" + reportPath +
      (notYet.length ? "\n索引里还没转出来的图（这次没有校验）：" + notYet.map((d) => d.id).join("、") : ""),
  );
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) args._.push(a);
    else if (a === "--dry-run") args.dryRun = true;
    else if (a === "--force") args.force = true;
    else if (a === "--allow-empty") args["allow-empty"] = true;
    else args[a.slice(2)] = argv[++i];
  }
  return args;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });


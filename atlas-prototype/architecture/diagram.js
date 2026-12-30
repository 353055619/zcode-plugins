// 架构图视图：public/diagrams 里是一张网（graph.json，节点 = 实体，边 = 关系）加每个视图的布局（<id>.json）。
// 这里把当前视图换算成 Board 能画的结构，并负责编辑、撤销和本地保存；编辑都落在网上，所以改一处、各视图同时生效。
// verify.mjs 在 Node 里也会引用，所以加载时不能碰浏览器 API。
import { useCallback, useRef, useState } from "react";
import {
  Activity,
  Box,
  Cloud,
  CodeXml,
  Container,
  Database,
  FolderGit2,
  Monitor,
  Network,
  Settings,
  Target,
  Users,
  Waypoints,
} from "lucide-react";
import { nodes } from "./model.js";
import {
  addEntity,
  addRelation,
  drawRelation,
  endName,
  entity,
  isZoneRef,
  moveEntity,
  placeEntity,
  relation,
  removeEntity,
  removeRelation,
  setProp as setEntityProp,
  setZone as setLayoutZone,
  sidesBetween,
  unplaceEntity,
  updateEntity,
  updateRelation,
  validateGraph,
  validateView,
  viewsOf,
  withView,
  zoneIdOf,
} from "./graph.js";

// areas 里第 6 个入口的序号，前五个是原有的视图
export const AREA = 5;
// 登记进 model.js 的 nodes 时用的键：g:<实体 id>。同一个实体在所有视图里是同一个节点，所以键里不带视图
export const key = (id) => "g:" + id;
export const localId = (k) => String(k).slice(2);
const KINDS = {
  actor: ["参与者", "#a76223", Users],
  operator: ["运营人员", "#a76223", Users],
  browser: ["浏览器", "#536581", Monitor],
  loadBalancer: ["负载均衡", "#058875", Network],
  gateway: ["网关", "#3565ce", Waypoints],
  ingress: ["入口", "#3565ce", Waypoints],
  cms: ["内容管理", "#7751c3", FolderGit2],
  service: ["服务", "#2564d6", Box],
  admin: ["管理服务", "#2564d6", Settings],
  database: ["数据库", "#008475", Database],
  external: ["外部平台", "#bc6019", Cloud],
  middleware: ["中间件", "#087f72", Database],
  repository: ["代码仓", "#7751c3", FolderGit2],
  contract: ["契约", "#7751c3", CodeXml],
  artifact: ["构建产物", "#536581", Container],
  step: ["步骤", "#536581", Activity],
  scenario: ["场景", "#a76223", Target],
  node: ["节点", "#536581", Box],
};
// 映射文件里见过的同义类型
const ALIAS = { partner: "external", identity: "external", training: "external" };
// 侧栏里可以选的类型，不含同义词
export const KIND_LIST = ["actor", "browser", "loadBalancer", "gateway", "cms", "service", "admin", "database", "external", "middleware", "repository", "contract", "artifact", "step", "scenario", "node"];
export const kindOf = (kind) => KINDS[ALIAS[kind] ?? kind] ?? KINDS.node;

// index.json 里的视图顺序：搜索跳转时用它把视图 id 换成标签页序号
let catalogOrder = [];
export const setCatalog = (ids) => {
  catalogOrder = ids;
};
// 把网里的实体登记进 model.js 的 nodes，搜索、标签、聚焦都沿用现有逻辑
export function register(doc, tab = 0) {
  const keep = new Set();
  for (const n of doc.graph.nodes) {
    const id = key(n.id);
    keep.add(id);
    const views = viewsOf(n);
    const first = views.includes(doc.id) ? doc.id : views[0];
    nodes[id] = {
      ...(nodes[id] ?? { id, rows: [] }),
      name: n.name,
      sub: n.detail,
      icon: kindOf(n.kind)[2],
      area: AREA,
      tab: Math.max(0, catalogOrder.indexOf(first)),
      views,
      graph: n.id,
    };
  }
  for (const [id, n] of Object.entries(nodes)) if (n.graph && !keep.has(id)) delete nodes[id];
}
export const validateDiagram = (doc) => [...validateGraph(doc.graph), ...validateView(doc.graph, doc)];

export function anchorPoint(r, a) {
  const t = Math.min(0.98, Math.max(0.02, a?.t ?? 0.5));
  return a?.side === "left"
    ? { x: r.x, y: r.y + r.h * t }
    : a?.side === "right"
      ? { x: r.x + r.w, y: r.y + r.h * t }
      : a?.side === "top"
        ? { x: r.x + r.w * t, y: r.y }
        : { x: r.x + r.w * t, y: r.y + r.h };
}
// 端点落在矩形的哪条边、边的什么位置；端点在矩形内部时沿方向找到离开的边
export function anchorAt(r, p, dir) {
  const clamp = (t) => Math.min(0.98, Math.max(0.02, t));
  const inside = p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h;
  if (inside && dir && (dir.x || dir.y)) {
    const exits = [];
    if (dir.x > 0) exits.push([(r.x + r.w - p.x) / dir.x, "right", (p.y + (dir.y * (r.x + r.w - p.x)) / dir.x - r.y) / r.h]);
    if (dir.x < 0) exits.push([(r.x - p.x) / dir.x, "left", (p.y + (dir.y * (r.x - p.x)) / dir.x - r.y) / r.h]);
    if (dir.y > 0) exits.push([(r.y + r.h - p.y) / dir.y, "bottom", (p.x + (dir.x * (r.y + r.h - p.y)) / dir.y - r.x) / r.w]);
    if (dir.y < 0) exits.push([(r.y - p.y) / dir.y, "top", (p.x + (dir.x * (r.y - p.y)) / dir.y - r.x) / r.w]);
    exits.sort((a, b) => a[0] - b[0]);
    return { side: exits[0][1], t: clamp(exits[0][2]) };
  }
  const sides = [
    ["left", { x: r.x, y: r.y }, { x: r.x, y: r.y + r.h }, (p.y - r.y) / r.h],
    ["right", { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, (p.y - r.y) / r.h],
    ["top", { x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, (p.x - r.x) / r.w],
    ["bottom", { x: r.x, y: r.y + r.h }, { x: r.x + r.w, y: r.y + r.h }, (p.x - r.x) / r.w],
  ].map(([side, a, b, t]) => ({ side, d: segDist(p, a, b), t }));
  sides.sort((a, b) => a.d - b.d);
  return { side: sides[0].side, t: clamp(sides[0].t) };
}
function segDist(p, a, b) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
// 端点对应的矩形：实体卡片，或 "zone:" 引用的分区
const rectOf = (doc, ref) =>
  isZoneRef(ref) ? doc.layout.zones[zoneIdOf(ref)] : ref ? doc.layout.nodes[ref] : null;
// 画在这个视图里的关系（有布局的那些）
const drawnEdges = (doc) =>
  Object.keys(doc.layout.edges)
    .map((id) => relation(doc.graph, id))
    .filter(Boolean);
// 连线当前的折线：两端的锚点加上原图保留的中间点
export function edgePoints(doc, e) {
  const L = doc.layout.edges[e.id];
  if (!L || e.unresolved || !L.from || !L.to || !rectOf(doc, e.from) || !rectOf(doc, e.to))
    return L?.points ?? [];
  return [
    anchorPoint(rectOf(doc, e.from), L.from),
    ...(L.via ?? []).map(({ x, y }) => ({ x, y })),
    anchorPoint(rectOf(doc, e.to), L.to),
  ];
}
// 点击画布时找连线：先看是否点在线上标签里，再看是否贴近某条线
export function pickEdge(doc, x, y) {
  for (const e of drawnEdges(doc)) {
    const b = doc.layout.edges[e.id]?.label;
    if (b && x >= b.x - 3 && x <= b.x + b.w + 3 && y >= b.y - 3 && y <= b.y + b.h + 3) return e.id;
  }
  let best = null;
  for (const e of drawnEdges(doc)) {
    const pts = edgePoints(doc, e);
    const d = Math.min(...pts.slice(1).map((b, i) => segDist({ x, y }, pts[i], b)));
    if (pts.length > 1 && d <= 8 && (!best || d < best.d)) best = { id: e.id, d };
  }
  return best?.id ?? null;
}

// 只把浅色底色当作卡片底色，深色底会把字压住；同理，原图里配深色底的浅色字改回默认灰
const light = (hex) => {
  if (!/^#[0-9a-f]{6}$/i.test(hex ?? "")) return null;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.78 ? hex : null;
};
const ink = (hex) => (light(hex) ? undefined : hex);
// 换算成 Board 的 cards / labels / links / regions。坐标以左上角为准，卡片用中心点。
export function diagramLayout(doc, focus = [], selected = {}) {
  // Board 用 nodes 的键找卡片；分区不是实体，用 z:<分区 id> 临时占一个键
  const ref = (r) => (isZoneRef(r) ? "z:" + zoneIdOf(r) : r ? key(r) : null);
  const on = new Set(focus),
    near = new Set(focus),
    edges = drawnEdges(doc);
  // 没画出来的关系也算：泳道实体在旅程图里没有卡片，靠「执行」关系点亮它的步骤
  const hidden = doc.graph.edges.filter((e) => !doc.layout.edges[e.id] && !e.unresolved && e.from && e.to);
  for (const e of [...edges, ...hidden])
    if (on.has(ref(e.from)) || on.has(ref(e.to))) {
      near.add(ref(e.from));
      near.add(ref(e.to));
    }
  const cards = Object.entries(doc.layout.nodes).flatMap(([gid, b]) => {
    const n = entity(doc.graph, gid);
    if (!n) return [];
    return [
      {
        id: key(gid),
        node: gid,
        x: b.x + b.w / 2,
        y: b.y + b.h / 2,
        w: b.w,
        h: b.h,
        hit: !focus.length || near.has(key(gid)),
        compact: true,
        color: b.stroke || kindOf(n.kind)[1],
        fill: light(b.fill),
        stroke: b.stroke,
        dashed: !!b.dashed,
        title: n.name,
        caption: n.detail,
      },
    ];
  });
  const map = new Map(cards.map((c) => [c.id, c]));
  for (const [zid, b] of Object.entries(doc.layout.zones))
    map.set("z:" + zid, { id: "z:" + zid, zone: true, x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, h: b.h });
  const regions = Object.entries(doc.layout.zones)
    .map(([zid, b]) => ({ id: zid, className: "diagramZone", x: b.x, y: b.y, w: b.w, h: b.h, text: b.name, label: b.label, stroke: b.stroke, fill: light(b.fill) }))
    .sort((a, b) => b.w * b.h - a.w * a.h);
  const links = edges.map((e) => {
    const L = doc.layout.edges[e.id];
    return {
      id: e.id,
      a: e.from ? ref(e.from) : null,
      b: e.to ? ref(e.to) : null,
      diagram: true,
      live: !focus.length || on.has(ref(e.from)) || on.has(ref(e.to)),
      from: L.from,
      to: L.to,
      via: L.via,
      stem: L.stem,
      stroke: L.stroke,
      width: L.width,
      dashed: e.dashed,
      bidirectional: e.bidirectional,
      arrow: e.arrow !== false,
      unresolved: e.unresolved,
      points: L.points,
      selected: selected.edge === e.id,
    };
  });
  const labels = [
    ...doc.layout.notes.map((n) => ({ id: n.id, x: n.x, y: n.y, w: n.w, text: n.text, note: true, size: n.size, align: n.align, color: ink(n.color) })),
    ...edges
      .filter((e) => e.label && doc.layout.edges[e.id]?.label)
      .map((e) => {
        const b = doc.layout.edges[e.id].label;
        return { id: "label:" + e.id, x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, text: e.label, note: true, edge: e.id, size: 13 };
      }),
  ];
  const stems = (doc.layout.stems ?? []).map((s) => ({ a: key(s.node), side: s.side, t: s.t, length: s.length, dashed: !!s.dashed }));
  return { cards, map, labels, links, regions, stems, H: doc.size.height, W: doc.size.width, diagram: true, doc };
}

// ---- 编辑：doc = 视图（含布局）+ graph。每个操作返回新的 doc，入参不改 ----
const clone = (doc) => ({ ...doc, graph: structuredClone(doc.graph), layout: structuredClone(doc.layout) });
export const uid = (prefix) => prefix + "-" + Math.random().toString(36).slice(2, 8);
const withGraph = (doc, graph) => ({ ...doc, graph });
const withLayout = (doc, layout) => ({ ...doc, layout });
// 新连线落在视图里的布局：按两张卡片的相对位置选边
const layoutFor = (doc, id, from, to) => ({
  ...doc.layout,
  edges: {
    ...doc.layout.edges,
    [id]: { ...sidesBetween(rectOf(doc, from), rectOf(doc, to)), straight: true, via: [], stroke: null, width: 2 },
  },
});
// 关系不再画在这个视图里；原型里没画出来的关系照样保留在网里，侧栏还能看到
function undraw(doc, id) {
  return drawRelation(doc.graph, id, doc.id, false);
}

export function moveNode(doc, id, dx, dy) {
  if (!doc.layout.nodes[id]) return doc;
  return withLayout(doc, moveEntity(doc.layout, doc.graph.edges, id, dx, dy));
}
export function updateNode(doc, id, patch) {
  return withGraph(doc, updateEntity(doc.graph, id, patch));
}
export function setProp(doc, id, name, value) {
  return withGraph(doc, setEntityProp(doc.graph, id, name, value));
}
export function setZone(doc, id, zone) {
  return withLayout(doc, setLayoutZone(doc.layout, id, zone));
}
// 新建实体并放到当前视图
export function addNode(doc, id, x, y, name = "新节点") {
  const graph = addEntity(doc.graph, { id, name, views: [doc.id], origin: "edit" });
  return withLayout(withGraph(doc, graph), placeEntity(doc.layout, id, x, y));
}
// 把网里已有的实体放到当前视图（它可能来自别的视图）
export function placeNode(doc, id, x, y) {
  if (!entity(doc.graph, id) || doc.layout.nodes[id]) return doc;
  return withLayout(withGraph(doc, withView(doc.graph, id, doc.id, true)), placeEntity(doc.layout, id, x, y));
}
// 从当前视图移出；原型新增的实体没有别的视图要它时一并删掉
export function removeNode(doc, id) {
  const { layout, removed } = unplaceEntity(doc.layout, doc.graph.edges, id);
  let graph = withView(doc.graph, id, doc.id, false);
  for (const eid of removed) graph = undraw({ ...doc, graph }, eid);
  const n = entity(graph, id);
  if (n?.origin === "edit" && !n.views?.length) graph = removeEntity(graph, id);
  return withLayout(withGraph(doc, graph), layout);
}
// 删除实体：所有视图里的它和它的关系都没了；这张图里的卡片、连线、生命线和泳道绑定一并清掉
export function deleteEntity(doc, id) {
  const graph = removeEntity(doc.graph, id);
  return withLayout(withGraph(doc, graph), prune(graph, doc.layout));
}
// 删除关系：网里没了，各个视图里也都没了
export function removeEdge(doc, id) {
  if (!relation(doc.graph, id)) return doc;
  const next = clone(doc);
  delete next.layout.edges[id];
  return withGraph(next, removeRelation(next.graph, id));
}
// 只是不画在当前视图里，关系还在
export function undrawEdge(doc, id) {
  if (!relation(doc.graph, id) || !doc.layout.edges[id]) return doc;
  const next = clone(doc);
  delete next.layout.edges[id];
  return withGraph(next, undraw(next, id));
}
// 连线；draw 为 false 时只记录关系、不画在当前视图里
export function connectNodes(doc, id, from, to, { draw = true } = {}) {
  // 要画出来才要求两端都在这个视图里；只记录关系的话，对方可以来自任何视图
  if (from === to || relation(doc.graph, id) || (draw && (!rectOf(doc, from) || !rectOf(doc, to)))) return doc;
  const graph = addRelation(doc.graph, { id, from, to, views: draw ? [doc.id] : [], origin: "edit" });
  return withLayout(withGraph(doc, graph), draw ? layoutFor(doc, id, from, to) : doc.layout);
}
// 把只在侧栏可见的关系画到当前视图（两端都在这个视图里才行）
export function drawEdge(doc, id) {
  const e = relation(doc.graph, id);
  if (!e || doc.layout.edges[id] || !rectOf(doc, e.from) || !rectOf(doc, e.to)) return doc;
  return withLayout(withGraph(doc, drawRelation(doc.graph, id, doc.id, true)), layoutFor(doc, id, e.from, e.to));
}
export function updateEdge(doc, id, patch) {
  const e = relation(doc.graph, id);
  if (!e) return doc;
  const next = clone(doc);
  next.graph = updateRelation(next.graph, id, patch);
  const L = next.layout.edges[id];
  if (patch.label && L && !L.label) {
    const pts = edgePoints(next, relation(next.graph, id)),
      mid = pts[Math.floor(pts.length / 2)] ?? { x: 0, y: 0 };
    L.label = { x: Math.round(mid.x - 24), y: Math.round(mid.y - 12), w: 48, h: 24, align: "center" };
  }
  return next;
}
// 待确认的连线接上实体：有原始折线就按原始端点选边，否则按相对位置
export function resolveEdge(doc, id, from, to) {
  const e = relation(doc.graph, id);
  const L = doc.layout.edges[id];
  if (!e || !L || from === to) return doc;
  const a = rectOf(doc, from),
    b = rectOf(doc, to);
  const pts = L.points ?? [];
  const dir = (p, q) => ({ x: q.x - p.x, y: q.y - p.y });
  const ends =
    pts.length >= 2 && a && b
      ? {
          from: anchorAt(a, pts[0], dir(pts[0], pts[1])),
          to: anchorAt(b, pts[pts.length - 1], dir(pts[pts.length - 1], pts[pts.length - 2])),
        }
      : sidesBetween(a, b);
  const next = clone(doc);
  Object.assign(next.graph.edges.find((x) => x.id === id), { from, to, unresolved: false });
  delete next.graph.edges.find((x) => x.id === id).note;
  Object.assign(next.layout.edges[id], ends, { straight: pts.length <= 2 });
  next.layout.edges[id].via = pts.slice(1, -1).map((p, i, inner) => ({ ...p, end: i < inner.length / 2 ? "from" : "to" }));
  delete next.layout.edges[id].points;
  return next;
}
export { endName };

// ---- 本地保存：改动写进 IndexedDB（网一份、每个视图的布局一份），优先于文件 ----
const DB = "atlas-graph";
let dbPromise;
function openDb() {
  if (!dbPromise)
    dbPromise = new Promise((ok, fail) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore("graph", { keyPath: "id" });
        req.result.createObjectStore("views", { keyPath: "id" });
      };
      req.onsuccess = () => ok(req.result);
      req.onerror = () => fail(req.error);
    });
  return dbPromise;
}
async function read(store, id) {
  try {
    const db = await openDb();
    return await new Promise((ok) => {
      const req = db.transaction(store).objectStore(store).get(id);
      req.onsuccess = () => ok(req.result ?? null);
      req.onerror = () => ok(null);
    });
  } catch {
    return null;
  }
}
async function readAll(store) {
  try {
    const db = await openDb();
    return await new Promise((ok) => {
      const req = db.transaction(store).objectStore(store).getAll();
      req.onsuccess = () => ok(req.result ?? []);
      req.onerror = () => ok([]);
    });
  } catch {
    return [];
  }
}
async function write(store, entry) {
  try {
    const db = await openDb();
    await new Promise((ok, fail) => {
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).put(entry);
      tx.oncomplete = () => ok();
      tx.onabort = () => fail(tx.error);
    });
    return true;
  } catch {
    return false;
  }
}
async function clear(store) {
  try {
    const db = await openDb();
    await new Promise((ok) => {
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).clear();
      tx.oncomplete = () => ok();
      tx.onabort = () => ok();
    });
  } catch {
    // 没有本地记录也算清掉
  }
}
const fetchJson = async (file) => {
  const response = await fetch(file, { cache: "no-store" });
  if (!response.ok) throw new Error("无法读取 " + file + "（" + response.status + "）");
  return response.json();
};
export async function loadCatalog() {
  try {
    const diagrams = (await fetchJson("./diagrams/index.json")).diagrams ?? [];
    setCatalog(diagrams.map((d) => d.id));
    return diagrams;
  } catch {
    return [];
  }
}
const loadGraph = () => fetchJson("./diagrams/graph.json");
// entry 可以是 index.json 里的条目，也可以是视图文件本身（恢复原图时）
const loadView = (entry) => fetchJson("./diagrams/" + (entry.file ?? entry.id + ".json"));
// 网里已经没有的实体 / 关系，布局里残留的引用顺手清掉（比如在别的视图里删了一个实体）；
// 泳道绑定的实体没了就解绑，否则这张图校验不过、打不开
export function prune(graph, layout) {
  const live = (e) => relation(graph, e);
  const zones = Object.fromEntries(
    Object.entries(layout.zones ?? {}).map(([id, z]) => [id, z.entity && !entity(graph, z.entity) ? omit(z, "entity") : z]),
  );
  return {
    ...layout,
    zones,
    nodes: Object.fromEntries(Object.entries(layout.nodes ?? {}).filter(([id]) => entity(graph, id))),
    edges: Object.fromEntries(Object.entries(layout.edges ?? {}).filter(([id]) => live(id))),
    stems: (layout.stems ?? []).filter((s) => entity(graph, s.node)),
  };
}
const omit = (obj, key) => Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key));
// 导出：整张网 + 所有改过的视图布局，交回时用 convert.mjs --apply-bundle 写回文件
export async function exportBundle(doc) {
  const views = Object.fromEntries((await readAll("views")).map((v) => [v.id, prune(doc.graph, v.layout)]));
  views[doc.id] = doc.layout;
  return { schema: "atlas-graph-bundle/1", exportedAt: new Date().toISOString(), graph: doc.graph, views };
}
export function download(bundle) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(bundle, null, 2) + "\n"], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: "atlas-graph.json" });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useDiagram() {
  const [, redraw] = useState(0);
  // 文件里的网只读一次；当前视图的 doc = 视图文件（含布局）+ graph
  const workspace = useRef({ graph: null, revision: null });
  const current = useRef({ doc: null, file: null, tab: 0, saved: false, stale: false, dirty: false, error: "" });
  const history = useRef({ past: [], future: [], base: null });
  const timer = useRef();
  const loading = useRef(null);
  function show(next) {
    current.current = { ...current.current, ...next };
    redraw((x) => x + 1);
  }
  function persist(now = false) {
    const { doc, file } = current.current;
    clearTimeout(timer.current);
    const save = () => {
      if (!current.current.doc || current.current.doc !== doc) return;
      write("graph", { id: "graph", baseRevision: workspace.current.revision, savedAt: Date.now(), graph: doc.graph });
      write("views", { id: doc.id, revision: file?.source?.revision ?? null, savedAt: Date.now(), layout: doc.layout });
    };
    if (now) save();
    else timer.current = setTimeout(save, 400);
  }
  async function open(entry, tab) {
    const { doc, file } = current.current;
    if (doc && file && file.id === entry.id) {
      if (current.current.tab !== tab) {
        current.current.tab = tab;
        register(doc, tab);
        redraw((x) => x + 1);
      }
      return;
    }
    const token = {};
    loading.current = token;
    try {
      if (!workspace.current.graph) {
        const [graph, savedGraph] = await Promise.all([loadGraph(), read("graph", "graph")]);
        workspace.current = { graph, revision: graph.revision ?? null, savedGraph };
      }
      const { graph, savedGraph } = workspace.current;
      const [file, savedView] = await Promise.all([loadView(entry), read("views", entry.id)]);
      if (loading.current !== token) return;
      // 网有三个来源，按优先级：本次打开期间改过的（切换视图不丢改动）> 本地保存过的 > 文件里的。
      // 布局和网要配得上（比如本地网里多了一条画在这个视图里的关系），所以按顺序试，取第一对合格的
      const live = current.current.doc?.graph ?? null;
      const localGraph = savedGraph?.graph?.nodes && validateGraph(savedGraph.graph).length === 0 ? savedGraph.graph : null;
      const fileLayout = prune(graph, file.layout);
      const options = [];
      for (const [g, tag] of [
        [live, "live"],
        [localGraph, "local"],
        [graph, "file"],
      ]) {
        if (!g) continue;
        if (savedView?.layout) options.push([g, tag, prune(g, savedView.layout), true]);
        options.push([g, tag, prune(g, file.layout), false]);
      }
      let chosen = null,
        first = "";
      for (const [g, tag, layout, local] of options) {
        const problems = [...validateGraph(g), ...validateView(g, { ...file, layout })];
        if (!problems.length) {
          chosen = { g, tag, layout, local };
          break;
        }
        first ??= problems[0];
      }
      if (!chosen) throw new Error(first);
      const fresh = { ...file, layout: fileLayout };
      history.current = { past: [], future: [], base: null };
      show({
        doc: { ...file, layout: chosen.layout, graph: chosen.g },
        file: fresh,
        tab,
        // 沿用本次会话的网（live）不等于改过：只有真的编辑过、或者用了本地存档才算有本地修改
        saved: current.current.dirty || chosen.tag === "local" || chosen.local,
        stale:
          (chosen.tag === "local" && savedGraph.baseRevision !== workspace.current.revision) ||
          (chosen.local && savedView.revision !== file.source?.revision),
        error: "",
      });
      register(current.current.doc, tab);
    } catch (error) {
      show({ doc: null, file: null, error: error.message });
    }
  }
  function apply(fn, record) {
    const prev = current.current.doc;
    if (!prev) return;
    const next = fn(prev);
    if (next === prev) return;
    if (record) {
      history.current.past.push(prev);
      if (history.current.past.length > 60) history.current.past.shift();
      history.current.future = [];
    }
    show({ doc: next, saved: true, dirty: true });
    register(next, current.current.tab);
    persist();
  }
  function commit() {
    const h = history.current,
      doc = current.current.doc;
    if (!doc || h.base === doc) return;
    h.past.push(h.base);
    if (h.past.length > 60) h.past.shift();
    h.future = [];
    // 拖完把坐标取整
    for (const b of Object.values(doc.layout.nodes)) {
      b.x = Math.round(b.x);
      b.y = Math.round(b.y);
    }
    for (const L of Object.values(doc.layout.edges)) {
      for (const v of L.via ?? []) {
        v.x = Math.round(v.x);
        v.y = Math.round(v.y);
      }
      if (L.label) {
        L.label.x = Math.round(L.label.x);
        L.label.y = Math.round(L.label.y);
      }
    }
    current.current.dirty = true;
    redraw((x) => x + 1);
    persist();
  }
  function step(from, to) {
    const prev = from.pop();
    if (!prev) return;
    to.push(current.current.doc);
    show({ doc: prev, saved: true });
    register(prev, current.current.tab);
    persist(true);
  }
  async function reset() {
    const { file, tab } = current.current;
    if (!file) return;
    await Promise.all([clear("graph"), clear("views")]);
    workspace.current.savedGraph = null;
    history.current = { past: [], future: [], base: null };
    current.current.doc = null;
    current.current.dirty = false;
    await open(file, tab);
  }
  const edit = useCallback((fn) => apply(fn, true), []);
  const touch = useCallback((fn) => apply(fn, false), []);
  return {
    get: () => current.current,
    history: () => ({ canUndo: history.current.past.length > 0, canRedo: history.current.future.length > 0 }),
    open,
    show,
    edit,
    touch,
    begin: () => {
      history.current.base = current.current.doc;
    },
    commit,
    undo: () => step(history.current.past, history.current.future),
    redo: () => step(history.current.future, history.current.past),
    reset,
  };
}

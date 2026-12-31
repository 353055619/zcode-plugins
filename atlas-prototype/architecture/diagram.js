// 架构图视图：public/diagrams 里是一张网（graph.json，节点 = 实体，边 = 关系）加每个视图的布局（<id>.json）。
// 这里把当前视图换算成 Board 能画的结构，并负责编辑、撤销和本地保存；编辑都落在网上，所以改一处、各视图同时生效。
// verify.mjs 在 Node 里也会引用，所以加载时不能碰浏览器 API。
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AppWindow,
  Blocks,
  Boxes,
  Box,
  Cloud,
  CodeXml,
  Container,
  Database,
  FolderGit2,
  Globe,
  ListOrdered,
  MapPin,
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
  moveEntity,
  relationsOf,
  placeEntity,
  relation,
  removeEntity,
  removeRelation,
  setProp as setEntityProp,
  setZone as setLayoutZone,
  sidesBetween,
  syncLane,
  tidy,
  unplaceEntity,
  updateEntity,
  updateRelation,
  validateGraph,
  validateView,
  viewsOf,
  withView,
  zoneAt,
  zoneOf,
} from "./graph.js";

// areas 里第 6 个入口的序号，前五个是原有的视图
export const AREA = 5;
// 登记进 model.js 的 nodes 时用的键：g:<实体 id>。同一个实体在所有视图里是同一个节点，所以键里不带视图
export const key = (id) => "g:" + id;
export const localId = (k) => String(k).slice(2);
const KINDS = {
  actor: ["参与者", "#a76223", Users],
  operator: ["运营人员", "#a76223", Users],
  object: ["业务对象", "#0f7b6c", Boxes],
  frontend: ["前端应用", "#205c9e", AppWindow],
  module: ["软件模块", "#2564d6", Blocks],
  service: ["服务", "#2564d6", Box],
  admin: ["管理服务", "#2564d6", Settings],
  gateway: ["网关", "#3565ce", Waypoints],
  entry: ["访问入口", "#205c9e", Globe],
  external: ["外部平台", "#bc6019", Cloud],
  cms: ["内容管理", "#7751c3", FolderGit2],
  middleware: ["中间件", "#087f72", Database],
  location: ["部署位置", "#5b5f9e", MapPin],
  browser: ["浏览器", "#536581", Monitor],
  ingress: ["入口", "#3565ce", Waypoints],
  loadBalancer: ["负载均衡", "#058875", Network],
  database: ["数据库", "#008475", Database],
  repository: ["代码仓", "#7751c3", FolderGit2],
  contract: ["契约", "#7751c3", CodeXml],
  artifact: ["构建产物", "#536581", Container],
  step: ["步骤", "#536581", Activity],
  stage: ["场景阶段", "#a76223", ListOrdered],
  scenario: ["场景", "#a76223", Target],
  node: ["节点", "#536581", Box],
};
// 映射文件里见过的同义类型
const ALIAS = {
  partner: "external",
  identity: "external",
  training: "external",
};
// 类型按大类分组：角色、业务对象、软件、平台、部署位置……侧栏的类型下拉按这个分组，一眼能分清一个实体是什么
export const KIND_GROUPS = [
  ["角色", ["actor", "operator"]],
  ["业务对象", ["object"]],
  ["软件", ["frontend", "module", "service", "admin", "gateway"]],
  ["平台", ["external", "cms", "middleware", "entry"]],
  ["部署位置", ["location", "browser"]],
  ["基础设施", ["ingress", "loadBalancer", "database"]],
  ["代码资产", ["repository", "artifact", "contract"]],
  ["场景", ["step", "stage", "scenario"]],
  ["其他", ["node"]],
];
// 侧栏里可以选的类型，不含同义词
export const KIND_LIST = KIND_GROUPS.flatMap(([, kinds]) => kinds);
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
  for (const [id, n] of Object.entries(nodes))
    if (n.graph && !keep.has(id)) delete nodes[id];
}
export const validateDiagram = (doc) => [
  ...validateGraph(doc.graph),
  ...validateView(doc.graph, doc),
];
export function journeysOf(graph, catalog, id) {
  // 只沿着从它出发的关系走（它是起点的那些）：选中一张卡，看它能通到哪些旅程
  const near = new Set([
    id,
    ...graph.edges.filter((e) => e.from === id).map((e) => e.to),
  ]);
  const cards = [],
    lanes = [];
  for (const v of catalog) {
    if (v.view !== "journey") continue;
    let asCard = false,
      asLane = false;
    for (const n of graph.nodes)
      if (near.has(n.id) && !asCard) {
        if (n.views?.includes(v.id)) asCard = true;
        else if (n.lanes?.includes(v.id)) asLane = true;
      }
    if (asCard) cards.push(v);
    else if (asLane) lanes.push(v);
  }
  return cards.length ? cards : lanes;
}
// 旅程 → 场景视图落在哪张卡：按明确关系定位。场景索引卡用「入口」连到旅程的第一步（场景表第 1 列），
// 所以找那条指向本旅程入口步的「入口」关系，起点就是索引卡；找不到再放宽到指向本旅程任一步的「入口」关系。
// 不按"谁连线多"猜——那样会落到展开了好几个步骤的阶段卡上
export function scenarioAnchor(graph, catalog, journeyId) {
  const scenario = catalog.find((v) => v.view === "scenario");
  if (!scenario || catalog.find((v) => v.id === journeyId)?.view !== "journey")
    return null;
  const inScenario = (id) =>
    graph.nodes.find((n) => n.id === id)?.views?.includes(scenario.id) ?? false;
  const steps = new Set(
    graph.nodes.filter((n) => n.views?.includes(journeyId)).map((n) => n.id),
  );
  // 入口步：这张旅程里没有箭头指向它的那一步
  const aimed = new Set(
    graph.edges
      .filter(
        (e) =>
          e.views?.includes(journeyId) &&
          e.id.startsWith(journeyId + ":arrow-"),
      )
      .map((e) => e.to),
  );
  const via = (targets) =>
    graph.edges.find(
      (e) => e.label === "入口" && inScenario(e.from) && targets.has(e.to),
    )?.from ?? null;
  return (
    via(new Set([...steps].filter((id) => !aimed.has(id)))) ??
    via(steps) ??
    null
  );
}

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
    if (dir.x > 0)
      exits.push([
        (r.x + r.w - p.x) / dir.x,
        "right",
        (p.y + (dir.y * (r.x + r.w - p.x)) / dir.x - r.y) / r.h,
      ]);
    if (dir.x < 0)
      exits.push([
        (r.x - p.x) / dir.x,
        "left",
        (p.y + (dir.y * (r.x - p.x)) / dir.x - r.y) / r.h,
      ]);
    if (dir.y > 0)
      exits.push([
        (r.y + r.h - p.y) / dir.y,
        "bottom",
        (p.x + (dir.x * (r.y + r.h - p.y)) / dir.y - r.x) / r.w,
      ]);
    if (dir.y < 0)
      exits.push([
        (r.y - p.y) / dir.y,
        "top",
        (p.x + (dir.x * (r.y - p.y)) / dir.y - r.x) / r.w,
      ]);
    exits.sort((a, b) => a[0] - b[0]);
    return { side: exits[0][1], t: clamp(exits[0][2]) };
  }
  const sides = [
    ["left", { x: r.x, y: r.y }, { x: r.x, y: r.y + r.h }, (p.y - r.y) / r.h],
    [
      "right",
      { x: r.x + r.w, y: r.y },
      { x: r.x + r.w, y: r.y + r.h },
      (p.y - r.y) / r.h,
    ],
    ["top", { x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, (p.x - r.x) / r.w],
    [
      "bottom",
      { x: r.x, y: r.y + r.h },
      { x: r.x + r.w, y: r.y + r.h },
      (p.x - r.x) / r.w,
    ],
  ].map(([side, a, b, t]) => ({ side, d: segDist(p, a, b), t }));
  sides.sort((a, b) => a.d - b.d);
  return { side: sides[0].side, t: clamp(sides[0].t) };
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
// 端点对应的矩形：实体卡片，或 "zone:" 引用的分区
// 分区的标题：没绑定实体用图稿的标题；绑定了实体（泳道、代码仓）就跟实体的名称走，实体改名它跟着改。
// text 是这张图自己的叫法（S4 把 Academy API 叫「学院应用 · API」），只在实体名称还是 textFor 记下的那个时才用：实体改了名，叫法让位给新名称
export const zoneLabel = (doc, zid) => {
  const z = doc.layout.zones[zid];
  const name = z?.entity ? entity(doc.graph, z.entity)?.name : undefined;
  if (name === undefined) return z?.text ?? z?.name;
  return z.text !== undefined && (z.textFor === undefined || z.textFor === name)
    ? z.text
    : name;
};
// 卡片的标题同理：这张图自己的叫法只在实体没改名时生效
const cardTitle = (b, n) =>
  b.text?.name !== undefined &&
  (b.textFor === undefined || b.textFor === n.name)
    ? b.text.name
    : n.name;
// 端点对应的矩形：实体卡片；实体在这张图里是绑定了实体的分区（泳道、代码仓）时，用分区的矩形
const rectOf = (doc, ref) =>
  ref ? (doc.layout.nodes[ref] ?? zoneOf(doc.layout, ref)) : null;
// 画在这个视图里的关系（有布局的那些）
const drawnEdges = (doc) =>
  Object.keys(doc.layout.edges)
    .map((id) => relation(doc.graph, id))
    .filter(Boolean);
// 连线当前的折线：两端的锚点加上原图保留的中间点
export function edgePoints(doc, e) {
  const L = doc.layout.edges[e.id];
  if (
    !L ||
    e.unresolved ||
    !L.from ||
    !L.to ||
    !rectOf(doc, e.from) ||
    !rectOf(doc, e.to)
  )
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
    if (
      b &&
      x >= b.x - 3 &&
      x <= b.x + b.w + 3 &&
      y >= b.y - 3 &&
      y <= b.y + b.h + 3
    )
      return e.id;
  }
  let best = null;
  for (const e of drawnEdges(doc)) {
    const pts = edgePoints(doc, e);
    const d = Math.min(
      ...pts.slice(1).map((b, i) => segDist({ x, y }, pts[i], b)),
    );
    if (pts.length > 1 && d <= 8 && (!best || d < best.d))
      best = { id: e.id, d };
  }
  return best?.id ?? null;
}

// 只把浅色底色当作卡片底色，深色底会把字压住；同理，原图里配深色底的浅色字改回默认灰
const light = (hex) => {
  if (!/^#[0-9a-f]{6}$/i.test(hex ?? "")) return null;
  const [r, g, b] = [1, 3, 5].map(
    (i) => parseInt(hex.slice(i, i + 2), 16) / 255,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.78 ? hex : null;
};
const ink = (hex) => (light(hex) ? undefined : hex);
// 换算成 Board 的 cards / labels / links / regions。坐标以左上角为准，卡片用中心点。
export function diagramLayout(doc, focus = [], selected = {}) {
  // Board 用 nodes 的键找卡片；分区不是实体，用 z:<分区 id> 临时占一个键。
  // 实体在这张图里作为分区出现（泳道、代码仓）时没有卡片，画线接到分区框上，所以连线两端的键要看它有没有卡片
  const zoneKey = (id) =>
    Object.entries(doc.layout.zones).find(([, z]) => z.entity === id)?.[0];
  const ref = (r) =>
    r && !doc.layout.nodes[r] && zoneKey(r)
      ? "z:" + zoneKey(r)
      : r
        ? key(r)
        : null;
  const on = new Set(focus),
    near = new Set(focus),
    edges = drawnEdges(doc);
  // 没画出来的关系也算：泳道实体在旅程图里没有卡片，靠「执行」关系点亮它的步骤
  const hidden = doc.graph.edges.filter(
    (e) => !doc.layout.edges[e.id] && !e.unresolved && e.from && e.to,
  );
  for (const e of [...edges, ...hidden])
    // 高亮按实体算（作为分区出现的实体没有卡片，但它连着的卡片要亮）
    if (on.has(key(e.from)) || on.has(key(e.to))) {
      near.add(key(e.from));
      near.add(key(e.to));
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
        // 这张图自己的说法（同一步骤在场景表和旅程里措辞不同时，转换脚本记在布局里）
        title: cardTitle(b, n),
        caption: b.text?.detail ?? n.detail,
      },
    ];
  });
  const map = new Map(cards.map((c) => [c.id, c]));
  for (const [zid, b] of Object.entries(doc.layout.zones))
    map.set("z:" + zid, {
      id: "z:" + zid,
      zone: true,
      x: b.x + b.w / 2,
      y: b.y + b.h / 2,
      w: b.w,
      h: b.h,
    });
  const regions = Object.entries(doc.layout.zones)
    .map(([zid, b]) => ({
      id: zid,
      className: "diagramZone",
      x: b.x,
      y: b.y,
      w: b.w,
      h: b.h,
      text: zoneLabel(doc, zid),
      label: b.label,
      stroke: b.stroke,
      fill: light(b.fill),
      focus: b.entity ? key(b.entity) : null,
    }))
    .sort((a, b) => b.w * b.h - a.w * a.h);
  const links = edges.map((e) => {
    const L = doc.layout.edges[e.id];
    return {
      id: e.id,
      a: e.from ? ref(e.from) : null,
      b: e.to ? ref(e.to) : null,
      diagram: true,
      live: !focus.length || on.has(key(e.from)) || on.has(key(e.to)),
      from: L.from,
      to: L.to,
      via: L.via,
      stem: L.stem,
      stroke: L.stroke,
      width: L.width,
      dashed: L.dashed ?? e.dashed,
      bidirectional: e.bidirectional,
      arrow: e.arrow !== false,
      unresolved: e.unresolved,
      points: L.points,
      selected: selected.edge === e.id,
    };
  });
  const labels = [
    ...doc.layout.notes.map((n) => ({
      id: n.id,
      x: n.x,
      y: n.y,
      w: n.w,
      text: n.text,
      note: true,
      size: n.size,
      align: n.align,
      color: ink(n.color),
    })),
    ...edges
      .filter((e) => e.label && doc.layout.edges[e.id]?.label)
      .map((e) => {
        const b = doc.layout.edges[e.id].label;
        return {
          id: "label:" + e.id,
          x: b.x + b.w / 2,
          y: b.y + b.h / 2,
          w: b.w,
          text: e.label,
          note: true,
          edge: e.id,
          size: 13,
        };
      }),
  ];
  const stems = (doc.layout.stems ?? []).map((s) => ({
    a: key(s.node),
    side: s.side,
    t: s.t,
    length: s.length,
    dashed: !!s.dashed,
  }));
  return {
    cards,
    map,
    labels,
    links,
    regions,
    stems,
    H: doc.size.height,
    W: doc.size.width,
    diagram: true,
    doc,
  };
}

// ---- 编辑：doc = 视图（含布局）+ graph。每个操作返回新的 doc，入参不改 ----
const clone = (doc) => ({
  ...doc,
  graph: structuredClone(doc.graph),
  layout: structuredClone(doc.layout),
});
export const uid = (prefix) =>
  prefix + "-" + Math.random().toString(36).slice(2, 8);
const withGraph = (doc, graph) => ({ ...doc, graph });
const withLayout = (doc, layout) => ({ ...doc, layout });
// 新连线落在视图里的布局：按两张卡片的相对位置选边
const layoutFor = (doc, id, from, to) => ({
  ...doc.layout,
  edges: {
    ...doc.layout.edges,
    [id]: {
      ...sidesBetween(rectOf(doc, from), rectOf(doc, to)),
      straight: true,
      via: [],
      stroke: null,
      width: 2,
    },
  },
});
// 关系不再画在这个视图里；原型里没画出来的关系照样保留在网里，侧栏还能看到
function undraw(doc, id) {
  return drawRelation(doc.graph, id, doc.id, false);
}

// 摆放变了（拖到别的泳道、改所属分区、放进泳道）就同步成员关系：谁执行由卡片在哪条泳道决定
const place = (doc, graph, layout, id) => {
  const next = syncLane(graph, layout, id, doc.id);
  return withLayout(withGraph(doc, next.graph), next.layout);
};
export function moveNode(doc, id, dx, dy) {
  if (!doc.layout.nodes[id]) return doc;
  const layout = moveEntity(doc.layout, doc.graph.edges, id, dx, dy);
  if (layout.nodes[id].zone === doc.layout.nodes[id].zone)
    return withLayout(doc, layout);
  return place(doc, doc.graph, layout, id);
}
// 改名称、说明落在实体上（所有视图一起变）。名称不改这张图自己的叫法（卡片的 text / textFor、分区的 text / textFor 原样留着）：
// 叫法只在实体名称没变时才显示，改了名各处都显示新名称，改回原名叫法也回来。说明在这张图有自己的说法时，用户输入什么就显示什么
export function updateNode(doc, id, patch) {
  // 只认名称、说明、类型（属性走 setProp）；id、出现在哪些视图这些改不进来。名称清空的草稿不落到网里
  const next = withGraph(doc, updateEntity(doc.graph, id, patch));
  const b = doc.layout.nodes[id];
  if (b?.text?.detail !== undefined && typeof patch.detail === "string")
    return withLayout(next, {
      ...doc.layout,
      nodes: {
        ...doc.layout.nodes,
        [id]: { ...b, text: { ...b.text, detail: patch.detail } },
      },
    });
  return next;
}
export function setProp(doc, id, name, value) {
  return withGraph(doc, setEntityProp(doc.graph, id, name, value));
}
// 成员关系（视图:实体:exec）由那张图里的摆放决定：从任何视图、搜索、链接进来都不能删，要换执行方去那张图把卡片挪到别的分区。
// 只认 id 的来源，不按标签猜：手工连的、恰好也叫「执行」的关系照常能改能删
export const laneEdgeOf = (id) => {
  const m = /^([a-z0-9-]+):(.+):exec$/.exec(id ?? "");
  return m && catalogOrder.includes(m[1]) ? m[1] : null;
};
// 改所属分区：卡片要真的挪进那个分区（不然一拖又按位置算回去），成员关系跟着分区走；选「无」就把卡片挪到所有分区外面
export function setZone(doc, id, zone) {
  const layout = moveInto(doc, setLayoutZone(doc.layout, id, zone), id, zone);
  return place(doc, doc.graph, layout, id);
}
// 给卡片找一个落点：目标分区里没被占的地方；没有目标（离开所有分区）就在画布上所有分区外面找。找不到就原地不动
const moveInto = (doc, layout, id, zone) => {
  const b = layout.nodes[id],
    others = Object.entries(layout.nodes).filter(([gid, r]) => gid !== id);
  const hit = (x, y) =>
    others.some(
      ([, r]) =>
        x < r.x + r.w + 8 &&
        x + b.w + 8 > r.x &&
        y < r.y + r.h + 8 &&
        y + b.h + 8 > r.y,
    );
  const inside = (x, y) =>
    x >= 0 && y >= 0 && x + b.w <= doc.size.width && y + b.h <= doc.size.height;
  const fits = (x, y) =>
    inside(x, y) &&
    !hit(x, y) &&
    zoneAt(layout, x + b.w / 2, y + b.h / 2) === zone;
  if (zone && !layout.zones[zone]) return layout;
  const z = zone ? layout.zones[zone] : null;
  const step = 24;
  const scan = (x0, x1, y0, y1) => {
    for (let y = y0; y <= y1; y += step)
      for (let x = x0; x <= x1; x += step) if (fits(x, y)) return { x, y };
    return null;
  };
  let spot = null;
  if (z) {
    // 先沿着现在的横坐标往下找（分区里已有卡片的下面），再整片扫
    const low = others
      .filter(([, r]) => zoneAt(layout, r.x + r.w / 2, r.y + r.h / 2) === zone)
      .reduce((m, [, r]) => Math.max(m, r.y + r.h), z.y);
    const x0 = Math.min(Math.max(b.x, z.x + 12), z.x + z.w - b.w - 12);
    spot =
      scan(x0, x0, Math.max(z.y + 12, low + 16), z.y + z.h - b.h - 12) ??
      scan(z.x + 12, z.x + z.w - b.w - 12, z.y + 12, z.y + z.h - b.h - 12);
    if (!spot)
      spot = {
        x: x0,
        y: Math.min(Math.max(b.y, z.y + 12), z.y + z.h - b.h - 12),
      }; // 分区满了：至少在分区里
  } else {
    const cur = layout.zones[b.zone];
    if (cur)
      spot =
        scan(b.x, b.x, cur.y + cur.h + 16, cur.y + cur.h + 16) ??
        scan(cur.x + cur.w + 16, cur.x + cur.w + 16, b.y, b.y);
    spot ??= scan(
      12,
      doc.size.width - b.w - 12,
      12,
      doc.size.height - b.h - 12,
    );
  }
  return spot
    ? {
        ...layout,
        nodes: {
          ...layout.nodes,
          [id]: { ...b, x: Math.round(spot.x), y: Math.round(spot.y) },
        },
      }
    : layout;
};
// 新建实体并放到当前视图
export function addNode(doc, id, x, y, name = "新节点") {
  return place(
    doc,
    addEntity(doc.graph, { id, name, views: [doc.id], origin: "edit" }),
    placeEntity(doc.layout, id, x, y),
    id,
  );
}
// 把网里已有的实体放到当前视图（它可能来自别的视图）。
// 在这张图里已经是分区（泳道、代码仓）的实体不放：它已经在这张图里了，放进去就成了自己区域的成员
export function placeNode(doc, id, x, y) {
  if (!entity(doc.graph, id) || doc.layout.nodes[id] || zoneOf(doc.layout, id))
    return doc;
  return place(
    doc,
    withView(doc.graph, id, doc.id, true),
    placeEntity(doc.layout, id, x, y),
    id,
  );
}
// 从当前视图移出：只是不画在这张图上，实体和它的关系都留在网里（想彻底删用「删除实体」；哪张图都不在的实体照样能搜到、放回来），
// 之后可以「添加已有」放回来。它离开泳道了，这张图里由泳道决定的成员关系（「执行」）跟着没了；别的图的（S3 的）不碰
export function removeNode(doc, id) {
  const { layout, removed } = unplaceEntity(doc.layout, doc.graph.edges, id);
  let graph = withView(doc.graph, id, doc.id, false);
  for (const eid of removed) graph = undraw({ ...doc, graph }, eid);
  const mine = relation(doc.graph, doc.id + ":" + id + ":exec");
  if (mine) graph = removeRelation(graph, mine.id);
  return withLayout(withGraph(doc, graph), layout);
}
// 删除实体：所有视图里的它和它的关系都没了；这张图里的卡片、连线、生命线和泳道绑定一并清掉
export function deleteEntity(doc, id) {
  const t = tidy(removeEntity(doc.graph, id), doc);
  return { ...t.view, graph: t.graph };
}
// 删除关系：网里没了，各个视图里也都没了
export function removeEdge(doc, id) {
  if (!relation(doc.graph, id) || laneEdgeOf(id)) return doc;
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
// 连线；draw 为 false 时只记录关系、不画在当前视图里。
// 两端必须是网里的实体（不管画不画），id 不能撞上：接不上就报错，不悄悄建一条指向不存在实体的关系、也不覆盖已有的关系
export function connectNodes(doc, id, from, to, { draw = true } = {}) {
  for (const v of [from, to])
    if (!entity(doc.graph, v)) throw new Error("连线的端点不是实体：" + v);
  if (from === to) throw new Error("连线的两端是同一个实体：" + from);
  if (relation(doc.graph, id)) throw new Error("关系 id 重复：" + id);
  // 要画出来才要求两端都在这个视图里；只记录关系的话，对方可以来自任何视图
  if (draw && (!rectOf(doc, from) || !rectOf(doc, to))) return doc;
  const graph = addRelation(doc.graph, {
    id,
    from,
    to,
    views: draw ? [doc.id] : [],
    origin: "edit",
  });
  return withLayout(
    withGraph(doc, graph),
    draw ? layoutFor(doc, id, from, to) : doc.layout,
  );
}
// 把只在侧栏可见的关系画到当前视图（两端都在这个视图里才行）
export function drawEdge(doc, id) {
  const e = relation(doc.graph, id);
  if (!e || doc.layout.edges[id] || !rectOf(doc, e.from) || !rectOf(doc, e.to))
    return doc;
  return withLayout(
    withGraph(doc, drawRelation(doc.graph, id, doc.id, true)),
    layoutFor(doc, id, e.from, e.to),
  );
}
export function updateEdge(doc, id, patch) {
  const e = relation(doc.graph, id);
  if (!e) return doc;
  const next = clone(doc);
  const L = next.layout.edges[id];
  // 同一条关系画在几张图里：虚线是各图自己的画法，记在本图布局里，别的图不受影响；只画在本图的直接改关系，布局里不留旧画法
  const own = patch.dashed !== undefined && L && (e.views ?? []).length > 1;
  next.graph = updateRelation(
    next.graph,
    id,
    own ? { ...patch, dashed: undefined } : patch,
  );
  if (patch.dashed !== undefined && L) {
    if (own) L.dashed = patch.dashed;
    else delete L.dashed;
  }
  if (patch.label && L && !L.label) {
    const pts = edgePoints(next, relation(next.graph, id)),
      mid = pts[Math.floor(pts.length / 2)] ?? { x: 0, y: 0 };
    L.label = {
      x: Math.round(mid.x - 24),
      y: Math.round(mid.y - 12),
      w: 48,
      h: 24,
      align: "center",
    };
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
          to: anchorAt(
            b,
            pts[pts.length - 1],
            dir(pts[pts.length - 1], pts[pts.length - 2]),
          ),
        }
      : sidesBetween(a, b);
  const next = clone(doc);
  Object.assign(
    next.graph.edges.find((x) => x.id === id),
    { from, to, unresolved: false },
  );
  delete next.graph.edges.find((x) => x.id === id).note;
  Object.assign(next.layout.edges[id], ends, { straight: pts.length <= 2 });
  next.layout.edges[id].via = pts.slice(1, -1).map((p, i, inner) => ({
    ...p,
    end: i < inner.length / 2 ? "from" : "to",
  }));
  delete next.layout.edges[id].points;
  return next;
}
export { endName };

// ---- 本地保存：改动写进 IndexedDB（网一份、每个视图的布局一份），优先于文件 ----
// 每次改动马上写：网和当前视图的布局在同一个事务里落盘（要么都进去、要么都没进去），事务当场发出、不等上一笔。
// 写之前先核对这个标签页上次看到的版本还是不是最新的：别的标签页改过就不覆盖，报冲突，本页的改动可以导出。
// 数据不合格的草稿（比如名称空着）不落盘，上一笔合格的原样留着。拖动过程不写（太频繁），松手再写。
// 「恢复原图」清掉的本机修改先整体存进 backup，之后能取回；本机存档和当前数据对不上时原样留着、可以导出。
// verify.mjs 在 Node 里跑，不碰这里；这里可以用浏览器 API。
const DB = "atlas-graph";
let dbPromise;
function openDb() {
  if (!dbPromise)
    dbPromise = new Promise((ok, fail) => {
      const req = indexedDB.open(DB, 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        // 第 2 版只是多一个 backup 仓；已有的 graph / views 仓和里面的数据原样保留
        if (!db.objectStoreNames.contains("graph"))
          db.createObjectStore("graph", { keyPath: "id" });
        if (!db.objectStoreNames.contains("views"))
          db.createObjectStore("views", { keyPath: "id" });
        if (!db.objectStoreNames.contains("backup"))
          db.createObjectStore("backup", { keyPath: "id" });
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
// 几条记录在一个事务里写（可以跨仓），任何一条失败整体回滚。
// expect 里的每一条先核对"我上次看到 / 写下的版本还是不是最新的"（按 savedAt 比）：别的标签页改过就整个不写、报冲突。
// 核对和写在同一个事务里，中间不会被别的标签页插队
async function put(entries, expect = []) {
  const db = await openDb();
  const stores = [
    ...new Set([...entries.map((e) => e.store), ...expect.map((x) => x.store)]),
  ];
  await new Promise((ok, fail) => {
    const tx = db.transaction(stores, "readwrite");
    let settled = false;
    const done = (error) => {
      if (settled) return;
      settled = true;
      if (error) fail(error);
      else ok();
    };
    const checks = expect.map((x) => tx.objectStore(x.store).get(x.id));
    const write = () => {
      // put 同步抛错（配额满了之类）：走失败分支，不留没接住的异常
      try {
        for (const e of entries) tx.objectStore(e.store).put(e.entry);
      } catch (error) {
        done(error);
        try {
          tx.abort();
        } catch {}
      }
    };
    if (!checks.length) write();
    else
      checks.forEach((req, i) => {
        req.onsuccess = () => {
          if ((req.result?.savedAt ?? null) !== (expect[i].savedAt ?? null)) {
            const error = new Error("别的标签页改过这张网");
            error.conflict = true;
            done(error);
            tx.abort();
            return;
          }
          if (checks.every((r) => r.readyState === "done")) write();
        };
      });
    tx.oncomplete = () => done();
    tx.onabort = () => done(tx.error ?? new Error("写入被中止"));
    tx.onerror = () => done(tx.error ?? new Error("写入失败"));
  });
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
  if (!response.ok)
    throw new Error("无法读取 " + file + "（" + response.status + "）");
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
const loadView = (entry) =>
  fetchJson("./diagrams/" + (entry.file ?? entry.id + ".json"));
// 网里已经没有的实体 / 关系，布局里残留的引用顺手清掉（比如在别的视图里删了一个实体）；
// 端点已经不在这张图里的线不再画；泳道绑定的实体没了就解绑。否则这张图校验不过、打不开
export function prune(graph, layout) {
  return tidy(graph, { id: "", layout }).view.layout;
}
// 导出：整张网 + 所有改过的视图布局，交回时用 convert.mjs --apply-bundle 写回文件。
// 先等排队的写入落盘，读到的本机存档才是最新的
// baseRevision：本机修改基于哪一版文件（graph.json 的 revision）。交回时脚本核对它，文件已经变了就拒绝，不让一份旧导出盖掉新内容
export async function exportBundle(
  doc,
  settle = () => Promise.resolve(),
  baseRevision = null,
  baseLayoutRevision = null,
) {
  await settle();
  const saved = await readAll("views");
  const views = Object.fromEntries(
    saved.map((v) => [v.id, prune(doc.graph, v.layout)]),
  );
  views[doc.id] = doc.layout;
  // 每张布局基于文件里哪一版布局（视图文件的 layoutRevision）：交回时脚本核对，只拖过卡片的旧包盖不掉新布局
  const layoutRevisions = Object.fromEntries(
    saved.map((v) => [v.id, v.layoutRevision ?? null]),
  );
  layoutRevisions[doc.id] = baseLayoutRevision;
  return {
    schema: "atlas-graph-bundle/1",
    exportedAt: new Date().toISOString(),
    baseRevision,
    layoutRevisions,
    graph: doc.graph,
    views,
  };
}
export function download(bundle, name = "atlas-graph.json") {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(bundle, null, 2) + "\n"], {
      type: "application/json",
    }),
  );
  const a = Object.assign(document.createElement("a"), {
    href: url,
    download: name,
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// 新建的实体和网里已有的重名：换成已有的那个（摆在同一个位置），新建的和它的关系删掉。
// 同名不等于同一个：业务上允许同名不同实体，所以只在用户点了"改用已有的"才换
export function reuseEntity(doc, id, targetId) {
  const b = doc.layout.nodes[id];
  if (!b || id === targetId || !entity(doc.graph, targetId)) return doc;
  return placeNode(
    deleteEntity(doc, id),
    targetId,
    b.x + b.w / 2,
    b.y + b.h / 2,
  );
}
const sameName = (a, b) =>
  String(a ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase() ===
  String(b ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
// 和某个实体同名的其他实体（重名提示用）
export const twinsOf = (graph, id) => {
  const n = entity(graph, id);
  return n
    ? graph.nodes.filter((x) => x.id !== id && sameName(x.name, n.name))
    : [];
};

export function useDiagram() {
  const [, redraw] = useState(0);
  // 文件里的网只读一次；当前视图的 doc = 视图文件（含布局）+ graph
  const workspace = useRef({
    graph: null,
    revision: null,
    savedGraph: null,
    backup: false,
  });
  const current = useRef({
    doc: null,
    file: null,
    tab: 0,
    saved: false,
    stale: false,
    dirty: false,
    backup: false,
    error: "",
    saveError: "",
    draft: "",
    conflict: "",
    incompatible: false,
    // 对不上的旧存档在第一次改动前被整体存进了 backup 仓：这里是那条记录的 id（之后能导出、能取回）
    kept: null,
    // 对不上的旧存档本身结构是好的，可以按它打开（只是可能缺文件新加的内容）
    archivable: false,
  });
  const history = useRef({ past: [], future: [], base: null });
  const loading = useRef(null);
  // 正在写的那些（导出前等它们落盘）；没写成功的那一份留着，关页面时再试
  const inflight = useRef(new Set());
  const unsaved = useRef(null);
  // 这个标签页最后看到 / 写下的每条记录的 savedAt。写之前按它核对，别的标签页改过就不覆盖
  const known = useRef({ stamp: 0 });
  const recordKey = (store, id) => store + "/" + id;
  const remember = (store, id, record) => {
    known.current[recordKey(store, id)] = record?.savedAt ?? null;
    known.current.stamp = Math.max(
      known.current.stamp ?? 0,
      record?.savedAt ?? 0,
    );
  };
  // 每次写入的时间戳单调递增：同一毫秒里的两笔也分得出先后
  const stamp = () => Math.max(Date.now(), (known.current.stamp ?? 0) + 1);
  function show(next) {
    current.current = { ...current.current, ...next };
    redraw((x) => x + 1);
  }
  // 立刻把这份 doc（网 + 当前视图的布局）写进本机。每次改动都是一个新的事务、当场发出，不排在上一笔后面等：
  // IndexedDB 对同几个仓的写事务按创建顺序执行，后发的覆盖先发的；所以紧接着刷新或切走，最后一笔也已经发出去了
  function persist(doc = current.current.doc) {
    if (!doc) return Promise.resolve();
    // 数据不合格的不落盘（比如名称空着的草稿）：网不能因为一个草稿整张失效，本机留着上一笔合格的
    const problems = [
      ...validateGraph(doc.graph),
      ...validateView(doc.graph, doc),
    ];
    if (problems.length) {
      show({ draft: "这一笔没有保存：" + problems[0] });
      return Promise.resolve();
    }
    if (current.current.draft) show({ draft: "" });
    unsaved.current = doc;
    const file = current.current.file,
      at = stamp();
    const entries = [
      {
        store: "graph",
        entry: {
          id: "graph",
          baseRevision: workspace.current.revision,
          savedAt: at,
          graph: doc.graph,
        },
      },
      {
        store: "views",
        entry: {
          id: doc.id,
          revision: file?.source?.revision ?? null,
          savedAt: at,
          layout: doc.layout,
        },
      },
    ];
    entries[1].entry.layoutRevision = file?.layoutRevision ?? null;
    const expect = [
      {
        store: "graph",
        id: "graph",
        savedAt: known.current[recordKey("graph", "graph")] ?? null,
      },
      {
        store: "views",
        id: doc.id,
        savedAt: known.current[recordKey("views", doc.id)] ?? null,
      },
    ];
    // 对不上的旧存档还原样躺在仓里（这一页载入的是文件版本）：覆盖之前先整体存进 backup（原样，不加工），
    // 之后能导出、能取回。和覆盖在同一个事务里，要么都成、要么都不动
    let keptId = null;
    const writing = keepIncompatible()
      .then((kept) => {
        keptId = kept.id ?? null;
        return put([...kept.entries, ...entries], [...kept.expect, ...expect]);
      })
      .then(() => {
        remember("graph", "graph", { savedAt: at });
        remember("views", doc.id, { savedAt: at });
        if (unsaved.current === doc) unsaved.current = null;
        if (current.current.saveError || current.current.conflict)
          show({ saveError: "", conflict: "" });
        if (keptId) show({ incompatible: false, kept: keptId, archivable: false });
      })
      .catch((error) => {
        if (error.conflict)
          current.current.conflict =
            "另一个标签页改过这张网，本页的改动没有保存";
        // 不丢：这一份留在 unsaved 里，关页面时再试一次
        else
          current.current.saveError =
            "本机保存失败，刷新会丢最后的改动：" + (error?.message ?? error);
        redraw((x) => x + 1);
      })
      .finally(() => inflight.current.delete(writing));
    inflight.current.add(writing);
    return writing;
  }
  // 把仓里对不上的旧存档原样复制进 backup（只做一次；别的标签页动过它就不做，交给后面的核对报冲突）
  async function keepIncompatible() {
    if (!current.current.incompatible) return { entries: [], expect: [] };
    const rawGraph = await read("graph", "graph");
    const views = await readAll("views");
    const at = stamp();
    const kept = "kept-" + (rawGraph?.savedAt ?? views[0]?.savedAt ?? at);
    const entries = [
      {
        store: "backup",
        entry: {
          id: kept,
          savedAt: at,
          baseRevision: rawGraph?.baseRevision ?? null,
          graph: rawGraph?.graph ?? null,
          views: Object.fromEntries(views.map((v) => [v.id, v.layout])),
          viewRevisions: Object.fromEntries(
            views.map((v) => [v.id, v.layoutRevision ?? null]),
          ),
          reason: "本机存档和当前文件对不上，本页第一次改动前原样保留",
        },
      },
    ];
    // 仓里的旧存档必须还是打开时看到的那一份（expect 用的就是 known 里记的 savedAt）
    const expect = [
      {
        store: "graph",
        id: "graph",
        savedAt: known.current[recordKey("graph", "graph")] ?? null,
      },
      ...views
        .filter((v) => v.id !== current.current.doc?.id)
        .map((v) => ({ store: "views", id: v.id, savedAt: v.savedAt })),
    ];
    return { entries, expect, id: kept };
  }
  const flush = () => Promise.all([...inflight.current]);
  // 关页面 / 切到后台时，没写成功的那份再试一次
  useEffect(() => {
    const retry = () => {
      if (unsaved.current) persist(unsaved.current);
    };
    window.addEventListener("pagehide", retry);
    return () => window.removeEventListener("pagehide", retry);
  }, []);
  async function open(entry, tab, { archive = false } = {}) {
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
        const [graph, savedGraph, backup] = await Promise.all([
          loadGraph(),
          read("graph", "graph"),
          read("backup", "last"),
        ]);
        workspace.current = {
          graph,
          revision: graph.revision ?? null,
          savedGraph,
          backup: !!backup,
        };
        remember("graph", "graph", savedGraph);
        current.current.backup = !!backup;
      }
      const { graph, savedGraph } = workspace.current;
      const [file, savedView] = await Promise.all([
        loadView(entry),
        read("views", entry.id),
      ]);
      remember("views", entry.id, savedView);
      if (loading.current !== token) return;
      // 网有三个来源，按优先级：本次打开期间改过的（切换视图不丢改动）> 本地存档的 > 文件里的。
      // 网和布局必须是配套的：本地存档的布局只配本地存档的网（或本次会话的网），绝不配文件里的网——那是各说各话的半成品
      // （画布上是本地的说明、详情里是文件的旧值）；文件里的布局可以配任一张网。先整理一遍（别的视图里删掉的东西在这里留下的
      // 引用清掉），整理后还不合格的才不用。本机存档比文件旧、又缺了文件新放进这张图的实体 / 关系时，算对不上，不拼
      const live = current.current.doc?.graph ?? null;
      const localGraph =
        savedGraph?.graph?.nodes && validateGraph(savedGraph.graph).length === 0
          ? savedGraph.graph
          : null;
      const options = [];
      for (const [g, tag, withSaved] of [
        [live, "live", true],
        [localGraph, "local", true],
        [graph, "file", false],
      ]) {
        if (!g) continue;
        if (withSaved && savedView?.layout)
          options.push([g, tag, savedView.layout, true]);
        options.push([g, tag, file.layout, false]);
      }
      let chosen = null,
        first = "";
      // 存档基于的文件版本和现在的一样时，文件布局里缺的实体 / 关系只可能是用户删的（删除原始实体、原始边都算正常改动），
      // 整理时清掉引用就行，不能当成"存档比文件旧"。只有版本不同（文件重新转换过）又缺了东西，才是真的对不上；
      // 用户点「按旧存档打开」时明知可能缺新内容，照开
      const sameBase = savedGraph?.baseRevision === workspace.current.revision;
      for (const [g, tag, layout, local] of options) {
        const behind =
          tag === "local" &&
          !archive &&
          !sameBase &&
          (Object.keys(file.layout.nodes).some((id) => !entity(g, id)) ||
            Object.keys(file.layout.edges).some((id) => !relation(g, id)));
        if (behind) {
          first ??=
            "本机存档基于另一版文件（" +
            savedGraph.baseRevision +
            "，现在是 " +
            workspace.current.revision +
            "），缺了这一版新放进这张图的实体或关系";
          continue;
        }
        const t = tidy(g, { ...file, layout });
        const problems = [
          ...validateGraph(t.graph),
          ...validateView(t.graph, t.view),
        ];
        if (!problems.length) {
          chosen = { g: t.graph, tag, layout: t.view.layout, local };
          break;
        }
        first ??= problems[0];
      }
      if (!chosen) throw new Error(first);
      const fresh = { ...file, layout: prune(graph, file.layout) };
      history.current = { past: [], future: [], base: null };
      // 有本机存档却用不上（旧版本存的、结构不认识、和文件对不上）：载入文件版本，但要说清楚、存档原样留着能导出
      const incompatible =
        (!!savedGraph || !!savedView) && chosen.tag === "file";
      show({
        doc: { ...file, layout: chosen.layout, graph: chosen.g },
        file: fresh,
        tab,
        baseRevision: workspace.current.revision,
        // 沿用的保留记录跟着这一页（刷新后从仓里找回来）
        kept: current.current.kept ?? (await readKept())?.id ?? null,
        archivable: incompatible && !!localGraph,
        // 沿用本次会话的网（live）不等于改过：只有真的编辑过、或者用了本地存档才算有本地修改
        saved: current.current.dirty || chosen.tag === "local" || chosen.local,
        stale:
          (chosen.tag === "local" &&
            savedGraph.baseRevision !== workspace.current.revision) ||
          (chosen.local && savedView.revision !== file.source?.revision),
        incompatible,
        error: "",
      });
      register(current.current.doc, tab);
    } catch (error) {
      show({ doc: null, file: null, error: error.message });
    }
  }
  // 仓里被保留下来的旧存档（最近一份）
  async function readKept() {
    const all = (await readAll("backup")).filter((b) =>
      String(b.id).startsWith("kept-"),
    );
    return all.sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))[0] ?? null;
  }
  // 按旧存档打开：用户明确要它（明知它可能缺文件新加的内容）；结构不好的存档打不开
  async function loadArchive() {
    const { file, tab } = current.current;
    if (!file) return;
    history.current = { past: [], future: [], base: null };
    current.current.doc = null;
    await open(file, tab, { archive: true });
  }
  function apply(fn, record, save = true) {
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
    if (save) persist(next);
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
    persist(doc);
  }
  function step(from, to) {
    const prev = from.pop();
    if (!prev) return;
    to.push(current.current.doc);
    show({ doc: prev, saved: true });
    register(prev, current.current.tab);
    persist(prev);
  }
  async function reset() {
    const { file, tab, doc } = current.current;
    if (!file) return;
    // 清掉之前先把本机的东西整体存一份——原样存，不做任何加工——之后能取回。
    // 网先取本机存档里的那份（哪怕是旧版本、和当前对不上的，也要原样留住），本页还有没存进去的改动时取内存里的；都没有就不存网
    const rawGraph = await read("graph", "graph");
    const savedViews = await readAll("views");
    const views = Object.fromEntries(savedViews.map((v) => [v.id, v.layout]));
    const viewRevisions = Object.fromEntries(
      savedViews.map((v) => [v.id, v.layoutRevision ?? null]),
    );
    if (doc) {
      views[doc.id] = doc.layout;
      viewRevisions[doc.id] = file.layoutRevision ?? null;
    }
    const graph =
      rawGraph?.graph ??
      ((current.current.dirty || current.current.saved) && doc
        ? doc.graph
        : null);
    const at = stamp();
    if (graph || Object.keys(views).length)
      await put([
        {
          store: "backup",
          entry: {
            id: "last",
            savedAt: at,
            baseRevision: rawGraph?.baseRevision ?? workspace.current.revision,
            graph: graph ?? workspace.current.graph,
            views,
            viewRevisions,
          },
        },
      ]);
    await Promise.all([clear("graph"), clear("views")]);
    workspace.current.savedGraph = null;
    workspace.current.backup = true;
    known.current = { stamp: at };
    history.current = { past: [], future: [], base: null };
    current.current.doc = null;
    current.current.dirty = false;
    current.current.backup = true;
    await open(file, tab);
  }
  // 取回上一次「恢复原图」时清掉的本机修改：存回本机存档（优先于文件），再重新打开当前视图
  async function restore(id = "last") {
    const { file, tab } = current.current;
    const backup = await read("backup", id);
    if (!file || !backup) return;
    // 取回会盖掉仓里现在的存档：盖之前先把它原样存成 last（和要取回的一样就不存），这一步自己也不丢东西
    const [nowGraph, nowViews] = await Promise.all([read("graph", "graph"), readAll("views")]);
    const same = JSON.stringify(nowGraph?.graph ?? null) === JSON.stringify(backup.graph ?? null) && JSON.stringify(nowViews.map((v) => [v.id, v.layout])) === JSON.stringify(Object.entries(backup.views ?? {}));
    if (!same && (nowGraph || nowViews.length))
      await put([{ store: "backup", entry: { id: "last", savedAt: stamp(), baseRevision: nowGraph?.baseRevision ?? null, graph: nowGraph?.graph ?? null,
        views: Object.fromEntries(nowViews.map((v) => [v.id, v.layout])), viewRevisions: Object.fromEntries(nowViews.map((v) => [v.id, v.layoutRevision ?? null])) } }]);
    current.current.backup = true;
    const at = stamp();
    const entries = [];
    if (backup.graph)
      entries.push({
        store: "graph",
        entry: {
          id: "graph",
          baseRevision: backup.baseRevision ?? null,
          savedAt: at,
          graph: backup.graph,
        },
      });
    for (const [vid, layout] of Object.entries(backup.views ?? {}))
      entries.push({
        store: "views",
        entry: {
          id: vid,
          revision: null,
          savedAt: at,
          layout,
          layoutRevision: backup.viewRevisions?.[vid] ?? null,
        },
      });
    if (entries.length) await put(entries);
    // 打开时用的是内存里记着的本机网（恢复原图时清掉了），这里要一起换回来，不然只取回了布局
    workspace.current.savedGraph = backup.graph
      ? { ...backup, savedAt: at }
      : null;
    remember("graph", "graph", workspace.current.savedGraph);
    for (const id of Object.keys(backup.views ?? {}))
      remember("views", id, { savedAt: at });
    history.current = { past: [], future: [], base: null };
    current.current.doc = null;
    current.current.dirty = false;
    // 取回旧存档（kept-*）：按它打开；取回「恢复原图」清掉的修改（last）：照旧
    await open(file, tab, { archive: String(id).startsWith("kept-") });
  }
  // 载入最新的本机存档（别的标签页改过之后）：本页内存里的改动丢掉，所以先给导出
  async function reloadLatest() {
    const { file, tab } = current.current;
    if (!file) return;
    const latest = await read("graph", "graph");
    remember("graph", "graph", latest);
    remember("views", file.id, await read("views", file.id));
    workspace.current.savedGraph = latest;
    history.current = { past: [], future: [], base: null };
    current.current.doc = null;
    current.current.dirty = false;
    unsaved.current = null;
    show({ conflict: "", saveError: "", draft: "" });
    await open(file, tab);
  }
  // 回到这个标签页时看一眼本机存档：别的标签页改过的话提前说，不要等到下次保存才报；本页没改过就直接换成最新的
  useEffect(() => {
    let busy = false;
    const check = async () => {
      const doc = current.current.doc;
      if (
        busy ||
        document.visibilityState !== "visible" ||
        !doc ||
        !workspace.current.graph
      )
        return;
      busy = true;
      try {
        const [g, v] = await Promise.all([
          read("graph", "graph"),
          read("views", doc.id),
        ]);
        const changed =
          (g?.savedAt ?? null) !==
            (known.current[recordKey("graph", "graph")] ?? null) ||
          (v?.savedAt ?? null) !==
            (known.current[recordKey("views", doc.id)] ?? null);
        if (!changed) return;
        if (current.current.dirty) {
          current.current.conflict =
            "另一个标签页改过这张网，本页的改动没有保存";
          redraw((x) => x + 1);
        } else await reloadLatest();
      } finally {
        busy = false;
      }
    };
    window.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    // 两个窗口并排都看得见时不会有切回前台的事件，隔几秒也看一眼
    const timer = setInterval(check, 4000);
    return () => {
      window.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
      clearInterval(timer);
    };
  }, []);
  // 导出本机存档：原始记录原样带走，不做任何加工（存档和当前版本对不上时用）
  async function exportLocal() {
    download(
      {
        schema: "atlas-graph-local/1",
        exportedAt: new Date().toISOString(),
        graph: await read("graph", "graph"),
        views: await readAll("views"),
        backup: await readAll("backup"),
      },
      "atlas-local-" +
        new Date().toISOString().slice(0, 19).replace(/[:T]/g, "") +
        ".json",
    );
  }
  // 导出本页的改动：内存里的网 + 这张图的布局（保存失败、和别的标签页冲突时用）
  async function exportDraft() {
    const doc = current.current.doc;
    if (doc)
      download(
        await exportBundle(
          doc,
          flush,
          workspace.current.revision,
          current.current.file?.layoutRevision ?? null,
        ),
        "atlas-draft-" +
          new Date().toISOString().slice(0, 19).replace(/[:T]/g, "") +
          ".json",
      );
  }
  const edit = useCallback((fn) => apply(fn, true), []);
  // 拖动中：只改状态不写盘，松手 commit 再写
  const touch = useCallback((fn) => apply(fn, false, false), []);
  return {
    get: () => current.current,
    history: () => ({
      canUndo: history.current.past.length > 0,
      canRedo: history.current.future.length > 0,
    }),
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
    restore,
    loadArchive,
    reloadLatest,
    exportLocal,
    exportDraft,
    flush,
  };
}

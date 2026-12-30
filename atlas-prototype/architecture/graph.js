// 一张网：节点 = 实体（名称、类型、说明、属性），边 = 关系。4+1 视图和旅程图只是这张网的摆放方式。
// verify.mjs 在 Node 里也会引用，所以这里不能碰浏览器 API。
export const emptyGraph = () => ({ schema: "atlas-graph/1", nodes: [], edges: [] });
export const entity = (graph, id) => graph?.nodes.find((n) => n.id === id) ?? null;
export const relation = (graph, id) => graph?.edges.find((e) => e.id === id) ?? null;
export const relationsOf = (graph, id) => graph?.edges.filter((e) => e.from === id || e.to === id) ?? [];
// 实体出现在哪些视图：作为卡片，或作为泳道/分区
export const viewsOf = (n) => [...new Set([...(n.views ?? []), ...(n.lanes ?? [])])];
// 端点可以是实体 id，也可以是 "zone:<视图>:<分区>"（从分区看出去的连线）
export const isZoneRef = (ref) => typeof ref === "string" && ref.startsWith("zone:");
export const zoneIdOf = (ref) => ref.slice(ref.indexOf(":", 5) + 1);
export const endName = (graph, view, ref) =>
  !ref
    ? "未连接"
    : isZoneRef(ref)
      ? view.layout.zones[zoneIdOf(ref)]?.name ?? "分区"
      : (entity(graph, ref)?.name ?? "已删除");

const clone = (x) => structuredClone(x);

// ---- 网的编辑：都返回新的网，不改入参 ----
export function updateEntity(graph, id, patch) {
  if (!entity(graph, id)) return graph;
  const g = clone(graph);
  Object.assign(g.nodes.find((n) => n.id === id), patch);
  return g;
}
export function setProp(graph, id, name, value) {
  const n = entity(graph, id);
  if (!n) return graph;
  const props = { ...(n.props ?? {}) };
  if (value === "") delete props[name];
  else props[name] = value;
  return updateEntity(graph, id, { props });
}
export function addEntity(graph, node) {
  const g = clone(graph);
  g.nodes.push({ detail: "", kind: "node", props: {}, views: [], ...node });
  return g;
}
export function removeEntity(graph, id) {
  const g = clone(graph);
  g.nodes = g.nodes.filter((n) => n.id !== id);
  g.edges = g.edges.filter((e) => e.from !== id && e.to !== id);
  return g;
}
// 把实体登记进 / 移出某个视图的卡片列表
export function withView(graph, id, viewId, on) {
  const n = entity(graph, id);
  if (!n) return graph;
  const views = (n.views ?? []).filter((v) => v !== viewId);
  if (on) views.push(viewId);
  return updateEntity(graph, id, { views });
}
export function addRelation(graph, edge) {
  const g = clone(graph);
  g.edges = g.edges.filter((e) => e.id !== edge.id);
  g.edges.push({
    label: "",
    dashed: false,
    bidirectional: false,
    arrow: true,
    unresolved: false,
    props: {},
    views: [],
    ...edge,
  });
  return g;
}
export function updateRelation(graph, id, patch) {
  if (!relation(graph, id)) return graph;
  const g = clone(graph);
  Object.assign(g.edges.find((e) => e.id === id), patch);
  return g;
}
export function removeRelation(graph, id) {
  const g = clone(graph);
  g.edges = g.edges.filter((e) => e.id !== id);
  return g;
}
// 关系画在 / 不画在某个视图里；不画在任何视图里的关系只在侧栏可见
export function drawRelation(graph, id, viewId, on = true) {
  const e = relation(graph, id);
  if (!e) return graph;
  const views = (e.views ?? []).filter((v) => v !== viewId);
  if (on) views.push(viewId);
  return updateRelation(graph, id, { views });
}

// ---- 视图布局的编辑：都返回新的布局 ----
export const zoneAt = (layout, x, y) =>
  Object.entries(layout.zones ?? {})
    .filter(([, b]) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)
    .sort((a, b) => a[1].w * a[1].h - b[1].w * b[1].h)[0]?.[0] ?? null;
export function placeEntity(layout, id, x, y) {
  const w = 200,
    h = 60,
    left = Math.round(x - w / 2),
    top = Math.round(y - h / 2);
  return {
    ...layout,
    nodes: { ...layout.nodes, [id]: { x: left, y: top, w, h, stroke: null, fill: null, zone: zoneAt(layout, left + w / 2, top + h / 2) } },
  };
}
// 拖动卡片：连线中间点跟着同一端的卡片走，标签走两端位移的一半（edges 是网里的关系，提供每条线的两端）
export function moveEntity(layout, edges, id, dx, dy) {
  const b = layout.nodes[id];
  if (!b) return layout;
  const next = clone(layout),
    nb = next.nodes[id];
  nb.x += dx;
  nb.y += dy;
  nb.zone = zoneAt(next, nb.x + nb.w / 2, nb.y + nb.h / 2);
  for (const e of edges) {
    const L = next.edges[e.id];
    if (!L) continue;
    const from = e.from === id,
      to = e.to === id;
    if (!from && !to) continue;
    for (const v of L.via ?? [])
      if ((from && v.end === "from") || (to && v.end === "to")) {
        v.x += dx;
        v.y += dy;
      }
    if (L.label) {
      L.label.x += (from ? dx : 0) / 2 + (to ? dx : 0) / 2;
      L.label.y += (from ? dy : 0) / 2 + (to ? dy : 0) / 2;
    }
  }
  return next;
}
// 所属分区是每个视图各自的，记在布局里
export function setZone(layout, id, zone) {
  if (!layout.nodes[id]) return layout;
  return { ...layout, nodes: { ...layout.nodes, [id]: { ...layout.nodes[id], zone } } };
}
// 从视图里移出卡片：和它相连的连线布局一并去掉，返回去掉的连线 id
export function unplaceEntity(layout, edges, id) {
  const next = clone(layout);
  delete next.nodes[id];
  const removed = [];
  for (const e of edges)
    if ((e.from === id || e.to === id) && next.edges[e.id]) {
      delete next.edges[e.id];
      removed.push(e.id);
    }
  return { layout: next, removed };
}
// 新连线按两张卡片的相对位置选边：左右排就接左右边，否则接上下边
export function sidesBetween(a, b) {
  const horizontal = Math.abs(a.x + a.w / 2 - (b.x + b.w / 2)) >= Math.abs(a.y + a.h / 2 - (b.y + b.h / 2));
  return horizontal
    ? { from: { side: a.x <= b.x ? "right" : "left", t: 0.5 }, to: { side: a.x <= b.x ? "left" : "right", t: 0.5 } }
    : { from: { side: a.y <= b.y ? "bottom" : "top", t: 0.5 }, to: { side: a.y <= b.y ? "top" : "bottom", t: 0.5 } };
}

// ---- 校验 ----
export function validateGraph(graph) {
  const errors = [];
  const need = (ok, message) => {
    if (!ok) errors.push(message);
  };
  need(graph?.schema === "atlas-graph/1", "schema 必须是 atlas-graph/1");
  const ids = new Set();
  for (const n of graph?.nodes ?? []) {
    need(typeof n.id === "string" && !!n.id, "实体缺少 id");
    if (ids.has(n.id)) errors.push("实体 " + n.id + " 重复");
    ids.add(n.id);
    need(typeof n.name === "string" && n.name.trim(), "实体 " + n.id + " 没有名称");
  }
  const eids = new Set();
  for (const e of graph?.edges ?? []) {
    need(typeof e.id === "string" && !!e.id, "关系缺少 id");
    if (eids.has(e.id)) errors.push("关系 " + e.id + " 重复");
    eids.add(e.id);
    if (e.unresolved) continue;
    for (const v of [e.from, e.to])
      need(v == null || ids.has(v) || isZoneRef(v), "关系 " + e.id + " 的端点 " + v + " 不是实体");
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
  const zones = view?.layout?.zones ?? {};
  for (const [zid, z] of Object.entries(zones)) {
    need(!z.parent || zones[z.parent], "分区 " + zid + " 的上级 " + z.parent + " 不存在");
    need(!z.entity || entity(graph, z.entity), "分区 " + zid + " 绑定的实体 " + z.entity + " 不在网里");
  }
  for (const [gid, b] of Object.entries(view?.layout?.nodes ?? {})) {
    need(entity(graph, gid), "布局里的节点 " + gid + " 不在网里");
    need(b?.w > 0 && b?.h > 0, "节点 " + gid + " 缺少布局");
    need(!b.zone || zones[b.zone], "节点 " + gid + " 的分区 " + b.zone + " 不存在");
  }
  const drawn = new Set();
  for (const [eid, L] of Object.entries(view?.layout?.edges ?? {})) {
    const e = relation(graph, eid);
    need(!!e, "布局里的连线 " + eid + " 没有对应关系");
    if (!e) continue;
    drawn.add(eid);
    for (const end of ["from", "to"])
      if (L[end]) need(["left", "right", "top", "bottom"].includes(L[end].side), "连线 " + eid + " 的锚点边无效");
    if (e.unresolved) continue;
    const ok = (v) => entity(graph, v) || (isZoneRef(v) && zoneIdOf(v) in zones);
    need(ok(e.from) && ok(e.to), "连线 " + eid + " 的端点不是这个视图里的实体或分区");
    need(!!L.from && !!L.to, "连线 " + eid + " 缺少锚点");
  }
  for (const e of (graph?.edges ?? []).filter((x) => x.views?.includes(view?.id)))
    need(drawn.has(e.id), "关系 " + e.id + " 登记在这个视图里却没有布局");
  for (const s of view?.layout?.stems ?? []) need(view.layout.nodes[s.node], "生命线 " + s.node + " 没有对应节点");
  const { width, height } = view?.size ?? {};
  need(width > 0 && height > 0, "size 必须是正数");
  return errors;
}

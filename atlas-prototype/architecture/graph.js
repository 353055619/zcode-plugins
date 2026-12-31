// 一张网：节点 = 实体（名称、类型、说明、属性），边 = 关系。4+1 视图和旅程图只是这张网的摆放方式。
// verify.mjs 在 Node 里也会引用，所以这里不能碰浏览器 API。
export const emptyGraph = () => ({
  schema: "atlas-graph/1",
  nodes: [],
  edges: [],
});
export const entity = (graph, id) =>
  graph?.nodes.find((n) => n.id === id) ?? null;
export const relation = (graph, id) =>
  graph?.edges.find((e) => e.id === id) ?? null;
export const relationsOf = (graph, id) =>
  graph?.edges.filter((e) => e.from === id || e.to === id) ?? [];
export const relationsBetween = (graph, from, to) =>
  graph?.edges.filter((e) => e.from === from && e.to === to) ?? [];
// 两个方向都算：连线时点反了先后顺序，也能认出已有的关系
export const relationsEitherWay = (graph, a, b) => [
  ...relationsBetween(graph, a, b),
  ...relationsBetween(graph, b, a),
];
// 实体出现在哪些视图：作为卡片，或作为泳道/分区
export const viewsOf = (n) => [
  ...new Set([...(n.views ?? []), ...(n.lanes ?? [])]),
];
// 端点只能是实体。分区（泳道、代码仓）要当端点，先在转换脚本的映射里绑定一个实体；这里找出绑定了某个实体的分区
export const zoneOf = (layout, id) =>
  Object.entries(layout?.zones ?? {}).find(([, z]) => z.entity === id)?.[1] ??
  null;
export const endName = (graph, view, ref) =>
  !ref ? "未连接" : (entity(graph, ref)?.name ?? "已删除");

const clone = (x) => structuredClone(x);

// ---- 网的编辑：都返回新的网，不改入参 ----
// 身份守得住：id、出现在哪些视图、是不是分区、来源，这些是实体的身份和归属，不从"改属性"的入口改。
// 这里只认名称、说明、类型、属性；名称清空（只剩空白）的草稿不落到网里，网不会因为一个空名字整张失效
const ENTITY_FIELDS = ["name", "detail", "kind", "props"];
const pick = (patch, keys) =>
  Object.fromEntries(
    keys.filter((k) => patch?.[k] !== undefined).map((k) => [k, patch[k]]),
  );
export function updateEntity(graph, id, patch) {
  const n = entity(graph, id);
  if (!n) return graph;
  const changes = pick(patch, ENTITY_FIELDS);
  if (changes.name !== undefined && !String(changes.name).trim())
    delete changes.name;
  if (!Object.keys(changes).length) return graph;
  const g = clone(graph);
  Object.assign(
    g.nodes.find((x) => x.id === id),
    changes,
  );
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
  if (!node?.id || entity(graph, node.id))
    throw new Error("实体 id 重复或缺少：" + node?.id);
  if (!String(node.name ?? "").trim())
    throw new Error("实体没有名称：" + node.id);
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
  const g = clone(graph);
  Object.assign(
    g.nodes.find((x) => x.id === id),
    {
      views: on
        ? [...new Set([...(n.views ?? []), viewId])]
        : (n.views ?? []).filter((v) => v !== viewId),
    },
  );
  return g;
}
const normalize = (edge) => ({
  label: "",
  dashed: false,
  bidirectional: false,
  arrow: true,
  unresolved: false,
  props: {},
  views: [],
  ...edge,
});
// 新建关系：id 撞上、端点不是实体，直接报错，不悄悄覆盖已有的关系
export function addRelation(graph, edge) {
  if (!edge?.id || relation(graph, edge.id))
    throw new Error("关系 id 重复或缺少：" + edge?.id);
  const e = normalize(edge);
  if (!e.unresolved) {
    for (const v of [e.from, e.to])
      if (!entity(graph, v)) throw new Error("关系的端点不是实体：" + v);
    if (e.from === e.to) throw new Error("关系的两端是同一个实体：" + e.from);
  }
  const g = clone(graph);
  g.edges.push(e);
  return g;
}
// 同一条关系整体换掉：泳道成员关系跟着卡片摆放走时用，只有这种"由摆放决定"的关系才允许覆盖
export function replaceRelation(graph, edge) {
  const g = clone(graph);
  g.edges = g.edges.filter((e) => e.id !== edge.id);
  g.edges.push(normalize(edge));
  return g;
}
// 关系上能改的只有标签、样式和属性；两端和 id 是关系的身份，不从改属性的入口改
const RELATION_FIELDS = ["label", "dashed", "bidirectional", "arrow", "props"];
export function updateRelation(graph, id, patch) {
  if (!relation(graph, id)) return graph;
  const changes = pick(patch, RELATION_FIELDS);
  if (!Object.keys(changes).length) return graph;
  const g = clone(graph);
  Object.assign(
    g.edges.find((e) => e.id === id),
    changes,
  );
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
  const views = on
    ? [...new Set([...(e.views ?? []), viewId])]
    : (e.views ?? []).filter((v) => v !== viewId);
  const g = clone(graph);
  Object.assign(
    g.edges.find((x) => x.id === id),
    { views },
  );
  return g;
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
    nodes: {
      ...layout.nodes,
      [id]: {
        x: left,
        y: top,
        w,
        h,
        stroke: null,
        fill: null,
        zone: zoneAt(layout, left + w / 2, top + h / 2),
      },
    },
  };
}
// 卡片摆在绑定了实体的分区里（旅程的泳道、开发的代码仓），就有一条从这个实体出发的成员关系（旅程里叫「执行」）。
// 成员关系按视图区分：每张图自己一条，id 是 视图:卡片:exec。谁执行由这张图里的摆放决定：卡片挪到别的泳道，
// 这张图的关系改从新泳道的实体出发；挪出泳道，这张图的关系删掉。别的图里同一个卡片的成员关系（S3 的）不碰。返回新的网和布局
export function syncLane(graph, layout, id, viewId) {
  const lane = layout.zones[layout.nodes[id]?.zone]?.entity ?? null;
  const eid = viewId + ":" + id + ":exec";
  const mine = graph.edges.find((e) => e.id === eid);
  // 实体不能是自己绑定的分区的成员（代码仓放进自己的区域、泳道实体放进自己的泳道）
  if (lane === id) return { graph, layout };
  if (!lane) {
    if (!mine) return { graph, layout };
    // 它被「画到本图」过：关系没了，布局里的线也别留成孤儿
    const next = clone(layout);
    delete next.edges?.[eid];
    return { graph: removeRelation(graph, eid), layout: next };
  }
  if (mine?.from === lane) return { graph, layout };
  const label =
    mine?.label ??
    graph.edges.find(
      (e) =>
        e.from === lane &&
        e.id.startsWith(viewId + ":") &&
        e.id.endsWith(":exec"),
    )?.label ??
    "执行";
  const edge = {
    ...(mine ?? {
      dashed: false,
      bidirectional: false,
      arrow: true,
      unresolved: false,
      props: {},
      views: [],
    }),
    id: eid,
    from: lane,
    to: id,
    label,
  };
  return { graph: replaceRelation(graph, edge), layout };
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
  return {
    ...layout,
    nodes: { ...layout.nodes, [id]: { ...layout.nodes[id], zone } },
  };
}
// 从视图里移出卡片：和它相连的连线布局一并去掉，返回去掉的连线 id
export function unplaceEntity(layout, edges, id) {
  const next = clone(layout);
  delete next.nodes[id];
  // 它的生命线（时序图里从卡片垂下的线）跟着走，不留孤儿
  next.stems = (next.stems ?? []).filter((s) => s.node !== id);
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
  const horizontal =
    Math.abs(a.x + a.w / 2 - (b.x + b.w / 2)) >=
    Math.abs(a.y + a.h / 2 - (b.y + b.h / 2));
  return horizontal
    ? {
        from: { side: a.x <= b.x ? "right" : "left", t: 0.5 },
        to: { side: a.x <= b.x ? "left" : "right", t: 0.5 },
      }
    : {
        from: { side: a.y <= b.y ? "bottom" : "top", t: 0.5 },
        to: { side: a.y <= b.y ? "top" : "bottom", t: 0.5 },
      };
}

// ---- 校验 ----
const finite = (n) => typeof n === "number" && Number.isFinite(n);
const boxOk = (b) =>
  !!b && finite(b.x) && finite(b.y) && finite(b.w) && finite(b.h);
const pointOk = (p) => boxOk(p) || (finite(p?.x) && finite(p?.y));
// 视图里实体的两个方向：登记在这张图里的实体，布局里要有卡片（或是绑定实体的分区）；布局里的卡片，要登记在这张图里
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
    need(
      typeof n.name === "string" && n.name.trim(),
      "实体 " + n.id + " 没有名称",
    );
    need(
      Array.isArray(n.views ?? []) && Array.isArray(n.lanes ?? []),
      "实体 " + n.id + " 的 views / lanes 要是数组",
    );
  }
  const eids = new Set();
  for (const e of graph?.edges ?? []) {
    need(typeof e.id === "string" && !!e.id, "关系缺少 id");
    if (eids.has(e.id)) errors.push("关系 " + e.id + " 重复");
    eids.add(e.id);
    need(Array.isArray(e.views ?? []), "关系 " + e.id + " 的 views 要是数组");
    // 待确认的连线端点可以还不知道；已确认的连线两端都必须是实体
    for (const v of [e.from, e.to])
      if (e.unresolved)
        need(
          v == null || ids.has(v),
          "待确认的关系 " + e.id + " 的端点 " + v + " 不是实体",
        );
      else
        need(
          v != null && ids.has(v),
          "关系 " + e.id + " 的端点 " + v + " 不是实体",
        );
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
  need(
    /^[a-z0-9][a-z0-9-]*$/.test(view?.id ?? ""),
    "id 只能用小写字母、数字和连字符",
  );
  need(typeof view?.title === "string" && view.title.trim(), "title 不能为空");
  const L = view?.layout ?? {};
  const zones = L.zones ?? {};
  const nodes = L.nodes ?? {};
  const placed = (id) =>
    !!nodes[id] || Object.values(zones).some((z) => z.entity === id);
  const bound = new Set(
    Object.values(zones)
      .map((z) => z.entity)
      .filter(Boolean),
  );
  for (const [zid, z] of Object.entries(zones)) {
    need(
      !z.parent || zones[z.parent],
      "分区 " + zid + " 的上级 " + z.parent + " 不存在",
    );
    need(
      !z.entity || entity(graph, z.entity),
      "分区 " + zid + " 绑定的实体 " + z.entity + " 不在网里",
    );
    need(
      boxOk(z) && z.w > 0 && z.h > 0,
      "分区 " + zid + " 的坐标不是有限数或大小不是正数",
    );
    need(
      z.text === undefined || (typeof z.text === "string" && z.text.trim()),
      "分区 " + zid + " 的 text 要是非空文字",
    );
    need(
      z.textFor === undefined ||
        (typeof z.textFor === "string" && z.textFor.trim()),
      "分区 " + zid + " 的 textFor 要是非空文字",
    );
  }
  for (const [gid, b] of Object.entries(nodes)) {
    need(entity(graph, gid), "布局里的节点 " + gid + " 不在网里");
    need(
      entity(graph, gid)?.views?.includes(view.id),
      "实体 " + gid + " 没有登记在这个视图里却有卡片",
    );
    need(
      boxOk(b) && b.w > 0 && b.h > 0,
      "节点 " + gid + " 的坐标不是有限数或大小不是正数",
    );
    need(
      !b.zone || zones[b.zone],
      "节点 " + gid + " 的分区 " + b.zone + " 不存在",
    );
    // 这张图自己的说法：name 得有字；detail 可以是空串（这张图故意不写说明）
    need(
      b.text === undefined ||
        (((typeof b.text === "object" && b.text.name === undefined) ||
          typeof b.text.name === "string") &&
          (b.text?.detail === undefined || typeof b.text.detail === "string") &&
          Object.keys(b.text ?? {}).every(
            (k) => k === "name" || k === "detail",
          )),
      "节点 " + gid + " 的 text 只能是 name / detail 文字",
    );
    need(
      b.text?.name === undefined ||
        (typeof b.text.name === "string" && b.text.name.trim()),
      "节点 " + gid + " 的 text.name 不能为空",
    );
    need(
      b.textFor === undefined ||
        (typeof b.textFor === "string" && b.textFor.trim()),
      "节点 " + gid + " 的 textFor 要是非空文字",
    );
  }
  // 反过来：登记在这张图里的实体要有卡片；作为分区出现的，这张图里要有分区绑定它，它的 lanes 里也要有这张图
  for (const n of graph?.nodes ?? []) {
    if (n.views?.includes(view.id))
      need(nodes[n.id], "实体 " + n.id + " 登记在这个视图里却没有卡片");
    if (bound.has(n.id))
      need(
        n.lanes?.includes(view.id),
        "分区绑定的实体 " + n.id + " 的 lanes 里没有这个视图",
      );
    if (n.lanes?.includes(view.id))
      need(
        bound.has(n.id),
        "实体 " + n.id + " 记着在这个视图里作为分区出现，却没有分区绑定它",
      );
  }
  const drawn = new Set();
  for (const [eid, E] of Object.entries(L.edges ?? {})) {
    const e = relation(graph, eid);
    need(!!e, "布局里的连线 " + eid + " 没有对应关系");
    if (!e) continue;
    need(
      e.views?.includes(view.id),
      "关系 " + eid + " 画在这个视图里却没有登记",
    );
    drawn.add(eid);
    for (const end of ["from", "to"]) {
      if (E[end])
        need(
          ["left", "right", "top", "bottom"].includes(E[end].side) &&
            finite(E[end].t),
          "连线 " + eid + " 的锚点无效",
        );
      // 待确认的连线带原始折线；确认过的两头都要有锚点
      need(!!E[end] || e.unresolved, "连线 " + eid + " 缺少锚点");
    }
    need(
      (E.via ?? []).every((v) => pointOk(v)),
      "连线 " + eid + " 的中间点坐标不是有限数",
    );
    need(!E.label || boxOk(E.label), "连线 " + eid + " 的标签坐标不是有限数");
    need(
      E.dashed === undefined || typeof E.dashed === "boolean",
      "连线 " + eid + " 的 dashed（本图画法的虚线）要是布尔",
    );
    need(
      (E.points ?? []).every((p) => finite(p?.x) && finite(p?.y)),
      "连线 " + eid + " 的折线坐标不是有限数",
    );
    if (e.unresolved) continue;
    // 画出来的线，两端都要在这张图里（有卡片，或是绑定了实体的分区）
    need(
      placed(e.from) && placed(e.to),
      "连线 " +
        eid +
        " 画在这个视图里，但端点 " +
        [e.from, e.to].filter((v) => !placed(v)).join("、") +
        " 不在这个视图里",
    );
    need(
      !e.bidirectional || e.arrow !== false,
      "连线 " + eid + " 标成双向却没有箭头",
    );
    // 生成器产出的连线 id 写着方向（arrow-起点--终点）：画出来的方向要和它一致。反了就是图稿里这条箭头被反向画了
    const aimed = /^(.+):arrow-(.+)--(.+)$/.exec(eid);
    const local = (v) => view.locals?.nodes?.[v] ?? v;
    if (aimed)
      need(
        e.from === local(aimed[2]) && e.to === local(aimed[3]),
        "连线 " +
          eid +
          " 实际是 " +
          e.from +
          " → " +
          e.to +
          "，和 id 里写的方向不一致（图稿里这条箭头被反向画了？生成器产出的图要改表重跑）",
      );
  }
  for (const e of graph?.edges ?? [])
    if (e.views?.includes(view.id))
      need(drawn.has(e.id), "关系 " + e.id + " 登记在这个视图里却没有布局");
  // 视图—泳道—成员关系两头对得上：绑定了实体的分区里有卡片，就得有、而且只有一条从这个实体出发的成员关系（视图:卡片:exec）；
  // 成员关系的卡片得在这张图里、在从它的实体出发的那个分区里。不管从哪儿进入（别的图、搜索、链接），缺边、错人、重复都拦
  const members = new Map();
  for (const e of graph?.edges ?? [])
    if (e.id.startsWith(view.id + ":") && e.id.endsWith(":exec"))
      members.set(e.to, [...(members.get(e.to) ?? []), e]);
  for (const [gid, b] of Object.entries(nodes)) {
    const lane = zones[b.zone]?.entity;
    if (!lane) continue;
    const mine = (members.get(gid) ?? []).filter(
      (e) => e.id === view.id + ":" + gid + ":exec",
    );
    need(
      mine.length === 1 && mine[0].from === lane,
      "卡片 " +
        gid +
        " 在绑定了实体 " +
        lane +
        " 的分区 " +
        b.zone +
        " 里，成员关系 " +
        view.id +
        ":" +
        gid +
        ":exec" +
        (mine.length ? " 却从 " + mine[0].from + " 出发" : " 不存在") +
        "（要改执行方，把卡片挪到别的分区）",
    );
  }
  for (const [gid, list] of members) {
    need(
      list.length === 1,
      "卡片 " +
        gid +
        " 有 " +
        list.length +
        " 条这张图的成员关系：" +
        list.map((e) => e.id).join("、"),
    );
    for (const e of list)
      need(
        nodes[gid] && zones[nodes[gid].zone]?.entity === e.from,
        "成员关系 " +
          e.id +
          " 的卡片不在这张图里，或不在从 " +
          e.from +
          " 出发的那个分区里",
      );
  }
  for (const s of L.stems ?? [])
    need(nodes[s.node], "生命线 " + s.node + " 没有对应节点");
  need(
    (L.notes ?? []).every((n) => boxOk(n) && typeof n.text === "string"),
    "说明文字的坐标不是有限数或缺文字",
  );
  const { width, height } = view?.size ?? {};
  need(
    finite(width) && finite(height) && width > 0 && height > 0,
    "size 必须是正数",
  );
  return errors;
}

// ---- 整理：删掉的东西在别的视图里留下的引用 ----
// 在一张图里删了实体或关系，别的图（尤其是没打开过的）的布局里还会有它的卡片、连线、泳道绑定；
// 这里把它们清掉，并把实体 / 关系里"登记在这个视图"的记录同步成和布局一致。返回整理后的网和视图（入参不改）
export function tidy(graph, view) {
  const g = clone(graph),
    v = clone(view);
  const L = (v.layout ??= {});
  const gone = [];
  L.zones = Object.fromEntries(
    Object.entries(L.zones ?? {}).map(([zid, z]) => {
      if (z.entity && !entity(g, z.entity)) {
        gone.push("分区 " + zid + " 绑定的实体 " + z.entity + " 已删，解绑");
        const { entity: _drop, ...rest } = z;
        return [zid, rest];
      }
      return [zid, z];
    }),
  );
  const bound = new Set(
    Object.values(L.zones)
      .map((z) => z.entity)
      .filter(Boolean),
  );
  const placed = (id) => !!L.nodes?.[id] || bound.has(id);
  const drop = (o, k) => {
    if (o && k in o) delete o[k];
  };
  for (const gid of Object.keys(L.nodes ?? {}))
    if (!entity(g, gid)) {
      drop(L.nodes, gid);
      gone.push("卡片 " + gid + " 已删，移出布局");
    }
  for (const n of g.nodes) {
    if (n.views?.includes(v.id) && !L.nodes?.[n.id]) {
      n.views = n.views.filter((x) => x !== v.id);
      gone.push("实体 " + n.id + " 登记在 " + v.id + " 却没有卡片，去掉登记");
    }
    if (n.lanes?.includes(v.id) && !bound.has(n.id)) {
      n.lanes = n.lanes.filter((x) => x !== v.id);
      gone.push(
        "实体 " +
          n.id +
          " 记着在 " +
          v.id +
          " 作为分区出现却没有分区绑定它，去掉记录",
      );
    }
  }
  // 哪张图里都没放的实体留着：「移出最后一张图」只是不画，实体和关系都在，搜索得到、能放回来
  for (const eid of Object.keys(L.edges ?? {})) {
    const e = relation(g, eid);
    const loose =
      !e || (e.unresolved ? false : !placed(e.from) || !placed(e.to));
    if (!loose) continue;
    drop(L.edges, eid);
    gone.push(
      "连线 " +
        eid +
        (e ? " 的端点不在 " + v.id + " 里" : " 已删") +
        "，不再画在这个视图里",
    );
    if (e) e.views = (e.views ?? []).filter((x) => x !== v.id);
  }
  for (const e of g.edges)
    if (e.views?.includes(v.id) && !L.edges?.[e.id])
      e.views = e.views.filter((x) => x !== v.id);
  // 成员关系和摆放对得上：卡片不在这张图里了，这张图的成员关系跟着删；分区里有卡片却没有成员关系的，按摆放补上
  for (const e of g.edges.filter(
    (x) =>
      x.id.startsWith(v.id + ":") && x.id.endsWith(":exec") && !L.nodes?.[x.to],
  )) {
    g.edges = g.edges.filter((x) => x !== e);
    gone.push("成员关系 " + e.id + " 的卡片已不在 " + v.id + " 里，删掉");
  }
  for (const [gid, b] of Object.entries(L.nodes ?? {})) {
    const lane = L.zones?.[b.zone]?.entity;
    if (!lane || lane === gid || relation(g, v.id + ":" + gid + ":exec"))
      continue;
    const label =
      g.edges.find(
        (e) =>
          e.from === lane &&
          e.id.startsWith(v.id + ":") &&
          e.id.endsWith(":exec"),
      )?.label ?? "执行";
    g.edges.push({
      id: v.id + ":" + gid + ":exec",
      from: lane,
      to: gid,
      label,
      dashed: false,
      bidirectional: false,
      arrow: true,
      unresolved: false,
      props: {},
      views: [],
    });
    gone.push(
      "卡片 " + gid + " 在绑定了实体 " + lane + " 的分区里却没有成员关系，补上",
    );
  }
  L.stems = (L.stems ?? []).filter((s) => L.nodes?.[s.node]);
  // 传进来的是 doc（视图 + graph）时，view 里的 graph 也换成整理后的，免得拿着旧的网
  if ("graph" in v) v.graph = g;
  return { graph: g, view: v, gone };
}

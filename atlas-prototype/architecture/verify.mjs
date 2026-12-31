import "./node-config.mjs";
import { layout, all } from "./layout.js";
import {
  database,
  workload,
  web,
  layers,
  units,
  mounts,
  nodes,
  areas,
  records,
  traceRows,
  applyEnv,
  envs,
  edges,
  serviceIds,
  profile,
  versions,
  relatedServices,
  byPrefix,
} from "./model.js";
import assert from "node:assert/strict";
let count = 0;
for (const env of envs) {
  applyEnv(env);
  assert.equal(nodes.gw.sub, profile(env).gateway);
  assert.equal(
    new Set(serviceIds.map((_, i) => versions(i, env).host)).size,
    serviceIds.length,
  );
  assert.equal(
    edges.filter((e) => e.b === "mq").length,
    { DEV: 3, SIT: 4, PROD: 5 }[env],
  );
  for (const s of serviceIds) assert(nodes[s].rows.length);
  for (const id of [null, ...Object.keys(nodes)])
    for (const compact of [false, true])
      for (const [a, area] of areas.entries())
        for (const t of area[3].keys()) {
          const scope = id ? traceRows([id]) : all;
          const graph = layout(
            a,
            t,
            scope,
            compact,
            Math.floor(records[scope[0]].i / 4),
            "all",
            id ? [id] : [],
          );
          assert(graph.cards.length && graph.cards.some((c) => c.hit));
          assert.equal(graph.map.size, graph.cards.length);
          for (const c of graph.cards) {
            assert(nodes[c.id]);
            assert(c.y + c.h / 2 <= graph.H + 1);
            if (compact) assert(c.hit, [id, a, t, c.id].join());
          }
          if (t === 3 && a === 1 && id) {
            const expect = relatedServices([id], scope);
            assert.equal(
              graph.cards.filter((c) => c.hit && c.id.startsWith("svc")).length,
              expect.size,
            );
          }
          for (const edge of graph.links)
            assert(graph.map.has(edge.a) && graph.map.has(edge.b));
          count++;
        }
  assert.deepEqual(byPrefix("b", traceRows(["tbl4"])), ["b8", "b9", "b10"]);
  assert.equal(byPrefix("tbl", traceRows(["b8"])).length, 4);
}

for (const env of envs) {
  applyEnv(env);
  const full = layout(3, 0, all, false);
  const frames = full.regions.filter((r) =>
    r.className.includes("resourceFrame"),
  );
  assert.equal(
    frames.length,
    web.length + new Set(units.map((u) => u.zone)).size,
  );
  const contains = (frame, id) => {
    const c = full.map.get(id);
    return (
      c.x - c.w / 2 >= frame.x &&
      c.x + c.w / 2 <= frame.x + frame.w &&
      c.y - c.h / 2 >= frame.y &&
      c.y + c.h / 2 <= frame.y + frame.h
    );
  };
  for (const id of ["ing", "proxy", "albF", "albB"])
    assert(
      frames.every((r) => full.map.get(id).x + full.map.get(id).w / 2 < r.x),
    );
  const access = full.regions.find((r) => r.className === "accessLayer");
  const persistenceLayer = full.regions.find(
    (r) => r.className === "persistenceLayer",
  );
  assert(!contains(access, "ing"));
  for (const id of ["proxy", "albF", "albB"]) assert(contains(access, id));
  assert.equal(access.text, layers.access);
  assert.equal(persistenceLayer.text, layers.persistence);
  for (const { zone, id } of web)
    assert(
      frames.some(
        (f) =>
          f.className.startsWith(zone + " ") &&
          f.className.includes("webFrame") &&
          contains(f, id),
      ),
    );
  for (const zone of new Set(units.map((u) => u.zone))) {
    const frame = (type) =>
      frames.find(
        (r) => r.className.startsWith(zone + " ") && r.className.includes(type),
      );
    units.forEach((u, i) => {
      if (u.zone !== zone) return;
      assert(contains(frame("apiFrame"), "unit" + i));
      for (const n of u.services) {
        assert(contains(frame("apiFrame"), "pod" + n));
        assert(contains(persistenceLayer, "db" + n));
        assert(frames.every((r) => !contains(r, "db" + n)));
      }
    });
  }
  const front = layout(3, 0, all, false, 0, "frontend");
  assert(!front.regions.some((r) => r.className === "persistenceLayer"));
  assert.deepEqual(
    front.links.map((e) => [e.a, e.b]),
    [["ing", "albF"], ...web.map((w) => ["albF", w.id])],
  );
  const api = layout(3, 0, all, false, 0, "backend");
  assert(!api.map.has("front"));
  const path = (a, b) => api.links.some((l) => l.a === a && l.b === b);
  assert(path("ing", "proxy") && path("proxy", "albB"));

  assert.deepEqual(
    units.flatMap((u) => u.services).sort((a, b) => a - b),
    serviceIds.map((_, i) => i),
  );
  for (const [i, unit] of units.entries()) {
    const id = "unit" + i;
    assert(path("albB", id));
    assert.equal(nodes[id].name, unit.id + " Gateway");
    assert.equal(
      unit.services.filter((s) => nodes["svc" + s].name === unit.id + " Admin")
        .length,
      1,
    );
    for (const s of unit.services) {
      const db = database(s, env);
      assert(db.url.endsWith(db.address + "/" + db.name));
      assert.equal(nodes["db" + s].sub, db.address);
      assert.equal(new Set(envs.map((v) => database(s, v).address)).size, 3);
      assert(versions(s, env).replicas > 0);
      assert(nodes["svc" + s].name.startsWith(unit.id + " "));
    }
    const group = layout(3, 0, traceRows([id]), true, 0, "all", [id]);
    assert(!group.map.has("front"));
    assert.equal(
      group.cards.filter((c) => c.id.startsWith("pod")).length,
      unit.services.length,
    );
    for (const s of unit.services)
      assert(path(id, "pod" + s) && path("pod" + s, "db" + s));
  }
  for (const m of mounts) {
    const graph = layout(1, 4, traceRows([m.page]), true, 0, "all", [m.page]);
    assert(graph.map.has(m.owner));
    for (const site of m.sites)
      assert(graph.links.some((l) => l.a === site && l.b === m.page));
  }
}

console.log(count, "view combinations and route checks passed");

import { resolveRuntime } from "./runtime.js";
for (const env of envs) {
  for (const id of [...serviceIds, ...units.map((u, i) => "unit" + i)]) {
    const v = workload(id, env);
    assert(v.ready <= v.replicas);
    assert(v.health.startsWith("/"));
    if (id.startsWith("svc"))
      assert.deepEqual(v, workload(id.replace("svc", "pod"), env));
  }
}
const example = {
  port: 8080,
  replicas: 2,
  cpu: 1,
  memoryMiB: 512,
  contextRoot: "/demo",
  healthPath: "/health",
  repository: "example/{service}",
  tag: "v1",
  canarySupported: true,
  canary: { tag: "v2", percent: 10, replicas: 1 },
};
const testSpec = (overrides) =>
  resolveRuntime(
    { workloads: { demo: { ...example, ...overrides } } },
    "demo",
    "demo",
    "SIT",
  );
assert.equal(testSpec({}).health, "/demo/health");
for (const overrides of [
  { ready: 3 },
  { canarySupported: false },
  { port: 65536 },
  { contextRoot: "demo" },
  { canary: { ...example.canary, percent: 110 } },
  { canary: { ...example.canary, replicas: 2 } },
])
  assert.throws(() => testSpec(overrides), /runtime.workloads.demo.SIT/);
console.log("Docker workload and canary configuration checks passed");

import { catalog, resolveRequest, routingLayout } from "./routing.js";
let routeChecks = 0;
for (const env of envs) {
  applyEnv(env);
  const routes = catalog(env);
  for (const r of routes) {
    for (const a of r.apis) {
      for (const url of [a.url + "?lang=zh#demo", r.inner + a.path]) {
        const m = resolveRequest(url, a.method, env, routes);
        assert(m.ok, url);
        const g = routingLayout(all, false, [], m);
        assert.deepEqual(
          g.links.filter((l) => l.live).map((l) => l.b),
          ["proxy", "albB", r.gateway, r.id, a.id],
        );
        assert.equal(
          m.target,
          r.service.contextRoot.replace(/\/$/, "") + a.path,
        );
        routeChecks++;
      }
    }
    assert.equal(
      resolveRequest(r.outer + "/not-defined", "AUTO", env, routes).stage,
      4,
    );
  }
  const same = routes[0].apis.find((a) => a.id === "api0");
  assert.equal(resolveRequest(same.url, "AUTO", env, routes).apis.length, 2);
  assert.equal(resolveRequest(same.url, "PATCH", env, routes).stage, 4);
  assert.equal(
    resolveRequest(routes[0].base + "/unknown/example", "AUTO", env, routes)
      .stage,
    3,
  );
  assert.equal(
    resolveRequest(routes[0].outer + "-unknown/example", "AUTO", env, routes)
      .stage,
    1,
  );
  assert.equal(
    resolveRequest("https://unmapped.example/", "AUTO", env, routes).stage,
    0,
  );
}
console.log(routeChecks, "multi-gateway routes verified");
import { prepareImport } from "./registry.js";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
const template = JSON.parse(
  readFileSync(new URL("./public/api-template.json", import.meta.url), "utf8"),
);
const sampleImport = prepareImport(template, "SIT", []);
assert.equal(sampleImport.rows.length, 3);
assert.equal(prepareImport(template, "SIT", sampleImport.rows).skipped, 3);
assert.throws(
  () => prepareImport({ env: "DEV", items: template }, "SIT", []),
  /切换环境/,
);
assert.throws(
  () =>
    prepareImport([...template, { ...template[0], provider: "" }], "SIT", []),
  /第 4 条/,
);
const bulk = Array.from({ length: 5000 }, (_, i) => ({
  ...template[i % 3],
  path: "/demo/" + i,
}));
assert.equal(prepareImport(bulk, "SIT", []).rows.length, 5000);
console.log("Interface registry import checks passed");

const { repos, modules } = await import("./model.js");
for (const repo of repos.values()) {
  const dev = (id) => layout(1, 2, traceRows([id]), false, 0, "all", [id]);
  const graph = dev(repo.id);
  assert.deepEqual(
    graph.cards.filter((c) => c.hit && modules.has(c.id)).map((c) => c.id),
    repo.members,
  );
  for (const id of repo.members) {
    const row = dev(id);
    assert.deepEqual(
      row.cards.filter((c) => c.hit).map((c) => c.id),
      [repo.id, id, "stack:" + id],
    );
    const peers = dev("stack:" + id);
    for (const m of modules.values())
      assert.equal(peers.map.get(m.id).hit, m.stack === modules.get(id).stack);
  }
}
console.log("Repository, module and shared stack mappings verified");

for (const [index, field] of [
  "language",
  "runtime",
  "framework",
  "build",
].entries()) {
  const entries = [...modules.values()];
  for (const value of new Set(entries.map((m) => m.profile[field]))) {
    const expected = entries.filter((m) => m.profile[field] === value);
    const key = expected[0].components[index];
    const view = layout(1, 2, traceRows([key]), false, 0, "all", [key]);
    assert.deepEqual(
      view.cards.filter((c) => c.hit && modules.has(c.id)).map((c) => c.id),
      expected.map((m) => m.id),
    );
    assert.deepEqual(
      view.cards.filter((c) => c.hit && repos.has(c.id)).map((c) => c.id),
      [...new Set(expected.map((m) => m.repo))],
    );
    assert.equal(
      view.cards.filter((c) => c.fields?.includes(key)).length,
      expected.length,
    );
  }
}
console.log("Independent component and repository highlighting verified");

// 架构图：public/diagrams 里是一张网（graph.json）加每个视图的布局，数据要合格、能画出来、经得起编辑，
// 而且同一个实体在所有视图里是同一个节点：一处改名、处处生效，关系跨视图可见
import {
  addNode,
  connectNodes,
  deleteEntity,
  diagramLayout,
  drawEdge,
  edgePoints,
  anchorPoint,
  key,
  kindOf,
  journeysOf,
  KIND_GROUPS,
  KIND_LIST,
  moveNode,
  pickEdge,
  placeNode,
  prune,
  register,
  reuseEntity,
  twinsOf,
  removeEdge,
  removeNode,
  scenarioAnchor,
  setCatalog,
  setProp,
  setZone,
  undrawEdge,
  updateEdge,
  updateNode,
  validateDiagram,
  zoneLabel,
} from "./diagram.js";
import {
  addRelation,
  entity,
  relation,
  relationsBetween,
  relationsEitherWay,
  relationsOf,
  removeEntity,
  tidy,
  validateGraph,
  validateView,
} from "./graph.js";
// 转换脚本那套校验和整包写回：原型改出来的数据得同时过两套
import {
  applyBundle as cliApplyBundle,
  validateGraph as cliValidateGraph,
  validateView as cliValidateView,
} from "../../.agents/skills/diagram-to-atlas/scripts/convert.mjs";
const diagramsDir = new URL("./public/diagrams/", import.meta.url);
const { diagrams } = JSON.parse(
  readFileSync(new URL("index.json", diagramsDir), "utf8"),
);
assert(diagrams.length, "public/diagrams/index.json 里没有图");
const graphFile = JSON.parse(
  readFileSync(new URL("graph.json", diagramsDir), "utf8"),
);
assert.deepEqual(validateGraph(graphFile), [], "graph.json");
setCatalog(diagrams.map((d) => d.id));
// 视图文件 + 网 = 原型打开这张图时用的 doc
const docs = {};
diagrams.forEach((entry, index) => {
  const view = JSON.parse(
    readFileSync(new URL(entry.file, diagramsDir), "utf8"),
  );
  assert.equal(view.id, entry.id);
  assert.equal(view.schema, "atlas-view/1", entry.id);
  const doc = (docs[entry.id] = { ...view, graph: graphFile });
  assert.deepEqual(validateDiagram(doc), [], entry.id);
  register(doc, index);
  const board = diagramLayout(doc, [], {}),
    placed = Object.keys(view.layout.nodes),
    // 两端都在这张图里：有卡片，或者是绑定了实体的分区（泳道、代码仓）
    ref = (r) =>
      view.layout.nodes[r]
        ? key(r)
        : "z:" +
          Object.entries(view.layout.zones).find(
            ([, z]) => z.entity === r,
          )?.[0];
  assert.equal(board.cards.length, placed.length, entry.id);
  assert.equal(
    board.map.size,
    placed.length + Object.keys(view.layout.zones).length,
    entry.id,
  );
  for (const [eid] of Object.entries(view.layout.edges)) {
    const e = relation(doc.graph, eid);
    assert(board.map.has(ref(e.from)) && board.map.has(ref(e.to)), eid);
    assert(edgePoints(doc, e).length >= 2, eid + " 没有可画的折线");
  }
  for (const gid of placed)
    assert.equal(nodes[key(gid)].name, entity(doc.graph, gid).name, gid);
  // 选中一个有出边的节点：相邻节点保留，其余变淡
  const hub = placed.find((id) =>
    Object.keys(view.layout.edges).some(
      (eid) => relation(doc.graph, eid).from === id,
    ),
  );
  assert(hub, entry.id + " 没有带出边的节点");
  const focused = diagramLayout(doc, [key(hub)], {});
  assert(
    focused.cards.some((c) => c.hit && c.id !== key(hub)),
    entry.id,
  );
  assert(
    focused.cards.some((c) => !c.hit),
    entry.id,
  );
  assert(
    focused.links.some((l) => l.live) && focused.links.some((l) => !l.live),
    entry.id,
  );
  // 点在线上标签上能选中这条线
  const labelled = Object.entries(view.layout.edges).find(([, L]) => L.label);
  if (labelled) {
    const b = labelled[1].label;
    assert.equal(pickEdge(doc, b.x + b.w / 2, b.y + b.h / 2), labelled[0]);
  }
  // 拖动后连线跟着走；加节点、连线、删节点后数据仍然合格
  let edited = moveNode(doc, hub, 30, -20);
  assert.notDeepEqual(edited.layout.nodes[hub], doc.layout.nodes[hub]);
  assert.deepEqual(validateDiagram(edited), [], entry.id);
  edited = connectNodes(
    addNode(edited, "n-test", 100, 100, "测试"),
    "e-test",
    hub,
    "n-test",
  );
  assert.deepEqual(validateDiagram(edited), [], entry.id);
  // 「移出本图」只是不画在这张图上：实体和关系都留在网里，登记同步去掉；「添加已有」放回来还能用；「删除实体」才彻底删
  edited = removeNode(edited, "n-test");
  assert(
    !edited.layout.nodes["n-test"] && !edited.layout.edges["e-test"],
    "卡片和连线不在这张图上",
  );
  assert(
    entity(edited.graph, "n-test") && relation(edited.graph, "e-test"),
    "实体和关系留在网里",
  );
  assert(
    !entity(edited.graph, "n-test").views.includes(entry.id) &&
      !relation(edited.graph, "e-test").views.includes(entry.id),
    "登记同步去掉",
  );
  assert.deepEqual(validateDiagram(edited), [], entry.id);
  edited = placeNode(edited, "n-test", 100, 100);
  assert(
    edited.layout.nodes["n-test"] &&
      entity(edited.graph, "n-test").views.includes(entry.id) &&
      relation(edited.graph, "e-test"),
    "重新添加：卡片回来，关系还在",
  );
  assert.deepEqual(validateDiagram(edited), [], entry.id);
  edited = deleteEntity(edited, "n-test");
  assert(
    !edited.graph.edges.some((e) => e.id === "e-test") &&
      !edited.graph.nodes.some((n) => n.id === "n-test") &&
      !edited.layout.nodes["n-test"],
    "删除实体：实体和它的关系都没了",
  );
  assert.deepEqual(validateDiagram(edited), [], entry.id);
});
// 跨视图：挑一个至少出现在三个视图里的实体
const shared = graphFile.nodes
  .filter((n) => n.views.length >= 3)
  .sort((a, b) => b.views.length - a.views.length)[0];
assert(shared, "没有跨视图的实体");
const [first, ...others] = shared.views;
const firstDoc = docs[first];
// 在第一个视图里改名，其他视图画出来的卡片跟着变
const renamed = updateNode(firstDoc, shared.id, { name: "改名测试" });
for (const v of shared.views)
  assert.equal(
    diagramLayout({ ...docs[v], graph: renamed.graph }, [], {}).cards.find(
      (c) => c.node === shared.id,
    ).title,
    "改名测试",
    v,
  );
assert.equal(entity(renamed.graph, shared.id).name, "改名测试");
// 在第一个视图里连一条线：关系属于网，别的视图里立刻能看到；两端都在那个视图里才能画出来
// 对端优先挑一个也出现在别的视图里的实体，这样能验证"画过去"
const pair = others.flatMap((v) =>
  Object.keys(docs[v].layout.nodes)
    .filter((id) => id !== shared.id && firstDoc.layout.nodes[id])
    .map((mate) => [v, mate]),
)[0] ?? [
  others[0],
  Object.keys(firstDoc.layout.nodes).find((id) => id !== shared.id),
];
const [second, mate] = pair;
const linked = connectNodes(firstDoc, "e-cross", shared.id, mate);
assert(relationsOf(linked.graph, shared.id).some((e) => e.id === "e-cross"));
const secondDoc = { ...docs[second], graph: linked.graph };
assert(!secondDoc.layout.edges["e-cross"], "另一个视图里默认不画");
const both = !!(
  docs[second].layout.nodes[mate] && docs[second].layout.nodes[shared.id]
);
const drawn = drawEdge(secondDoc, "e-cross");
assert.equal(!!drawn.layout.edges["e-cross"], both, "两端都在才画得出来");
assert(both, "测试数据里应该有一个两端都在两个视图里的实体对");
if (both) {
  assert.deepEqual(validateDiagram(drawn), [], second);
  assert.equal(
    diagramLayout(drawn, [], {}).links.filter((l) => l.id === "e-cross").length,
    1,
  );
  const cleared = undrawEdge(drawn, "e-cross");
  assert(
    !cleared.layout.edges["e-cross"] && relation(cleared.graph, "e-cross"),
    "移除后关系还在网里",
  );
}
// 把别的视图里的实体放到这个视图里，再删掉实体：网里、各视图布局里都不剩
const foreign = graphFile.nodes.find(
  (n) => n.views.length && !n.views.includes(first) && !n.lanes?.length,
);
const placedDoc = placeNode(firstDoc, foreign.id, 400, 400);
assert(
  placedDoc.layout.nodes[foreign.id] &&
    entity(placedDoc.graph, foreign.id).views.includes(first),
);
const deleted = deleteEntity(placedDoc, foreign.id);
assert(
  !entity(deleted.graph, foreign.id) &&
    deleted.graph.edges.every(
      (e) => e.from !== foreign.id && e.to !== foreign.id,
    ),
);
for (const v of foreign.views)
  assert(!prune(deleted.graph, docs[v].layout).nodes[foreign.id], v);
// 删掉绑定了泳道的实体：旅程图里那条泳道要解绑，图照样合格、打得开
const lane = graphFile.nodes.find((n) => n.lanes?.length && n.views.length);
assert(lane, "没有既是泳道又出现在别的视图里的实体");
const laneView = lane.lanes[0];
const laneZone = Object.entries(docs[laneView].layout.zones).find(
  ([, z]) => z.entity === lane.id,
);
assert(laneZone, laneView + " 里没有绑定 " + lane.id + " 的泳道");
const laneDeleted = deleteEntity(docs[lane.views[0]], lane.id);
const laneLayout = prune(laneDeleted.graph, docs[laneView].layout);
assert(
  laneLayout.zones[laneZone[0]].entity === undefined,
  "泳道还绑在已经删掉的实体上",
);
assert.deepEqual(
  validateDiagram({
    ...docs[laneView],
    layout: laneLayout,
    graph: laneDeleted.graph,
  }),
  [],
  laneView,
);
// 在旅程图里选中泳道实体：它没有卡片，靠没画出来的「执行」关系点亮它执行的步骤，别的步骤变淡
const laneDoc = docs[laneView];
const laneBoard = diagramLayout(laneDoc, [key(lane.id)], {});
const laneEdges = relationsOf(laneDoc.graph, lane.id);
assert(
  laneEdges.some((e) => !laneDoc.layout.edges[e.id]),
  "泳道实体应该有没画出来的「执行」关系",
);
assert(
  laneBoard.cards.some((c) => c.hit) && laneBoard.cards.some((c) => !c.hit),
  laneView,
);
for (const c of laneBoard.cards)
  assert.equal(
    c.hit,
    laneEdges.some((e) => (e.from === lane.id ? e.to : e.from) === c.node),
    c.node,
  );
// 删除关系：网里没了
const someEdge = Object.keys(docs[first].layout.edges)[0];
const removed = removeEdge(firstDoc, someEdge);
assert(!relation(removed.graph, someEdge) && !removed.layout.edges[someEdge]);
// ---- 第 1 轮「唯一实体与关系」----
// 端点只能是实体：分区（泳道、代码仓）要当端点，先在转换脚本的映射里绑定实体
assert.equal(
  graphFile.edges.filter(
    (e) =>
      !e.unresolved &&
      [e.from, e.to].some(
        (v) =>
          v == null || String(v).startsWith("zone:") || !entity(graphFile, v),
      ),
  ).length,
  0,
);
for (const v of Object.values(docs))
  for (const [eid, L] of Object.entries(v.layout.edges)) {
    const e = relation(graphFile, eid);
    assert(e, eid);
    for (const end of [e.from, e.to])
      assert(
        v.layout.nodes[end] ||
          Object.values(v.layout.zones).some((z) => z.entity === end),
        eid + " 的端点 " + end + " 不在视图 " + v.id + " 里",
      );
  }
// 映射里声明的关系一条不少：端点 id 写错的话，转换时会一直"待补"，这里直接报出来
for (const entry of diagrams) {
  const view = docs[entry.id];
  const mapFile = view.source.mapping && resolve(view.source.mapping);
  if (!mapFile || !existsSync(mapFile)) continue;
  for (const r of JSON.parse(readFileSync(mapFile, "utf8")).relations ?? []) {
    const eid = "rel:" + entry.id + ":" + (r.id ?? r.from + "-" + r.to);
    const e = relation(graphFile, eid);
    assert(e, "声明的关系不在网里（端点 id 写错了？）：" + eid);
    assert.equal(e.from, view.locals.nodes[r.from] ?? r.from, eid);
    assert.equal(e.to, view.locals.nodes[r.to] ?? r.to, eid);
    assert.equal(e.views.length, 0, eid + " 声明的关系不画在图上");
  }
}
const hop = (a, b) =>
  graphFile.edges.find(
    (e) => (e.from === a && e.to === b) || (e.from === b && e.to === a),
  );
const chain = (ids) => ids.slice(1).map((id, i) => hop(ids[i], id)?.id ?? null);
// 验收样例 1：教师开班 → 创建教学班级 → Academy API → 部署 / 数据（往后是接口、数据模型、业务对象；往回是网关、镜像、代码仓）
assert.deepEqual(
  chain(["S3-index", "s3-create", "academy-api", "academy-db"]),
  [
    "rel:ict-scenario:S3-index-S3-2",
    "journey-s3:s3-create:exec",
    "ict-deployment:store-data",
  ],
);
assert.deepEqual(chain(["s3-create", "academy-api", "api", "model", "class"]), [
  "journey-s3:s3-create:exec",
  "ict-development:api-ref",
  "ict-development:uses",
  "rel:ict-development:model-class",
]);
assert.deepEqual(
  chain([
    "academy-api",
    "academy-gateway",
    "artifact-2",
    "repo-academy-server",
  ]),
  [
    "ict-deployment:app-route",
    "rel:ict-development:artifact-2-academy-gateway",
    "ict-development:build-2",
  ],
);
// 验收样例 2：院校申请 → 伙伴系统（场景 S2 的关键操作就是前往伙伴系统，审核由伙伴系统执行）
assert.deepEqual(
  chain(["apply", "partner-system", "s2-review", "s2-go", "S2-index"]),
  [
    "rel:ict-logical:apply-partner-system",
    "journey-s2:s2-review:exec",
    "journey-s2:arrow-s2-go--s2-review",
    "rel:ict-scenario:S2-index-S2-1",
  ],
);
// 15 组同一步骤在场景表和旅程里是同一个实体；5 张对应多个步骤的阶段卡各自保留
for (const id of [
  "S1-0",
  "S1-2",
  "S2-0",
  "S2-1",
  "S2-2",
  "S3-0",
  "S3-1",
  "S3-2",
  "S3-3",
  "S4-0",
  "S4-1",
  "S4-2",
  "S5-0",
  "S5-2",
  "S5-3",
])
  assert(!entity(graphFile, id), id);
for (const id of ["S1-1", "S1-3", "S2-3", "S4-3", "S5-1"])
  assert.equal(entity(graphFile, id).kind, "stage", id);
for (const n of graphFile.nodes.filter((n) =>
  ["step", "stage"].includes(n.kind),
))
  assert.equal(
    graphFile.nodes.filter(
      (x) => x.name === n.name && ["step", "stage"].includes(x.kind),
    ).length,
    1,
    "同名的步骤卡：" + n.name,
  );
// 场景索引卡连到四个阶段和参与者
for (const s of [1, 2, 3, 4, 5])
  assert.equal(
    graphFile.edges.filter((e) => e.from === "S" + s + "-index").length,
    5,
    "S" + s,
  );
// 改名、改属性跨图：实体只有一份，在场景图里改、在旅程图里改，另一张图都跟着变；各图自己的说法只在被改的那一项上让位
{
  const sc = docs["ict-scenario"],
    j3 = docs["journey-s3"];
  const card = (doc, id) =>
    diagramLayout(doc, [], {}).cards.find((c) => c.node === id);
  assert.equal(
    sc.layout.nodes["s3-click"].text,
    undefined,
    "场景图排在前面，它的说法就是实体的说法",
  );
  assert.deepEqual(
    j3.layout.nodes["s3-click"].text,
    { detail: "从课程详情发起" },
    "旅程图自己的说法记在旅程图里",
  );
  // 场景图里改：属性记在实体上；「创建教学班级」两边说法一样，旅程图的卡片跟着改名
  const renamed = updateNode(
    setProp(sc, "s3-create", "邀请码", "6 位"),
    "s3-create",
    { name: "创建教学班级（新）" },
  );
  assert.deepEqual(entity(renamed.graph, "s3-create").props, {
    邀请码: "6 位",
  });
  assert.equal(
    card({ ...j3, graph: renamed.graph }, "s3-create").title,
    "创建教学班级（新）",
    "旅程图里的卡片跟着改名",
  );
  assert.deepEqual(card({ ...j3, graph: renamed.graph }, "s3-create"), {
    ...card(j3, "s3-create"),
    title: "创建教学班级（新）",
  });
  // 场景图里改「选择我要开班」：实体变了，旅程图的名称跟着变，旅程图自己的说明不变
  const renamed2 = updateNode(renamed, "s3-click", {
    name: "点开班",
    detail: "从课程详情页发起",
  });
  assert.deepEqual(
    [
      entity(renamed2.graph, "s3-click").name,
      entity(renamed2.graph, "s3-click").detail,
    ],
    ["点开班", "从课程详情页发起"],
  );
  assert.equal(renamed2.layout.nodes["s3-click"].text, undefined);
  assert.deepEqual(
    [
      card({ ...j3, graph: renamed2.graph }, "s3-click").title,
      card({ ...j3, graph: renamed2.graph }, "s3-click").caption,
    ],
    ["点开班", "从课程详情发起"],
  );
  assert.deepEqual(
    [card(renamed2, "s3-click").title, card(renamed2, "s3-click").caption],
    ["点开班", "从课程详情页发起"],
    "场景图显示的就是用户输入的",
  );
  // 旅程图里改说明：实体和旅程图自己的说法一起改，用户输入什么就显示什么
  const renamed3 = updateNode({ ...j3, graph: renamed2.graph }, "s3-click", {
    detail: "从课程详情页点按钮发起",
  });
  assert.deepEqual(renamed3.layout.nodes["s3-click"].text, {
    detail: "从课程详情页点按钮发起",
  });
  assert.equal(card(renamed3, "s3-click").caption, "从课程详情页点按钮发起");
  assert.equal(
    entity(renamed3.graph, "s3-click").detail,
    "从课程详情页点按钮发起",
  );
  assert.equal(
    card({ ...renamed2, graph: renamed3.graph }, "s3-click").caption,
    "从课程详情页点按钮发起",
    "场景图也跟着变",
  );
  assert.deepEqual(validateDiagram(renamed3), []);
  // 改类型跨图：类型在实体上，各处看到的都是新类型；卡片颜色沿用图稿自己的描边
  const retyped = updateNode(renamed3, "s3-create", { kind: "service" });
  assert.equal(kindOf(entity(retyped.graph, "s3-create").kind)[0], "服务");
  assert.equal(
    card({ ...j3, graph: retyped.graph }, "s3-create").color,
    card(j3, "s3-create").color,
  );
  // 删除：在场景图里删「创建教学班级」，旅程图里也没了；撤销就是把原来的 doc 放回去，两边都回来
  const deleted = deleteEntity(retyped, "s3-create");
  assert(
    !entity(deleted.graph, "s3-create") && !deleted.layout.nodes["s3-create"],
  );
  assert(
    !prune(deleted.graph, j3.layout).nodes["s3-create"],
    "旅程图打开时清掉对它的引用",
  );
  assert.deepEqual(
    validateDiagram({
      ...j3,
      layout: prune(deleted.graph, j3.layout),
      graph: deleted.graph,
    }),
    [],
  );
  const undone = retyped;
  assert(
    entity(undone.graph, "s3-create") &&
      diagramLayout({ ...j3, graph: undone.graph }, [], {}).cards.some(
        (c) => c.node === "s3-create",
      ),
    "撤销后两边都回来",
  );
  // 断边、分区当端点、重复 id：数据不合格就不认
  assert.match(
    validateDiagram({
      ...j3,
      graph: {
        ...j3.graph,
        edges: j3.graph.edges.map((e) =>
          e.id === "journey-s3:arrow-s3-pick--s3-click"
            ? { ...e, to: "ghost" }
            : e,
        ),
      },
    }).join(),
    /不是实体/,
  );
  assert.match(
    validateDiagram({
      ...j3,
      graph: {
        ...j3.graph,
        edges: j3.graph.edges.map((e) =>
          e.id === "journey-s3:arrow-s3-pick--s3-click"
            ? { ...e, from: "zone:journey-s3:lane-1" }
            : e,
        ),
      },
    }).join(),
    /不是实体/,
  );
  assert.match(
    validateDiagram({
      ...j3,
      graph: {
        ...j3.graph,
        nodes: [...j3.graph.nodes, entity(j3.graph, "s3-create")],
      },
    }).join(),
    /重复/,
  );
  // 开发图：三个代码仓是绑定了实体的分区，构建边从代码仓出发，画出来还是接到分区框上
  const dev = docs["ict-development"],
    devBoard = diagramLayout(dev, [], {});
  for (const [zone, repo, artifact] of [
    ["repo-0", "repo-academy-web", "artifact-0"],
    ["repo-1", "repo-academy-contracts", "artifact-1"],
    ["repo-2", "repo-academy-server", "artifact-2"],
  ]) {
    assert.equal(dev.layout.zones[zone].entity, repo);
    assert.equal(entity(dev.graph, repo).kind, "repository");
    const pts = edgePoints(
      dev,
      relation(dev.graph, "ict-development:build-" + zone.slice(-1)),
    );
    assert.equal(pts.length, 2, "构建边从代码仓分区出发");
    assert.equal(
      relation(dev.graph, "ict-development:build-" + zone.slice(-1)).to,
      artifact,
    );
    const z = dev.layout.zones[zone];
    assert.equal(pts[0].y, z.y + z.h, "起点在分区框的下边上");
  }
  assert(devBoard.cards.length === 12, "代码仓是分区，不是卡片");
}
// ---- 第 2 轮「编辑与同步的完整性」----
{
  const j3 = docs["journey-s3"],
    j4 = docs["journey-s4"],
    proc = docs["ict-process"],
    logical = docs["ict-logical"];
  const regionText = (doc, zid) =>
    diagramLayout(doc, [], {}).regions.find((r) => r.id === zid)?.text;
  const cardTitle = (doc, id) =>
    diagramLayout(doc, [], {}).cards.find((c) => c.node === id)?.title;
  const execOf = (graph, id) =>
    graph.edges.find((e) => e.to === id && e.id.endsWith(":exec"));
  // 1. 泳道标题跟实体名称走：S3 的「Academy API」泳道、S4 自己叫「学院应用 · API」的泳道，在别的图里改名后都显示新名称；改回原名，S4 的叫法也回来
  assert.equal(
    regionText(j4, "lane-1"),
    "学院应用 · API",
    "S4 自己的叫法照旧显示",
  );
  assert.equal(regionText(j3, "lane-3"), "Academy API");
  const renamedApi = updateNode(logical, "academy-api", {
    name: "Academy API v2",
  });
  assert.equal(
    regionText({ ...j3, graph: renamedApi.graph }, "lane-3"),
    "Academy API v2",
    "S3 泳道标题跟着改名",
  );
  assert.equal(
    regionText({ ...j4, graph: renamedApi.graph }, "lane-1"),
    "Academy API v2",
    "S4 自己的叫法让位给新名称",
  );
  assert.equal(
    zoneLabel({ ...j4, graph: renamedApi.graph }, "lane-1"),
    "Academy API v2",
    "侧栏「分区」下拉里的名字一致",
  );
  const backApi = updateNode(
    { ...logical, graph: renamedApi.graph },
    "academy-api",
    { name: "Academy API" },
  );
  assert.equal(
    regionText({ ...j4, graph: backApi.graph }, "lane-1"),
    "学院应用 · API",
    "改回原名，叫法回来",
  );
  assert.equal(
    j4.layout.zones["lane-1"].text,
    "学院应用 · API",
    "叫法原样留着，改名不改布局",
  );
  // 卡片的叫法同理：进程图把学院前端叫「浏览器」，实体改名后显示新名称
  assert.equal(cardTitle(proc, "academy-web"), "浏览器");
  const renamedWeb = updateNode(logical, "academy-web", {
    name: "学院前端 v2",
  });
  assert.equal(
    cardTitle({ ...proc, graph: renamedWeb.graph }, "academy-web"),
    "学院前端 v2",
  );
  assert.equal(
    regionText({ ...docs["journey-s1"], graph: renamedWeb.graph }, "lane-3"),
    "学院前端 v2",
  );
  // 2. 谁执行由卡片在哪条泳道决定：S3 的「创建教学班级」挪到学院前端泳道，「执行」关系改从学院前端出发，别的关系不动；
  //    挪出泳道关系删掉；挪回来关系回来。拖动跨泳道和改「分区」下拉是一回事
  assert.equal(execOf(j3.graph, "s3-create")?.from, "academy-api");
  const apiLane = j3.layout.nodes["s3-create"].zone;
  const moved = setZone(j3, "s3-create", "lane-1");
  assert.equal(execOf(moved.graph, "s3-create")?.from, "academy-web");
  assert.equal(execOf(moved.graph, "s3-create")?.label, "执行");
  assert.equal(
    moved.graph.edges.filter(
      (e) => e.to === "s3-create" && e.id.endsWith(":exec"),
    ).length,
    1,
    "新网里只有一条执行关系",
  );
  assert.equal(execOf(j3.graph, "s3-create")?.from, "academy-api", "入参不改");
  assert(
    moved.graph.edges.some((e) => e.id === "rel:ict-logical:s3-create-class") &&
      moved.graph.edges.some(
        (e) => e.id === "journey-s3:arrow-s3-create--s3-return",
      ),
    "别的关系不动",
  );
  assert.deepEqual(validateDiagram(moved), []);
  const outside = setZone(moved, "s3-create", null);
  assert(
    !execOf(outside.graph, "s3-create") &&
      outside.graph.edges.some(
        (e) => e.id === "rel:ict-logical:s3-create-class",
      ),
  );
  assert.deepEqual(validateDiagram(outside), []);
  const backIn = setZone(outside, "s3-create", apiLane);
  assert.equal(
    execOf(backIn.graph, "s3-create")?.from,
    "academy-api",
    "挪回 Academy API 泳道，关系回来",
  );
  const b = j3.layout.nodes["s3-create"],
    target = j3.layout.zones["lane-2"];
  const dragged = moveNode(
    j3,
    "s3-create",
    0,
    target.y + target.h / 2 - (b.y + b.h / 2),
  );
  assert.equal(dragged.layout.nodes["s3-create"].zone, "lane-2");
  assert.equal(
    execOf(dragged.graph, "s3-create")?.from,
    "two-level-gateway",
    "拖到两级网关泳道：执行方跟着变",
  );
  assert.deepEqual(validateDiagram(dragged), []);
  // 「移出本图」一个步骤：由泳道决定的执行关系跟着没了，别的关系和实体本身留着
  const gone = removeNode(j3, "s3-create");
  assert(
    !execOf(gone.graph, "s3-create") &&
      entity(gone.graph, "s3-create") &&
      gone.graph.edges.some((e) => e.id === "rel:ict-logical:s3-create-class"),
  );
  assert(
    !gone.layout.edges["journey-s3:arrow-s3-create--s3-return"] &&
      !relation(
        gone.graph,
        "journey-s3:arrow-s3-create--s3-return",
      ).views.includes("journey-s3"),
    "和它相连的线不再画在这张图上，登记同步去掉",
  );
  assert.deepEqual(validateDiagram(gone), []);
  const readded = placeNode(gone, "s3-create", b.x + b.w / 2, b.y + b.h / 2);
  assert.equal(
    execOf(readded.graph, "s3-create")?.from,
    "academy-api",
    "放回 Academy API 泳道，执行关系重建",
  );
  assert(
    readded.graph.edges.some(
      (e) => e.id === "journey-s3:arrow-s3-create--s3-return",
    ),
    "原来连的线还在网里",
  );
  assert.deepEqual(validateDiagram(readded), []);
  // 3. 重复的 id：新建实体撞上已有的 id 直接报错，不静默覆盖
  assert.throws(() => addNode(j3, "s3-create", 10, 10), /重复/);
  assert.equal(entity(j3.graph, "s3-create").name, "创建教学班级");
  // 4. 校验收紧：null 端点、画了边本图缺端点、坐标不是有限数、泳道 / 登记 / 布局两头不一致、重复 id，都不认
  const bad = (fn) => {
    const doc = structuredClone(j3);
    fn(doc);
    return validateDiagram(doc).join("；");
  };
  const node = (d, id) => d.graph.nodes.find((n) => n.id === id),
    edge = (d, id) => d.graph.edges.find((e) => e.id === id);
  assert.match(
    bad((d) => (edge(d, "journey-s3:arrow-s3-verify--s3-create").to = null)),
    /端点 null 不是实体/,
  );
  assert.match(
    bad((d) => (edge(d, "journey-s3:arrow-s3-verify--s3-create").from = null)),
    /端点 null 不是实体/,
  );
  assert.match(
    bad(
      (d) =>
        (edge(d, "journey-s3:arrow-s3-verify--s3-create").from = edge(
          d,
          "journey-s3:arrow-s3-verify--s3-create",
        ).to),
    ),
    /两端是同一个实体/,
  );
  assert.match(
    bad((d) => delete d.layout.nodes["s3-create"]),
    /登记在这个视图里却没有卡片/,
  );
  assert.match(
    bad((d) => {
      delete d.layout.nodes["s3-create"];
      node(d, "s3-create").views = [];
    }),
    /画在这个视图里，但端点 s3-create 不在这个视图里/,
  );
  assert.match(
    bad((d) => (d.layout.nodes["s3-create"].x = NaN)),
    /坐标不是有限数/,
  );
  assert.match(
    bad((d) => (d.layout.nodes["s3-create"].w = Infinity)),
    /坐标不是有限数/,
  );
  assert.match(
    bad((d) => (d.layout.nodes["s3-create"].x = "10")),
    /坐标不是有限数/,
  );
  assert.match(
    bad((d) => (d.layout.zones["lane-3"].h = 0)),
    /大小不是正数/,
  );
  assert.match(
    bad(
      (d) =>
        (d.layout.edges["journey-s3:arrow-s3-verify--s3-create"].via = [
          { x: NaN, y: 1 },
        ]),
    ),
    /坐标不是有限数/,
  );
  assert.match(
    bad(
      (d) =>
        (d.layout.edges["journey-s3:arrow-s3-verify--s3-create"].label = {
          x: 1,
          y: 1,
          w: null,
          h: 10,
        }),
    ),
    /坐标不是有限数/,
  );
  assert.match(
    bad((d) => (d.size = { width: Infinity, height: 100 })),
    /size 必须是正数/,
  );
  assert.match(
    bad((d) => (node(d, "academy-api").lanes = [])),
    /academy-api 的 lanes 里没有这个视图/,
  );
  assert.match(
    bad((d) => delete d.layout.zones["lane-3"].entity),
    /作为分区出现，却没有分区绑定它/,
  );
  assert.match(
    bad((d) => (d.layout.zones["lane-3"].entity = "s3-create")),
    /s3-create 的 lanes 里没有这个视图/,
  );
  assert.match(
    bad((d) => (node(d, "s3-create").views = [])),
    /没有登记在这个视图里却有卡片/,
  );
  assert.match(
    bad((d) => (edge(d, "journey-s3:arrow-s3-verify--s3-create").views = [])),
    /画在这个视图里却没有登记/,
  );
  assert.match(
    bad((d) => delete d.layout.edges["journey-s3:arrow-s3-verify--s3-create"]),
    /登记在这个视图里却没有布局/,
  );
  assert.match(
    bad((d) => (d.layout.nodes["s3-create"].zone = "no-such-zone")),
    /分区 no-such-zone 不存在/,
  );
  assert.match(
    bad((d) => d.graph.nodes.push(structuredClone(d.graph.nodes[0]))),
    /重复/,
  );
  assert.match(
    bad((d) => d.graph.edges.push(structuredClone(d.graph.edges[0]))),
    /重复/,
  );
  assert.match(
    bad((d) => (d.layout.zones["lane-3"].textFor = 3)),
    /textFor/,
  );
  assert.deepEqual(validateView(j3.graph, j3), [], "原数据合格");
  assert.deepEqual(validateGraph(graphFile), [], "原数据合格");
  // 5. 跨图删除后的整理：在场景图里删一个实体，没打开过的旅程图里的卡片、连线和登记都要跟着干净，图照样合格、打得开
  const del = deleteEntity(docs["ict-scenario"], "s3-click");
  assert(!entity(del.graph, "s3-click"));
  const t3 = tidy(del.graph, j3);
  assert(
    !t3.view.layout.nodes["s3-click"] &&
      !t3.view.layout.edges["journey-s3:arrow-s3-pick--s3-click"] &&
      !t3.view.layout.edges["journey-s3:arrow-s3-click--s3-submit"] &&
      !entity(t3.graph, "s3-click"),
    "旅程图里它的卡片和连线清掉",
  );
  assert(
    t3.view.layout.edges["journey-s3:arrow-s3-verify--s3-create"],
    "别的线不动",
  );
  assert.equal(
    Object.keys(t3.view.layout.nodes).length,
    Object.keys(j3.layout.nodes).length - 1,
    "别的卡片不动",
  );
  assert(
    t3.gone.some((g) => /s3-click/.test(g)),
    "整理了什么要列出来：" + t3.gone.join("；"),
  );
  assert.deepEqual(
    validateDiagram({ ...j3, layout: t3.view.layout, graph: t3.graph }),
    [],
    "整理后的旅程图合格",
  );
  const j1 = docs["journey-s1"];
  const t1 = tidy(del.graph, j1);
  assert.deepEqual(t1.view.layout, j1.layout, "和它无关的视图一个字节不变");
  assert.deepEqual(t1.graph, del.graph);
  // 别的图里把卡片移出去了（布局里没卡片、实体还登记着）：这张图不再画和它相连的线，登记同步去掉
  const loose = structuredClone(j3);
  delete loose.layout.nodes["s3-retry"];
  const tl = tidy(j3.graph, loose);
  assert(
    !tl.view.layout.edges["journey-s3:arrow-s3-verify--s3-retry"] &&
      !relation(
        tl.graph,
        "journey-s3:arrow-s3-verify--s3-retry",
      ).views.includes("journey-s3"),
  );
  assert(
    !entity(tl.graph, "s3-retry").views.includes("journey-s3") &&
      relation(tl.graph, "journey-s3:arrow-s3-verify--s3-retry"),
    "关系留在网里，只是不画在这张图上",
  );
  assert.deepEqual(
    validateDiagram({ ...j3, layout: tl.view.layout, graph: tl.graph }),
    [],
  );
  // 绑定了实体的泳道，实体删了：解绑，泳道框和标题留着
  const tLane = tidy(removeEntity(del.graph, "two-level-gateway"), j3);
  assert.equal(
    tLane.view.layout.zones["lane-2"].entity,
    undefined,
    "泳道还绑在已经删掉的实体上",
  );
  assert.equal(
    regionText(
      { ...j3, layout: tLane.view.layout, graph: tLane.graph },
      "lane-2",
    ),
    "两级网关",
    "解绑后显示图稿的标题",
  );
  assert.deepEqual(
    validateDiagram({ ...j3, layout: tLane.view.layout, graph: tLane.graph }),
    [],
  );
  // 6. 索引和视图文件双向一致：id 不重复，每条登记都有文件且 id / 标题 / 类型 / 分组 / 场景对得上，没有没登记的文件
  assert.equal(
    new Set(diagrams.map((d) => d.id)).size,
    diagrams.length,
    "索引里的 id 重复",
  );
  const files = readdirSync(diagramsDir).filter(
    (f) => f.endsWith(".json") && f !== "index.json" && f !== "graph.json",
  );
  assert.deepEqual(
    files.sort(),
    diagrams.map((d) => d.file).sort(),
    "索引和视图文件要一一对应",
  );
  for (const d of diagrams) {
    for (const k of ["id", "title", "view", "group"])
      assert.equal(d[k], docs[d.id][k], d.id + "." + k);
    assert.equal(
      d.scenario ?? null,
      docs[d.id].scenario ?? null,
      d.id + ".scenario",
    );
  }
}
// ---- 第 3 轮：改名不被别图自己的叫法遮住；场景 ↔ 旅程按关系跳；绑定实体的分区可点选 ----
{
  const catalog = diagrams;
  // 用户中心：进程图叫「身份与用户中心」；在部署图里改名，进程图的卡片显示新名称、自己的说明留着
  const proc = docs["ict-process"],
    dep = docs["ict-deployment"];
  const title = (doc, id, graph) =>
    diagramLayout({ ...doc, graph }, [], {}).cards.find((c) => c.node === id);
  const regionText = (doc, zid) =>
    diagramLayout(doc, [], {}).regions.find((r) => r.id === zid)?.text;
  assert.equal(title(proc, "user-center", proc.graph).title, "身份与用户中心");
  const renamedUser = updateNode(dep, "user-center", { name: "用户中心 v2" });
  assert.deepEqual(
    [
      title(proc, "user-center", renamedUser.graph).title,
      title(proc, "user-center", renamedUser.graph).caption,
    ],
    ["用户中心 v2", "会话与学院角色"],
  );
  assert.equal(
    regionText({ ...docs["journey-s5"], graph: renamedUser.graph }, "lane-2"),
    "用户中心 v2",
    "S5 泳道标题",
  );
  // S2 首步：旅程图叫「查看入驻条件」；在场景图里改名，旅程图的卡片跟着变、自己的说明留着
  const j2 = docs["journey-s2"];
  assert.equal(title(j2, "s2-see", j2.graph).title, "查看入驻条件");
  const renamedStep = updateNode(docs["ict-scenario"], "s2-see", {
    name: "看到入驻条件 v2",
  });
  assert.deepEqual(
    [
      title(j2, "s2-see", renamedStep.graph).title,
      title(j2, "s2-see", renamedStep.graph).caption,
    ],
    ["看到入驻条件 v2", "成为华为 ICT 学院"],
  );
  // 场景 ↔ 旅程：沿关系找，不按 id 的样子猜
  const ids = (g, id) => journeysOf(g, catalog, id).map((v) => v.id);
  const graph = graphFile;
  assert.deepEqual(ids(graph, "S3-index"), ["journey-s3"]);
  assert.deepEqual(
    ids(graph, "s3-create"),
    ["journey-s3"],
    "步骤卡：和它连着的步骤都在 S3，Academy API 泳道不把 S4 / S5 带进来",
  );
  assert.deepEqual(ids(graph, "teacher"), ["journey-s3"]);
  assert.deepEqual(
    ids(graph, "apply"),
    ["journey-s2"],
    "院校合作申请只和伙伴系统连着，伙伴系统是 S2 的泳道",
  );
  assert.deepEqual(
    ids(graph, "academy-api").sort(),
    ["journey-s3", "journey-s4", "journey-s5"].sort(),
    "服务本身是三条旅程的泳道",
  );
  assert.deepEqual(ids(graph, "授权课程"), [], "和旅程没关系的实体不给链接");
  // 回场景视图选中的卡：在场景视图里、且和这张旅程的步骤连得最多（一样多时场景卡优先于阶段卡）
  const scenarioCards = new Set(Object.keys(docs["ict-scenario"].layout.nodes));
  for (const journey of [
    "journey-s1",
    "journey-s2",
    "journey-s3",
    "journey-s4",
    "journey-s5",
  ]) {
    const anchor = scenarioAnchor(graph, catalog, journey);
    assert(
      scenarioCards.has(anchor),
      journey + " 回场景视图该选中的卡：" + anchor,
    );
    assert(
      graph.edges.some(
        (e) =>
          (e.from === anchor) !== (e.to === anchor) &&
          ids(graph, e.from === anchor ? e.to : e.from)[0] === journey,
      ),
      journey + " 选中的卡和它的步骤连着",
    );
  }
  assert.equal(scenarioAnchor(graph, catalog, "journey-s3"), "S3-index");
  assert.equal(
    scenarioAnchor(graph, catalog, "journey-s2"),
    "S2-index",
    "一样多时场景卡优先",
  );
  assert.equal(
    scenarioAnchor(graph, catalog, "ict-logical"),
    null,
    "不是旅程就没有",
  );
  // 绑定了实体的分区带 focus：画板上标题能点，点了选中实体；构建边从分区框出发
  const devBoard = diagramLayout(docs["ict-development"], [], {});
  for (const [zone, repo] of [
    ["repo-0", "repo-academy-web"],
    ["repo-1", "repo-academy-contracts"],
    ["repo-2", "repo-academy-server"],
  ]) {
    const r = devBoard.regions.find((x) => x.id === zone);
    assert.equal(r.focus, key(repo), zone);
    assert(
      devBoard.map.has("z:" + zone) &&
        devBoard.links.some((l) => l.a === "z:" + zone || l.b === "z:" + zone),
      zone + " 的构建边从分区框出发",
    );
  }
  for (const r of diagramLayout(docs["journey-s3"], [], {}).regions)
    assert(r.focus && r.focus.startsWith("g:"), r.id + " 泳道可点选");
}
// ---- 第 4 轮「用户编辑保护」：身份守得住新建和修改入口；属性、手工关系、各图自己的说明、全局改动互不误覆盖 ----
{
  const proc = docs["ict-process"],
    dep = docs["ict-deployment"],
    j3 = docs["journey-s3"];
  // 改属性的入口改不动身份：id、出现在哪些视图、作为分区出现在哪些视图
  const guard = updateNode(proc, "academy-api", {
    id: "renamed",
    views: [],
    lanes: ["x"],
    name: "新名字",
    detail: "新说明",
  });
  const kept = entity(guard.graph, "academy-api");
  assert(
    kept &&
      !entity(guard.graph, "renamed") &&
      kept.views.join() === "ict-process,ict-development,ict-deployment" &&
      kept.lanes.join() === "journey-s3,journey-s4,journey-s5",
    "id / 视图归属改不进来",
  );
  assert.deepEqual([kept.name, kept.detail], ["新名字", "新说明"]);
  assert.deepEqual(validateDiagram(guard), []);
  // 名称清空（只剩空白）是草稿，不落到网里：网照常合格
  const blank = updateNode(proc, "academy-api", { name: "   " });
  assert.equal(entity(blank.graph, "academy-api").name, "Academy API");
  assert.deepEqual(validateDiagram(blank), []);
  assert.throws(() => addNode(proc, "n-blank", 10, 10, " "), /没有名称/);
  assert.throws(() => addNode(proc, "academy-api", 10, 10, "重复的"), /重复/);
  // 连线：端点必须是网里的实体（不管画不画），id 不能撞上，两端不能是同一个
  assert.throws(
    () =>
      connectNodes(proc, "e-ghost", "academy-api", "ghost", { draw: false }),
    /端点不是实体/,
  );
  assert.throws(
    () => connectNodes(proc, "e-ghost", "ghost", "academy-api"),
    /端点不是实体/,
  );
  assert.throws(
    () => connectNodes(proc, "e-self", "academy-api", "academy-api"),
    /同一个实体/,
  );
  assert.throws(
    () =>
      connectNodes(
        proc,
        "ict-deployment:profile",
        "academy-api",
        "user-center",
      ),
    /重复/,
  );
  assert.throws(
    () =>
      addRelation(proc.graph, {
        id: "ict-deployment:profile",
        from: "academy-api",
        to: "user-center",
      }),
    /重复/,
  );
  assert.throws(
    () =>
      addRelation(proc.graph, {
        id: "e-ghost",
        from: "academy-api",
        to: "ghost",
      }),
    /端点不是实体/,
  );
  assert.equal(
    relation(proc.graph, "ict-deployment:profile").from,
    "academy-api",
    "已有关系没被覆盖",
  );
  const linked = connectNodes(proc, "e-ok", "academy-api", "user-center", {
    draw: false,
  });
  assert(
    relation(linked.graph, "e-ok") && !linked.layout.edges["e-ok"],
    "只记录、不画",
  );
  // 改关系的入口改不动两端和 id
  const rel = updateEdge(proc, "ict-deployment:profile", {
    id: "moved",
    from: "academy-api",
    to: "academy-api",
    label: "查询（改）",
  });
  const q = relation(rel.graph, "ict-deployment:profile");
  assert(
    !relation(rel.graph, "moved") &&
      q.from === "academy-api" &&
      q.to === "user-center" &&
      q.label === "查询（改）",
    "关系身份改不进来，标签改了",
  );
  // 属性是全局的，各图自己的说明是各图的：在进程图里给用户中心加属性、改说明（进程图有自己的叫法），部署图卡片的说明不被带走
  const prop = setProp(
    updateNode(proc, "user-center", { detail: "会话（改）" }),
    "user-center",
    "SLA",
    "99.9%",
  );
  assert.deepEqual(
    [
      entity(prop.graph, "user-center").props,
      entity(prop.graph, "user-center").detail,
    ],
    [{ SLA: "99.9%" }, "会话（改）"],
  );
  const depCard = (graph) =>
    diagramLayout({ ...dep, graph }, [], {}).cards.find(
      (c) => c.node === "user-center",
    );
  assert.deepEqual(
    [depCard(prop.graph).title, depCard(prop.graph).caption],
    ["用户中心", "身份与学院角色"],
    "部署图自己的叫法不被进程图的改动带走",
  );
  assert.equal(
    diagramLayout(prop, [], {}).cards.find((c) => c.node === "user-center")
      .caption,
    "会话（改）",
    "进程图自己的说明跟着用户输入",
  );
  // 手工建的「执行」关系（用户自己连的）和由摆放决定的成员关系是两回事：挪泳道只动后者
  const manual = connectNodes(j3, "e-manual", "academy-api", "s3-create", {
    draw: false,
  });
  const moved = setZone(manual, "s3-create", "lane-1");
  assert(
    relation(moved.graph, "e-manual") &&
      relation(moved.graph, "e-manual").from === "academy-api",
    "手工关系原样留着",
  );
  assert.equal(
    moved.graph.edges.find((e) => e.id === "journey-s3:s3-create:exec").from,
    "academy-web",
    "成员关系跟着摆放走",
  );
  assert.deepEqual(validateDiagram(moved), []);
  // 同名不同实体：不按名字归并，只提示；用户点了才换成已有的
  const twin = addNode(dep, "n-twin", 300, 300, "Academy Admin");
  assert.deepEqual(
    twinsOf(twin.graph, "n-twin").map((n) => n.id),
    ["academy-admin"],
  );
  assert.deepEqual(
    twinsOf(twin.graph, "academy-admin").map((n) => n.id),
    ["n-twin"],
  );
  assert(
    entity(twin.graph, "n-twin") && entity(twin.graph, "academy-admin"),
    "两个都在，不自动归并",
  );
  assert.equal(twinsOf(dep.graph, "academy-admin").length, 0, "原来没有重名");
  // 已有的实体本来就在这张图里：只删掉新建的，选中已有的那张卡
  const reused = reuseEntity(twin, "n-twin", "academy-admin");
  assert(
    !entity(reused.graph, "n-twin") &&
      reused.layout.nodes["academy-admin"] &&
      reused.layout.nodes["academy-admin"].x ===
        dep.layout.nodes["academy-admin"].x,
    "改用已有的（本图已有）：新的删掉，旧的不动",
  );
  assert.deepEqual(validateDiagram(reused), []);
  // 已有的实体不在这张图里（进程图里新建一个叫 Academy Admin）：删掉新的，把已有的摆到同一个位置
  const twin2 = addNode(proc, "n-twin2", 300, 300, "Academy Admin");
  const reused2 = reuseEntity(twin2, "n-twin2", "academy-admin");
  assert(
    !entity(reused2.graph, "n-twin2") &&
      reused2.layout.nodes["academy-admin"] &&
      reused2.layout.nodes["academy-admin"].x ===
        twin2.layout.nodes["n-twin2"].x &&
      entity(reused2.graph, "academy-admin").views.includes("ict-process"),
    "改用已有的（本图没有）：摆到同一个位置、登记进这张图",
  );
  assert.deepEqual(validateDiagram(reused2), []);
  // 没有重名时不给提示
  assert.deepEqual(twinsOf(dep.graph, "academy-api"), []);
}
console.log(
  "第 4 轮检查通过：身份守得住新建和修改入口 · 空名草稿不落网 · 属性 / 手工关系 / 各图说明互不误覆盖 · 同名不归并",
);

// ---- 第 5 轮「数据完整性回归」：十张图逐张卡片单独做一笔编辑，每一笔之后原型和转换脚本两套校验都得是空的 ----
{
  const both = (label, doc) => {
    const mine = validateDiagram(doc),
      cli = [
        ...cliValidateGraph(doc.graph),
        ...cliValidateView(doc.graph, doc),
      ];
    assert.deepEqual(mine, [], label + "（原型）" + mine.join("；"));
    assert.deepEqual(cli, [], label + "（转换脚本）" + cli.join("；"));
  };
  let cards = 0,
    edits = 0,
    withText = 0;
  for (const [vid, doc] of Object.entries(docs))
    for (const id of Object.keys(doc.layout.nodes)) {
      cards++;
      if (doc.layout.nodes[id].text?.detail !== undefined) withText++;
      const at = doc.layout.nodes[id],
        tag = vid + " · " + id + " · ";
      // 每一笔都从干净的文档出发，互不叠加
      both(
        tag + "改名",
        updateNode(doc, id, { name: entity(doc.graph, id).name + "·改" }),
      );
      both(tag + "清空说明", updateNode(doc, id, { detail: "" }));
      both(tag + "加属性", setProp(doc, id, "验收", "第 5 轮"));
      both(tag + "拖动", moveNode(doc, id, 24, 18));
      both(tag + "挪出分区", setZone(doc, id, null));
      const gone = removeNode(doc, id);
      both(tag + "移出本图", gone);
      both(
        tag + "放回本图",
        placeNode(gone, id, at.x + at.w / 2, at.y + at.h / 2),
      );
      edits += 7;
    }
  assert.equal(cards, 114, "十张图里的卡片");
  assert.equal(withText, 13, "有自己说明的卡片");
  // 移出最后一张图（逻辑图的 org 只在逻辑图里）：实体和关系都留着，合法、能搜到、能放回来
  const logical = docs["ict-logical"];
  assert.deepEqual(entity(logical.graph, "org").views, ["ict-logical"]);
  const out = removeNode(logical, "org");
  assert(
    entity(out.graph, "org") && !entity(out.graph, "org").views.length,
    "成了哪张图里都没有的实体",
  );
  assert(
    out.graph.edges.some((e) => e.id === "ict-logical:associate") &&
      out.graph.edges.some((e) => e.id === "rel:ict-logical:s2-manage-org"),
    "它的关系留着",
  );
  both("org 移出最后一张图", out);
  const kept = tidy(out.graph, out);
  assert(entity(kept.graph, "org"), "整理不删它");
  register(out, 2);
  assert(
    nodes["g:org"]?.graph === "org" && !nodes["g:org"].views.length,
    "搜得到，标记为没画出",
  );
  register(logical, 2);
  const back = placeNode(out, "org", 300, 200);
  both("org 放回逻辑图", back);
  assert.deepEqual(entity(back.graph, "org").views, ["ict-logical"]);
  // 已有的仓库 / 泳道实体在这张图里是分区：放进自己的区域不放（否则成了自己区域的成员、连成自环）
  const dev = docs["ict-development"],
    repo = dev.layout.zones["repo-0"];
  assert.equal(dev.layout.zones["repo-0"].entity, "repo-academy-web");
  assert.equal(
    placeNode(
      dev,
      "repo-academy-web",
      repo.x + repo.w / 2,
      repo.y + repo.h / 2,
    ),
    dev,
    "代码仓实体放进自己的区域：不放",
  );
  const j3 = docs["journey-s3"];
  assert.equal(
    placeNode(
      j3,
      "academy-api",
      j3.layout.zones["lane-3"].x + 10,
      j3.layout.zones["lane-3"].y + 10,
    ),
    j3,
    "泳道实体放进自己的泳道：不放",
  );
  // s3-create（S3 的步骤）作为已有节点放进 S4 的学生泳道：S3 的执行者不动，S4 多一条自己的成员关系；从 S4 移出只删 S4 这条
  const j4 = docs["journey-s4"];
  assert.equal(j4.layout.zones["lane-0"].entity, "student");
  const s3 = j3.graph.edges.find((e) => e.id === "journey-s3:s3-create:exec");
  assert.equal(s3.from, "academy-api");
  const lane = j4.layout.zones["lane-0"],
    inS4 = placeNode(j4, "s3-create", lane.x + lane.w / 2, lane.y + lane.h / 2);
  both("s3-create 放进 S4 学生泳道", inS4);
  assert.deepEqual(
    inS4.graph.edges
      .filter((e) => e.to === "s3-create" && e.id.endsWith(":exec"))
      .map((e) => e.id + "←" + e.from),
    [
      "journey-s3:s3-create:exec←academy-api",
      "journey-s4:s3-create:exec←student",
    ],
    "S3 的原样，S4 多一条自己的",
  );
  assert(
    entity(inS4.graph, "s3-create").views.includes("journey-s4") &&
      inS4.layout.nodes["s3-create"].zone === "lane-0",
  );
  const outS4 = removeNode(inS4, "s3-create");
  both("s3-create 移出 S4", outS4);
  assert.deepEqual(
    outS4.graph.edges
      .filter((e) => e.to === "s3-create" && e.id.endsWith(":exec"))
      .map((e) => e.id + "←" + e.from),
    ["journey-s3:s3-create:exec←academy-api"],
    "S3 的执行关系还在，S4 的没了",
  );
  assert.equal(
    outS4.graph.nodes.length,
    j4.graph.nodes.length && j3.graph.nodes.length,
    "实体一个不多一个不少",
  );
  // 原型改出来的整包交回转换脚本：合法的改动写得进去；过期的默认拒绝、零写入；--force 才恢复
  const dir = mkdtempSync(join(tmpdir(), "atlas-verify-r5-"));
  try {
    cpSync(diagramsDir, dir, { recursive: true });
    const read = (f) => readFileSync(join(dir, f), "utf8"),
      files = ["graph.json", ...diagrams.map((d) => d.file)],
      before = Object.fromEntries(files.map((f) => [f, read(f)]));
    // 和原型「导出」一样：每张布局带着它基于的文件布局版本（第 11 轮）
    const bundle = (doc) => ({
      schema: "atlas-graph-bundle/1",
      baseRevision: graphFile.revision,
      layoutRevisions: { [doc.id]: docs[doc.id].layoutRevision ?? null },
      graph: doc.graph,
      views: { [doc.id]: doc.layout },
    });
    const edited = moveNode(
      setProp(
        updateNode(docs["ict-deployment"], "academy-api", {
          name: "Academy API·改",
        }),
        "academy-api",
        "负责人",
        "验收组",
      ),
      "academy-api",
      30,
      0,
    );
    const applied = cliApplyBundle(bundle(edited), dir);
    assert.deepEqual(applied.errors, [], applied.errors.join("；"));
    assert.deepEqual(applied.written.sort(), [
      "graph.json",
      "ict-deployment.json",
    ]);
    assert.deepEqual(
      [
        ...cliValidateGraph(JSON.parse(read("graph.json"))),
        ...cliValidateView(
          JSON.parse(read("graph.json")),
          JSON.parse(read("ict-deployment.json")),
        ),
      ],
      [],
    );
    assert.equal(
      JSON.parse(read("graph.json")).nodes.find((n) => n.id === "academy-api")
        .props.负责人,
      "验收组",
    );
    assert.equal(
      JSON.parse(read("ict-deployment.json")).layout.nodes["academy-api"].x,
      edited.layout.nodes["academy-api"].x,
      "挪动的位置写进了视图文件",
    );
    for (const f of files.filter((f) => !applied.written.includes(f)))
      assert.equal(read(f), before[f], f + " 没动");
    const after = Object.fromEntries(files.map((f) => [f, read(f)]));
    const stale = cliApplyBundle(bundle(docs["ict-process"]), dir);
    assert.match(stale.errors.join("；"), /基于旧版本的文件导出/);
    assert.deepEqual(stale.written, []);
    for (const f of files)
      assert.equal(read(f), after[f], f + "：过期包零写入");
    assert(
      read("graph.json").includes("Academy API·改"),
      "过期包没盖掉刚才的改动",
    );
    const restored = cliApplyBundle(
      {
        schema: "atlas-graph-bundle/1",
        baseRevision: "old",
        graph: graphFile,
        views: Object.fromEntries(
          diagrams.map((d) => [d.id, docs[d.id].layout]),
        ),
        layoutRevisions: Object.fromEntries(
          diagrams.map((d) => [d.id, docs[d.id].layoutRevision ?? null]),
        ),
      },
      dir,
      { force: true },
    );
    assert.deepEqual(restored.errors, [], restored.errors.join("；"));
    for (const f of files)
      assert.equal(read(f), before[f], f + " 恢复成最初的样子");
    // 来包损坏：第 2 张图里凭空多出的布局、登记在不存在的视图里，都拒绝、零写入
    const logicalLayout = docs["ict-logical"].layout;
    const bad = {
      schema: "atlas-graph-bundle/1",
      baseRevision: graphFile.revision,
      layoutRevisions: { "ict-logical": docs["ict-logical"].layoutRevision ?? null },
      graph: {
        ...graphFile,
        nodes: graphFile.nodes.map((n) =>
          n.id === "academy-api" ? { ...n, views: [...n.views, "qa"] } : n,
        ),
      },
      views: {
        "ict-logical": {
          ...logicalLayout,
          nodes: {
            ...logicalLayout.nodes,
            qaBad: { x: 0, y: 0, w: 10, h: 10 },
          },
        },
      },
    };
    const rejected = cliApplyBundle(bad, dir);
    assert.match(rejected.errors.join("；"), /不存在的视图 qa/);
    assert.match(rejected.errors.join("；"), /从来没有过的节点 qaBad/);
    assert.deepEqual(rejected.written, []);
    for (const f of files) assert.equal(read(f), before[f], f);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(join(tmpdir(), "." + basename(dir) + "-backup"), {
      recursive: true,
      force: true,
    });
  }
  console.log(
    "第 5 轮检查通过：" +
      cards +
      " 张卡片 × 7 笔单独编辑（共 " +
      edits +
      " 笔）两套校验全空 · 移出最后一张图的实体留着 · 说明可清空 · 实体不放进自己的区域 · 成员关系按图区分 · 整包合法写得进、过期 / 损坏零写入、--force 恢复",
  );
}
// ---- 第 6 轮「旅程里的业务分支」：生成器的表、磁盘上的图稿、看板里的数据三者一致；分支规则正反例；一张卡在一张图里只有一个执行者；连线不穿卡片、不穿文字 ----
{
  const { journeys, draw } =
    await import("../../ict-academy-4plus1/journeys/build.mjs");
  const { checkJourney } =
    await import("../../ict-academy-4plus1/journeys/rules.mjs");
  const journeysDir = new URL(
    "../../ict-academy-4plus1/journeys/",
    import.meta.url,
  );
  const viewIdOf = (j) => "journey-" + j.id.toLowerCase();
  // 再次导入：磁盘上的 .excalidraw / .mapping.json 就是生成器现在的输出（没被手改过）；看板里的视图就是从它们转出来的
  for (const j of journeys) {
    const warns = [];
    const { scene, mapping } = draw(j, (m) => warns.push(m));
    const base = j.id + " " + j.title + " 用户旅程";
    assert.equal(
      readFileSync(new URL(base + ".excalidraw", journeysDir), "utf8"),
      JSON.stringify(scene, null, 2) + "\n",
      j.id + "：磁盘上的图稿 = 生成器输出",
    );
    assert.deepEqual(
      JSON.parse(
        readFileSync(new URL(base + ".mapping.json", journeysDir), "utf8"),
      ),
      mapping,
      j.id + "：磁盘上的映射 = 生成器输出（含指纹）",
    );
    assert.deepEqual(
      warns,
      [],
      j.id + "：走线不该有提醒（穿卡片、重合、交叉、标签没地方放）",
    );
    assert.deepEqual(checkJourney(j), [], j.id + "：连线表的分支规则");
    const viewId = viewIdOf(j),
      doc = docs[viewId];
    assert.deepEqual(
      Object.keys(doc.layout.nodes),
      j.steps.map(([id]) => id),
      j.id + "：看板里的卡片 = 表里的步骤",
    );
    assert.equal(
      Object.keys(doc.layout.edges).length,
      j.arrows.length,
      j.id + "：看板里的连线 = 表里的箭头",
    );
    for (const [from, to, label, opt = {}] of j.arrows) {
      const eid = viewId + ":arrow-" + from + "--" + to;
      assert(
        relation(graphFile, eid) && doc.layout.edges[eid],
        j.id + "：连线 " + eid,
      );
      assert.deepEqual(
        [
          relation(graphFile, eid).from,
          relation(graphFile, eid).to,
          relation(graphFile, eid).label,
        ],
        [from, to, label],
        eid,
      );
      assert.equal(
        relation(graphFile, eid).dashed,
        !!opt.dashed,
        eid + "：虚线和表一致",
      );
    }
    // 分支规则在看板的数据上也成立：拿网里这张图实际画的箭头来查
    const drawn = {
      id: j.id,
      steps: graphFile.nodes
        .filter((n) => n.views.includes(viewId))
        .map((n) => [n.id]),
      arrows: graphFile.edges
        .filter(
          (e) =>
            e.views.includes(viewId) && e.id.startsWith(viewId + ":arrow-"),
        )
        .map((e) => [e.from, e.to]),
    };
    assert.deepEqual(
      checkJourney(drawn),
      [],
      viewId + "：网里画的分支也得合格",
    );
  }
  // 正反例：五张现在的表都合格（上面查过）；把旧的画法或任何破坏分支的改法放回去，规则要抓得住
  const byId = (id) => journeys.find((j) => j.id === id);
  const old = (id, arrows) => ({ ...byId(id), arrows });
  const S1 = byId("S1").arrows,
    S2 = byId("S2").arrows,
    S3 = byId("S3").arrows,
    S5 = byId("S5").arrows;
  const cases = [
    [
      "S1 旧画法：先进入成功页再报未知",
      old("S1", [...S1, ["s1-land", "s1-unknown", "未知路由"]]),
      /未知路由不经过成功页|首页、大赛、未知路径互相独立/,
    ],
    [
      "S1 大赛那一支经过首页",
      old("S1", [...S1, ["s1-home", "s1-contest", ""]]),
      /首页、大赛、未知路径互相独立/,
    ],
    [
      "S1 未知路径不是从解析处分出来",
      old(
        "S1",
        S1.filter(([a, b]) => !(a === "s1-parse" && b === "s1-unknown")).concat(
          [["s1-open", "s1-unknown", "未知路径"]],
        ),
      ),
      /三支都从解析处分出来/,
    ],
    [
      "S2 旧画法：待审边直达开放学院管理",
      old("S2", [...S2, ["s2-review", "s2-manage", "待审：不开放"]]),
      /只有审核通过、状态一致才开放管理/,
    ],
    [
      "S2 跳过同步审批状态直接开放",
      old(
        "S2",
        S2.filter(([a, b]) => !(a === "s2-sync" && b === "s2-manage")).concat([
          ["s2-back", "s2-manage", ""],
        ]),
      ),
      /只有审核通过、状态一致才开放管理/,
    ],
    [
      "S2 没有待审那一支",
      old(
        "S2",
        S2.filter(([a, b]) => !(a === "s2-review" && b === "s2-pending")),
      ),
      /审核分待审和通过两支/,
    ],
    [
      "S3 旧画法：无权限也必过创建，重试要等邀请码出现",
      old("S3", [
        ["s3-pick", "s3-click", ""],
        ["s3-click", "s3-submit", ""],
        ["s3-submit", "s3-forward", ""],
        ["s3-forward", "s3-verify", ""],
        ["s3-verify", "s3-create", ""],
        ["s3-create", "s3-return", ""],
        ["s3-return", "s3-show", ""],
        ["s3-show", "s3-retry", "重复提交"],
        ["s3-return", "s3-reject", ""],
      ]),
      /复核处分三种结果|重试在复核处就分流/,
    ],
    [
      "S3 拒绝之后还能走到创建",
      old("S3", [...S3, ["s3-reject", "s3-create", ""]]),
      /无权限不建班/,
    ],
    [
      "S4 跳步入班直接报名",
      old("S4", [...byId("S4").arrows, ["s4-enter", "s4-enroll", ""]]),
      /入班和报名是两步，先后分开/,
    ],
    [
      "S5 旧画法：先身份超时才能展示，展示后才限制写入",
      old("S5", [
        ["s5-open", "s5-route", ""],
        ["s5-route", "s5-catalog", "A"],
        ["s5-route", "s5-session", "B"],
        ["s5-catalog", "s5-list", ""],
        ["s5-session", "s5-timeout", "超时"],
        ["s5-timeout", "s5-public", ""],
        ["s5-public", "s5-restrict", "受限"],
        ["s5-restrict", "s5-relogin", ""],
        ["s5-relogin", "s5-back", ""],
      ]),
      /A 的结果连到展示|两支互不等待/,
    ],
    [
      "S5 两支之间多了一条线",
      old("S5", [...S5, ["s5-timeout", "s5-public", ""]]),
      /两支互不等待/,
    ],
    [
      "S5 重试没有带回原页",
      old(
        "S5",
        S5.filter(([a, b]) => !(a === "s5-relogin" && b === "s5-back")),
      ),
      /B 超时 → 限制操作 → 重新验证 → 回到原页重查/,
    ],
    [
      "通用：一张卡片没有连线进得来",
      old(
        "S4",
        byId("S4").arrows.filter(
          ([a, b]) => !(a === "s4-learn" && b === "s4-progress"),
        ),
      ),
      /入口应该只有一个/,
    ],
  ];
  for (const [name, m, re] of cases) {
    const bad = checkJourney(m).join("；");
    assert.match(bad, re, name + "：规则没抓住（" + bad + "）");
    assert.doesNotMatch(bad, /^$|undefined/, name);
  }
  // 执行者唯一：一张卡在一张图里恰好一条「执行」关系，出发者就是它所在泳道绑定的实体；跨图各算各的
  let execCount = 0;
  for (const j of journeys) {
    const viewId = viewIdOf(j),
      doc = docs[viewId];
    for (const [id, b] of Object.entries(doc.layout.nodes)) {
      const exec = graphFile.edges.filter(
        (e) => e.id === viewId + ":" + id + ":exec",
      );
      assert.equal(
        exec.length,
        1,
        viewId + " 里 " + id + " 的执行关系应该恰好一条",
      );
      assert.equal(
        exec[0].from,
        doc.layout.zones[b.zone]?.entity,
        viewId + " 里 " + id + " 的执行者是它所在泳道的实体",
      );
      assert.equal(exec[0].to, id);
      assert.equal(
        relation(graphFile, viewId + ":" + id + ":exec").views.length,
        0,
        viewId + " 里 " + id + " 的执行关系由泳道决定，不单独画",
      );
      execCount++;
    }
    for (const lane of Object.values(doc.layout.zones))
      assert.equal(
        graphFile.edges.filter(
          (e) =>
            e.id.startsWith(viewId + ":") &&
            e.id.endsWith(":exec") &&
            e.from === lane.entity,
        ).length,
        Object.values(doc.layout.nodes).filter(
          (b) => doc.layout.zones[b.zone]?.entity === lane.entity,
        ).length,
        viewId + "：泳道 " + lane.entity + " 的成员关系数 = 泳道里的卡片数",
      );
  }
  // 每个步骤实体名下的「执行」关系数 = 它作为泳道成员出现的图数（场景图里的步骤卡不在泳道里，没有）
  for (const n of graphFile.nodes.filter((n) => n.kind === "step")) {
    const inLanes = n.views.filter(
      (v) => docs[v].layout.nodes[n.id]?.zone,
    ).length;
    assert.equal(
      graphFile.edges.filter((e) => e.id.endsWith(":" + n.id + ":exec")).length,
      inLanes,
      n.id + " 的执行关系数",
    );
  }
  // 场景映射里的「展开为」一条不少：新加的分支结果都能从概览点过去
  for (const [card, step] of [
    ["S2-2", "s2-manage"],
    ["S2-3", "s2-pending"],
    ["S3-1", "s3-verify"],
    ["S3-2", "s3-show"],
    ["S3-3", "s3-reject"],
    ["S5-2", "s5-relogin"],
    ["S5-3", "s5-back"],
  ])
    assert(
      relation(graphFile, "rel:ict-scenario:" + card + "-" + step),
      card + " → " + step,
    );
  // 连线不穿卡片、不穿别的连线的文字（看板实际画的折线：锚点 + 中间点 + 锚点）
  const box = (b) => ({ x: b.x, y: b.y, w: b.w, h: b.h });
  const hit = ([p, q], r, m = 1) => {
    const x0 = Math.min(p.x, q.x) + m,
      x1 = Math.max(p.x, q.x) - m,
      y0 = Math.min(p.y, q.y) + m,
      y1 = Math.max(p.y, q.y) - m;
    return x0 < r.x + r.w && x1 > r.x && y0 < r.y + r.h && y1 > r.y;
  };
  const crossesBox = (pts, r) =>
    pts.slice(1).some((b, i) => hit([pts[i], b], r));
  const overlapsBox = (a, b, m = 2) =>
    a.x < b.x + b.w + m &&
    a.x + a.w > b.x - m &&
    a.y < b.y + b.h + m &&
    a.y + a.h > b.y - m;
  let lines = 0,
    labels = 0;
  for (const j of journeys) {
    const doc = docs[viewIdOf(j)];
    const cards = Object.entries(doc.layout.nodes).map(([id, b]) => [
      id,
      box(b),
    ]);
    const texts = Object.entries(doc.layout.edges)
      .filter(([, L]) => L.label)
      .map(([id, L]) => [id, box(L.label)]);
    for (const [eid, L] of Object.entries(doc.layout.edges)) {
      const e = relation(graphFile, eid),
        pts = edgePoints(doc, e);
      assert(pts.length >= 2, eid + " 有折线");
      lines++;
      for (const [cid, c] of cards)
        if (cid !== e.from && cid !== e.to)
          assert(
            !crossesBox(pts, c),
            viewIdOf(j) + "：连线 " + eid + " 穿过卡片 " + cid,
          );
      for (const [lid, l] of texts)
        if (lid !== eid)
          assert(
            !crossesBox(pts, l),
            viewIdOf(j) + "：连线 " + eid + " 穿过连线 " + lid + " 的文字",
          );
    }
    for (const [lid, l] of texts) {
      labels++;
      for (const [cid, c] of cards)
        assert(
          !overlapsBox(l, c),
          viewIdOf(j) + "：连线 " + lid + " 的文字压在卡片 " + cid + " 上",
        );
    }
  }
  console.log(
    "第 6 轮检查通过：五张旅程的图稿 = 生成器输出、看板 = 转换结果（再次导入一致）· 分支规则 " +
      cases.length +
      " 个反例全抓住 · " +
      execCount +
      " 张卡片执行者唯一 · " +
      lines +
      " 条连线不穿卡片不穿 " +
      labels +
      " 个文字",
  );
}
// ---- 第 7 轮「业务准确性与唯一性」：类型按源图语义；教师 / 学生在逻辑图和旅程里是同一个实体；部署位置沿边追得到、带依据、不编造；目标入口可定位；S3 走通；旅程回场景落在索引卡 ----
{
  const { checkJourney, reachable } =
    await import("../../ict-academy-4plus1/journeys/rules.mjs");
  const kind = (id) => entity(graphFile, id)?.kind;
  const rel = (id) => relation(graphFile, id);
  // 1. 类型：业务对象不是参与者，由别的平台承接的业务不是外部平台，学院前端是前端应用不是浏览器；代码仓里的是软件模块 / 契约
  for (const [id, k] of [
    ["class", "object"],
    ["member", "object"],
    ["apply", "object"],
    ["record", "object"],
    ["org", "object"],
    ["course", "object"],
    ["dir", "object"],
    ["academy-web", "frontend"],
    ["legacy-page", "frontend"],
    ["page", "module"],
    ["feature", "module"],
    ["adapter", "module"],
    ["api", "contract"],
    ["partner-system", "external"],
    ["learning-platform", "external"],
    ["user-center", "external"],
    ["pool-academy", "location"],
    ["zone-access", "location"],
    ["zone-dmz", "location"],
    ["zone-data", "location"],
    ["zone-frontend", "location"],
    ["target-entry", "entry"],
    ["college", "actor"],
    ["teacher", "actor"],
    ["student", "actor"],
  ])
    assert.equal(kind(id), k, id + " 的类型应该是 " + k);
  // 每个实体的类型都在分组表里（侧栏能选到），分组之间不重叠
  assert.equal(KIND_LIST.length, new Set(KIND_LIST).size, "类型分组不重叠");
  for (const n of graphFile.nodes)
    assert(
      KIND_LIST.includes(n.kind),
      n.id + " 的类型 " + n.kind + " 不在分组表里",
    );
  assert.deepEqual(KIND_GROUPS.map(([g]) => g).slice(0, 5), [
    "角色",
    "业务对象",
    "软件",
    "平台",
    "部署位置",
  ]);
  // 2. 教师 / 学生：逻辑图顶上的角色框和旅程里的泳道是同一个实体（映射指定，不是按名字归并）；院校代表和院校角色是两个实体
  for (const [id, box, journey, detail] of [
    ["teacher", "role-1-box", "journey-s3", "关联学院、开班、下载教学资料"],
    ["student", "role-2-box", "journey-s4", "关联学院、入班、学习与下载"],
  ]) {
    const n = entity(graphFile, id);
    assert.deepEqual(
      n.lanes,
      ["ict-logical", journey],
      id + " 既是逻辑图的角色框又是旅程的泳道",
    );
    assert.equal(docs["ict-logical"].layout.zones[box].entity, id);
    assert.ok(
      Object.values(docs[journey].layout.zones).some((z) => z.entity === id),
      journey + " 的泳道绑定的是同一个实体",
    );
    assert.equal(n.detail, detail, "说明来自逻辑图的角色框");
    assert.equal(
      graphFile.nodes.filter((x) => x.name === n.name).length,
      1,
      "「" + n.name + "」只有一份",
    );
  }
  assert(
    entity(graphFile, "college") && entity(graphFile, "college-rep"),
    "院校（角色框）和院校代表（S2 的参与者）各是各的",
  );
  // 3. 部署位置沿边追得到：Academy API / Admin / Gateway 托管在「通用区 · 学院 APP ID」（Docker 应用节点池），数据库在持久层，WCM / 入口在 DMZ……
  const host = (id) =>
    graphFile.edges
      .filter((e) => e.label === "托管" && e.to === id)
      .map((e) => e.from)
      .sort();
  for (const [id, where] of [
    ["academy-api", ["pool-academy"]],
    ["academy-admin", ["pool-academy"]],
    ["academy-gateway", ["pool-academy"]],
    ["academy-db", ["zone-data"]],
    ["admin-db", ["zone-data"]],
    ["public-wcm", ["zone-dmz"]],
    ["api-entry", ["zone-dmz"]],
    ["internal-wcm", ["zone-frontend"]],
    ["front-alb", ["zone-access"]],
    ["api-gateway", ["zone-access"]],
    ["back-alb", ["zone-access"]],
  ])
    assert.deepEqual(host(id), where, id + " 部署在哪");
  assert.equal(
    graphFile.edges.filter((e) => e.label === "托管").length,
    12,
    "托管关系：11 张部署图卡片 + DMZ WCM 托管学院前端",
  );
  for (const e of graphFile.edges.filter((e) => e.label === "托管"))
    assert.match(e.basis ?? "", /部署视图|进程视图/, e.id + " 带依据");
  // 成员关系（执行 / 包含 / 托管）的 id 都是 视图:实体:exec：原型里拖卡片进泳道、移出卡片、关系详情里「由摆放决定」都按这个找，局部 id 不同也不能走样
  for (const e of graphFile.edges)
    if (e.id.endsWith(":exec"))
      assert.equal(
        e.id,
        e.id.split(":")[0] + ":" + e.to + ":exec",
        e.id + " 应为 视图:实体:exec",
      );
  // 托管、构建、业务调用三种关系分得清：托管从不来自构建产物，构建从不指向服务
  for (const e of graphFile.edges) {
    if (e.label === "托管") assert.notEqual(kind(e.from), "artifact", e.id);
    if (e.label === "构建") assert.notEqual(kind(e.to), "service", e.id);
  }
  // 不编造部署值：位置实体和服务上的属性只有图上 / README 里的话；没有 APP ID、副本数这类数字
  assert.deepEqual(entity(graphFile, "pool-academy").props, {
    部署形态: "Docker 应用节点池（部署图）",
    来源: "项目背景：学院 APP ID、Docker（README）",
    待核对: "实际 APP ID、节点与副本数（部署图页脚）",
  });
  for (const id of [
    "pool-academy",
    "zone-access",
    "zone-dmz",
    "zone-data",
    "zone-frontend",
    "academy-api",
    "academy-gateway",
    "academy-admin",
    "academy-db",
    "admin-db",
  ])
    for (const v of Object.values(entity(graphFile, id).props))
      assert(!/\d/.test(v), id + " 的属性里不该有数字（不编造部署值）：" + v);
  // 建议与待核对分得开
  for (const id of ["academy-api", "academy-gateway", "academy-admin"])
    assert.match(entity(graphFile, id).props.状态, /设计建议/, id);
  assert.match(rel("rel:ict-logical:s1-contest-more-3").props.状态, /待核对/);
  // 4. 目标入口可定位：不在任何图里，但搜得到、沿边走得到（公网浏览器 → 访问；学院前端 → 入口地址；旧站兼容页 → 跳转）
  const entry = entity(graphFile, "target-entry");
  assert.deepEqual(
    [entry.detail, entry.views],
    ["developer.huawei.com/cn/talent/ict-academy", []],
  );
  assert.equal(
    entry.props.地址,
    "https://developer.huawei.com/cn/talent/ict-academy",
  );
  register(docs["ict-deployment"], 3);
  assert(
    nodes["g:target-entry"]?.sub.includes("developer.huawei.com") &&
      !nodes["g:target-entry"].views.length,
    "搜索登记得上，标着没画出",
  );
  for (const [eid, from, label] of [
    ["rel:ict-deployment:browser-target-entry", "browser", "访问"],
    ["rel:ict-deployment:academy-web-target-entry", "academy-web", "入口地址"],
    ["rel:journey-s1:legacy-page-target-entry", "legacy-page", "跳转"],
  ])
    assert.deepEqual(
      [rel(eid)?.from, rel(eid)?.to, rel(eid)?.label],
      [from, "target-entry", label],
      eid,
    );
  register(
    docs["ict-deployment"],
    diagrams.findIndex((d) => d.id === "ict-deployment"),
  );
  // 5. S3 走通：索引 → 创建教学班级 → Academy API → 部署位置 / 数据库 / 仓库（成员关系的 id 跟网里的实体走，原型里拖卡片、移出卡片找的也是它）
  assert.deepEqual(
    chain(["S3-index", "s3-create", "academy-api", "pool-academy"]),
    [
      "rel:ict-scenario:S3-index-S3-2",
      "journey-s3:s3-create:exec",
      "ict-deployment:academy-api:exec",
    ],
  );
  assert.deepEqual(
    chain(["S3-index", "s3-create", "academy-api", "academy-db"]),
    [
      "rel:ict-scenario:S3-index-S3-2",
      "journey-s3:s3-create:exec",
      "ict-deployment:store-data",
    ],
  );
  assert.deepEqual(
    chain([
      "S3-index",
      "s3-create",
      "academy-api",
      "academy-gateway",
      "artifact-2",
      "repo-academy-server",
    ]),
    [
      "rel:ict-scenario:S3-index-S3-2",
      "journey-s3:s3-create:exec",
      "ict-deployment:app-route",
      "rel:ict-development:artifact-2-academy-gateway",
      "ict-development:build-2",
    ],
  );
  assert.deepEqual(
    chain(["academy-web", "repo-academy-web"]),
    ["rel:ict-development:repo-academy-web-academy-web"],
    "学院前端 ← 代码仓构建，有依据",
  );
  // S3 拒绝止于失败提示：沿旅程实际画的箭头，从拒绝开班到不了显示邀请码；成功和同编号重试到得了
  {
    const j = docs["journey-s3"],
      view = "journey-s3",
      table = {
        id: "S3",
        steps: graphFile.nodes
          .filter((n) => n.views.includes(view))
          .map((n) => [n.id]),
        arrows: graphFile.edges
          .filter(
            (e) => e.views.includes(view) && e.id.startsWith(view + ":arrow-"),
          )
          .map((e) => [e.from, e.to]),
      };
    assert.deepEqual(checkJourney(table), []);
    assert(
      reachable(table, "s3-reject").has("s3-fail") &&
        !reachable(table, "s3-reject").has("s3-show"),
      "拒绝那条走不到显示邀请码",
    );
    assert(
      reachable(table, "s3-create").has("s3-show") &&
        reachable(table, "s3-retry").has("s3-show") &&
        !reachable(table, "s3-create").has("s3-fail"),
      "成功和同编号重试才显示邀请码",
    );
    assert(
      rel("rel:ict-scenario:S3-3-s3-fail"),
      "概览的验收卡能展开到失败提示",
    );
  }
  // 6. 旅程回场景落在索引卡上（按「入口」关系定位，不按最热节点猜）
  for (const n of [1, 2, 3, 4, 5])
    assert.equal(
      scenarioAnchor(graphFile, diagrams, "journey-s" + n),
      "S" + n + "-index",
      "journey-s" + n + " → 场景索引卡",
    );
  // 7. 有依据但原来漏掉的关系：S1 赛事入口、S4 报名 → 课程、学院前端 ↔ 仓库，每条带依据
  for (const [eid, from, to] of [
    ["rel:ict-logical:s1-contest-more-3", "s1-contest", "more-3"],
    ["rel:ict-logical:s4-enroll-course", "s4-enroll", "course"],
    ["rel:ict-logical:s4-learn-course", "s4-learn", "course"],
    [
      "rel:ict-development:repo-academy-web-academy-web",
      "repo-academy-web",
      "academy-web",
    ],
    ["rel:ict-development:artifact-0-academy-web", "artifact-0", "academy-web"],
    ["rel:ict-logical:s2-go-apply", "s2-go", "apply"],
    ["rel:ict-logical:college-apply", "college", "apply"],
  ])
    assert.deepEqual(
      [rel(eid)?.from, rel(eid)?.to, !!rel(eid)?.basis],
      [from, to, true],
      eid,
    );
  // 不为消除孤立而编边：原来没边的入口卡还是没边（赛事入口是因为有依据才连上的）
  for (const id of ["more-0", "more-1", "more-2", "more-4"])
    assert.equal(relationsOf(graphFile, id).length, 0, id + " 不编边");
  assert(
    relationsOf(graphFile, "more-3").length === 1,
    "华为 ICT 大赛只多了赛事页面这一条有依据的",
  );
  console.log(
    "第 7 轮检查通过：类型按源图语义（" +
      KIND_GROUPS.length +
      " 大类 " +
      KIND_LIST.length +
      " 种）· 教师 / 学生逻辑图与旅程同一实体 · 托管关系 " +
      graphFile.edges.filter((e) => e.label === "托管").length +
      " 条带依据、不编造部署值 · 目标入口可定位 · S3 索引 → 步骤 → API → 部署位置 / 数据库 / 仓库走通、拒绝止于失败提示 · 五条旅程回场景都落在索引卡",
  );
}

// ---- 第 8 轮：人和 Agent 改图稿再同步的可靠性 ----
{
  const skill =
    await import("../../.agents/skills/diagram-to-atlas/scripts/convert.mjs");
  // 1. 实际画出的方向：十张图里每条画出来的线，起点落在 from 那头的框上，终点（箭头）落在 to 那头的框上——用原型自己算折线的函数量
  const rectOf = (doc, id) =>
    doc.layout.nodes[id] ??
    Object.values(doc.layout.zones).find((z) => z.entity === id);
  const near = (a, b) => Math.abs(a - b) <= 0.51;
  const onBorder = (r, p) =>
    (!!r &&
      (near(p.x, r.x) || near(p.x, r.x + r.w)) &&
      p.y >= r.y - 0.51 &&
      p.y <= r.y + r.h + 0.51) ||
    (!!r &&
      (near(p.y, r.y) || near(p.y, r.y + r.h)) &&
      p.x >= r.x - 0.51 &&
      p.x <= r.x + r.w + 0.51);
  let lines = 0,
    messages = 0,
    labels = 0,
    elbows = 0;
  for (const d of diagrams) {
    const doc = docs[d.id];
    for (const e of graphFile.edges) {
      if (!(e.views ?? []).includes(d.id) || e.unresolved) continue;
      const L = doc.layout.edges[e.id],
        pts = edgePoints(doc, e);
      assert.ok(pts.length >= 2, e.id + " 没有可画的折线");
      assert.ok(
        onBorder(rectOf(doc, e.from), pts[0]),
        e.id + " 画出来的起点不在 " + e.from + " 的框上",
      );
      assert.ok(
        onBorder(rectOf(doc, e.to), pts[pts.length - 1]),
        e.id + " 画出来的终点（箭头那一头）不在 " + e.to + " 的框上",
      );
      // 中间点按顺序落在折线上，起止和锚点对得上
      assert.deepEqual(
        [pts[0], pts[pts.length - 1]],
        [
          anchorPoint(rectOf(doc, e.from), L.from),
          anchorPoint(rectOf(doc, e.to), L.to),
        ],
        e.id + " 折线两端和锚点对不上",
      );
      lines++;
      if (L.stem) messages++;
      if (L.label) labels++;
      if ((L.via ?? []).length) elbows++;
    }
    // 2. 每张视图文件都带着和图稿版本一致的基线：重转时才分得清人工改动和图稿改动
    assert.equal(
      doc.baseline?.revision,
      doc.source.revision,
      d.id + " 的基线版本和图稿版本不一致",
    );
    assert.ok(
      Object.keys(doc.locals.nodes).every(
        (local) => doc.baseline.nodes[doc.locals.nodes[local]],
      ),
      d.id + " 有卡片没有基线",
    );
    // 成员关系（视图:实体:exec）每次按摆放重建，不走三方比对，不在基线里
    assert.ok(
      Object.keys(doc.locals.edges)
        .filter((local) => !local.endsWith(":exec"))
        .every((local) => doc.baseline.edges[doc.locals.edges[local]]),
      d.id + " 有连线没有基线",
    );
  }
  assert(
    lines > 90 && messages > 15 && labels > 40 && elbows > 30,
    "样本不够：" + [lines, messages, labels, elbows].join("/"),
  );
  // 3. 各种形状的线过一遍转换器：正向、反向、双向、没箭头、折线带字、时序图消息——方向和箭头都要对，用原型的折线函数量终点落在哪
  const el = (type, id, x, y, w, h, extra = {}) => ({
    id,
    type,
    x,
    y,
    width: w,
    height: h,
    angle: 0,
    strokeColor: "#162E47",
    backgroundColor: "transparent",
    strokeWidth: 1,
    strokeStyle: "solid",
    roughness: 0,
    opacity: 100,
    groupIds: [],
    frameId: null,
    roundness: null,
    seed: 1,
    versionNonce: 0,
    isDeleted: false,
    boundElements: null,
    updated: 1,
    link: null,
    locked: false,
    version: 1,
    ...(type === "text"
      ? {
          fontSize: 20,
          fontFamily: 2,
          text: id,
          textAlign: "left",
          verticalAlign: "top",
          lineHeight: 1.15,
          originalText: id,
          containerId: null,
          autoResize: true,
        }
      : {}),
    ...(type === "arrow" || type === "line"
      ? {
          points: [
            [0, 0],
            [w, h],
          ],
          startArrowhead: null,
          endArrowhead: type === "arrow" ? "arrow" : null,
          startBinding: null,
          endBinding: null,
          elbowed: false,
        }
      : {}),
    ...extra,
  });
  const arrow = (id, x1, y1, x2, y2, extra = {}) =>
    el("arrow", id, x1, y1, x2 - x1, y2 - y1, {
      points: [
        [0, 0],
        [x2 - x1, y2 - y1],
      ],
      ...extra,
    });
  const box = (id, x, y, w, h, label) => [
    el("rectangle", id, x, y, w, h),
    el("text", id + "-label", x + 10, y + h / 2 - 10, 80, 20, { text: label }),
  ];
  const shapes = skill.convert(
    {
      elements: [
        ...box("a", 100, 100, 120, 60, "A"),
        ...box("b", 500, 400, 120, 60, "B"),
        arrow("normal", 220, 110, 500, 410),
        arrow("reversed", 220, 130, 500, 430, {
          startArrowhead: "arrow",
          endArrowhead: null,
        }),
        arrow("both", 220, 150, 500, 450, {
          startArrowhead: "arrow",
          endArrowhead: "arrow",
        }),
        arrow("plain", 220, 120, 500, 420, {
          startArrowhead: null,
          endArrowhead: null,
        }),
        arrow("elbow", 220, 110, 560, 400, {
          points: [
            [0, 0],
            [340, 0],
            [340, 290],
          ],
          startArrowhead: "arrow",
          endArrowhead: null,
        }),
        el("text", "elbow-label", 300, 80, 60, 20, { text: "提交" }),
      ],
    },
    { mapping: { edgeLabels: { elbow: "elbow-label" } } },
  );
  const built = skill.buildGraph({
    id: "r8",
    model: shapes.model,
    layout: shapes.layout,
    order: ["r8"],
    revision: "r8",
  });
  const view = {
    schema: "atlas-view/1",
    id: "r8",
    title: "r8",
    view: "logical",
    group: "4+1 视图",
    size: skill.canvasSize(shapes.layout),
    source: { file: "x", revision: "r8", mapping: null },
    ...built.view,
  };
  const doc = { ...view, graph: built.graph };
  assert.deepEqual(skill.validateGraph(built.graph), []);
  assert.deepEqual(skill.validateView(built.graph, view), []);
  const drawn = {};
  for (const e of built.graph.edges)
    drawn[e.id] = { e, pts: edgePoints(doc, e) };
  const ends = (id) => [
    drawn["r8:" + id].e.from,
    drawn["r8:" + id].e.to,
    drawn["r8:" + id].e.bidirectional,
    drawn["r8:" + id].e.arrow,
    drawn["r8:" + id].e.label,
  ];
  assert.deepEqual(ends("normal"), ["a", "b", false, true, ""]);
  assert.deepEqual(
    ends("reversed"),
    ["b", "a", false, true, ""],
    "只有起点有箭头：反向，不是双向",
  );
  assert.deepEqual(ends("both"), ["a", "b", true, true, ""]);
  assert.deepEqual(
    ends("plain"),
    ["a", "b", false, false, ""],
    "没箭头的线：不画箭头",
  );
  assert.deepEqual(
    ends("elbow"),
    ["b", "a", false, true, "提交"],
    "折线带字：方向掉头、字还在",
  );
  for (const [id, from, to] of [
    ["normal", "a", "b"],
    ["reversed", "b", "a"],
    ["both", "a", "b"],
    ["plain", "a", "b"],
    ["elbow", "b", "a"],
  ]) {
    const { pts } = drawn["r8:" + id];
    assert.ok(
      onBorder(view.layout.nodes[from], pts[0]),
      id + " 画出来的起点不在 " + from + " 上",
    );
    assert.ok(
      onBorder(view.layout.nodes[to], pts[pts.length - 1]),
      id + " 画出来的终点（箭头那一头）不在 " + to + " 上",
    );
  }
  assert.equal(drawn["r8:elbow"].pts.length, 3, "折线带着拐点");
  // 时序图：接在生命线上的消息，锚点在两头的参与方上，箭头在 to 那头
  const seq = skill.convert(
    {
      elements: [
        ...box("p1", 100, 100, 160, 50, "浏览器"),
        ...box("p2", 500, 100, 160, 50, "学院前端"),
        el("line", "stem-1", 180, 150, 0, 300, {
          points: [
            [0, 0],
            [0, 300],
          ],
        }),
        el("line", "stem-2", 580, 150, 0, 300, {
          points: [
            [0, 0],
            [0, 300],
          ],
        }),
        arrow("msg", 180, 200, 580, 200),
        el("text", "msg-label", 330, 170, 80, 20, { text: "页面请求" }),
      ],
    },
    {},
  );
  const seqBuilt = skill.buildGraph({
    id: "seq",
    model: seq.model,
    layout: seq.layout,
    order: ["seq"],
    revision: "seq",
  });
  const seqView = {
    schema: "atlas-view/1",
    id: "seq",
    title: "seq",
    view: "process",
    group: "4+1 视图",
    size: skill.canvasSize(seq.layout),
    source: { file: "x", revision: "seq", mapping: null },
    ...seqBuilt.view,
  };
  const seqDoc = { ...seqView, graph: seqBuilt.graph };
  assert.deepEqual(skill.validateView(seqBuilt.graph, seqView), []);
  const msg = seqBuilt.graph.edges.find((e) => e.id === "seq:msg");
  assert.deepEqual(
    [msg.from, msg.to, msg.label, seqView.layout.edges["seq:msg"].stem],
    ["p1", "p2", "页面请求", true],
  );
  const mpts = edgePoints(seqDoc, msg);
  assert.ok(
    onBorder(seqView.layout.nodes.p1, mpts[0]) &&
      onBorder(seqView.layout.nodes.p2, mpts[mpts.length - 1]),
    "消息的两头落在两个参与方上",
  );
  // 映射 reviewedEdges 和图稿里的明确绑定对不上：报出来；绑定指到已删图形、绑定和坐标对不上：说清楚，不崩
  const conflict = skill.convert(
    {
      elements: [
        ...box("a", 100, 100, 120, 60, "A"),
        ...box("b", 500, 400, 120, 60, "B"),
        ...box("c", 500, 100, 120, 60, "C"),
        arrow("store", 220, 130, 500, 130, {
          endBinding: { elementId: "c", focus: 0, gap: 1 },
        }),
        arrow("dangling", 220, 150, 400, 150, {
          endBinding: { elementId: "ghost", focus: 0, gap: 1 },
        }),
        arrow("far", 220, 170, 500, 430, {
          endBinding: { elementId: "c", focus: 0, gap: 1 },
        }),
      ],
    },
    { mapping: { reviewedEdges: { store: ["a", "b"] } } },
  );
  assert.deepEqual(conflict.review.conflicts, [
    { id: "store", end: "终点", bound: "c", reviewed: "b" },
  ]);
  assert.equal(conflict.model.edges.filter((e) => e.unresolved).length, 2);
  assert.match(
    conflict.model.edges.find((e) => e.id === "dangling").note,
    /ghost/,
  );
  console.log(
    "第 8 轮检查通过：" +
      lines +
      " 条画出来的线起点在 from、箭头在 to（含 " +
      messages +
      " 条时序消息、带拐点的 " +
      elbows +
      " 条、带字的 " +
      labels +
      " 条）· 十张图都有和图稿版本一致的基线 · 正向 / 反向 / 双向 / 无箭头 / 折线带字 / 时序消息过转换器后方向都对 · 映射与绑定冲突、绑定指向已删图形都报出来不崩",
  );
}
// ---- 第 9 轮：关系数据的一致性 ----
{
  const skill =
    await import("../../.agents/skills/diagram-to-atlas/scripts/convert.mjs");
  const load = (id) => ({
    ...JSON.parse(readFileSync(new URL(id + ".json", diagramsDir), "utf8")),
    graph: structuredClone(graphFile),
  });
  // 原型自己的校验 + 转换脚本那套校验，两份都要报
  const both = (doc) => {
    const { graph, ...view } = doc;
    return [...validateDiagram(doc), ...cliValidateView(graph, view)];
  };
  const inside = (doc, card, zid) => {
    const b = doc.layout.nodes[card],
      z = doc.layout.zones[zid];
    return (
      !!b &&
      !!z &&
      b.x >= z.x &&
      b.x + b.w <= z.x + z.w &&
      b.y >= z.y &&
      b.y + b.h <= z.y + z.h
    );
  };
  const laneOf = (doc, card) =>
    doc.layout.zones[doc.layout.nodes[card]?.zone]?.entity ?? null;
  // 1. 63 个成员逐一过：绑定了实体的分区里的每张卡片，都有一条、而且只有一条这张图的执行关系（视图:实体:exec），起点是分区绑的实体。
  //    id 用网里的实体 id（本地图局部 id 不同的 7 个也一样：service → academy-api、domain-api → academy-api …），locals 记着局部 id → 网里的 id
  let members = 0,
    diffIds = 0;
  for (const d of diagrams) {
    const doc = docs[d.id];
    for (const [local, gid] of Object.entries(doc.locals.nodes)) {
      const lane = laneOf(doc, gid);
      if (!lane) continue;
      members++;
      if (local !== gid) diffIds++;
      const eid = d.id + ":" + gid + ":exec",
        e = relation(graphFile, eid);
      assert(e, eid + " 缺执行关系");
      assert.deepEqual(
        [e.from, e.to],
        [lane, gid],
        eid + " 的起点不是分区绑的实体",
      );
      assert.equal(
        doc.locals.edges[local + ":exec"],
        eid,
        eid + "：locals 没把局部 id 对到网里的 id",
      );
      assert.equal(
        graphFile.edges.filter(
          (x) =>
            x.id.startsWith(d.id + ":") &&
            x.id.endsWith(":exec") &&
            x.to === gid,
        ).length,
        1,
        gid + " 有两个主人",
      );
      if (local !== gid)
        assert.equal(
          relation(graphFile, d.id + ":" + local + ":exec"),
          null,
          local + "：局部 id 不该当成实体 id 建关系",
        );
    }
  }
  assert.equal(members, 63, "成员数不对");
  assert.equal(diffIds, 7, "局部 id 和实体 id 不同的成员数不对");
  for (const [view, local, gid] of [
    ["ict-deployment", "service", "academy-api"],
    ["ict-development", "domain-api", "academy-api"],
    ["ict-deployment", "api-gw", "api-gateway"],
  ])
    assert.deepEqual(
      [
        docs[view].locals.edges[local + ":exec"],
        relation(graphFile, view + ":" + gid + ":exec").from,
      ],
      [view + ":" + gid + ":exec", laneOf(docs[view], gid)],
      view + " 的 " + local,
    );
  // 2. 校验的反例：缺边、错人、重复、跨图（成员关系指着一张已经不在本图的卡片；别的图的成员关系不管）、显式改分区——两套校验都拦
  const s3 = load("journey-s3"),
    card = "s3-create",
    eid = "journey-s3:" + card + ":exec",
    z0 = s3.layout.nodes[card].zone,
    other = Object.keys(s3.layout.zones).find(
      (z) => z !== z0 && s3.layout.zones[z].entity,
    );
  assert.deepEqual(both(s3), []);
  const tweak = (fn) => {
    const doc = structuredClone(s3);
    fn(doc);
    return doc;
  };
  const bad = {
    缺边: tweak(
      (doc) => (doc.graph.edges = doc.graph.edges.filter((e) => e.id !== eid)),
    ),
    错人: tweak(
      (doc) => (doc.graph.edges.find((e) => e.id === eid).from = "academy-web"),
    ),
    // 两个主人：旧局部 id 留下的一条（service:exec）和实体 id 的一条，都指向同一张卡片
    重复: tweak((doc) =>
      doc.graph.edges.push({
        ...doc.graph.edges.find((e) => e.id === eid),
        id: "journey-s3:old-" + card + ":exec",
      }),
    ),
    跨图: tweak((doc) => {
      // 卡片从这张图里拿走了（布局里没它），成员关系还挂着这张图的名
      delete doc.layout.nodes[card];
      doc.graph.nodes.find((n) => n.id === card).views = doc.graph.nodes
        .find((n) => n.id === card)
        .views.filter((v) => v !== "journey-s3");
    }),
  };
  for (const [name, doc] of Object.entries(bad)) {
    const mine = validateDiagram(doc).map(String).join(" | "),
      cli = cliValidateView(doc.graph, (({ graph, ...v }) => v)(doc))
        .map(String)
        .join(" | ");
    assert(
      mine && cli,
      name + "：两套校验有一套没报（原型：" + mine + "；转换：" + cli + "）",
    );
  }
  assert.deepEqual(both(s3), [], "原样不该报");
  // 别图的成员关系（S4 的）在 S3 的网里，S3 的校验不管它
  const foreign = tweak((doc) =>
    doc.graph.edges.push({
      ...doc.graph.edges.find((e) => e.id === eid),
      id: "journey-s4:" + card + ":exec",
    }),
  );
  assert.deepEqual(both(foreign), [], "别的图的成员关系不该按这张图的算");
  // 显式改分区：卡片真挪进了目标分区，执行关系只有一条、从新分区的实体出发；轻拖 1 px 不跳回去
  const moved = setZone(s3, card, other);
  assert.deepEqual(
    [
      moved.layout.nodes[card].zone,
      inside(moved, card, other),
      laneOf(moved, card),
    ],
    [other, true, s3.layout.zones[other].entity],
  );
  assert.deepEqual(
    [
      relation(moved.graph, eid).from,
      moved.graph.edges.filter(
        (e) =>
          e.id.startsWith("journey-s3:") &&
          e.id.endsWith(":exec") &&
          e.to === card,
      ).length,
    ],
    [s3.layout.zones[other].entity, 1],
  );
  assert.deepEqual(both(moved), []);
  const nudged = moveNode(moved, card, 1, 0);
  assert.deepEqual(
    [nudged.layout.nodes[card].zone, relation(nudged.graph, eid).from],
    [other, s3.layout.zones[other].entity],
    "轻拖 1 px 跳回原分区了",
  );
  assert.deepEqual(both(nudged), []);
  // 移动后撤销（撤销栈在界面里，浏览器检查按撤销键验原坐标；这里把分区改回去）：回到原分区、原执行者，坐标仍在原分区里
  const undone = setZone(nudged, card, z0);
  assert.deepEqual(
    [
      undone.layout.nodes[card].zone,
      inside(undone, card, z0),
      relation(undone.graph, eid).from,
      laneOf(undone, card),
    ],
    [z0, true, s3.layout.zones[z0].entity, s3.layout.zones[z0].entity],
  );
  assert.deepEqual(both(undone), []);
  // 3. 从任何视图进入都删不了派生关系；手工的同名「执行」能改能删（按 id 的来源认，不按标签猜）
  const dep = load("ict-deployment");
  const fromOther = removeEdge(dep, eid);
  assert.equal(fromOther, dep, "在部署图里删 S3 的执行关系：什么都没动");
  assert(relation(fromOther.graph, eid), "关系还在");
  const hand = connectNodes(s3, "e-exec", "academy-api", card, { draw: false });
  const renamed = updateEdge(hand, "e-exec", { label: "执行" });
  assert.equal(
    relation(renamed.graph, "e-exec").label,
    "执行",
    "手工的「执行」能改名",
  );
  assert.equal(
    relation(renamed.graph, eid).label,
    "执行",
    "派生的那条没被带上",
  );
  const cut = removeEdge(renamed, "e-exec");
  assert(
    !relation(cut.graph, "e-exec") && relation(cut.graph, eid),
    "手工的能删，派生的还在",
  );
  assert.deepEqual(both(cut), []);
  // 4. 「画到本图」再拖出分区：执行关系没了，布局里那条线跟着没（不留孤立连线）；部署图里局部 id 不同的 service 同样
  for (const [view, id] of [
    ["ict-deployment", "academy-api"],
    ["ict-development", "academy-api"],
    ["journey-s3", card],
  ]) {
    const doc = docs[view];
    if (!laneOf(doc, id)) continue;
    const mine = view + ":" + id + ":exec";
    const drawn = drawEdge(doc, mine);
    assert(drawn.layout.edges[mine], mine + " 没画到本图");
    const out = setZone(drawn, id, null);
    assert(
      !relation(out.graph, mine) && !out.layout.edges[mine],
      mine +
        " 拖出分区后留下了" +
        (relation(out.graph, mine) ? "关系" : "孤立连线"),
    );
    assert.deepEqual(both(out), [], view + " 拖出分区后校验报错");
  }
  // 5. 移出最后一张图仍可找回：s3-fail 只在 S3 里，移出后网里还有、搜索能找到；放回原位，执行关系按摆放补回来
  const only = graphFile.nodes.find(
    (n) =>
      [...new Set([...(n.views ?? []), ...(n.lanes ?? [])])].join() ===
        "journey-s3" && n.id !== card,
  );
  assert(only, "找不到只在 S3 里的卡片");
  const gone = removeNode(s3, only.id);
  assert.deepEqual(
    [
      entity(gone.graph, only.id).views,
      !!relation(gone.graph, "journey-s3:" + only.id + ":exec"),
      !!gone.layout.nodes[only.id],
    ],
    [[], false, false],
  );
  assert(
    gone.graph.nodes.some((n) => n.id === only.id),
    "实体还在网里",
  );
  assert.deepEqual(both(gone), []);
  const back = placeNode(
    gone,
    only.id,
    s3.layout.nodes[only.id].x,
    s3.layout.nodes[only.id].y,
  );
  assert.deepEqual(
    [
      entity(back.graph, only.id).views,
      laneOf(back, only.id),
      relation(back.graph, "journey-s3:" + only.id + ":exec")?.from,
    ],
    [["journey-s3"], laneOf(s3, only.id), laneOf(s3, only.id)],
    "放回原位，执行关系没补回来",
  );
  assert.deepEqual(both(back), []);
  // 6. 同一事实画在两张图里：关系只有一个（声明在映射 edges 里），两张图各画各的布局；标签共用一个，没写字的那张不抹掉；虚线各图按自己的画法
  const profile = relation(graphFile, "ict-deployment:profile"),
    pick = relation(graphFile, "journey-s3:arrow-s3-pick--s3-click");
  assert.deepEqual(
    [profile.from, profile.to, profile.label, profile.dashed, profile.views],
    [
      "academy-api",
      "user-center",
      "查询学院角色",
      true,
      ["ict-process", "ict-deployment"],
    ],
  );
  assert.deepEqual(
    [
      pick.views,
      docs["ict-scenario"].layout.edges[pick.id].dashed,
      docs["journey-s3"].layout.edges[pick.id].dashed,
    ],
    [["ict-scenario", "journey-s3"], false, undefined],
  );
  assert(
    !relation(graphFile, "ict-process:role") &&
      !relation(graphFile, "ict-scenario:S3-edge1"),
    "旧的两条并进去了",
  );
  const dash = (doc, id) =>
    diagramLayout(doc, [], {}).links.find((l) => l.id === id)?.dashed;
  assert.deepEqual(
    [
      dash(docs["ict-process"], profile.id),
      dash(docs["ict-deployment"], profile.id),
    ],
    [false, true],
    "进程图画实线、部署图画虚线",
  );
  const ticked = updateEdge(docs["ict-process"], profile.id, { dashed: true });
  assert.deepEqual(
    [
      dash(ticked, profile.id),
      relation(ticked.graph, profile.id).dashed,
      dash(docs["ict-deployment"], profile.id),
    ],
    [true, true, true],
    "进程图勾虚线：本图变了，关系和部署图不变",
  );
  assert.deepEqual(both(ticked), []);
  const plain = updateEdge(
    docs["ict-deployment"],
    "ict-deployment:store-data",
    { dashed: true },
  );
  assert.deepEqual(
    [
      relation(plain.graph, "ict-deployment:store-data").dashed,
      "dashed" in plain.layout.edges["ict-deployment:store-data"],
    ],
    [true, false],
    "只画在一张图里的关系：直接改关系，布局里不留画法",
  );
  // 同一对实体在别的图里是不同的事实：进程图的 12 条往返消息、场景图自己的顺序线，都还是各自的关系，没被并掉
  const pairs = new Map();
  for (const e of graphFile.edges) {
    if (e.id.endsWith(":exec")) continue;
    const k = e.from + " → " + e.to;
    pairs.set(k, [...(pairs.get(k) ?? []), e]);
  }
  const many = [...pairs.values()].filter((es) => es.length > 1);
  assert.equal(many.length, 4, "同一对实体多条关系的组数变了");
  assert(
    many.every(
      (es) =>
        es.length === 3 &&
        es.every((e) => e.views.join() === "ict-process" && e.label),
    ),
    "剩下的多条约是进程图里带字的往返消息",
  );
  assert(
    relation(graphFile, "ict-scenario:S3-edge2") &&
      !relation(graphFile, "journey-s3:arrow-s3-click--s3-create"),
    "场景图压缩步骤的顺序线不等于旅程里的某条箭头，各自留着",
  );
  // 连线时先给复用：两头已有关系时，候选就是这些已有的（界面按它弹「画到本图 / 另建」）
  assert.deepEqual(
    relationsBetween(graphFile, "academy-api", "user-center").map((e) => e.id),
    [profile.id],
  );
  assert.deepEqual(
    relationsBetween(graphFile, "academy-web", "two-level-gateway").length,
    3,
    "真实平行的几条都在候选里，另建还能再建",
  );
  assert.deepEqual(
    relationsEitherWay(graphFile, "s3-create", "academy-api").map((e) => e.id),
    [eid],
    "点反了顺序也认得出已有的",
  );
  // 7. 重导不丢不串：手工关系和图稿箭头两端相同（平行的另一条）、手工的「执行」和成员关系两端相同，带着属性；图稿没变重转，都原样在，
  //    属性不串到图稿那条上；转第二遍一个字节不差
  const dir = mkdtempSync(join(tmpdir(), "atlas-r9-"));
  cpSync(new URL("./public/diagrams/", import.meta.url), dir, {
    recursive: true,
  });
  const idx = JSON.parse(readFileSync(join(dir, "index.json"), "utf8"));
  let g = JSON.parse(readFileSync(join(dir, "graph.json"), "utf8"));
  const view0 = JSON.parse(readFileSync(join(dir, "journey-s3.json"), "utf8"));
  g.edges.push(
    {
      id: "e-hand",
      from: "s3-pick",
      to: "s3-click",
      label: "重试",
      dashed: true,
      bidirectional: false,
      arrow: true,
      unresolved: false,
      props: { 备注: "人工补的" },
      views: ["journey-s3"],
      origin: "edit",
    },
    {
      id: "e-exec",
      from: "academy-api",
      to: card,
      label: "执行",
      dashed: false,
      bidirectional: false,
      arrow: true,
      unresolved: false,
      props: { 备注: "人工的执行" },
      views: [],
      origin: "edit",
    },
  );
  view0.layout.edges["e-hand"] = {
    from: { side: "top", t: 0.5 },
    to: { side: "top", t: 0.5 },
    straight: true,
    via: [],
    stroke: "#50647B",
    width: 2,
  };
  const file = resolve(
    new URL("./public/diagrams/", import.meta.url).pathname,
    "../../../../ict-academy-4plus1/journeys/S3 教师开班 用户旅程.excalidraw",
  );
  const mapping = JSON.parse(
    readFileSync(file.replace(/\.excalidraw$/, ".mapping.json"), "utf8"),
  );
  const model = skill.convert(JSON.parse(readFileSync(file, "utf8")), {
    mapping,
  });
  const order = idx.diagrams.map((d) => d.id);
  const once = skill.buildGraph({
    graph: g,
    previous: view0,
    id: "journey-s3",
    model: model.model,
    layout: model.layout,
    mapping,
    order,
    revision: view0.source.revision,
    reused: skill.reusedEdges(idx, dir, {
      id: "journey-s3",
      edges: mapping.edges,
    }),
  });
  assert.deepEqual(once.review.errors, []);
  const hand2 = relation(once.graph, "e-hand"),
    exec2 = relation(once.graph, "e-exec");
  assert.deepEqual(
    [hand2.label, hand2.dashed, hand2.props, hand2.views],
    ["重试", true, { 备注: "人工补的" }, ["journey-s3"]],
    "平行的人工关系丢了或变了",
  );
  assert.deepEqual(
    [exec2.label, exec2.props, exec2.views],
    ["执行", { 备注: "人工的执行" }, []],
    "人工的执行关系丢了或变了",
  );
  assert.deepEqual(
    [
      relation(once.graph, pick.id).props,
      relation(once.graph, eid).props,
      relation(once.graph, pick.id).views,
      once.view.layout.edges["e-hand"],
    ],
    [{}, {}, ["ict-scenario", "journey-s3"], view0.layout.edges["e-hand"]],
    "属性串到图稿那条上了，或布局丢了",
  );
  const view1 = {
    schema: "atlas-view/1",
    id: "journey-s3",
    title: "t",
    view: "journey",
    group: "g",
    size: { width: 1000, height: 800 },
    source: view0.source,
    ...once.view,
  };
  assert.deepEqual(
    [skill.validateGraph(once.graph), cliValidateView(once.graph, view1)],
    [[], []],
  );
  const twice = skill.buildGraph({
    graph: once.graph,
    previous: view1,
    id: "journey-s3",
    model: model.model,
    layout: model.layout,
    mapping,
    order,
    revision: view0.source.revision,
    reused: skill.reusedEdges(idx, dir, {
      id: "journey-s3",
      edges: mapping.edges,
    }),
  });
  assert.equal(
    JSON.stringify(twice.graph),
    JSON.stringify(once.graph),
    "转第二遍网变了",
  );
  assert.equal(
    JSON.stringify(twice.view.layout),
    JSON.stringify(once.view.layout),
    "转第二遍布局变了",
  );
  assert.deepEqual(twice.review.errors, []);
  rmSync(dir, { recursive: true, force: true });
  console.log(
    "第 9 轮检查通过：" +
      members +
      " 个成员各有且只有一条本图的执行关系（" +
      diffIds +
      " 个局部 id ≠ 实体 id）· 缺边 / 错人 / 重复 / 跨图 / 显式改分区两套校验都拦 · 改分区后坐标进分区、1 px 不跳回、撤销回原样 · 跨图删除不动 · 「画到本图」再拖出分区不留孤立线 · 移出最后一张图能放回并补上执行关系 · 2 处同一事实并成 1 条关系（虚线各图自记），4 组 12 条往返消息保持平行 · 手工关系与属性重导不丢不串、二遍字节一致",
  );
}
assert.equal(
  Object.values(nodes).filter((n) => n.graph).length,
  graphFile.nodes.length,
);
console.log(
  diagrams.length +
    " 张架构图的数据、绘制、编辑和跨视图检查通过（网里 " +
    graphFile.nodes.length +
    " 个实体 · " +
    graphFile.edges.length +
    " 条关系）",
);

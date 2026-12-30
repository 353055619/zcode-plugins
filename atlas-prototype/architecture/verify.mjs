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
import { readFileSync } from "node:fs";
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
  key,
  moveNode,
  pickEdge,
  placeNode,
  prune,
  register,
  removeEdge,
  removeNode,
  setCatalog,
  undrawEdge,
  updateNode,
  validateDiagram,
} from "./diagram.js";
import { entity, isZoneRef, relation, relationsOf, validateGraph, zoneIdOf } from "./graph.js";
const diagramsDir = new URL("./public/diagrams/", import.meta.url);
const { diagrams } = JSON.parse(readFileSync(new URL("index.json", diagramsDir), "utf8"));
assert(diagrams.length, "public/diagrams/index.json 里没有图");
const graphFile = JSON.parse(readFileSync(new URL("graph.json", diagramsDir), "utf8"));
assert.deepEqual(validateGraph(graphFile), [], "graph.json");
setCatalog(diagrams.map((d) => d.id));
// 视图文件 + 网 = 原型打开这张图时用的 doc
const docs = {};
diagrams.forEach((entry, index) => {
  const view = JSON.parse(readFileSync(new URL(entry.file, diagramsDir), "utf8"));
  assert.equal(view.id, entry.id);
  assert.equal(view.schema, "atlas-view/1", entry.id);
  const doc = (docs[entry.id] = { ...view, graph: graphFile });
  assert.deepEqual(validateDiagram(doc), [], entry.id);
  register(doc, index);
  const board = diagramLayout(doc, [], {}),
    placed = Object.keys(view.layout.nodes),
    ref = (r) => (isZoneRef(r) ? "z:" + zoneIdOf(r) : key(r));
  assert.equal(board.cards.length, placed.length, entry.id);
  assert.equal(board.map.size, placed.length + Object.keys(view.layout.zones).length, entry.id);
  for (const [eid] of Object.entries(view.layout.edges)) {
    const e = relation(doc.graph, eid);
    assert(board.map.has(ref(e.from)) && board.map.has(ref(e.to)), eid);
    assert(edgePoints(doc, e).length >= 2, eid + " 没有可画的折线");
  }
  for (const gid of placed) assert.equal(nodes[key(gid)].name, entity(doc.graph, gid).name, gid);
  // 选中一个有出边的节点：相邻节点保留，其余变淡
  const hub = placed.find((id) => Object.keys(view.layout.edges).some((eid) => relation(doc.graph, eid).from === id));
  assert(hub, entry.id + " 没有带出边的节点");
  const focused = diagramLayout(doc, [key(hub)], {});
  assert(focused.cards.some((c) => c.hit && c.id !== key(hub)), entry.id);
  assert(focused.cards.some((c) => !c.hit), entry.id);
  assert(focused.links.some((l) => l.live) && focused.links.some((l) => !l.live), entry.id);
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
  edited = connectNodes(addNode(edited, "n-test", 100, 100, "测试"), "e-test", hub, "n-test");
  assert.deepEqual(validateDiagram(edited), [], entry.id);
  edited = removeNode(edited, "n-test");
  assert(!edited.graph.edges.some((e) => e.id === "e-test") && !edited.graph.nodes.some((n) => n.id === "n-test"), "原型新增的实体移出后删掉");
  assert.deepEqual(validateDiagram(edited), [], entry.id);
});
// 跨视图：挑一个至少出现在三个视图里的实体
const shared = graphFile.nodes.filter((n) => n.views.length >= 3).sort((a, b) => b.views.length - a.views.length)[0];
assert(shared, "没有跨视图的实体");
const [first, ...others] = shared.views;
const firstDoc = docs[first];
// 在第一个视图里改名，其他视图画出来的卡片跟着变
const renamed = updateNode(firstDoc, shared.id, { name: "改名测试" });
for (const v of shared.views)
  assert.equal(
    diagramLayout({ ...docs[v], graph: renamed.graph }, [], {}).cards.find((c) => c.node === shared.id).title,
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
)[0] ?? [others[0], Object.keys(firstDoc.layout.nodes).find((id) => id !== shared.id)];
const [second, mate] = pair;
const linked = connectNodes(firstDoc, "e-cross", shared.id, mate);
assert(relationsOf(linked.graph, shared.id).some((e) => e.id === "e-cross"));
const secondDoc = { ...docs[second], graph: linked.graph };
assert(!secondDoc.layout.edges["e-cross"], "另一个视图里默认不画");
const both = !!(docs[second].layout.nodes[mate] && docs[second].layout.nodes[shared.id]);
const drawn = drawEdge(secondDoc, "e-cross");
assert.equal(!!drawn.layout.edges["e-cross"], both, "两端都在才画得出来");
assert(both, "测试数据里应该有一个两端都在两个视图里的实体对");
if (both) {
  assert.deepEqual(validateDiagram(drawn), [], second);
  assert.equal(diagramLayout(drawn, [], {}).links.filter((l) => l.id === "e-cross").length, 1);
  const cleared = undrawEdge(drawn, "e-cross");
  assert(!cleared.layout.edges["e-cross"] && relation(cleared.graph, "e-cross"), "移除后关系还在网里");
}
// 把别的视图里的实体放到这个视图里，再删掉实体：网里、各视图布局里都不剩
const foreign = graphFile.nodes.find((n) => n.views.length && !n.views.includes(first) && !n.lanes?.length);
const placedDoc = placeNode(firstDoc, foreign.id, 400, 400);
assert(placedDoc.layout.nodes[foreign.id] && entity(placedDoc.graph, foreign.id).views.includes(first));
const deleted = deleteEntity(placedDoc, foreign.id);
assert(!entity(deleted.graph, foreign.id) && deleted.graph.edges.every((e) => e.from !== foreign.id && e.to !== foreign.id));
for (const v of foreign.views) assert(!prune(deleted.graph, docs[v].layout).nodes[foreign.id], v);
// 删掉绑定了泳道的实体：旅程图里那条泳道要解绑，图照样合格、打得开
const lane = graphFile.nodes.find((n) => n.lanes?.length && n.views.length);
assert(lane, "没有既是泳道又出现在别的视图里的实体");
const laneView = lane.lanes[0];
const laneZone = Object.entries(docs[laneView].layout.zones).find(([, z]) => z.entity === lane.id);
assert(laneZone, laneView + " 里没有绑定 " + lane.id + " 的泳道");
const laneDeleted = deleteEntity(docs[lane.views[0]], lane.id);
const laneLayout = prune(laneDeleted.graph, docs[laneView].layout);
assert(laneLayout.zones[laneZone[0]].entity === undefined, "泳道还绑在已经删掉的实体上");
assert.deepEqual(validateDiagram({ ...docs[laneView], layout: laneLayout, graph: laneDeleted.graph }), [], laneView);
// 在旅程图里选中泳道实体：它没有卡片，靠没画出来的「执行」关系点亮它执行的步骤，别的步骤变淡
const laneDoc = docs[laneView];
const laneBoard = diagramLayout(laneDoc, [key(lane.id)], {});
const laneEdges = relationsOf(laneDoc.graph, lane.id);
assert(laneEdges.some((e) => !laneDoc.layout.edges[e.id]), "泳道实体应该有没画出来的「执行」关系");
assert(laneBoard.cards.some((c) => c.hit) && laneBoard.cards.some((c) => !c.hit), laneView);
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
// 注册表里每个实体只登记一次
assert.equal(Object.values(nodes).filter((n) => n.graph === shared.id).length, 1);
assert.equal(Object.values(nodes).filter((n) => n.graph).length, graphFile.nodes.length);
console.log(diagrams.length + " 张架构图的数据、绘制、编辑和跨视图检查通过（网里 " + graphFile.nodes.length + " 个实体 · " + graphFile.edges.length + " 条关系）");

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  anchorAt,
  applyBundle,
  buildGraph,
  convert,
  inferKind,
  validateGraph,
  validateView,
} from "./convert.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const diagrams = resolve(here, "../../../../ict-academy-4plus1/diagrams");
const load = (name) =>
  JSON.parse(readFileSync(join(diagrams, name + ".excalidraw"), "utf8"));
const mapping = (name) =>
  JSON.parse(readFileSync(join(diagrams, name + ".mapping.json"), "utf8"));
const edge = (doc, id) => doc.model.edges.find((e) => e.id === id);
const node = (doc, id) => doc.model.nodes.find((n) => n.id === id);
// 按 main() 的方式把单张图的转换结果并进网、拼成视图，再跑网和视图的校验；返回错误列表
const valid = (id, result) => {
  const built = buildGraph({ id, model: result.model, layout: result.layout, order: [id] });
  return [...validateGraph(built.graph), ...validateView(built.graph, asView(id, built))];
};
const asView = (id, built) => ({ schema: "atlas-view/1", id, title: id, size: { width: 1000, height: 800 }, ...built.view });


// 构造最小可用的 Excalidraw 元素
let seed = 0;
function el(type, id, x, y, width, height, extra = {}) {
  seed++;
  return {
    id,
    type,
    x,
    y,
    width,
    height,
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
    seed,
    versionNonce: 0,
    isDeleted: false,
    boundElements: null,
    updated: 1,
    link: null,
    locked: false,
    version: 1,
    ...(type === "text"
      ? { fontSize: 20, fontFamily: 2, text: id, textAlign: "left", verticalAlign: "top", lineHeight: 1.15, originalText: id, containerId: null, autoResize: true }
      : {}),
    ...(type === "arrow" || type === "line"
      ? { points: [[0, 0], [width, height]], startArrowhead: null, endArrowhead: type === "arrow" ? "arrow" : null, startBinding: null, endBinding: null, elbowed: false }
      : {}),
    ...extra,
  };
}
const arrow = (id, x1, y1, x2, y2, extra = {}) =>
  el("arrow", id, x1, y1, x2 - x1, y2 - y1, {
    points: [[0, 0], [x2 - x1, y2 - y1]],
    ...extra,
  });
const box = (id, x, y, w, h, label, extra = {}) => [
  el("rectangle", id, x, y, w, h, extra),
  el("text", id + "-label", x + 10, y + h / 2 - 10, 80, 20, { text: label }),
];

test("部署图：16 个节点、6 个分区、14 条连线全部接上", () => {
  const doc = convert(load("04 部署视图"), {});
  assert.equal(doc.model.nodes.length, 16);
  assert.equal(doc.model.zones.length, 6);
  assert.equal(doc.model.edges.length, 14);
  assert.deepEqual(doc.review.unresolved, []);
  assert.equal(edge(doc, "web-request").from, "browser");
  assert.equal(edge(doc, "web-request").to, "front-alb");
  assert.equal(edge(doc, "web-request").label, "页面");
  assert.equal(edge(doc, "publish").dashed, true);
  assert.deepEqual([edge(doc, "profile").from, edge(doc, "profile").to], ["service", "identity"]);
  // 带拐点的箭头保留中间点，直箭头不保留
  assert.equal(doc.layout.edges["intranet-request"].straight, false);
  assert.equal(doc.layout.edges["intranet-request"].via.length, 2);
  assert.equal(doc.layout.edges["web-request"].straight, true);
  assert.deepEqual(doc.layout.edges["web-request"].from, { side: "bottom", t: 0.169 });
  assert.deepEqual(doc.layout.edges["web-request"].to, { side: "top", t: 0.5 });
  assert.equal(node(doc, "front-alb").zone, "access");
  assert.equal(node(doc, "operator").zone, null);
  assert.equal(doc.model.zones.find((z) => z.id === "access").name, "接入层");
  assert.equal(doc.meta.title, "部署视图");
  assert.equal(doc.meta.subtitle, "前端资源与后端 API 分路");
  assert.deepEqual(valid("ict-deployment", doc), []);
});

test("部署图：映射文件覆盖端点、标签和忽略项", () => {
  const doc = convert(load("04 部署视图"), { mapping: mapping("04 部署视图") });
  assert.equal(doc.model.edges.length, 14);
  assert.equal(edge(doc, "private-route").label, "内网");
  assert.deepEqual([edge(doc, "intranet-request").from, edge(doc, "intranet-request").to], ["operator", "front-alb"]);
  // 映射把页眉页脚的装饰元素整个忽略，说明文字随之减少
  const plain = convert(load("04 部署视图"), {}).layout.notes.length;
  assert.ok(doc.layout.notes.length < plain);
  assert.equal(node(doc, "operator").zone, null);
  assert.equal(doc.review.unresolved.length, 0);
});

test("进程图：消息箭头通过生命线接到参与方", () => {
  const doc = convert(load("02 进程视图"), {});
  assert.equal(doc.layout.stems.length, 5);
  assert.equal(doc.model.nodes.length, 5);
  assert.equal(doc.model.edges.length, 18);
  assert.deepEqual(doc.review.unresolved, []);
  assert.deepEqual([edge(doc, "get").from, edge(doc, "get").to], ["actor0", "actor1"]);
  assert.equal(edge(doc, "get").label, "请求学院首页");
  assert.equal(edge(doc, "js").dashed, true);
  assert.equal(edge(doc, "js").label, "返回 HTML 与脚本");
  // 走生命线的箭头要经过原来的两个端点，不能画成两个方块之间的直线
  const layout = doc.layout.edges.get;
  assert.equal(layout.straight, false);
  assert.deepEqual(layout.via.map((v) => v.end), ["from", "to"]);
  // 阶段底色带是分区，标题是带自己的名字，不是带里的消息标签
  assert.deepEqual(doc.model.zones.map((z) => z.name), ["加载", "并行", "按需登录", "权限校验"]);
  assert.deepEqual(valid("ict-process", doc), []);
});

test("开发图：容器标题条并进分区，从分区看出去的箭头接在分区上", () => {
  const doc = convert(load("03 开发视图"), {});
  assert.deepEqual(doc.model.zones.map((z) => z.name), ["academy-web", "academy-contracts", "academy-server"]);
  assert.ok(!node(doc, "repo-name-0"), "标题条不再单独成为节点");
  assert.equal(node(doc, "page").zone, "repo-0");
  assert.equal(edge(doc, "build-0").from, "repo-0");
  assert.equal(edge(doc, "build-0").to, "artifact-0");
  assert.equal(edge(doc, "build-0").unresolved, false);
  assert.deepEqual(doc.review.zoneEnds, ["build-0：起点接在分区 repo-0", "build-1：起点接在分区 repo-1", "build-2：起点接在分区 repo-2"]);
  assert.equal(edge(doc, "web-ref").label, "依赖");
  assert.deepEqual(valid("ict-development", doc), []);
});

test("逻辑图和场景图：全部连线可解析", () => {
  const logical = convert(load("01 逻辑视图"), {});
  assert.equal(logical.model.nodes.length, 13);
  assert.equal(logical.model.edges.length, 8);
  assert.equal(logical.model.edges.filter((e) => e.label).length, 8);
  assert.equal(logical.model.edges[0].label, "审核通过");
  assert.deepEqual(valid("ict-logical", logical), []);
  const scenario = convert(load("05 场景视图"), {});
  assert.equal(scenario.model.nodes.length, 25);
  assert.equal(scenario.model.edges.length, 15);
  assert.deepEqual(scenario.review.unresolved, []);
  assert.equal(node(scenario, "S1-index").name, "S1");
  assert.deepEqual(valid("ict-scenario", scenario), []);
});

test("用户旅程图：五张泳道图连同映射文件一起转，骑线标签挂到线上，白底不成节点", () => {
  const journeys = resolve(diagrams, "../journeys");
  const name = (id) => "S" + id + " " + ["旧链接访问", "申请入驻", "教师开班", "入班学习", "身份查询超时"][id - 1] + " 用户旅程";
  const read = (file) => JSON.parse(readFileSync(join(journeys, file), "utf8"));
  const journey = (id) => convert(read(name(id) + ".excalidraw"), { mapping: read(name(id) + ".mapping.json") });
  const expected = { 1: [7, 6, 3], 2: [7, 7, 2], 3: [9, 8, 1], 4: [7, 6, 1], 5: [10, 9, 4] };
  for (const id of [1, 2, 3, 4, 5]) {
    const scene = read(name(id) + ".excalidraw");
    const map = read(name(id) + ".mapping.json");
    const doc = convert(scene, { mapping: map });
    const [nodes, edges, labels] = expected[id];
    assert.equal(doc.model.nodes.length, nodes, "S" + id + " 节点数");
    assert.equal(doc.model.edges.length, edges, "S" + id + " 连线数");
    assert.equal(doc.model.edges.filter((e) => e.label).length, labels, "S" + id + " 标签数");
    assert.deepEqual(doc.review.unresolved, [], "S" + id);
    assert.deepEqual(doc.review.unnamed, [], "S" + id);
    // 映射里指定的标签都落在对应的连线上，白底和标签文字都不再单独出现
    for (const [arrow, text] of Object.entries(map.edgeLabels)) {
      assert.equal(edge(doc, arrow).label, scene.elements.find((e) => e.id === text).text);
      assert.ok(!node(doc, arrow + "-bg"), arrow + "-bg 不该是节点");
      assert.ok(!doc.layout.notes.some((n) => n.id === text), text + " 不该是说明文字");
    }
    assert.deepEqual(valid("journey-s" + id, doc), []);
  }
  const s1 = journey(1);
  // 步骤在网里都是"步骤"类型，执行者靠泳道绑定的实体和「执行」关系表达
  assert.equal(node(s1, "s1-open").kind, "step");
  assert.equal(node(s1, "s1-parse").kind, "step");
  assert.equal(node(s1, "s1-parse").zone, "lane-1");
  assert.equal(node(s1, "s1-contest").name, "大赛链接 → 赛事页面");
  assert.equal(s1.layout.nodes["s1-contest"].dashed, true);
  assert.equal(edge(s1, "arrow-3").dashed, true);
  assert.equal(edge(s1, "arrow-3").label, "大赛链接");
  // 先竖后横的连线：从卡片底边出发，拐一次弯从左边进入目标
  assert.deepEqual(s1.layout.edges["arrow-3"].from, { side: "bottom", t: 0.5 });
  assert.deepEqual(s1.layout.edges["arrow-3"].to, { side: "left", t: 0.5 });
});

test("骑在箭头中间的白底标签：白底算标签底，文字挂到这条箭头上", () => {
  const scene = {
    elements: [
      ...box("a", 100, 0, 100, 60, "A"),
      ...box("b", 100, 200, 100, 60, "B"),
      arrow("go", 150, 60, 150, 200),
      el("rectangle", "patch", 120, 118, 60, 24, { strokeColor: "transparent", backgroundColor: "#ffffff" }),
      el("text", "patch-label", 126, 119, 48, 22, { text: "等待" }),
    ],
  };
  const doc = convert(scene, {});
  assert.deepEqual(doc.model.nodes.map((n) => n.id).sort(), ["a", "b"]);
  assert.deepEqual(doc.review.unnamed, []);
  assert.equal(edge(doc, "go").label, "等待");
  assert.equal(doc.layout.edges.go.label.w, 48);
});

test("端点落在两个图形正中间时标记待确认，而不是猜一个", () => {
  const scene = {
    elements: [
      ...box("a", 0, 0, 100, 60, "A"),
      ...box("b", 0, 100, 100, 60, "B"),
      arrow("mid", 50, 60, 50, 80),
      arrow("far", 100, 30, 260, 30),
    ],
  };
  const doc = convert(scene, {});
  assert.equal(edge(doc, "mid").unresolved, true);
  assert.match(edge(doc, "mid").note, /几个图形之间/);
  assert.equal(doc.review.unresolved[0].candidates.length, 2);
  // 端点悬在空白处：也标记待确认，并保留原始折线供原型画出来
  assert.equal(edge(doc, "far").unresolved, true);
  assert.match(edge(doc, "far").note, /附近没有图形/);
  assert.equal(doc.layout.edges.far.points.length, 2);
  assert.equal(doc.model.nodes.length, 2);
});

test("箭头两端落在同一个图形上时标记待确认", () => {
  const scene = { elements: [...box("a", 0, 0, 300, 100, "A"), arrow("loop", 60, 50, 200, 50)] };
  const doc = convert(scene, {});
  assert.equal(edge(doc, "loop").unresolved, true);
  assert.match(edge(doc, "loop").note, /同一个图形/);
});

test("贴在箭头旁边的透明矮条是标签底，深色徽标则是节点", () => {
  const scene = {
    elements: [
      ...box("a", 0, 0, 100, 60, "A"),
      ...box("b", 300, 0, 100, 60, "B"),
      arrow("go", 100, 30, 300, 30),
      el("rectangle", "patch", 170, 5, 60, 20, { strokeColor: "transparent", backgroundColor: "#F4F7FA" }),
      el("text", "patch-label", 176, 6, 48, 18, { text: "请求" }),
      el("rectangle", "badge", 0, 200, 50, 30, { strokeColor: "transparent", backgroundColor: "#18334F" }),
      el("text", "badge-label", 12, 205, 26, 20, { text: "S1" }),
    ],
  };
  const doc = convert(scene, {});
  assert.deepEqual(doc.model.nodes.map((n) => n.id).sort(), ["a", "b", "badge"]);
  assert.equal(edge(doc, "go").label, "请求");
  assert.equal(node(doc, "badge").name, "S1");
});

test("原生绑定的箭头直接采用绑定，端点在图形内部时沿方向找到离开的边", () => {
  const scene = {
    elements: [
      ...box("a", 0, 0, 100, 100, "A"),
      ...box("b", 300, 0, 100, 100, "B"),
      arrow("bound", 50, 50, 300, 50, {
        startBinding: { elementId: "a", focus: 0, gap: 4 },
        endBinding: { elementId: "b", focus: 0, gap: 4 },
      }),
    ],
  };
  const doc = convert(scene, {});
  assert.deepEqual([edge(doc, "bound").from, edge(doc, "bound").to], ["a", "b"]);
  assert.deepEqual(doc.layout.edges.bound.from, { side: "right", t: 0.5 });
  assert.deepEqual(anchorAt({ x: 0, y: 0, w: 100, h: 100, right: 100, bottom: 100 }, { x: 50, y: 50 }, { x: 0, y: 1 }), { side: "bottom", t: 0.5 });
});

test("分区顶上几乎同宽的标题条并进分区标题", () => {
  const scene = {
    elements: [
      el("rectangle", "zone", 0, 0, 400, 200, { strokeColor: "#9AAEBF" }),
      el("rectangle", "bar", 2, 2, 396, 30, {}),
      el("text", "bar-label", 20, 6, 120, 20, { text: "academy-web" }),
      ...box("inner", 20, 60, 200, 60, "页面"),
    ],
  };
  const doc = convert(scene, {});
  assert.equal(doc.model.zones.length, 1);
  assert.equal(doc.model.zones[0].name, "academy-web");
  assert.deepEqual(doc.model.nodes.map((n) => n.id), ["inner"]);
  assert.equal(node(doc, "inner").zone, "zone");
  assert.deepEqual(doc.review.titleBars, ["bar → zone"]);
});

test("类型推断先看名称再看说明", () => {
  assert.equal(inferKind("DMZ WCM", "前端静态包与页面"), "cms");
  assert.equal(inferKind("前端静态包", "发布到 WCM"), "artifact");
  assert.equal(inferKind("Academy DB", "业务数据"), "database");
  assert.equal(inferKind("前端 ALB", "静态页面与资源"), "loadBalancer");
  assert.equal(inferKind("未知方块", "说明"), "node");
});

test("校验能抓住坏数据", () => {
  const graph = {
    schema: "atlas-graph/1",
    nodes: [{ id: "a", name: "", kind: "node", props: {}, views: ["v"] }],
    edges: [
      { id: "e", from: "a", to: "nope", label: "", views: ["v"] },
      { id: "e2", from: "a", to: "a", label: "", views: ["v"] },
    ],
  };
  const view = {
    schema: "atlas-view/1",
    id: "Bad Id",
    title: "",
    layout: {
      zones: { z: { entity: "ghost" } },
      nodes: { a: { x: 0, y: 0, w: 0, h: 0 }, ghost: { x: 0, y: 0, w: 1, h: 1 } },
      edges: { e: { from: { side: "right", t: 0.5 } }, other: {} },
      stems: [{ node: "none" }],
    },
    size: { width: 0, height: 0 },
  };
  const errors = [...validateGraph(graph), ...validateView(graph, view)];
  assert.ok(errors.some((e) => /id 只能用/.test(e)), errors.join("；"));
  assert.ok(errors.some((e) => /title/.test(e)));
  assert.ok(errors.some((e) => /size/.test(e)));
  assert.ok(errors.some((e) => /实体 a 没有名称/.test(e)));
  assert.ok(errors.some((e) => /关系 e 的端点 nope 不是实体/.test(e)));
  assert.ok(errors.some((e) => /关系 e2 两端是同一个实体/.test(e)));
  assert.ok(errors.some((e) => /布局里的节点 ghost 不在网里/.test(e)));
  assert.ok(errors.some((e) => /分区 z 绑定的实体 ghost 不在网里/.test(e)));
  assert.ok(errors.some((e) => /布局里的连线 other 没有对应关系/.test(e)));
  assert.ok(errors.some((e) => /连线 e 缺少锚点/.test(e)));
  assert.ok(errors.some((e) => /生命线 none 没有对应节点/.test(e)));
  // 只在网里、不在任何视图的实体也不行（原型里新建后没放进去的那种）
  assert.ok(validateGraph({ schema: "atlas-graph/1", nodes: [{ id: "x", name: "X", views: [] }], edges: [] }).some((e) => /没有出现在任何视图里/.test(e)));
});

// ---------- 一张网 + 多个视图 ----------
// 造一张图的转换结果：节点 [id, 名称, 类型, 分区?]，连线 [id, 起点, 终点, 标签?]，分区 [id, 名称]
function view(id, nodes, edges = [], zones = []) {
  const model = {
    zones: zones.map(([zid, name]) => ({ id: zid, name, parent: null, title: null, notes: [] })),
    nodes: nodes.map(([nid, name, kind, zone]) => ({ id: nid, name, detail: "", kind, zone: zone ?? null, props: {} })),
    edges: edges.map(([eid, from, to, label]) => ({ id: eid, from, to, label: label ?? "", dashed: false, bidirectional: false, arrow: true, unresolved: false, props: {} })),
  };
  const layout = {
    zones: Object.fromEntries(zones.map(([zid]) => [zid, { x: 0, y: 0, w: 800, h: 600, label: null }])),
    nodes: Object.fromEntries(nodes.map(([nid], i) => [nid, { x: 10 + i * 150, y: 10, w: 120, h: 60 }])),
    edges: Object.fromEntries(
          edges.map(([eid]) => [eid, { from: { side: "right", t: 0.5 }, to: { side: "left", t: 0.5 }, straight: true, via: [] }]),
        ),
    stems: [],
    notes: [],
  };
  return { id, model, layout };
}
const entity = (graph, id) => graph.nodes.find((n) => n.id === id);

test("同名同类的节点自动并成一个实体，映射 entity 指定的归属优先", () => {
  const a = buildGraph({ id: "deploy", ...view("deploy", [
    ["service", "Academy API", "service"],
    ["gw", "Academy Gateway", "gateway"],
    ["front", "前端 ALB", "loadBalancer"],
  ], [["call", "front", "service"]]), order: ["deploy", "dev"] });
  assert.deepEqual(validateGraph(a.graph), []);
  assert.deepEqual(validateView(a.graph, asView("deploy", a)), []);
  const b = buildGraph({ graph: a.graph, id: "dev", ...view("dev", [
    ["domain-api", "Academy API", "service"],
    ["gateway", "Academy Gateway", "gateway"],
    ["page", "路由与页面", "node"],
  ], [["impl", "page", "domain-api", "实现"]]), mapping: { nodes: { gateway: { entity: "app-gw" } } }, order: ["deploy", "dev"] });
  assert.equal(entity(b.graph, "service").views.join(), "deploy,dev");
  assert.equal(b.view.locals.nodes["domain-api"], "service");
  assert.equal(b.view.locals.nodes.gateway, "app-gw");
  assert.equal(entity(b.graph, "gw").views.join(), "deploy", "映射指定后不再按名称并");
  assert.deepEqual(b.review.merged.map((m) => m.id), ["domain-api"]);
  assert.equal(b.graph.edges.find((e) => e.id === "dev:impl").from, "page");
  assert.equal(b.graph.edges.find((e) => e.id === "dev:impl").to, "service");
  assert.equal(b.view.locals.edges.impl, "dev:impl");
  assert.deepEqual(validateGraph(b.graph), []);
  assert.deepEqual(validateView(b.graph, asView("dev", b)), []);
  // 排在前面的视图决定实体的名称：dev 里的名称改了也不影响
  const renamed = buildGraph({ graph: b.graph, previous: asView("dev", b), id: "dev", ...view("dev", [
    ["domain-api", "Academy API v2", "service"],
    ["gateway", "Academy Gateway", "gateway"],
    ["page", "路由与页面", "node"],
  ]), mapping: { nodes: { gateway: { entity: "app-gw" } } }, order: ["deploy", "dev"] });
  assert.equal(entity(renamed.graph, "service").name, "Academy API");
});

test("重新导图时保留属性和原型里新增的实体、关系，实体改名后也不会重复建", () => {
  const first = buildGraph({ id: "deploy", ...view("deploy", [
    ["service", "Academy API", "service"],
    ["db", "Academy DB", "database"],
  ], [["store", "service", "db"]]), order: ["deploy"] });
  const graph = structuredClone(first.graph);
  entity(graph, "service").props.owner = "平台组";
  entity(graph, "service").name = "学院服务";
  graph.nodes.push({ id: "n-added", name: "新增节点", detail: "", kind: "node", props: {}, views: ["deploy"], origin: "edit" });
  graph.edges.push({ id: "e-added", from: "n-added", to: "service", label: "", dashed: false, bidirectional: false, arrow: true, unresolved: false, props: {}, views: ["deploy"], origin: "edit" });
  const layout = structuredClone(first.view.layout);
  layout.nodes["n-added"] = { x: 300, y: 300, w: 200, h: 60 };
  layout.edges["e-added"] = { from: { side: "top", t: 0.5 }, to: { side: "bottom", t: 0.5 }, straight: true, via: [] };
  const again = buildGraph({ graph, previous: { schema: "atlas-view/1", id: "deploy", locals: first.view.locals, layout }, id: "deploy", ...view("deploy", [
    ["service", "Academy API", "service"],
    ["db", "Academy DB", "database"],
  ], [["store", "service", "db"]]), order: ["deploy"] });
  assert.equal(again.graph.nodes.length, 3, "新增的实体保留");
  assert.equal(again.graph.edges.length, 2, "新增的关系保留");
  assert.equal(entity(again.graph, "service").props.owner, "平台组");
  assert.equal(entity(again.graph, "service").name, "Academy API", "名称以图稿为准");
  assert.deepEqual(again.view.layout.nodes["n-added"], { x: 300, y: 300, w: 200, h: 60 });
  assert.deepEqual(validateGraph(again.graph), []);
  // 图稿里删掉的节点：没有别的视图用就删，还有别的视图用就只从这张图里移除
  const gone = buildGraph({ graph: again.graph, previous: asView("deploy", again), id: "deploy", ...view("deploy", [
    ["service", "Academy API", "service"],
  ]), order: ["deploy"] });
  assert.equal(entity(gone.graph, "db"), undefined);
  assert.equal(gone.graph.edges.some((e) => e.id === "deploy:store"), false);
  assert.equal(entity(gone.graph, "n-added").views.join(), "deploy", "原型新增的不删");
});

test("泳道绑定实体，泳道里的步骤自动生成「执行」关系；端点是分区的连线用 zone: 前缀", () => {
  const built = buildGraph({
    id: "journey",
    ...view("journey", [
      ["open", "打开首页", "step", "lane-0"],
      ["route", "解析路由", "step", "lane-1"],
    ], [["go", "open", "route"]], [["lane-0", "访客"], ["lane-1", "学院前端"]]),
    mapping: { lanes: { "lane-0": "visitor", "lane-1": "academy-web" }, entities: { visitor: { name: "访客", kind: "actor" } } },
    order: ["deploy", "journey"],
  });
  assert.equal(built.view.layout.zones["lane-1"].entity, "academy-web");
  assert.deepEqual(entity(built.graph, "academy-web").lanes, ["journey"]);
  assert.deepEqual(entity(built.graph, "academy-web").views, []);
  assert.equal(entity(built.graph, "visitor").kind, "actor");
  const exec = built.graph.edges.filter((e) => e.label === "执行");
  assert.deepEqual(exec.map((e) => [e.from, e.to]).sort(), [["academy-web", "route"], ["visitor", "open"]]);
  assert.ok(exec.every((e) => e.views.length === 0));
  assert.equal(built.view.locals.edges["open:exec"], "journey:open:exec");
  assert.deepEqual(validateGraph(built.graph), []);
  assert.deepEqual(validateView(built.graph, asView("journey", built)), []);
  const zones = buildGraph({ id: "dev", ...view("dev", [["artifact-0", "前端静态包", "artifact"]], [["build-0", "repo-0", "artifact-0"]], [["repo-0", "academy-web"]]), order: ["dev"] });
  assert.equal(zones.graph.edges[0].from, "zone:dev:repo-0");
  assert.deepEqual(validateGraph(zones.graph), []);
  assert.deepEqual(validateView(zones.graph, asView("dev", zones)), []);
});

test("校验能抓住网和视图里的坏数据", () => {
  const built = buildGraph({ id: "deploy", ...view("deploy", [["a", "A", "service"], ["b", "B", "database"]], [["e", "a", "b"]]), order: ["deploy"] });
  const doc = asView("deploy", built);
  assert.match(validateGraph({ ...built.graph, edges: [{ ...built.graph.edges[0], to: "nope" }] }).join(), /不是实体/);
  assert.match(validateGraph({ ...built.graph, nodes: [{ id: "orphan", name: "孤儿", views: [], lanes: [] }] }).join(), /没有出现在任何视图里/);
  const broken = structuredClone(doc);
  broken.layout.edges["deploy:e"].to = { side: "left", t: 0.5 };
  broken.layout.nodes["not-in-graph"] = { x: 0, y: 0, w: 10, h: 10 };
  const errors = validateView(built.graph, broken);
  assert.ok(errors.some((e) => /not-in-graph 不在网里/.test(e)));
  const dangling = structuredClone(doc);
  dangling.layout.edges["deploy:e"] = undefined;
  delete dangling.layout.edges["deploy:e"];
  assert.ok(validateView(built.graph, dangling).some((e) => /deploy:e 登记在这个视图里却没有布局/.test(e)));
});

test("--apply-bundle 把导出的网和布局写回文件，数据不对就一个都不写", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-bundle-"));
  try {
    const built = buildGraph({ id: "deploy", ...view("deploy", [["a", "A", "service"], ["b", "B", "database"]], [["e", "a", "b"]]), order: ["deploy"] });
    const doc = asView("deploy", built);
    writeFileSync(join(dir, "deploy.json"), JSON.stringify(doc));
    const moved = structuredClone(doc.layout);
    moved.nodes.a.x = 500;
    const ok = applyBundle({ schema: "atlas-graph-bundle/1", graph: built.graph, views: { deploy: moved } }, dir);
    assert.deepEqual(ok.errors, []);
    assert.equal(JSON.parse(readFileSync(join(dir, "deploy.json"), "utf8")).layout.nodes.a.x, 500);
    assert.ok(existsSync(join(dir, "graph.json")));
    const bad = applyBundle({ graph: { schema: "atlas-graph/1", nodes: [], edges: [] }, views: { deploy: moved } }, dir);
    assert.ok(bad.errors.length, "空网里没有实体，布局引用了不存在的实体");
    assert.equal(JSON.parse(readFileSync(join(dir, "graph.json"), "utf8")).nodes.length, 2, "失败时文件不变");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("十张真实图稿并成一张网：跨视图实体、泳道绑定和执行关系都对得上", () => {
  const journeys = resolve(diagrams, "../journeys");
  const sources = [
    ["ict-logical", "diagrams/01 逻辑视图", "logical"],
    ["ict-process", "diagrams/02 进程视图", "process"],
    ["ict-development", "diagrams/03 开发视图", "development"],
    ["ict-deployment", "diagrams/04 部署视图", "deployment"],
    ["ict-scenario", "diagrams/05 场景视图", "scenario"],
    ...[1, 2, 3, 4, 5].map((i) => ["journey-s" + i, "journeys/S" + i + " " + ["旧链接访问", "申请入驻", "教师开班", "入班学习", "身份查询超时"][i - 1], "journey"]),
  ];
  let graph = null;
  const views = [];
  const order = sources.map(([id]) => id);
  for (const [id, path, kind] of sources) {
    const file = resolve(diagrams, "..", path + (kind === "journey" ? " 用户旅程.excalidraw" : ".excalidraw"));
    const mapPath = file.replace(/\.excalidraw$/, ".mapping.json");
    const mapping = existsSync(mapPath) ? JSON.parse(readFileSync(mapPath, "utf8")) : {};
    const { review, meta, ...rest } = convert(JSON.parse(readFileSync(file, "utf8")), { mapping });
    const built = buildGraph({ graph, id, model: rest.model, layout: rest.layout, mapping, order });
    graph = built.graph;
    views.push(asView(id, built));
    assert.deepEqual(review.unresolved, [], id);
  }
  assert.deepEqual(validateGraph(graph), []);
  for (const v of views) assert.deepEqual(validateView(graph, v), [], v.id);
  assert.deepEqual(
    entity(graph, "academy-api").views,
    ["ict-process", "ict-development", "ict-deployment"],
  );
  assert.deepEqual(entity(graph, "academy-api").lanes, ["journey-s3", "journey-s4", "journey-s5"]);
  assert.equal(entity(graph, "academy-api").name, "Academy API");
  assert.deepEqual(entity(graph, "user-center").views, ["ict-process", "ict-deployment"]);
  assert.equal(entity(graph, "user-center").name, "用户中心");
  assert.deepEqual(entity(graph, "browser").lanes, ["journey-s1"]);
  assert.equal(graph.edges.filter((e) => e.label === "执行").length, 40);
  assert.equal(graph.edges.filter((e) => [e.from, e.to].some((v) => String(v).startsWith("zone:"))).length, 3);
  // 每张视图放在网里的节点数 = 原图的节点数
  const expected = { "ict-logical": 13, "ict-process": 5, "ict-development": 12, "ict-deployment": 16, "ict-scenario": 25, "journey-s1": 7, "journey-s2": 7, "journey-s3": 9, "journey-s4": 7, "journey-s5": 10 };
  for (const v of views) assert.equal(Object.keys(v.layout.nodes).length, expected[v.id], v.id);
});

test("用户从别的视图拿进来的实体和画过来的关系，重转这张图时保留", () => {
  const logical = buildGraph({ id: "logical", ...view("logical", [["course", "授权课程", "node"], ["class", "教学班级", "node"]], [["open", "course", "class", "按课开班"]]), order: ["logical", "deploy"] });
  const deploy = buildGraph({ graph: logical.graph, id: "deploy", ...view("deploy", [["service", "Academy API", "service"]]), order: ["logical", "deploy"] });
  // 模拟原型里的操作：把授权课程放进部署图，并把逻辑图里的关系画到部署图（Academy API 也得在，这里直接用授权课程的教学班级关系举例）
  const graph = structuredClone(deploy.graph);
  graph.nodes.find((n) => n.id === "course").views.push("deploy");
  graph.edges.push({ id: "e-user", from: "service", to: "course", label: "", dashed: false, bidirectional: false, arrow: true, unresolved: false, props: {}, views: ["deploy"], origin: "edit" });
  const layout = structuredClone(deploy.view.layout);
  layout.nodes.course = { x: 500, y: 300, w: 120, h: 60 };
  layout.edges["e-user"] = { from: { side: "right", t: 0.5 }, to: { side: "left", t: 0.5 }, straight: true, via: [] };
  const again = buildGraph({ graph, previous: { schema: "atlas-view/1", id: "deploy", locals: deploy.view.locals, layout }, id: "deploy", ...view("deploy", [["service", "Academy API", "service"]]), order: ["logical", "deploy"] });
  assert.deepEqual(again.view.layout.nodes.course, { x: 500, y: 300, w: 120, h: 60 });
  assert.deepEqual(again.view.layout.edges["e-user"], layout.edges["e-user"]);
  assert.deepEqual(entity(again.graph, "course").views, ["logical", "deploy"]);
  assert.deepEqual(validateView(again.graph, asView("deploy", again)), []);
});

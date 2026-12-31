import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  anchorAt,
  applyBundle,
  buildGraph,
  canonicalGraph,
  convert,
  declareRelations,
  graphRevision,
  inferKind,
  backupDirFor,
  layoutRevision,
  validateGraph,
  validateIndex,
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
const asView = (id, built) => ({ schema: "atlas-view/1", id, title: id, view: "logical", group: "4+1 视图", size: { width: 1000, height: 800 }, ...built.view });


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
  const expected = { 1: [7, 6, 3], 2: [8, 7, 3], 3: [11, 11, 3], 4: [7, 6, 1], 5: [10, 9, 4] };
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
  assert.equal(edge(s1, "arrow-s1-parse--s1-contest").dashed, true);
  assert.equal(edge(s1, "arrow-s1-parse--s1-contest").label, "大赛链接");
  // 先竖后横的连线：从卡片底边出发，拐一次弯从左边进入目标
  assert.deepEqual(s1.layout.edges["arrow-s1-parse--s1-contest"].from, { side: "bottom", t: 0.5 });
  assert.deepEqual(s1.layout.edges["arrow-s1-parse--s1-contest"].to, { side: "left", t: 0.5 });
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
  // 只在网里、不在任何视图的实体是合法的（从最后一张图里移出去的那种：实体和关系都留着，随时能放回来）
  assert.deepEqual(validateGraph({ schema: "atlas-graph/1", nodes: [{ id: "x", name: "X", kind: "node", props: {}, views: [] }], edges: [] }), []);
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
const relation = (graph, id) => graph.edges.find((e) => e.id === id);

test("不按名字自动合并：同名同类、各画各的节点是两个实体；映射 entity 指定了才并到一个，措辞不同的留在各自视图里", () => {
  const a = buildGraph({ id: "deploy", ...view("deploy", [
    ["service", "Academy API", "service"],
    ["gw", "Academy Gateway", "gateway"],
    ["front", "前端 ALB", "loadBalancer"],
  ], [["call", "front", "service"]]), order: ["deploy", "dev"] });
  assert.deepEqual(validateGraph(a.graph), []);
  assert.deepEqual(validateView(a.graph, asView("deploy", a)), []);
  const dev = () => view("dev", [
    ["domain-api", "Academy API", "service"],
    ["gateway", "Academy Gateway", "gateway"],
    ["page", "路由与页面", "node"],
  ], [["impl", "page", "domain-api", "实现"]]);
  const b = buildGraph({ graph: a.graph, id: "dev", ...dev(), mapping: { nodes: { gateway: { entity: "app-gw" } } }, order: ["deploy", "dev"] });
  assert.equal(entity(b.graph, "service").views.join(), "deploy", "没在映射里指明，同名同类的 Academy API 是另一个实体");
  assert.equal(b.view.locals.nodes["domain-api"], "domain-api", "图形 id 没和网里的撞上，就用它自己的 id");
  assert.equal(b.view.locals.nodes.gateway, "app-gw", "映射可以指定一个网里还没有的实体");
  assert.deepEqual(b.review.merged, []);
  assert.equal(b.graph.edges.find((e) => e.id === "dev:impl").to, "domain-api");
  assert.equal(b.view.locals.edges.impl, "dev:impl");
  assert.deepEqual(validateGraph(b.graph), []);
  assert.deepEqual(validateView(b.graph, asView("dev", b)), []);
  // 映射改成指向部署图的 Academy API：并成一个，名称以排在前面的部署图为准，开发图自己的说法记在它的布局里
  const c = buildGraph({ graph: b.graph, previous: asView("dev", b), id: "dev", ...view("dev", [["domain-api", "Academy API v2", "service"]]), mapping: { nodes: { "domain-api": { entity: "service" } } }, order: ["deploy", "dev"] });
  assert.deepEqual(entity(c.graph, "service").views, ["deploy", "dev"]);
  assert.equal(entity(c.graph, "service").name, "Academy API");
  assert.deepEqual(c.view.layout.nodes.service.text, { name: "Academy API v2" });
  assert.ok(!entity(c.graph, "domain-api"), "原来单独的实体从这张图里去掉，没有别的视图了就删掉");
  assert.deepEqual(validateGraph(c.graph), []);
  assert.deepEqual(validateView(c.graph, asView("dev", c)), []);
  // 两边说法一样时不记
  const d = buildGraph({ graph: c.graph, previous: asView("dev", c), id: "dev", ...view("dev", [["domain-api", "Academy API", "service"]]), mapping: { nodes: { "domain-api": { entity: "service" } } }, order: ["deploy", "dev"] });
  assert.equal(d.view.layout.nodes.service.text, undefined);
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

test("分区绑定实体：泳道里的步骤自动生成「执行」关系；从分区出发的连线记在绑定的实体上，分区不能当端点", () => {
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
  // 开发图的代码仓：绑定后从分区出发的构建边记在代码仓上，成员关系叫「包含」，连线标签可在映射里给
  const dev = () => view("dev", [
    ["page", "路由与页面", "node", "repo-0"],
    ["artifact-0", "前端静态包", "artifact"],
  ], [["build-0", "repo-0", "artifact-0"]], [["repo-0", "academy-web"]]);
  const bound = buildGraph({ id: "dev", ...dev(), mapping: { lanes: { "repo-0": { id: "repo-academy-web", label: "包含" } }, edges: { "build-0": { label: "构建" } } }, order: ["dev"] });
  const build = bound.graph.edges.find((e) => e.id === "dev:build-0");
  assert.deepEqual([build.from, build.to, build.label, build.views], ["repo-academy-web", "artifact-0", "构建", ["dev"]]);
  assert.deepEqual(bound.graph.edges.find((e) => e.id === "dev:page:exec"), { ...bound.graph.edges.find((e) => e.id === "dev:page:exec"), from: "repo-academy-web", to: "page", label: "包含", views: [] });
  assert.equal(bound.view.layout.zones["repo-0"].entity, "repo-academy-web");
  assert.equal(entity(bound.graph, "repo-academy-web").name, "academy-web", "没给 entities 时名称用分区名");
  assert.deepEqual(entity(bound.graph, "repo-academy-web").lanes, ["dev"]);
  assert.deepEqual(bound.review.loose, []);
  assert.deepEqual(validateGraph(bound.graph), []);
  assert.deepEqual(validateView(bound.graph, asView("dev", bound)), []);
  // 没绑定实体：分区不是实体，这条线留作待确认、不画、不登记在这个视图里
  const loose = buildGraph({ id: "dev", ...dev(), order: ["dev"] });
  assert.equal(loose.graph.edges[0].unresolved, true);
  assert.equal(loose.graph.edges[0].from, null);
  assert.deepEqual(loose.graph.edges[0].views, []);
  assert.equal(loose.view.layout.edges["dev:build-0"], undefined);
  assert.match(loose.review.loose[0], /academy-web/);
  assert.deepEqual(validateGraph(loose.graph), []);
  assert.deepEqual(validateView(loose.graph, asView("dev", loose)), []);
  // 校验不再接受分区当端点
  assert.match(validateGraph({ ...built.graph, edges: [{ ...built.graph.edges[0], from: "zone:dev:repo-0" }] }).join(), /不是实体/);
});

test("校验能抓住网和视图里的坏数据", () => {
  const built = buildGraph({ id: "deploy", ...view("deploy", [["a", "A", "service"], ["b", "B", "database"]], [["e", "a", "b"]]), order: ["deploy"] });
  const doc = asView("deploy", built);
  assert.match(validateGraph({ ...built.graph, edges: [{ ...built.graph.edges[0], to: "nope" }] }).join(), /不是实体/);
  assert.deepEqual(validateGraph({ ...built.graph, nodes: [...built.graph.nodes, { id: "orphan", name: "孤儿", kind: "node", props: {}, views: [] }] }), [], "哪张图里都没放的实体是合法的");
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

// 两张图的小仓库：deploy 有 a、b 和一条连线 e；logical 有 x；x 也被放进了 deploy。写成磁盘文件，返回整包和路径
function smallRepo() {
  const dir = mkdtempSync(join(tmpdir(), "atlas-bundle-"));
  const deploy = buildGraph({ id: "deploy", ...view("deploy", [["a", "A", "service"], ["b", "B", "database"]], [["e", "a", "b"]]), order: ["deploy", "logical"] });
  const logical = buildGraph({ graph: deploy.graph, id: "logical", ...view("logical", [["x", "X", "node"]]), order: ["deploy", "logical"] });
  let graph = { ...logical.graph, nodes: logical.graph.nodes.map((n) => (n.id === "x" ? { ...n, views: ["deploy", "logical"] } : n)) };
  const docs = { deploy: asView("deploy", deploy), logical: asView("logical", logical) };
  docs.deploy.layout.nodes.x = { x: 700, y: 10, w: 120, h: 60 };
  const dump = (v) => JSON.stringify(v, null, 2) + "\n"; // 和 applyBundle 写文件的格式一样，才能比"内容没变就不写"
  const write = () => {
    for (const [id, d] of Object.entries(docs)) writeFileSync(join(dir, id + ".json"), dump({ ...d, layoutRevision: layoutRevision(d.layout) }));
    writeFileSync(join(dir, "index.json"), dump({ diagrams: ["deploy", "logical"].map((id) => ({ id, title: id, view: "logical", group: "4+1 视图", file: id + ".json" })) }));
    writeFileSync(join(dir, "graph.json"), dump({ ...graph, revision: graphRevision(graph) }));
  };
  write();
  const bundle = (over = {}) => ({
    schema: "atlas-graph-bundle/1",
    baseRevision: graphRevision(graph),
    layoutRevisions: { deploy: layoutRevision(docs.deploy.layout), logical: layoutRevision(docs.logical.layout) },
    graph: structuredClone(graph),
    views: { deploy: structuredClone(docs.deploy.layout) },
    ...over,
  });
  const pick = ({ errors, written, tidied }) => ({ errors, written, tidied });
  const snapshot = () => Object.fromEntries(["deploy.json", "logical.json", "graph.json", "index.json"].map((f) => [f, readFileSync(join(dir, f), "utf8")]));
  const restore = () => {
    graph = { ...logical.graph, nodes: logical.graph.nodes.map((n) => (n.id === "x" ? { ...n, views: ["deploy", "logical"] } : n)) };
    docs.deploy.layout.nodes.a = { x: 10, y: 10, w: 120, h: 60 };
    delete docs.deploy.layout.nodes.n;
    docs.deploy.layout.nodes.x = { x: 700, y: 10, w: 120, h: 60 };
    docs.deploy.layout.edges = { "deploy:e": { from: { side: "right", t: 0.5 }, to: { side: "left", t: 0.5 }, straight: true, via: [] } };
    write();
  };
  return { dir, backupDir: join(tmpdir(), "." + basename(dir) + "-backup"), docs, get graph() { return graph; }, bundle, pick, snapshot };
}

test("--apply-bundle：整包里合法的增、删、改写得进去；换下来的旧文件有备份；过期包默认拒绝，--force 才写，旧版本恢复逐字节一致", () => {
  const r = smallRepo();
  try {
    const before = r.snapshot();
    const full = r.bundle({ views: { deploy: structuredClone(r.docs.deploy.layout), logical: structuredClone(r.docs.logical.layout) } }); // 原型导出的整包带着所有图的布局
    // 内容没变：一个文件都不写，也不建备份目录
    const same = applyBundle(r.bundle({ views: { deploy: r.docs.deploy.layout } }), r.dir);
    assert.deepEqual(r.pick(same), { errors: [], written: [], tidied: [] });
    assert.ok(!existsSync(r.backupDir));
    // 增：新实体 n 放进 deploy；改：a 改名、挪位置、加属性；删：x（logical 这次没打开、不在整包里）
    const b = r.bundle();
    const g = b.graph;
    g.nodes = g.nodes.filter((n) => n.id !== "x").map((n) => (n.id === "a" ? { ...n, name: "A（改）", props: { 负责人: "验收组" } } : n));
    g.nodes.push({ id: "n", name: "新的", detail: "", kind: "node", props: {}, views: ["deploy"], origin: "edit" });
    g.edges.push({ id: "e-n", from: "n", to: "b", label: "", dashed: false, bidirectional: false, arrow: true, unresolved: false, props: {}, views: [], origin: "edit" });
    const L = b.views.deploy;
    delete L.nodes.x;
    L.nodes.a.x = 500;
    L.nodes.n = { x: 300, y: 200, w: 200, h: 60 };
    const handed = structuredClone(b);
    const ok = applyBundle(b, r.dir);
    assert.deepEqual(ok.errors, [], ok.errors.join("；"));
    assert.deepEqual(b, handed, "整理只能动写出去的副本，调用方手里的整包原样");
    assert.deepEqual(ok.written.sort(), ["deploy.json", "graph.json", "logical.json"], "两张视图都变了（logical 清掉 x 的卡片），索引没变不写");
    assert.ok(ok.tidied.some((s) => /logical：卡片 x/.test(s)), ok.tidied.join("；"));
    const after = JSON.parse(readFileSync(join(r.dir, "graph.json"), "utf8"));
    assert.deepEqual(validateGraph(after), []);
    assert.equal(after.nodes.find((n) => n.id === "a").props.负责人, "验收组");
    assert.ok(after.nodes.some((n) => n.id === "n") && !after.nodes.some((n) => n.id === "x"));
    const logicalAfter = JSON.parse(readFileSync(join(r.dir, "logical.json"), "utf8"));
    assert(!logicalAfter.layout.nodes.x && after.revision === graphRevision(after));
    // 换下来的旧文件原样备份在输出目录旁边的 .<名字>-backup 里（三个换过的都在；没换的索引不在）
    assert.deepEqual(readdirSync(r.backupDir).sort(), ["deploy.json", "graph.json", "logical.json"]);
    assert.equal(readFileSync(join(r.backupDir, "graph.json"), "utf8"), before["graph.json"]);
    assert.equal(readFileSync(join(r.backupDir, "deploy.json"), "utf8"), before["deploy.json"]);
    assert.equal(readFileSync(join(r.backupDir, "logical.json"), "utf8"), before["logical.json"]);
    // 旧版本恢复：最初的整包现在过期了（文件已经变了），默认拒绝、零写入
    const changed = r.snapshot();
    const stale = applyBundle(full, r.dir);
    assert.match(stale.errors.join("；"), /基于旧版本的文件导出/);
    assert.deepEqual(stale.written, []);
    for (const [f, text] of Object.entries(changed)) assert.equal(readFileSync(join(r.dir, f), "utf8"), text, f);
    // 只带一张布局的旧整包交不回去：logical（不在整包里）已经没有 x 的卡片，网里却说它还在那儿
    const partial = applyBundle(r.bundle(), r.dir, { force: true });
    assert.match(partial.errors.join("；"), /视图 logical（磁盘上的布局）：实体 x 登记在这个视图里却没有卡片/);
    const forced = applyBundle(full, r.dir, { force: true });
    assert.deepEqual(forced.errors, [], forced.errors.join("；"));
    for (const [f, text] of Object.entries(before)) assert.equal(readFileSync(join(r.dir, f), "utf8"), text, f + " 恢复成最初的样子");
    // --force 恢复时换下来的"删过 x 的那一版"也在备份里
    assert.ok(!JSON.parse(readFileSync(join(r.backupDir, "graph.json"), "utf8")).nodes.some((n) => n.id === "x"));
  } finally {
    rmSync(r.dir, { recursive: true, force: true });
    rmSync(r.backupDir, { recursive: true, force: true });
  }
});

test("--apply-bundle：来包损坏或过期默认拒绝、零写入，并说清楚问题在哪；--force 也只放过过期和空网两条", () => {
  const r = smallRepo();
  try {
    const before = r.snapshot();
    const L = () => structuredClone(r.docs.deploy.layout);
    const g = () => structuredClone(r.graph);
    const cases = [
      ["不认识的 schema", r.bundle({ schema: "atlas-graph/2" }), /schema/],
      ["没有 baseRevision", r.bundle({ baseRevision: undefined }), /没有 baseRevision/],
      ["基于旧版本导出", r.bundle({ baseRevision: "old-one" }), /基于旧版本的文件导出（old-one）/],
      ["无关的空网", r.bundle({ graph: { schema: "atlas-graph/1", nodes: [], edges: [] } }), /一个实体都没有/],
      ["实体登记在不存在的视图 qa 里", r.bundle({ graph: { ...g(), nodes: g().nodes.map((n) => (n.id === "a" ? { ...n, views: ["deploy", "qa"] } : n)) } }), /实体 a 登记在不存在的视图 qa/],
      ["关系登记在不存在的视图 qa 里", r.bundle({ graph: { ...g(), edges: g().edges.map((e) => ({ ...e, views: ["qa"] })) } }), /关系 deploy:e 登记在不存在的视图 qa/],
      ["整包里多出索引没登记的视图", r.bundle({ views: { deploy: L(), qa: {} } }), /索引没登记的视图 qa/],
      ["第 2 张图里凭空多出的节点", r.bundle({ views: { deploy: L(), logical: { ...structuredClone(r.docs.logical.layout), nodes: { ...structuredClone(r.docs.logical.layout.nodes), qaBad: { x: 0, y: 0, w: 10, h: 10 } } } } }), /视图 logical（整包里的布局）里有网里从来没有过的节点 qaBad/],
      ["登记了这个视图却没有布局", r.bundle({ views: { deploy: { ...L(), edges: {} } } }), /视图 deploy（整包里的布局）：关系 deploy:e 登记在这个视图里却没有布局/],
      ["画了连线却没登记", r.bundle({ graph: { ...g(), edges: g().edges.map((e) => ({ ...e, views: [] })) } }), /画了连线 deploy:e，网里却没有登记/],
      ["登记了却没有卡片", r.bundle({ views: { deploy: { ...L(), nodes: { x: L().nodes.x, b: L().nodes.b } } } }), /实体 a 登记在这个视图里却没有卡片/],
      ["有卡片却没登记", r.bundle({ graph: { ...g(), nodes: g().nodes.map((n) => (n.id === "x" ? { ...n, views: ["logical"] } : n)) } }), /有卡片 x，网里却没有登记/],
      ["坐标不是有限数", r.bundle({ views: { deploy: { ...L(), nodes: { ...L().nodes, a: { ...L().nodes.a, x: NaN } } } } }), /坐标不是有限数/],
      ["已确认关系的端点是 null", r.bundle({ graph: { ...g(), edges: [{ ...g().edges[0], to: null }] } }), /端点 null 不是实体/],
    ];
    for (const [name, b, re] of cases) {
      const out = applyBundle(b, r.dir);
      assert.ok(out.errors.length, name + "：应该拒绝");
      assert.match(out.errors.join("；"), re, name + "：" + out.errors.join("；"));
      assert.deepEqual(out.written, [], name);
      for (const [f, text] of Object.entries(before)) assert.equal(readFileSync(join(r.dir, f), "utf8"), text, name + "：" + f + " 不能被写坏");
      assert.deepEqual(readdirSync(r.dir).filter((f) => f.endsWith(".tmp")), [], name + "：不留临时文件");
    }
    // 第 1 张有效修改 + 第 2 张损坏：第 1 张也不能被写坏
    const moved = L();
    moved.nodes.a.x = 555;
    const half = applyBundle(r.bundle({ views: { deploy: moved, logical: { ...structuredClone(r.docs.logical.layout), nodes: { ...structuredClone(r.docs.logical.layout.nodes), qaBad: { x: 0, y: 0, w: 10, h: 10 } } } } }), r.dir);
    assert.match(half.errors.join("；"), /qaBad/);
    for (const [f, text] of Object.entries(before)) assert.equal(readFileSync(join(r.dir, f), "utf8"), text, f);
    // --force 只放过过期 / 空网：过期的写得进去，损坏的照样拒绝
    assert.deepEqual(applyBundle(r.bundle({ baseRevision: "old-one" }), r.dir, { force: true }).errors, []);
    const still = applyBundle(r.bundle({ baseRevision: "old-one", views: { deploy: { ...L(), edges: {} } } }), r.dir, { force: true });
    assert.match(still.errors.join("；"), /登记在这个视图里却没有布局/);
    assert.ok(!existsSync(r.backupDir), "拒绝的时候连备份目录都不建");
  } finally {
    rmSync(r.dir, { recursive: true, force: true });
    rmSync(r.backupDir, { recursive: true, force: true });
  }
});

test("--apply-bundle：写到一半失败，用备份把换过的文件恢复成写之前的样子，不留临时文件", () => {
  const r = smallRepo();
  try {
    const before = r.snapshot();
    const b = r.bundle();
    b.graph.nodes = b.graph.nodes.map((n) => (n.id === "a" ? { ...n, name: "A（改）" } : n));
    const moved = b.views.deploy;
    moved.nodes.a.x = 500;
    // 在改第 2 个文件之前失败（第 1 个已经换掉了）
    let steps = 0;
    const out = applyBundle(b, r.dir, { onStep: () => { if (++steps === 2) throw new Error("磁盘满了"); } });
    assert.match(out.errors.join("；"), /写入失败，已恢复成写之前的样子：磁盘满了/);
    for (const [f, text] of Object.entries(before)) assert.equal(readFileSync(join(r.dir, f), "utf8"), text, f + " 恢复成写之前的样子");
    assert.deepEqual(readdirSync(r.dir).filter((f) => f.endsWith(".tmp")), []);
    assert.equal(readFileSync(join(r.backupDir, "graph.json"), "utf8"), before["graph.json"], "备份里是写之前的原样");
    // 恢复之后再来一次正常的：写得进去
    assert.deepEqual(applyBundle(b, r.dir).errors, []);
    assert.equal(JSON.parse(readFileSync(join(r.dir, "graph.json"), "utf8")).nodes.find((n) => n.id === "a").name, "A（改）");
  } finally {
    rmSync(r.dir, { recursive: true, force: true });
    rmSync(r.backupDir, { recursive: true, force: true });
  }
});

test("校验拒绝：已确认关系的 null 端点、画了边但本图缺端点、坐标不是有限数、泳道 / 登记 / 布局两头不一致、索引对不上", () => {
  const built = buildGraph({ id: "deploy", ...view("deploy", [["a", "A", "service"], ["b", "B", "database"]], [["e", "a", "b"]]), order: ["deploy"] });
  const g = built.graph,
    doc = asView("deploy", built);
  const bad = (fn) => {
    const graph = structuredClone(g),
      view = structuredClone(doc);
    fn(graph, view);
    return [...validateGraph(graph), ...validateView(graph, view)].join("；");
  };
  assert.match(bad((graph) => (graph.edges[0].to = null)), /端点 null 不是实体/);
  assert.match(bad((graph) => (graph.edges[0].from = null)), /端点 null 不是实体/);
  assert.match(bad((graph) => (graph.edges[0].unresolved = false) || (graph.edges[0].to = null)), /不是实体/);
  // 画了边但本图缺端点：卡片拿掉了，线和登记都还在
  assert.match(bad((graph, view) => delete view.layout.nodes.b), /画在这个视图里，但端点 b 不在这个视图里|登记在这个视图里却没有布局/);
  // 坐标不是有限数
  assert.match(bad((_, view) => (view.layout.nodes.a.x = NaN)), /坐标不是有限数/);
  assert.match(bad((_, view) => (view.layout.nodes.a.w = Infinity)), /坐标不是有限数/);
  assert.match(bad((_, view) => (view.layout.nodes.a.x = "10")), /坐标不是有限数/);
  assert.match(bad((_, view) => (view.layout.edges["deploy:e"].via = [{ x: NaN, y: 1 }])), /坐标不是有限数/);
  assert.match(bad((_, view) => (view.layout.edges["deploy:e"].label = { x: 1, y: 1, w: null, h: 10 })), /坐标不是有限数/);
  assert.match(bad((_, view) => (view.size = { width: Infinity, height: 100 })), /size 必须是正数/);
  // 泳道两头：分区绑定了实体，实体的 lanes 里要有这张图；反过来也一样
  const lane = buildGraph({ id: "dev", ...view("dev", [["page", "页面", "node", "repo-0"]], [], [["repo-0", "academy-web"]]), mapping: { lanes: { "repo-0": { id: "repo-web" } } }, order: ["dev"] });
  const laneDoc = asView("dev", lane);
  assert.deepEqual(validateView(lane.graph, laneDoc), []);
  const laneBad = structuredClone(laneDoc),
    laneGraph = structuredClone(lane.graph);
  laneGraph.nodes.find((n) => n.id === "repo-web").lanes = [];
  assert.match(validateView(laneGraph, laneBad).join(), /repo-web 的 lanes 里没有这个视图/);
  const laneBad2 = structuredClone(laneDoc);
  laneBad2.layout.zones["repo-0"].entity = undefined;
  assert.match(validateView(lane.graph, laneBad2).join(), /作为分区出现，却没有分区绑定它/);
  // 登记了却没有卡片 / 有卡片却没登记
  assert.match(bad((_, view) => delete view.layout.nodes.b), /登记在这个视图里却没有卡片/);
  assert.match(bad((graph) => (graph.nodes.find((n) => n.id === "b").views = [])), /没有登记在这个视图里却有卡片/);
  // 关系：登记了没布局 / 有布局没登记
  assert.match(bad((_, view) => delete view.layout.edges["deploy:e"]), /登记在这个视图里却没有布局/);
  assert.match(bad((graph) => (graph.edges[0].views = [])), /画在这个视图里却没有登记/);
  // 索引双向一致
  const entry = { id: "deploy", title: doc.title, view: "logical", group: "4+1 视图", file: "deploy.json" };
  assert.deepEqual(validateIndex({ diagrams: [entry] }, { deploy: doc }), []);
  assert.match(validateIndex({ diagrams: [{ ...entry, title: "别的名字" }] }, { deploy: doc }).join(), /title（别的名字）和视图文件里的（deploy）不一致/);
  assert.match(validateIndex({ diagrams: [entry] }, {}).join(), /没有视图文件/);
  assert.match(validateIndex({ diagrams: [] }, { deploy: doc }).join(), /没有登记在索引里/);
  assert.match(validateIndex({ diagrams: [entry, entry] }, { deploy: doc }).join(), /出现两次/);
});

test("重复的 id 不能静默覆盖：输入的网里重复、一张图里两个图形指到同一个实体、重复声明的关系，都报错", () => {
  const built = buildGraph({ id: "deploy", ...view("deploy", [["a", "A", "service"]]), order: ["deploy"] });
  const dup = buildGraph({ graph: { ...built.graph, nodes: [...built.graph.nodes, structuredClone(built.graph.nodes[0])] }, previous: asView("deploy", built), id: "deploy", ...view("deploy", [["a", "A", "service"]]), order: ["deploy"] });
  assert.ok(dup.review.errors.includes("实体 a 重复"), dup.review.errors.join("；"));
  const twice = buildGraph({ id: "deploy", ...view("deploy", [["a", "A", "service"], ["b", "B", "service"]]), mapping: { nodes: { a: { entity: "same" }, b: { entity: "same" } } }, order: ["deploy"] });
  assert.ok(twice.review.errors.some((e) => /指到同一个实体 same/.test(e)), twice.review.errors.join("；"));
  const two = buildGraph({ id: "deploy", ...view("deploy", [["a", "A", "service"], ["b", "B", "service"]]), order: ["deploy"] });
  const rel = declareRelations(two.graph, { id: "x", relations: [{ from: "a", to: "b" }, { from: "a", to: "b", label: "再来一次" }] });
  assert.deepEqual(rel.errors, ["声明的关系重复：rel:x:a-b"]);
  assert.equal(rel.graph.edges.length, 1);
});

test("命令行：数据有问题时一个文件都不写（不先写再报错）", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-cli-"));
  try {
    const script = resolve(diagrams, "../../.agents/skills/diagram-to-atlas/scripts/convert.mjs");
    // 图稿和映射复制到临时目录再转：复核清单写在图稿旁边，不能动项目里真正的那份
    const src = resolve(diagrams, "04 部署视图.excalidraw");
    const file = join(dir, "04 部署视图.excalidraw");
    cpSync(src, file);
    cpSync(src.replace(/\.excalidraw$/, ".mapping.json"), file.replace(/\.excalidraw$/, ".mapping.json"));
    const run = (extra) => {
      try {
        return { code: 0, out: execFileSync("node", [script, file, "--id", "ict-deployment", "--title", "部署视图", "--view", "deployment", "--out", dir, ...extra], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) };
      } catch (e) {
        return { code: e.status, out: (e.stdout ?? "") + (e.stderr ?? "") };
      }
    };
    assert.equal(run([]).code, 0);
    const names = ["graph.json", "ict-deployment.json", "index.json"];
    const before = Object.fromEntries(names.map((f) => [f, readFileSync(join(dir, f), "utf8")]));
    // 第二次：映射让两个图形指到同一个实体
    const mapping = join(dir, "bad.mapping.json");
    writeFileSync(mapping, JSON.stringify({ nodes: { browser: { entity: "same" }, operator: { entity: "same" } } }));
    const bad = run(["--mapping", mapping]);
    assert.equal(bad.code, 1, bad.out);
    assert.match(bad.out, /什么都没写/);
    assert.match(bad.out, /指到同一个实体 same/);
    for (const f of names) assert.equal(readFileSync(join(dir, f), "utf8"), before[f], f + " 不能被写坏");
    assert.deepEqual(readdirSync(dir).filter((f) => f.endsWith(".tmp")), []);
    // 重复的 id 在输入的网里：也拒绝
    const g = JSON.parse(before["graph.json"]);
    writeFileSync(join(dir, "graph.json"), JSON.stringify({ ...g, nodes: [...g.nodes, g.nodes[0]] }));
    const dup = run([]);
    assert.equal(dup.code, 1, dup.out);
    assert.match(dup.out, /重复/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("真实数据：原型「导出」的整包（网 + 十张布局）原样交回 --apply-bundle，零错误、逐字节不变；删一个实体，没打开的视图也被整理干净", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-real-"));
  try {
    const src = resolve(here, "../../../../atlas-prototype/architecture/public/diagrams");
    cpSync(src, dir, { recursive: true });
    const read = (f) => readFileSync(join(dir, f), "utf8");
    const index = JSON.parse(read("index.json"));
    const graph = JSON.parse(read("graph.json"));
    const files = ["graph.json", ...index.diagrams.map((d) => d.file)];
    const before = Object.fromEntries(files.map((f) => [f, read(f)]));
    const views = Object.fromEntries(index.diagrams.map((d) => [d.id, JSON.parse(read(d.file)).layout]));
    const revisions = Object.fromEntries(index.diagrams.map((d) => [d.id, JSON.parse(read(d.file)).layoutRevision]));
    // 和原型「导出」一样：网 + 带走的几张布局 + 它们各自的布局版本
    const bundle = (g, vs) => ({ schema: "atlas-graph-bundle/1", baseRevision: graph.revision, graph: g, views: vs, layoutRevisions: Object.fromEntries(Object.keys(vs).map((id) => [id, revisions[id]])) });
    const same = applyBundle(bundle(graph, views), dir);
    assert.deepEqual({ errors: same.errors, written: same.written, tidied: same.tidied }, { errors: [], written: [], tidied: [] }, "已经合格的数据一个文件都不用写");
    for (const f of files) assert.equal(read(f), before[f], f + " 逐字节不变");
    // 整包只带一张图，网里删了一个别的视图也在用的实体（有依据的跨图删除）：没打开的视图文件里的卡片、连线、泳道绑定也要干净
    const victim = graph.nodes.find((n) => n.views.length >= 2 && !n.lanes?.length && n.id !== "academy-api");
    const shrunk = { schema: "atlas-graph/1", nodes: graph.nodes.filter((n) => n.id !== victim.id), edges: graph.edges.filter((e) => e.from !== victim.id && e.to !== victim.id) };
    const one = index.diagrams.find((d) => JSON.parse(read(d.file)).layout.nodes[victim.id]);
    const del = applyBundle(bundle(shrunk, { [one.id]: views[one.id] }), dir);
    assert.deepEqual(del.errors, [], del.errors.join("；"));
    assert.ok(del.tidied.some((s) => s.includes(victim.id)), del.tidied.join("；"));
    for (const d of index.diagrams) {
      const v = JSON.parse(read(d.file));
      assert(!v.layout.nodes[victim.id], d.id + " 里还有它的卡片");
      assert.deepEqual(validateView(JSON.parse(read("graph.json")), v), [], d.id);
    }
    const after = JSON.parse(read("graph.json"));
    assert(!after.nodes.some((n) => n.id === victim.id) && !after.edges.some((e) => e.from === victim.id || e.to === victim.id));
    assert.equal(after.revision, graphRevision(after));
    // 文件变了以后，原来那份整包就过期了：默认拒绝；用最初的整包 --force 交回去，十个文件逐字节恢复
    const stale = applyBundle(bundle(graph, views), dir);
    assert.match(stale.errors.join("；"), /基于旧版本的文件导出/);
    // 只带一张布局的旧整包交不回去：别的图里 victim 的卡片已经清掉了，网里却说它还在那儿（拒绝，零写入）
    const partial = applyBundle(bundle(graph, { [one.id]: views[one.id] }), dir, { force: true });
    assert.match(partial.errors.join("；"), /没有卡片/);
    assert.deepEqual(partial.written, []);
    // 原型导出的整包带着十张布局：用它 --force 交回去，全部恢复
    const restored = applyBundle(bundle(graph, views), dir, { force: true });
    assert.deepEqual(restored.errors, [], restored.errors.join("；"));
    for (const f of files) assert.equal(read(f), before[f], f + " 恢复成最初的样子");
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(join(tmpdir(), "." + basename(dir) + "-backup"), { recursive: true, force: true });
  }
});

test("重转一张图：这张图名下连线的属性（原型里手工加的）和泳道成员关系的属性都还在；映射里删掉的声明关系，网里那条也删", () => {
  const input = { id: "j", ...view("j", [["a", "A", "step", "lane-0"], ["b", "B", "node"]], [["e", "a", "b"]], [["lane-0", "执行方"]]), mapping: { lanes: { "lane-0": "worker" } }, order: ["j"] };
  const first = buildGraph(input);
  const exec = "j:a:exec";
  assert(relation(first.graph, "j:e") && relation(first.graph, exec));
  // 原型里给两条线各加一个属性（导出整包写回后网里就是这样）
  const edited = { ...first.graph, edges: first.graph.edges.map((e) => (/^j:(e|a:exec)$/.test(e.id) ? { ...e, props: { 备注: "手工加的" } } : e)) };
  const again = buildGraph({ graph: edited, previous: asView("j", first), ...input });
  assert.deepEqual(relation(again.graph, "j:e").props, { 备注: "手工加的" }, "图稿连线的属性要带过来");
  assert.deepEqual(relation(again.graph, exec).props, { 备注: "手工加的" }, "泳道成员关系的属性要带过来");
  // 声明的关系：声明在就有，声明删了就没；端点没了上一轮留下的也删，并列出来
  const declared = declareRelations(again.graph, { id: "m", relations: [{ from: "a", to: "b", label: "核查", basis: "说明" }] });
  assert(relation(declared.graph, "rel:m:a-b"));
  const kept = declareRelations(declared.graph, { id: "m", relations: [{ from: "a", to: "b", label: "核查", basis: "说明" }, { from: "b", to: "worker" }] });
  assert.deepEqual(kept.dropped, []);
  assert.equal(kept.graph.edges.filter((e) => e.id.startsWith("rel:m:")).length, 2, "重复声明的不算删");
  const gone = declareRelations(kept.graph, { id: "m", relations: [{ from: "b", to: "worker" }] });
  assert.deepEqual(gone.dropped, ["rel:m:a-b"]);
  assert(!relation(gone.graph, "rel:m:a-b") && relation(gone.graph, "rel:m:b-worker"), "别的声明不受影响");
  const none = declareRelations(kept.graph, { id: "m", relations: [] });
  assert.deepEqual(none.dropped.sort(), ["rel:m:a-b", "rel:m:b-worker"]);
  assert(!none.graph.edges.some((e) => e.id.startsWith("rel:m:")));
  // 端点所在的图还没转出来：记为待补，不建；上一轮留下的（端点后来删了）也去掉
  const pending = declareRelations(kept.graph, { id: "m", relations: [{ from: "a", to: "ghost" }, { from: "b", to: "worker" }] });
  assert.deepEqual(pending.errors, []);
  assert.deepEqual(pending.pending, ["rel:m:a-ghost：ghost"]);
  const stale = declareRelations({ ...kept.graph, edges: [...kept.graph.edges, { ...kept.graph.edges[0], id: "rel:m:a-ghost", from: "a", to: "a" }] }, { id: "m", relations: [{ from: "a", to: "ghost" }] });
  assert.deepEqual(stale.dropped.sort(), ["rel:m:a-b", "rel:m:b-worker", "rel:m:a-ghost（端点已不在网里）"].sort());
  assert(!stale.graph.edges.some((e) => e.id.startsWith("rel:m:")));
});

test("真实数据：给部署图的 store-data 这条线加属性，重转部署视图后属性还在；给映射加一条 QA 关系重转能看到，删掉声明再转网里也没有了", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-reconvert-"));
  try {
    const script = resolve(here, "convert.mjs");
    cpSync(resolve(here, "../../../../atlas-prototype/architecture/public/diagrams"), dir, { recursive: true });
    // 图稿和映射复制到临时目录再转：复核清单写在图稿旁边，不能动项目里真正的那份
    const src = resolve(diagrams, "04 部署视图.excalidraw");
    const deploy = join(dir, "04 部署视图.excalidraw");
    cpSync(src, deploy);
    cpSync(src.replace(/\.excalidraw$/, ".mapping.json"), deploy.replace(/\.excalidraw$/, ".mapping.json"));
    const run = () => execFileSync("node", [script, deploy, "--id", "ict-deployment", "--title", "部署视图", "--view", "deployment", "--out", dir], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    run();
    const g = JSON.parse(readFileSync(join(dir, "graph.json"), "utf8"));
    assert(relation(g, "ict-deployment:store-data"));
    const withProps = { ...g, edges: g.edges.map((e) => (e.id === "ict-deployment:store-data" ? { ...e, props: { 一致性: "主备" } } : e)) };
    writeFileSync(join(dir, "graph.json"), JSON.stringify(withProps, null, 2) + "\n");
    // 映射里加一条 QA 关系
    const mappingPath = deploy.replace(/\.excalidraw$/, ".mapping.json");
    const original = readFileSync(mappingPath, "utf8");
    const mapping = JSON.parse(original);
    const extra = { from: "gateway", to: "academy-db", label: "QA", basis: "测试用" };
    try {
      writeFileSync(mappingPath, JSON.stringify({ ...mapping, relations: [...(mapping.relations ?? []), extra] }, null, 2) + "\n");
      run();
      let after = JSON.parse(readFileSync(join(dir, "graph.json"), "utf8"));
      assert.deepEqual(relation(after, "ict-deployment:store-data").props, { 一致性: "主备" }, "复转不清掉连线属性");
      assert(relation(after, "rel:ict-deployment:gateway-academy-db"), "新声明的关系在网里");
      // 删掉这条声明再转：网里也没有了
      writeFileSync(mappingPath, JSON.stringify({ ...mapping, relations: (mapping.relations ?? []) }, null, 2) + "\n");
      run();
      after = JSON.parse(readFileSync(join(dir, "graph.json"), "utf8"));
      assert(!relation(after, "rel:ict-deployment:gateway-academy-db"), "删掉的声明不留旧关系");
      assert(relation(after, "ict-deployment:store-data") && after.edges.length === g.edges.length, "别的都在");
    } finally {
      writeFileSync(mappingPath, original);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("绑定了实体的分区：标题跟实体名称走，图里的叫法不同时记成这张图自己的叫法", () => {
  const built = buildGraph({ id: "dev", ...view("dev", [["page", "页面", "node", "repo-0"], ["other", "别的", "node", "repo-1"]], [], [["repo-0", "academy-web"], ["repo-1", "后端代码仓"]]), mapping: { lanes: { "repo-0": "repo-web", "repo-1": { id: "repo-server", name: "academy-server" } } }, entities: { "repo-web": { name: "academy-web" } }, order: ["dev"] });
  assert.equal(built.view.layout.zones["repo-0"].text, undefined, "分区名 = 实体名，不记");
  assert.equal(built.view.layout.zones["repo-1"].text, "后端代码仓");
  assert.equal(built.view.layout.zones["repo-1"].textFor, "academy-server", "记下写这句叫法时的实体名称");
  assert.equal(entity(built.graph, "repo-server").name, "academy-server");
  assert.deepEqual(validateView(built.graph, asView("dev", built)), []);
  const input = { id: "dev", ...view("dev", [["page", "页面", "node", "repo-0"], ["other", "别的", "node", "repo-1"]], [], [["repo-0", "academy-web"], ["repo-1", "后端代码仓"]]), mapping: { lanes: { "repo-0": "repo-web", "repo-1": { id: "repo-server", name: "academy-server" } } }, entities: { "repo-web": { name: "academy-web" } }, order: ["dev"] };
  // 第二遍结果一样
  const again = buildGraph({ graph: built.graph, previous: asView("dev", built), ...input });
  assert.equal(JSON.stringify(again.view.layout.zones), JSON.stringify(built.view.layout.zones));
  // 原型里把实体改了名（整包写回后网里的名称变了）再重转：图稿的叫法原样留着，textFor 还是改名前的名称——原型据此显示新名称，而不是又把旧叫法绑到新名称上
  const renamed = { ...built.graph, nodes: built.graph.nodes.map((n) => (n.id === "repo-server" ? { ...n, name: "academy-server-v2" } : n)) };
  const after = buildGraph({ graph: renamed, previous: asView("dev", built), ...input });
  assert.equal(after.view.layout.zones["repo-1"].text, "后端代码仓");
  assert.equal(after.view.layout.zones["repo-1"].textFor, "academy-server");
  assert.equal(entity(after.graph, "repo-server").name, "academy-server-v2", "实体的新名称以网为准");
});

test("卡片的叫法（同一步骤在两张图里措辞不同）：记 text 和当时的实体名称 textFor；实体改名后重转不会把旧叫法绑到新名称上", () => {
  const first = buildGraph({ id: "scenario", ...view("scenario", [["pick", "选择「我要开班」", "step"]]), order: ["scenario", "journey"] });
  const journey = buildGraph({ graph: first.graph, id: "journey", ...view("journey", [["j1", "点开班", "step"]]), mapping: { nodes: { j1: { entity: "pick" } } }, order: ["scenario", "journey"] });
  const card = journey.view.layout.nodes.pick;
  assert.deepEqual(card.text, { name: "点开班" });
  assert.equal(card.textFor, "选择「我要开班」");
  assert.deepEqual(validateView(journey.graph, asView("journey", journey)), []);
  const renamed = { ...journey.graph, nodes: journey.graph.nodes.map((n) => (n.id === "pick" ? { ...n, name: "开班 v2" } : n)) };
  const again = buildGraph({ graph: renamed, previous: asView("journey", journey), id: "journey", ...view("journey", [["j1", "点开班", "step"]]), mapping: { nodes: { j1: { entity: "pick" } } }, order: ["scenario", "journey"] });
  assert.deepEqual(again.view.layout.nodes.pick.text, { name: "点开班" });
  assert.equal(again.view.layout.nodes.pick.textFor, "选择「我要开班」");
  // 这张图稿自己的叫法改了：按当时的实体名称重新记
  const redrawn = buildGraph({ graph: again.graph, previous: asView("journey", again), id: "journey", ...view("journey", [["j1", "点一下开班", "step"]]), mapping: { nodes: { j1: { entity: "pick" } } }, order: ["scenario", "journey"] });
  assert.deepEqual(redrawn.view.layout.nodes.pick.text, { name: "点一下开班" });
  assert.equal(redrawn.view.layout.nodes.pick.textFor, "开班 v2");
});

// 按 main() 的流程把十张图转一遍：转完每张都把各映射里声明的关系按声明补上；prev 给上一次的结果就是在旧数据上重转
function syncAll(prev) {
  const journeys = resolve(diagrams, "../journeys");
  const sources = [
    ["ict-logical", "diagrams/01 逻辑视图", "logical"],
    ["ict-process", "diagrams/02 进程视图", "process"],
    ["ict-development", "diagrams/03 开发视图", "development"],
    ["ict-deployment", "diagrams/04 部署视图", "deployment"],
    ["ict-scenario", "diagrams/05 场景视图", "scenario"],
    ...[1, 2, 3, 4, 5].map((i) => ["journey-s" + i, "journeys/S" + i + " " + ["旧链接访问", "申请入驻", "教师开班", "入班学习", "身份查询超时"][i - 1], "journey"]),
  ];
  const order = sources.map(([id]) => id);
  const declared = new Map();
  // 各图映射里的复用声明（命令行里由 reusedEdges 从文件读，这里直接从读进来的映射里攒）
  const reused = new Map();
  for (const [id, path, kind] of sources) {
    const mapPath = resolve(diagrams, "..", path + (kind === "journey" ? " 用户旅程.excalidraw" : ".excalidraw")).replace(/\.excalidraw$/, ".mapping.json");
    const mapping = existsSync(mapPath) ? JSON.parse(readFileSync(mapPath, "utf8")) : {};
    for (const [arrow, decl] of Object.entries(mapping.edges ?? {})) if (decl.relation) reused.set(decl.relation, { view: id, arrow, decl });
  }
  let graph = prev?.graph ?? null;
  const views = [];
  for (const [id, path, kind] of sources) {
    const file = resolve(diagrams, "..", path + (kind === "journey" ? " 用户旅程.excalidraw" : ".excalidraw"));
    const mapPath = file.replace(/\.excalidraw$/, ".mapping.json");
    const mapping = existsSync(mapPath) ? JSON.parse(readFileSync(mapPath, "utf8")) : {};
    const { review, meta, ...rest } = convert(JSON.parse(readFileSync(file, "utf8")), { mapping });
    const built = buildGraph({ graph, previous: prev?.views.find((v) => v.id === id), id, model: rest.model, layout: rest.layout, mapping, order, reused });
    declared.set(id, { id, locals: built.view.locals, relations: mapping.relations ?? [] });
    graph = built.graph;
    for (const d of declared.values()) graph = declareRelations(graph, d).graph;
    views.push(asView(id, built));
    assert.deepEqual(review.unresolved, [], id);
  }
  return { graph: canonicalGraph(graph, order), views, declared };
}
const edgeBetween = (graph, from, to, label) => graph.edges.find((e) => e.from === from && e.to === to && (label === undefined || e.label === label));

test("十张真实图稿并成一张网：跨视图实体、分区绑定、执行关系都对得上，没有任何端点是分区", () => {
  const { graph, views } = syncAll();
  assert.deepEqual(validateGraph(graph), []);
  for (const v of views) assert.deepEqual(validateView(graph, v), [], v.id);
  assert.deepEqual(entity(graph, "academy-api").views, ["ict-process", "ict-development", "ict-deployment"]);
  assert.deepEqual(entity(graph, "academy-api").lanes, ["journey-s3", "journey-s4", "journey-s5"]);
  assert.equal(entity(graph, "academy-api").name, "Academy API");
  assert.deepEqual(entity(graph, "user-center").views, ["ict-process", "ict-deployment"]);
  assert.equal(entity(graph, "user-center").name, "用户中心");
  assert.deepEqual(entity(graph, "browser").lanes, ["journey-s1"]);
  assert.equal(graph.edges.filter((e) => e.label === "执行").length, 43);
  assert.equal(graph.edges.filter((e) => e.label === "包含").length, 9);
  assert.equal(graph.edges.filter((e) => [e.from, e.to].some((v) => v == null || String(v).startsWith("zone:"))).length, 0);
  assert.equal(graph.nodes.length, 110);
  assert.equal(graph.edges.length, 249);
  // 同一事实画在两张图里：进程图「查询学院角色」就是部署图 academy-api → user-center 那条线，场景图 S3 第一步就是旅程 S3 的第一条箭头；
  // 关系只有一个，画在哪几张图里都登记上；虚线各图按自己的画法记在布局里
  const shared = relation(graph, "ict-deployment:profile");
  assert.deepEqual([shared.from, shared.to, shared.label, shared.dashed], ["academy-api", "user-center", "查询学院角色", true]);
  assert.deepEqual(shared.views, ["ict-process", "ict-deployment"]);
  assert.ok(!relation(graph, "ict-process:role"));
  assert.equal(views.find((v) => v.id === "ict-process").locals.edges.role, "ict-deployment:profile");
  assert.equal(views.find((v) => v.id === "ict-process").layout.edges["ict-deployment:profile"].dashed, false);
  assert.equal(views.find((v) => v.id === "ict-deployment").layout.edges["ict-deployment:profile"].dashed, undefined);
  assert.deepEqual(relation(graph, "journey-s3:arrow-s3-pick--s3-click").views, ["ict-scenario", "journey-s3"]);
  assert.equal(views.find((v) => v.id === "ict-scenario").locals.edges["S3-edge1"], "journey-s3:arrow-s3-pick--s3-click");
  // 每张视图放在网里的节点数 = 原图的节点数（并成同一个实体的步骤在两张图里各有一张卡片）
  const expected = { "ict-logical": 13, "ict-process": 5, "ict-development": 12, "ict-deployment": 16, "ict-scenario": 25, "journey-s1": 7, "journey-s2": 8, "journey-s3": 11, "journey-s4": 7, "journey-s5": 10 };
  for (const v of views) assert.equal(Object.keys(v.layout.nodes).length, expected[v.id], v.id);
  // 三个代码仓是实体，开发图的三个分区分别绑定它们；构建边从代码仓出发
  for (const [zone, repo] of [["repo-0", "repo-academy-web"], ["repo-1", "repo-academy-contracts"], ["repo-2", "repo-academy-server"]]) {
    assert.equal(views.find((v) => v.id === "ict-development").layout.zones[zone].entity, repo);
    assert.equal(entity(graph, repo).kind, "repository");
    assert.ok(graph.edges.some((e) => e.from === repo && e.label === "构建"), repo);
  }
});

test("场景表和旅程里的同一步骤是同一个实体：15 组按映射合并，措辞不同的留在各自的视图里", () => {
  const { graph, views } = syncAll();
  const scenario = views.find((v) => v.id === "ict-scenario").layout.nodes,
    s2 = views.find((v) => v.id === "journey-s2").layout.nodes,
    s3 = views.find((v) => v.id === "journey-s3").layout.nodes;
  const pairs = { "S1-0": "s1-open", "S1-2": "s1-land", "S2-0": "s2-see", "S2-1": "s2-go", "S2-2": "s2-back", "S3-0": "s3-pick", "S3-1": "s3-click", "S3-2": "s3-create", "S3-3": "s3-retry", "S4-0": "s4-link", "S4-1": "s4-enter", "S4-2": "s4-enroll", "S5-0": "s5-open", "S5-2": "s5-public", "S5-3": "s5-restrict" };
  for (const [card, step] of Object.entries(pairs)) {
    assert.ok(!entity(graph, card), card + " 不再是单独的实体");
    assert.deepEqual(entity(graph, step).views, ["ict-scenario", "journey-s" + step[1]], step);
    assert.equal(entity(graph, step).kind, "step");
    assert.ok(scenario[step], step + " 场景图里有卡片");
    assert.ok(views.some((v) => v.id === "journey-s" + step[1] && v.layout.nodes[step]), step + " 旅程图里有卡片");
  }
  // 场景图和旅程图之间不再有同名的步骤卡
  const seen = new Set();
  for (const n of graph.nodes.filter((n) => ["step", "stage"].includes(n.kind))) {
    assert.ok(!seen.has(n.name), "同名的步骤卡还有两份：" + n.name);
    seen.add(n.name);
  }
  // 名称、说明以排在前面的场景图为准；说法一样的不记，说法不同的记在旅程图自己的布局里，卡片画出来还是原图的话
  assert.equal(scenario["s3-create"].text, undefined);
  assert.equal(s3["s3-create"].text, undefined);
  assert.deepEqual([entity(graph, "s3-click").name, entity(graph, "s3-click").detail], ["选择「我要开班」", "服务端复核授权"]);
  assert.equal(scenario["s3-click"].text, undefined);
  assert.deepEqual(s3["s3-click"].text, { detail: "从课程详情发起" });
  assert.deepEqual(s3["s3-retry"].text, { name: "同编号重试不重复建班", detail: "返回同一班级，不再创建" }, "旅程里重试卡的叫法记在它自己的布局里");
  assert.deepEqual([entity(graph, "s3-retry").name, entity(graph, "s3-retry").detail], ["重试不重复建班", "无权限时拒绝操作"], "实体本身仍以场景表为准");
  assert.deepEqual(entity(graph, "s3-reject").views, ["journey-s3"], "拒绝开班是第 6 轮新增的步骤，只在旅程里");
  assert.equal(scenario["s2-see"].text, undefined);
  assert.deepEqual([entity(graph, "s2-see").name, entity(graph, "s2-see").detail], ["成为华为 ICT 学院", "查看入驻条件"], "名称以排在前面的场景图为准");
  assert.deepEqual(scenario["s2-see"], { x: 287, y: 329, w: 267, h: 105, stroke: "#C7D3DF", fill: "#F4F7FA" }, "场景图里的摆放不变");
  // 对应多个步骤的 5 张阶段卡是各自的实体，类型「场景阶段」
  for (const card of ["S1-1", "S1-3", "S2-3", "S4-3", "S5-1"]) {
    assert.equal(entity(graph, card).kind, "stage", card);
    assert.deepEqual(entity(graph, card).views, ["ict-scenario"]);
  }
});

test("场景索引卡连到四个阶段和参与者；对应多个步骤的阶段卡用「展开为」连到步骤", () => {
  const { graph } = syncAll();
  const stages = (n) => graph.edges.filter((e) => e.from === "S" + n + "-index" && ["入口", "关键操作", "业务结果", "验收条件"].includes(e.label)).map((e) => e.label + "→" + e.to).sort();
  assert.deepEqual(stages(3), ["业务结果→s3-create", "入口→s3-pick", "关键操作→s3-click", "验收条件→s3-retry"].sort());
  assert.deepEqual(stages(5), ["业务结果→s5-public", "入口→s5-open", "关键操作→S5-1", "验收条件→s5-restrict"].sort());
  for (const n of [1, 2, 3, 4, 5]) assert.equal(graph.edges.filter((e) => e.from === "S" + n + "-index").length, 5, "S" + n);
  assert.equal(edgeBetween(graph, "S3-index", "teacher", "参与者").id, "rel:ict-scenario:S3-index-teacher");
  const expand = (from) => graph.edges.filter((e) => e.from === from && e.label === "展开为").map((e) => e.to).sort();
  assert.deepEqual(expand("S5-1"), ["s5-list", "s5-timeout"]);
  assert.deepEqual(expand("S1-1"), ["s1-keep", "s1-parse"]);
  assert.deepEqual(expand("S4-3"), ["s4-enroll", "s4-join", "s4-progress"]);
  assert.ok(graph.edges.filter((e) => e.label === "展开为").every((e) => e.views.length === 0 && e.basis), "都不画在图上，每条带依据");
});

test("两条验收路径：教师开班 → 创建教学班级 → Academy API → 部署与数据；院校申请 → 伙伴系统", () => {
  const { graph } = syncAll();
  // 每一跳写出实际的方向：「执行」是服务 → 步骤，从步骤往回找服务走的就是它
  const path = (ids) =>
    ids
      .slice(1)
      .map((id, i) => graph.edges.find((e) => (e.from === ids[i] && e.to === id) || (e.from === id && e.to === ids[i])))
      .map((e) => e && e.from + " → " + e.to + " · " + e.label + "（" + e.id + "）");
  assert.deepEqual(path(["S3-index", "s3-create", "academy-api", "academy-db"]), [
    "S3-index → s3-create · 业务结果（rel:ict-scenario:S3-index-S3-2）",
    "academy-api → s3-create · 执行（journey-s3:s3-create:exec）",
    "academy-api → academy-db · （ict-deployment:store-data）",
  ]);
  assert.deepEqual(path(["S3-index", "s3-create", "class", "model"]), [
    "S3-index → s3-create · 业务结果（rel:ict-scenario:S3-index-S3-2）",
    "s3-create → class · 创建（rel:ict-logical:s3-create-class）",
    "model → class · 定义（rel:ict-development:model-class）",
  ]);
  // 代码与部署：步骤 → 服务 → 接口 → 数据模型 → 业务对象；服务 ← 网关 ← 镜像 ← 代码仓
  assert.deepEqual(path(["s3-create", "academy-api", "api", "model", "class"]), [
    "academy-api → s3-create · 执行（journey-s3:s3-create:exec）",
    "academy-api → api · 实现（ict-development:api-ref）",
    "api → model · （ict-development:uses）",
    "model → class · 定义（rel:ict-development:model-class）",
  ]);
  assert.deepEqual(path(["academy-api", "academy-gateway", "artifact-2", "repo-academy-server"]), [
    "academy-gateway → academy-api · （ict-deployment:app-route）",
    "artifact-2 → academy-gateway · 部署为（rel:ict-development:artifact-2-academy-gateway）",
    "repo-academy-server → artifact-2 · 构建（ict-development:build-2）",
  ]);
  assert.deepEqual(path(["S2-index", "s2-go", "s2-review", "partner-system", "apply"]), [
    "S2-index → s2-go · 关键操作（rel:ict-scenario:S2-index-S2-1）",
    "s2-go → s2-review · （journey-s2:arrow-s2-go--s2-review）",
    "partner-system → s2-review · 执行（journey-s2:s2-review:exec）",
    "apply → partner-system · 提交（rel:ict-logical:apply-partner-system）",
  ]);
  assert.deepEqual([edgeBetween(graph, "apply", "partner-system").basis], ["院校合作申请的说明「伙伴系统受理与审核」"]);
  // 声明的关系一条都不会画到图上
  assert.ok(graph.edges.filter((e) => e.id.startsWith("rel:")).every((e) => e.views.length === 0));
});

test("声明的关系按声明重建：转第二遍、在上一遍的结果上重转，写出来的一个字节都不差；属性和用户关系不丢、不复制", () => {
  const first = syncAll();
  const again = syncAll(first);
  assert.equal(JSON.stringify(again.graph), JSON.stringify(first.graph));
  assert.deepEqual(again.views.map((v) => v.layout), first.views.map((v) => v.layout));
  // 给一条声明的关系加了属性、从步骤连了一条用户关系，再转一遍
  const touched = structuredClone(first.graph);
  touched.edges.find((e) => e.id === "rel:ict-logical:s3-create-class").props = { 备注: "开班时生成邀请码" };
  touched.edges.push({ id: "e-user", from: "s3-create", to: "academy-db", label: "", dashed: false, bidirectional: false, arrow: true, unresolved: false, props: {}, views: [], origin: "edit" });
  const third = syncAll({ graph: touched, views: first.views });
  assert.deepEqual(third.graph.edges.find((e) => e.id === "rel:ict-logical:s3-create-class").props, { 备注: "开班时生成邀请码" });
  assert.deepEqual(third.graph.edges.find((e) => e.id === "e-user"), touched.edges.find((e) => e.id === "e-user"));
  assert.equal(third.graph.edges.length, first.graph.edges.length + 1);
  assert.equal(new Set(third.graph.edges.map((e) => e.id)).size, third.graph.edges.length, "没有重复 id");
});

test("映射里的 standalone 实体、属性默认值、泳道依据：目标入口这种不在图里的实体能建、重转不重复；已有的属性不被映射盖掉；部署图分区的成员关系带依据", () => {
  const built = () => view("deploy", [["a", "A", "service", "z"]], [], [["z", "通用区"]]);
  const mapping = {
    lanes: { z: { id: "pool", kind: "location", name: "通用区", label: "托管", basis: "部署视图：画在分区里", props: { 状态: "建议" } } },
    entities: { a: { props: { 负责人: "验收组" } }, pool: { props: { 待核对: "节点与副本数" } }, "target-entry": { standalone: true, name: "目标入口", detail: "developer.huawei.com", kind: "entry", props: { 地址: "https://developer.huawei.com" } } },
    relations: [{ from: "a", to: "target-entry", label: "入口", basis: "页眉", props: { 状态: "待核对" } }],
  };
  const first = buildGraph({ id: "deploy", ...built(), mapping, order: ["deploy"] });
  const node = (g, id) => g.nodes.find((n) => n.id === id);
  assert.deepEqual([node(first.graph, "target-entry").name, node(first.graph, "target-entry").views, node(first.graph, "target-entry").kind], ["目标入口", [], "entry"], "不在图里的实体建出来了");
  assert.equal(node(first.graph, "target-entry").props.地址, "https://developer.huawei.com");
  assert.equal(node(first.graph, "pool").kind, "location");
  assert.deepEqual(node(first.graph, "a").props, { 负责人: "验收组" }, "映射里的属性默认值补到实体上");
  const hosted = first.graph.edges.find((e) => e.id === "deploy:a:exec");
  assert.deepEqual([hosted.from, hosted.to, hosted.label, hosted.basis, hosted.props], ["pool", "a", "托管", "部署视图：画在分区里", { 状态: "建议" }], "泳道成员关系用绑定里的标签、依据和属性");
  // 声明的关系按声明建，映射里的 props 是默认值
  const declared = declareRelations(first.graph, { id: "deploy", locals: first.view.locals, relations: mapping.relations });
  assert.deepEqual(declared.graph.edges.find((e) => e.id === "rel:deploy:a-target-entry").props, { 状态: "待核对" });
  assert.deepEqual(declared.pending, [], "目标入口已经建出来了，声明不算待补");
  assert.deepEqual(validateGraph(first.graph), []);
  // 原型里用户改过的属性、映射再转一遍：用户的值留着，映射的默认值只补缺
  const touched = structuredClone(first.graph);
  node(touched, "a").props.负责人 = "张三";
  node(touched, "a").props.备注 = "手填";
  const again = buildGraph({ graph: touched, previous: asView("deploy", first), id: "deploy", ...built(), mapping, order: ["deploy"] });
  assert.deepEqual(node(again.graph, "a").props, { 负责人: "张三", 备注: "手填" }, "用户改过的属性不被映射盖掉");
  assert.equal(again.graph.nodes.filter((n) => n.id === "target-entry").length, 1, "重转不重复建");
  assert.deepEqual(node(again.graph, "target-entry").props, { 地址: "https://developer.huawei.com" });
  // 没给 kind 的 standalone 是映射写错了：报错、不建
  const bad = buildGraph({ id: "deploy", ...built(), mapping: { entities: { ghost: { standalone: true, name: "幽灵" } } }, order: ["deploy"] });
  assert(bad.review.errors.some((e) => /ghost 标了 standalone/.test(e)), bad.review.errors.join("；"));
  assert(!node(bad.graph, "ghost"));
  // 局部 id 和网里 id 不一样时（部署图的 service → academy-api），成员关系的 id 跟网里的实体走，和原型里拖卡片、移出卡片找的是同一条
  const renamed = buildGraph({ id: "deploy", ...built(), mapping: { nodes: { a: { entity: "svc" } }, lanes: { z: "pool" }, entities: { svc: { name: "A" }, pool: { name: "通用区", kind: "location" } } }, order: ["deploy"] });
  assert.deepEqual([renamed.view.locals.nodes.a, renamed.view.locals.edges["a:exec"], renamed.graph.edges.find((e) => e.id === "deploy:svc:exec")?.to], ["svc", "deploy:svc:exec", "svc"]);
  assert.ok(!renamed.graph.edges.some((e) => e.id === "deploy:a:exec"));
});

test("旧结构的数据折回：场景卡 S3-2 原来是单独实体，并进 s3-create 后属性和用户连的关系跟过去", () => {
  const old = buildGraph({ id: "scenario", ...view("scenario", [["S3-2", "创建教学班级", "node"]]), order: ["scenario", "journey"] });
  const graph = structuredClone(old.graph);
  entity(graph, "S3-2").props = { 负责人: "张三" };
  graph.nodes.push({ id: "academy-db", name: "Academy DB", detail: "", kind: "database", props: {}, views: [], origin: "edit" });
  for (const [id, to] of [["e-user", "academy-db"], ["e-dup", "s3-return"]])
    graph.edges.push({ id, from: "S3-2", to, label: "", dashed: false, bidirectional: false, arrow: true, unresolved: false, props: {}, views: [], origin: "edit" });
  const journey = buildGraph({ graph, id: "journey", ...view("journey", [["s3-create", "创建教学班级", "step"], ["s3-return", "返回班级", "step"]], [["back", "s3-create", "s3-return"]]), order: ["scenario", "journey"] });
  const again = buildGraph({ graph: journey.graph, previous: asView("scenario", old), id: "scenario", ...view("scenario", [["S3-2", "创建教学班级", "step"]]), mapping: { nodes: { "S3-2": { entity: "s3-create" } } }, order: ["scenario", "journey"] });
  assert.ok(!entity(again.graph, "S3-2"));
  assert.deepEqual(entity(again.graph, "s3-create").props, { 负责人: "张三" });
  assert.deepEqual(entity(again.graph, "s3-create").views, ["scenario", "journey"], "两张图都在，顺序按索引（先转哪张不影响）");
  const user = again.graph.edges.find((e) => e.id === "e-user");
  assert.deepEqual([user.from, user.to], ["s3-create", "academy-db"], "用户连的关系改指到新实体");
  assert.ok(!again.graph.edges.some((e) => e.id === "e-dup"), "和旅程里已有的 s3-create → s3-return 一模一样，不复制");
  assert.equal(again.view.locals.nodes["S3-2"], "s3-create");
  assert.deepEqual(validateGraph(again.graph), []);
  assert.deepEqual(validateView(again.graph, asView("scenario", again)), []);
});

test("声明的关系：端点还没转出来时先记着不写，转出来后补上；重复声明不多出来", () => {
  const logical = buildGraph({ id: "logical", ...view("logical", [["apply", "院校合作申请", "external"]]), order: ["logical", "deploy"] });
  const declared = { id: "logical", locals: logical.view.locals, relations: [{ from: "apply", to: "partner-system", label: "提交", basis: "说明里写着伙伴系统受理与审核" }] };
  const first = declareRelations(logical.graph, declared);
  assert.equal(first.graph.edges.length, 0);
  assert.deepEqual(first.pending, ["rel:logical:apply-partner-system：partner-system"]);
  const deploy = buildGraph({ graph: first.graph, id: "deploy", ...view("deploy", [["partner", "伙伴系统", "external"]]), mapping: { nodes: { partner: { entity: "partner-system" } } }, order: ["logical", "deploy"] });
  const second = declareRelations(deploy.graph, declared);
  const e = second.graph.edges[0];
  assert.deepEqual([e.id, e.from, e.to, e.label, e.views, e.basis], ["rel:logical:apply-partner-system", "apply", "partner-system", "提交", [], "说明里写着伙伴系统受理与审核"]);
  assert.equal(declareRelations(second.graph, declared).graph.edges.length, 1);
  assert.deepEqual(declareRelations(second.graph, declared).graph, second.graph);
  assert.deepEqual(validateGraph(second.graph), []);
});

test("校验拒绝：重复的实体 id、重复的关系 id、断边、分区当端点、声明的关系指向不存在的实体", () => {
  const built = buildGraph({ id: "deploy", ...view("deploy", [["a", "A", "service"], ["b", "B", "database"]], [["e", "a", "b"]]), order: ["deploy"] });
  const g = built.graph;
  assert.match(validateGraph({ ...g, nodes: [...g.nodes, { ...g.nodes[0] }] }).join(), /实体 a 重复/);
  assert.match(validateGraph({ ...g, edges: [...g.edges, { ...g.edges[0] }] }).join(), /关系 deploy:e 重复/);
  assert.match(validateGraph({ ...g, edges: [{ ...g.edges[0], to: "nope" }] }).join(), /端点 nope 不是实体/);
  assert.match(validateGraph({ ...g, edges: [{ ...g.edges[0], from: "zone:deploy:x" }] }).join(), /不是实体/);
  const declared = declareRelations(g, { id: "logical", relations: [{ from: "a", to: "ghost" }] });
  assert.equal(declared.graph.edges.length, 1, "指向不存在实体的声明不写进网里，只记在复核清单里");
  assert.deepEqual(declared.pending, ["rel:logical:a-ghost：ghost"]);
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


// ---- 第 8 轮：人和 Agent 改图稿再同步的可靠性 ----
const SCRIPT = resolve(here, "convert.mjs");
// 临时目录里放一份数据 + 一张图稿（和映射），用命令行跑一遍；返回退出码和输出
function cli(scene, { mapping = null, extra = [], data = resolve(here, "../../../../atlas-prototype/architecture/public/diagrams"), id = "ict-deployment", title = "部署视图", view = "deployment" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "atlas-r8-"));
  cpSync(data, dir, { recursive: true });
  const file = join(dir, "04 部署视图.excalidraw");
  writeFileSync(file, JSON.stringify(scene));
  if (mapping) writeFileSync(join(dir, "04 部署视图.mapping.json"), JSON.stringify(mapping));
  const run = (more) => {
    try {
      return { code: 0, out: execFileSync("node", [SCRIPT, file, "--out", dir, "--id", id, "--title", title, "--view", view, ...extra, ...more], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], cwd: resolve(here, "../../../..") }) };
    } catch (e) {
      return { code: e.status, out: (e.stdout ?? "") + (e.stderr ?? "") };
    }
  };
  return { dir, run, out: dir, file };
}

test("第 8 轮 ① 箭头方向：只有终点有箭头是正向，只有起点有箭头是反向（关系和锚点都掉头），两头都有是双向，两头都没有是没方向的线；折线、带字也一样", () => {
  const scene = { elements: [
    ...box("a", 100, 100, 120, 60, "A"),
    ...box("b", 500, 400, 120, 60, "B"),
    arrow("normal", 220, 110, 500, 410),
    arrow("reversed", 220, 130, 500, 430, { startArrowhead: "arrow", endArrowhead: null }),
    arrow("both", 220, 150, 500, 450, { startArrowhead: "arrow", endArrowhead: "arrow" }),
    arrow("plain", 220, 120, 500, 420, { startArrowhead: null, endArrowhead: null }),
    // 折线 + 带字：先向右再向下，文字骑在线上
    arrow("elbow", 220, 110, 560, 400, { points: [[0, 0], [340, 0], [340, 290]], startArrowhead: "arrow", endArrowhead: null }),
    el("text", "elbow-label", 300, 80, 60, 20, { text: "提交" }),
  ] };
  const doc = convert(scene, { mapping: { edgeLabels: { elbow: "elbow-label" } } });
  const L = doc.layout.edges;
  assert.deepEqual([edge(doc, "normal").from, edge(doc, "normal").to, edge(doc, "normal").bidirectional, edge(doc, "normal").arrow], ["a", "b", false, true]);
  assert.deepEqual([edge(doc, "reversed").from, edge(doc, "reversed").to, edge(doc, "reversed").bidirectional, edge(doc, "reversed").arrow], ["b", "a", false, true], "反向：关系是 B → A，不是双向");
  assert.deepEqual([L.reversed.from.side, L.reversed.to.side], ["left", "right"], "画出来的起点锚点在 B 上（箭头元素终点那头），终点锚点在 A 上");
  assert.deepEqual([edge(doc, "both").from, edge(doc, "both").to, edge(doc, "both").bidirectional], ["a", "b", true]);
  assert.deepEqual([edge(doc, "plain").from, edge(doc, "plain").to, edge(doc, "plain").bidirectional, edge(doc, "plain").arrow], ["a", "b", false, false], "没箭头的线：arrow 是 false，原型不画箭头");
  assert.deepEqual([edge(doc, "elbow").from, edge(doc, "elbow").to, edge(doc, "elbow").label], ["b", "a", "提交"], "折线带字：方向掉头，字还在");
  assert.deepEqual(L.elbow.via.map((v) => v.end), ["to"], "拐点跟着哪头走也掉头");
  assert.deepEqual([L.normal.from.side, L.normal.to.side, L.elbow.straight, L.normal.straight], ["right", "left", false, true], "折线和直线都记着走向");
  assert.deepEqual(doc.review.unresolved, []);
  assert.deepEqual(valid("deploy", doc), []);
  // 生成器产出的连线 id 写着方向：画出来的方向要和它一致
  const wrong = view("j", [["a", "A", "step"], ["b", "B", "step"]], [["arrow-a--b", "b", "a"]]);
  const built = buildGraph({ id: "j", ...wrong, order: ["j"] });
  assert.ok(validateView(built.graph, asView("j", built)).some((e) => /arrow-a--b 实际是 b → a/.test(e)), "反向画了的生成连线要被校验拦住");
  const right = buildGraph({ id: "j", ...view("j", [["a", "A", "step"], ["b", "B", "step"]], [["arrow-a--b", "a", "b"]]), order: ["j"] });
  assert.deepEqual(validateView(right.graph, asView("j", right)), []);
});

test("第 8 轮 ① 映射 reviewedEdges 和图稿里的明确绑定对不上：报出来、不写；绑在已删图形上、绑定和坐标对不上：说清楚是哪条线哪个图形，不再崩", () => {
  const scene = { elements: [
    ...box("a", 100, 100, 120, 60, "A"),
    ...box("b", 500, 400, 120, 60, "B"),
    ...box("c", 500, 100, 120, 60, "C"),
    // 图稿里明确绑到 C，映射还说接到 B
    arrow("store", 220, 130, 500, 130, { endBinding: { elementId: "c", focus: 0, gap: 1 } }),
    // 绑在已经删掉的图形上
    arrow("dangling", 220, 150, 400, 150, { endBinding: { elementId: "ghost", focus: 0, gap: 1 } }),
    // 绑的是 C、坐标却画在 B 上
    arrow("far", 220, 170, 500, 430, { endBinding: { elementId: "c", focus: 0, gap: 1 } }),
    // 绑定和映射一致
    arrow("agree", 220, 190, 500, 450, { endBinding: { elementId: "b", focus: 0, gap: 1 } }),
  ] };
  const doc = convert(scene, { mapping: { reviewedEdges: { store: ["a", "b"], agree: ["a", "b"] } } });
  assert.deepEqual(doc.review.conflicts, [{ id: "store", end: "终点", bound: "c", reviewed: "b" }], "冲突要指明是哪条线、哪头、图稿绑在哪、映射指到哪");
  assert.deepEqual(edge(doc, "agree").from + "→" + edge(doc, "agree").to, "a→b");
  assert.deepEqual(edge(doc, "store").from + "→" + edge(doc, "store").to, "a→b", "真要选的时候按映射，但上面已经报了冲突，命令行不会写");
  assert.match(doc.review.stale.join("\n"), /dangling：终点原来绑在图形 ghost 上，这个图形已经不在图稿里/);
  assert.match(doc.review.stale.join("\n"), /far：终点绑在图形 c 上，坐标却离它 \d+px/);
  assert.deepEqual(edge(doc, "dangling").unresolved, true);
  assert.match(edge(doc, "dangling").note, /终点原来绑在图形 ghost 上，这个图形已经不在图稿里/, "待确认的原因里说清楚了是哪个图形");
  assert.deepEqual(edge(doc, "far").unresolved, true, "绑的是 A、坐标画到 B 上：两个都不可信，留作待确认");
  assert.deepEqual(valid("deploy", doc), []);
  // 映射确认的端点在图稿里没有了（删了 service 这种）：不崩，说清楚是哪个 id，留作待确认，锚点留空
  const gone = convert(scene, { mapping: { reviewedEdges: { store: ["a", "ghost"] } } });
  assert.match(edge(gone, "store").note, /其中 ghost 不是这张图里的节点或分区/);
  assert.equal(edge(gone, "store").unresolved, true);
  assert.equal(gone.layout.edges.store.to, null, "图稿里没有的那头不算锚点");
  assert.deepEqual(valid("deploy", gone), []);
});

test("第 8 轮 ① 命令行：空图默认拦住；dry-run 只读、阻断性错误和实跑一样非零退出；冲突时不写", () => {
  const real = load("04 部署视图");
  // 空图：只剩一段文字
  const empty = cli({ elements: [el("text", "t", 0, 0, 10, 10, { text: "x" })] }, { mapping: mapping("04 部署视图") });
  try {
    const before = readFileSync(join(empty.dir, "graph.json"), "utf8");
    const blocked = empty.run([]);
    assert.equal(blocked.code, 1, blocked.out);
    assert.match(blocked.out, /一个节点都没有/);
    assert.match(blocked.out, /--allow-empty/);
    assert.equal(readFileSync(join(empty.dir, "graph.json"), "utf8"), before, "数据没被覆盖");
    assert.equal(existsSync(join(empty.dir, "ict-deployment.review.md")), false, "没写复核清单");
    const forced = empty.run(["--allow-empty"]);
    assert.equal(forced.code, 0, forced.out);
    assert.equal(JSON.parse(readFileSync(join(empty.dir, "graph.json"), "utf8")).nodes.length, 96, "确认有意的空图才会把只在这张图里的实体去掉（110 − 9 张卡 − 5 个部署位置）");
  } finally {
    rmSync(empty.dir, { recursive: true, force: true });
  }
  // 冲突的图稿：dry-run 只看、不写、退出码 1
  const rewired = structuredClone(real);
  rewired.elements = rewired.elements.map((e) => (e.id === "store-data" ? { ...e, endBinding: { elementId: "admin-db", focus: 0, gap: 4 }, points: [[0, 0], [459, 0], [459, 48]] } : e));
  const conflict = cli(rewired, { mapping: mapping("04 部署视图") });
  try {
    const before = readFileSync(join(conflict.dir, "graph.json"), "utf8");
    const dry = conflict.run(["--dry-run"]);
    assert.equal(dry.code, 1, dry.out);
    assert.match(dry.out, /箭头 store-data：图稿里终点明确绑在 admin-db 上，映射 reviewedEdges 却指到 academy-db/);
    assert.match(dry.out, /dry-run，什么都没写/);
    assert.equal(existsSync(join(conflict.dir, "ict-deployment.review.md")), false, "dry-run 不写复核清单");
    assert.equal(readFileSync(join(conflict.dir, "graph.json"), "utf8"), before);
    const realRun = conflict.run([]);
    assert.equal(realRun.code, 1, realRun.out);
    assert.match(realRun.out, /什么都没写/);
    assert.equal(readFileSync(join(conflict.dir, "graph.json"), "utf8"), before);
    // 删掉映射里那条过时的 reviewedEdges：按图稿的明确绑定接到 admin-db
    const m = mapping("04 部署视图");
    delete m.reviewedEdges["store-data"];
    writeFileSync(join(conflict.dir, "04 部署视图.mapping.json"), JSON.stringify(m));
    const ok = conflict.run([]);
    assert.equal(ok.code, 0, ok.out);
    const g = JSON.parse(readFileSync(join(conflict.dir, "graph.json"), "utf8"));
    const e = g.edges.find((x) => x.id === "ict-deployment:store-data");
    assert.deepEqual([e.from, e.to], ["academy-api", "admin-db"]);
  } finally {
    rmSync(conflict.dir, { recursive: true, force: true });
  }
  // dry-run 正常时退出 0，也什么都不写
  const fine = cli(real, { mapping: mapping("04 部署视图") });
  try {
    const before = readFileSync(join(fine.dir, "ict-deployment.json"), "utf8");
    const dry = fine.run(["--dry-run"]);
    assert.equal(dry.code, 0, dry.out);
    assert.equal(readFileSync(join(fine.dir, "ict-deployment.json"), "utf8"), before);
  } finally {
    rmSync(fine.dir, { recursive: true, force: true });
  }
});

test("第 8 轮 ② 同源重导：图稿没变时看板里的改动（标签、位置、改名、清说明、移出本图、不画）都留着；图稿也改了才冲突，--prefer 二选一；旧数据没有基线时逐条列出盖回去的", () => {
  const src = () => view("deploy", [["a", "A", "service"], ["b", "B", "database"], ["c", "C", "node"]], [["e", "a", "b", "读"], ["f", "a", "c"]], []);
  const first = buildGraph({ id: "deploy", ...src(), revision: "r1", order: ["deploy"] });
  assert.ok(first.view.baseline.nodes.a.geo && first.view.baseline.revision === "r1", "第一次转换写下基线");
  // 看板里的改动：标签、挪卡片、实体改名、清掉卡片说明、移出本图一张卡、一条线不再画
  const g = structuredClone(first.graph), v = { ...structuredClone(asView("deploy", first)), source: { file: "x.excalidraw", revision: "r1", mapping: null } };
  relation(g, "deploy:e").label = "保存（人工编辑）";
  relation(g, "deploy:e").props = { 备注: "手填" };
  entity(g, "a").name = "A（人工）";
  v.layout.nodes.a.x = 999;
  v.layout.nodes.a.text = { detail: "" };
  v.layout.nodes.a.textFor = "A（人工）";
  delete v.layout.nodes.b;
  entity(g, "b").views = [];
  delete v.layout.edges["deploy:e"];
  relation(g, "deploy:e").views = [];
  // 图稿没变：都留着
  const again = buildGraph({ graph: g, previous: v, id: "deploy", ...src(), revision: "r1", order: ["deploy"] });
  assert.deepEqual(again.review.mergeConflicts, []);
  assert.equal(relation(again.graph, "deploy:e").label, "保存（人工编辑）");
  assert.deepEqual(relation(again.graph, "deploy:e").props, { 备注: "手填" });
  assert.equal(entity(again.graph, "a").name, "A（人工）");
  assert.equal(again.view.layout.nodes.a.x, 999);
  assert.equal(again.view.layout.nodes.a.text?.name, undefined, "这张图里手工改的名，不把图稿的旧叫法记成本图说法（那会把改名盖掉）");
  assert.deepEqual(again.view.layout.nodes.a.text, { detail: "" }, "清掉的说明还空着");
  assert.equal(again.view.layout.nodes.b, undefined, "移出本图的卡片继续不画");
  assert.deepEqual(entity(again.graph, "b").views, []);
  assert.deepEqual(relation(again.graph, "deploy:e").views, [], "连着它的线也不画，关系留着");
  assert.deepEqual(again.view.baseline, first.view.baseline, "基线是图稿的样子，不跟着人工改动走");
  assert.deepEqual(validateView(again.graph, asView("deploy", again)), []);
  // 图稿改了：A 挪了位置、e 的标签换了、C 改了说明；和人工改动碰在一起的才冲突
  const moved = src();
  moved.layout.nodes.a = { x: 11, y: 10, w: 120, h: 60 };
  moved.model.edges[0].label = "写";
  moved.model.nodes[2].detail = "图稿新说明";
  const clash = buildGraph({ graph: g, previous: v, id: "deploy", ...moved, revision: "r2", order: ["deploy"] });
  assert.deepEqual(clash.review.mergeConflicts, [
    { what: "卡片 a（A（人工））的位置和大小", source: "(11, 10) · 120×60", current: "(999, 10) · 120×60" },
    { what: "连线 deploy:e（写）的标签", source: "「写」", current: "「保存（人工编辑）」" },
  ], "C 的说明图稿改了、看板没改：不冲突，直接用图稿的；人工改名没碰上图稿的改动：留着");
  assert.equal(entity(clash.graph, "c").detail, "图稿新说明");
  assert.equal(entity(clash.graph, "a").name, "A（人工）");
  const kept = buildGraph({ graph: g, previous: v, id: "deploy", ...moved, revision: "r2", prefer: "local", order: ["deploy"] });
  assert.equal(kept.view.layout.nodes.a.x, 999);
  assert.equal(relation(kept.graph, "deploy:e").label, "保存（人工编辑）");
  assert.equal(kept.review.kept.length, 2);
  const taken = buildGraph({ graph: g, previous: v, id: "deploy", ...moved, revision: "r2", prefer: "source", order: ["deploy"] });
  assert.equal(taken.view.layout.nodes.a.x, 11);
  assert.equal(relation(taken.graph, "deploy:e").label, "写");
  assert.equal(taken.review.taken.length, 2);
  assert.deepEqual(validateView(taken.graph, asView("deploy", taken)), []);
  // 旧数据（没有基线）第一次重转：图稿版本没变，磁盘上的样子当人工改动留着
  const legacy = structuredClone(v);
  delete legacy.baseline;
  const old = buildGraph({ graph: g, previous: legacy, id: "deploy", ...src(), revision: "r1", order: ["deploy"] });
  assert.equal(old.view.layout.nodes.a.x, 999);
  assert.equal(relation(old.graph, "deploy:e").label, "保存（人工编辑）");
  assert.ok(old.view.baseline, "顺手写下基线");
  // 图稿版本变了又没有基线：分不出是谁改的，以图稿为准，但逐条列出盖回去的
  const blind = buildGraph({ graph: g, previous: legacy, id: "deploy", ...moved, revision: "r2", order: ["deploy"] });
  assert.equal(blind.view.layout.nodes.a.x, 11);
  assert.ok(blind.review.overwritten.some((l) => /卡片 a（A（人工））的位置和大小：\(999, 10\) · 120×60 → \(11, 10\)/.test(l)), blind.review.overwritten.join("\n"));
});

test("第 8 轮 ③ 旧连线 id 换了：起止、标签一样而且唯一的，属性跟到新连线上并记下来；同一对节点的多条线按锚点位置对，不按顺序；分不清的留着列出来，不串边", () => {
  const src = () => view("j", [["a", "A", "step"], ["b", "B", "step"], ["c", "C", "step"]], [["arrow-a--b", "a", "b"], ["arrow-b--c", "b", "c"]], []);
  const old = buildGraph({ id: "j", ...view("j", [["a", "A", "step"], ["b", "B", "step"], ["c", "C", "step"]], [["arrow-1", "a", "b"], ["arrow-2", "b", "c"]], []), order: ["j"] });
  relation(old.graph, "j:arrow-1").props = { 备注: "人工加在第一条" };
  relation(old.graph, "j:arrow-2").props = { 负责人: "张三" };
  const prev = asView("j", old);
  const next = buildGraph({ graph: old.graph, previous: prev, id: "j", ...src(), revision: "r2", order: ["j"] });
  assert.deepEqual(relation(next.graph, "j:arrow-a--b").props, { 备注: "人工加在第一条" });
  assert.deepEqual(relation(next.graph, "j:arrow-b--c").props, { 负责人: "张三" });
  assert.ok(!relation(next.graph, "j:arrow-1") && !relation(next.graph, "j:arrow-2"));
  assert.deepEqual(next.review.migrated.map((m) => m.from + "→" + m.to), ["j:arrow-1→j:arrow-a--b", "j:arrow-2→j:arrow-b--c"]);
  assert.deepEqual(next.view.migrations.map((m) => m.from + "→" + m.to), ["j:arrow-1→j:arrow-a--b", "j:arrow-2→j:arrow-b--c"], "视图文件里留着迁移记录");
  // 方向反了的旧线不算：C → B 的旧属性不会跑到 B → C 的新线上，留在旧线（不再画）里等确认
  const reverse = structuredClone(old.graph);
  relation(reverse, "j:arrow-1").props = {};
  relation(reverse, "j:arrow-2").props = {};
  relation(reverse, "j:arrow-2").from = "c";
  relation(reverse, "j:arrow-2").props = { 备注: "C → B 的" };
  const nope = buildGraph({ graph: reverse, previous: prev, id: "j", ...src(), revision: "r2", order: ["j"] });
  assert.deepEqual(relation(nope.graph, "j:arrow-b--c").props, {}, "方向不同就不是同一条线");
  assert.equal(relation(nope.graph, "j:arrow-2").props.备注, "C → B 的");
  assert.deepEqual(relation(nope.graph, "j:arrow-2").views, []);
  assert.deepEqual(nope.review.unmatched.map((u) => u.id), ["j:arrow-2"]);
  assert.deepEqual(nope.review.unmatched[0].candidates, [], "B → C 不是候选：候选只认同方向同标签的");
  // 同一对节点、同样标签的两条旧线，id 的顺序和位置相反；新线也是两条，位置和旧线一一对应——按锚点位置对，不按顺序
  const two = () => {
    const v = view("j", [["a", "A", "step"], ["b", "B", "step"]], [["x1", "a", "b"], ["x2", "a", "b"]], []);
    v.layout.edges.x1 = { from: { side: "bottom", t: 0.8 }, to: { side: "top", t: 0.8 }, straight: true, via: [] };
    v.layout.edges.x2 = { from: { side: "bottom", t: 0.2 }, to: { side: "top", t: 0.2 }, straight: true, via: [] };
    return v;
  };
  const oldTwo = buildGraph({ id: "j", ...view("j", [["a", "A", "step"], ["b", "B", "step"]], [["arrow-1", "a", "b"], ["arrow-3", "a", "b"]], []), order: ["j"] });
  const at = (t) => ({ from: { side: "bottom", t }, to: { side: "top", t }, straight: true, via: [] });
  oldTwo.view.layout.edges["j:arrow-1"] = at(0.2);
  oldTwo.view.layout.edges["j:arrow-3"] = at(0.8);
  relation(oldTwo.graph, "j:arrow-1").props = { 备注: "上面那条" };
  relation(oldTwo.graph, "j:arrow-3").props = { 备注: "下面那条" };
  const paired = buildGraph({ graph: oldTwo.graph, previous: asView("j", oldTwo), id: "j", ...two(), revision: "r2", order: ["j"] });
  assert.deepEqual(relation(paired.graph, "j:x1").props, { 备注: "下面那条" }, "x1 在 t=0.8，对的是旧 arrow-3，不是排在前面的 arrow-1");
  assert.deepEqual(relation(paired.graph, "j:x2").props, { 备注: "上面那条" });
  assert.ok(paired.review.migrated.every((m) => /锚点的位置/.test(m.how)));
  // 两条旧线位置一样、只有一条新线在这个位置上：两条抢一条，分不清，都留着列出来，不猜
  const both = two();
  both.layout.edges.x2 = at(0.2);
  const sameOld = structuredClone(oldTwo);
  sameOld.view.layout.edges["j:arrow-1"] = at(0.8);
  const ambiguous = buildGraph({ graph: sameOld.graph, previous: asView("j", sameOld), id: "j", ...both, revision: "r2", order: ["j"] });
  assert.deepEqual(relation(ambiguous.graph, "j:x1").props, {});
  assert.equal(relation(ambiguous.graph, "j:arrow-1").props.备注, "上面那条");
  assert.equal(relation(ambiguous.graph, "j:arrow-3").props.备注, "下面那条");
  assert.deepEqual(relation(ambiguous.graph, "j:arrow-1").views, []);
  assert.deepEqual(ambiguous.review.unmatched.map((u) => u.id).sort(), ["j:arrow-1", "j:arrow-3"]);
  assert.deepEqual(ambiguous.review.unmatched[0].candidates.sort(), ["j:x1", "j:x2"]);
  assert.deepEqual(ambiguous.review.migrated, []);
  // 旧线的端点在图里已经没有了（C 整个没了）：属性带不过去，列出来让人确认
  const gone = buildGraph({ graph: reverse, previous: prev, id: "j", ...view("j", [["a", "A", "step"], ["b", "B", "step"]], [["arrow-a--b", "a", "b"]], []), revision: "r2", order: ["j"] });
  assert.deepEqual(gone.review.lost.map((l) => [l.id, l.props]), [["j:arrow-2", { 备注: "C → B 的" }]]);
  assert.deepEqual(validateView(gone.graph, asView("j", gone)), []);
});

test("第 8 轮 整包写回时基线和迁移记录原样留着；分区成员关系带着属性重转不被当成旧连线", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-r8-bundle-"));
  try {
    const v = view("deploy", [["a", "A", "service", "z"]], [], [["z", "通用区"]]);
    const built = buildGraph({ id: "deploy", ...v, mapping: { lanes: { z: { id: "pool", kind: "location", name: "通用区", label: "托管", props: { 来源: "部署图" } } }, entities: { pool: { name: "通用区", kind: "location" } } }, revision: "r1", order: ["deploy"] });
    const view1 = { schema: "atlas-view/1", id: "deploy", title: "部署", view: "deployment", group: "4+1 视图", source: { file: "x.excalidraw", revision: "r1", mapping: null }, size: { width: 1000, height: 800 }, ...built.view, migrations: [{ from: "deploy:old", to: "deploy:new", how: "测试", revision: "r0" }] };
    const graph = { ...built.graph, revision: graphRevision(built.graph) };
    writeFileSync(join(dir, "index.json"), JSON.stringify({ diagrams: [{ id: "deploy", title: "部署", view: "deployment", file: "deploy.json", source: "x.excalidraw", subtitle: "", group: "4+1 视图" }] }));
    writeFileSync(join(dir, "graph.json"), JSON.stringify(graph, null, 2) + "\n");
    writeFileSync(join(dir, "deploy.json"), JSON.stringify(view1, null, 2) + "\n");
    // 原型导出的整包：只有网和布局，没有基线
    const layout = structuredClone(view1.layout);
    layout.nodes.a.x += 50;
    const bundle = { schema: "atlas-graph-bundle/1", baseRevision: graph.revision, graph: structuredClone(built.graph), views: { deploy: layout } };
    const done = applyBundle(bundle, dir);
    assert.deepEqual(done.errors, []);
    const written = JSON.parse(readFileSync(join(dir, "deploy.json"), "utf8"));
    assert.deepEqual(written.baseline, view1.baseline, "基线留着");
    assert.deepEqual(written.migrations, view1.migrations);
    assert.equal(written.layout.nodes.a.x, layout.nodes.a.x);
    // 成员关系（托管）带着属性：重转时 id 没变，不算旧连线，属性还在
    const again = buildGraph({ graph: JSON.parse(readFileSync(join(dir, "graph.json"), "utf8")), previous: written, id: "deploy", ...v, mapping: { lanes: { z: { id: "pool", kind: "location", name: "通用区", label: "托管", props: { 来源: "部署图" } } }, entities: { pool: { name: "通用区", kind: "location" } } }, revision: "r1", order: ["deploy"] });
    assert.equal(relation(again.graph, "deploy:a:exec").props.来源, "部署图");
    assert.deepEqual(again.review.unmatched, []);
    assert.deepEqual(again.review.lost, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("第 9 轮 ① 同一事实画在两张图里：映射 edges 声明复用，关系只有一个、两张图各记各的布局；标签共用（没写字的不抹掉别的图写的），虚线各图按自己的画法；转的顺序不同结果一样；端点、方向、叫法对不上要人定", () => {
  // 部署图：服务 → 用户中心，虚线、不写字；进程图：同一对实体，实线、写「查询学院角色」，映射里声明这就是同一条关系
  const home = view("dep", [["svc", "服务", "service"], ["uc", "用户中心", "service"]], [["q", "svc", "uc", ""]]);
  home.model.edges[0].dashed = true;
  const other = view("proc", [["svc", "服务", "service"], ["uc", "用户中心", "service"]], [["role", "svc", "uc", "查询学院角色"]]);
  const decl = { role: { relation: "dep:q" } };
  // 两张图里是同一对实体：和真实映射一样，用 nodes.entity 声明（不按名字猜）
  const who = { svc: { entity: "svc" }, uc: { entity: "uc" }, x: { entity: "x" } };
  const reused = new Map([["dep:q", { view: "proc", arrow: "role", decl: decl.role }]]);
  const order = ["dep", "proc"];
  const one = buildGraph({ id: "dep", ...home, order, revision: "r", reused });
  const two = buildGraph({ graph: one.graph, id: "proc", ...other, mapping: { nodes: who, edges: decl }, order, revision: "r", reused });
  const q = relation(two.graph, "dep:q");
  assert.deepEqual([q.label, q.dashed, q.views], ["查询学院角色", true, ["dep", "proc"]], "关系一个、叫法一个，虚线记主人那张图的，两张图都登记（顺序按索引）");
  assert.equal(relation(two.graph, "proc:role"), undefined, "不再另建一条");
  assert.equal(two.view.locals.edges.role, "dep:q");
  assert.deepEqual([two.view.layout.edges["dep:q"].dashed, one.view.layout.edges["dep:q"].dashed], [false, undefined], "进程图自己的画法记在本图布局里，主人那张不留");
  assert.match(two.review.reused.join(), /role 就是关系 dep:q/);
  assert.deepEqual([validateGraph(two.graph), validateView(two.graph, asView("proc", two)), validateView(two.graph, asView("dep", one))], [[], [], []]);
  // 另一种顺序：先转声明的那张（关系还不存在，先建出来、登记在它名下），再转主人那张——结果一个字节不差
  const first = buildGraph({ id: "proc", ...other, mapping: { nodes: who, edges: decl }, order, revision: "r", reused });
  const second = buildGraph({ graph: first.graph, previous: first.view, id: "dep", ...home, order, revision: "r", reused });
  assert.equal(JSON.stringify(canonicalGraph(second.graph, order)), JSON.stringify(canonicalGraph(two.graph, order)), "两种顺序网一样");
  assert.equal(JSON.stringify(second.view.layout.edges["dep:q"]), JSON.stringify(one.view.layout.edges["dep:q"]), "两种顺序主人的布局一样");
  assert.equal(JSON.stringify(first.view.layout.edges["dep:q"]), JSON.stringify(two.view.layout.edges["dep:q"]), "两种顺序声明那张的布局一样");
  // 不给复用表（直接调 buildGraph）：主人那张也认得出「关系挂着我的名、却不是我画的」，标签不被空字抹掉
  const f2 = buildGraph({ id: "proc", ...other, mapping: { nodes: who, edges: decl }, order, revision: "r" });
  const s2 = buildGraph({ graph: f2.graph, id: "dep", ...home, order, revision: "r" });
  assert.deepEqual([relation(s2.graph, "dep:q").label, relation(s2.graph, "dep:q").dashed], ["查询学院角色", true]);
  // 看板里人工改了叫法，图稿没变重转：哪张图重转都留着人工的
  const edited = structuredClone(two.graph);
  relation(edited, "dep:q").label = "查角色（人工）";
  const again = buildGraph({ graph: edited, previous: two.view, id: "proc", ...other, mapping: { nodes: who, edges: decl }, order, revision: "r", reused });
  assert.equal(relation(again.graph, "dep:q").label, "查角色（人工）", "声明那张重转：人工叫法留着");
  const againHome = buildGraph({ graph: again.graph, previous: one.view, id: "dep", ...home, order, revision: "r", reused });
  assert.equal(relation(againHome.graph, "dep:q").label, "查角色（人工）", "主人那张重转：空字不抹掉人工叫法");
  // 主人那张图稿后来也写了字，和关系里的人工叫法不一样：要人定
  const homeText = structuredClone(home);
  homeText.model.edges[0].label = "读资料";
  const clash = buildGraph({ graph: againHome.graph, previous: againHome.view, id: "dep", ...homeText, order, revision: "r", reused });
  assert.match(clash.review.errors.join(), /叫法不同.*查角色（人工）.*读资料/);
  const decided = buildGraph({ graph: againHome.graph, previous: againHome.view, id: "dep", ...homeText, mapping: { edges: { q: { label: "读资料" } } }, order, revision: "r", reused });
  assert.equal(relation(decided.graph, "dep:q").label, "读资料", "映射写明了叫法：按映射");
  // 两张图都写了字而且不一样、又没写明：报出来；写明 label 就按写明的
  const otherText = view("proc", [["svc", "服务", "service"], ["uc", "用户中心", "service"]], [["role", "svc", "uc", "查权限"]]);
  const both = buildGraph({ graph: two.graph, id: "proc", ...otherText, mapping: { nodes: who, edges: decl }, order, revision: "r", reused });
  assert.match(both.review.errors.join(), /叫法不同/);
  const named = buildGraph({ graph: one.graph, id: "proc", ...otherText, mapping: { nodes: who, edges: { role: { relation: "dep:q", label: "统一的叫法" } } }, order, revision: "r", reused: new Map([["dep:q", { view: "proc", arrow: "role", decl: { relation: "dep:q", label: "统一的叫法" } }]]) });
  assert.deepEqual([named.review.errors, relation(named.graph, "dep:q").label], [[], "统一的叫法"]);
  // 端点不一致：报；方向不一样（一张有箭头、一张没有）：报，声明里写明就以声明为准
  const wrongEnd = view("proc", [["svc", "服务", "service"], ["uc", "用户中心", "service"], ["x", "别的", "service"]], [["role", "svc", "x", "查询学院角色"]]);
  assert.match(buildGraph({ graph: one.graph, id: "proc", ...wrongEnd, mapping: { nodes: who, edges: decl }, order, revision: "r", reused }).review.errors.join(), /端点不一致/);
  const noHead = structuredClone(other);
  noHead.model.edges[0].arrow = false;
  assert.match(buildGraph({ graph: one.graph, id: "proc", ...noHead, mapping: { nodes: who, edges: decl }, order, revision: "r", reused }).review.errors.join(), /方向不一样/);
  const headed = buildGraph({ graph: one.graph, id: "proc", ...noHead, mapping: { nodes: who, edges: { role: { relation: "dep:q", arrow: false } } }, order, revision: "r", reused: new Map([["dep:q", { view: "proc", arrow: "role", decl: { relation: "dep:q", arrow: false } }]]) });
  assert.deepEqual([headed.review.errors, relation(headed.graph, "dep:q").arrow], [[], false]);
  // 声明之前这条线自己是条关系、带过人工属性：并进复用的关系时属性跟过去，不丢
  const old = structuredClone(one.graph);
  old.edges.push({ id: "proc:role", from: "svc", to: "uc", label: "查询学院角色", dashed: false, bidirectional: false, arrow: true, unresolved: false, props: { 备注: "开班前查" }, views: ["proc"] });
  const migrated = buildGraph({ graph: old, previous: { schema: "atlas-view/1", id: "proc", title: "p", view: "process", group: "g", size: { width: 800, height: 600 }, source: { file: "x", revision: "r", mapping: null }, locals: { nodes: { svc: "svc", uc: "uc" }, edges: { role: "proc:role" } }, layout: { zones: {}, nodes: { svc: { x: 10, y: 10, w: 120, h: 60 }, uc: { x: 300, y: 10, w: 120, h: 60 } }, edges: { "proc:role": { from: { side: "right", t: 0.5 }, to: { side: "left", t: 0.5 }, straight: true, via: [] } }, stems: [], notes: [] }, baseline: { revision: "r", nodes: {}, edges: { "proc:role": { label: "x", flags: "x", geo: "x" } }, zones: {}, notes: {} } }, id: "proc", ...other, mapping: { nodes: who, edges: decl }, order, revision: "r", reused });
  assert.deepEqual([relation(migrated.graph, "dep:q").props, relation(migrated.graph, "proc:role"), migrated.review.migrated.map((m) => m.from + " → " + m.to)], [{ 备注: "开班前查" }, undefined, ["proc:role → dep:q"]]);
  // 布局里的虚线画法只认布尔
  const bad = asView("proc", two);
  bad.layout.edges["dep:q"].dashed = "yes";
  assert.match(validateView(two.graph, bad).join(), /dep:q.*dashed/);
});

test("第 9 轮 ② 最小 Excalidraw：原生绑在箭头上的文字（containerId）就是这条箭头的标签，两条挨着的平行箭头各认各的；卡片里 5px 的装饰圆点不把整张卡变成分区", () => {
  const scene = { elements: [
    ...box("a", 100, 100, 120, 60, "A"),
    ...box("b", 500, 100, 120, 60, "B"),
    arrow("req", 220, 120, 500, 120),
    arrow("retry", 220, 134, 500, 134),
    el("text", "req-label", 300, 96, 40, 20, { text: "请求", containerId: "req" }),
    el("text", "retry-label", 300, 138, 40, 20, { text: "重试", containerId: "retry" }),
    // 卡片里一个小圆点
    el("rectangle", "card", 100, 300, 160, 70),
    el("ellipse", "card-dot", 112, 312, 5, 5, { backgroundColor: "#45998E" }),
    el("text", "card-label", 124, 326, 80, 20, { text: "带圆点的卡" }),
  ] };
  const doc = convert(scene, {});
  assert.deepEqual([edge(doc, "req").label, edge(doc, "retry").label], ["请求", "重试"], "原生标签各归各的箭头");
  assert.deepEqual([edge(doc, "req").from, edge(doc, "req").to, edge(doc, "retry").from, edge(doc, "retry").to], ["a", "b", "a", "b"]);
  assert.ok(node(doc, "card"), "卡片还是节点");
  assert.deepEqual(doc.model.zones, [], "没有因为一个 5px 圆点把卡片当成分区");
  assert.deepEqual(doc.model.nodes.map((n) => n.id), ["a", "b", "card"]);
  assert.deepEqual(doc.review.unresolved, []);
});

test("第 11 轮 整包写回核对布局版本：先导出 A、只拖了卡片再导出 B，交回 B 之后旧包 A 默认拒绝（网的 revision 没变也拦）；--prefer source 留文件里的新布局、--prefer local 用整包里的；图稿重转换过布局同理；旧版原型导出的包也拒绝；--force 才全部覆盖", () => {
  const r = smallRepo();
  try {
    const A = r.bundle(); // 基于 L0
    const moved = structuredClone(r.docs.deploy.layout);
    moved.nodes.a.x = 42;
    const B = r.bundle({ views: { deploy: moved } }); // 网没动，只有布局变了；基于的还是 L0
    assert.equal(B.baseRevision, A.baseRevision, "只拖卡片，网的 revision 不变——这正是以前能被旧包盖掉的原因");
    const pb = applyBundle(B, r.dir);
    assert.deepEqual([pb.errors, pb.written], [[], ["deploy.json"]]);
    const fileB = JSON.parse(readFileSync(join(r.dir, "deploy.json"), "utf8"));
    assert.deepEqual([fileB.layout.nodes.a.x, fileB.layoutRevision !== A.layoutRevisions.deploy], [42, true], "交回 B 之后：文件里的布局是 B 的，布局版本也换了");
    // 再交回旧包 A：拒绝、零写入、说清楚
    const before = r.snapshot();
    const pa = applyBundle(A, r.dir);
    assert.match(pa.errors.join("；"), /视图 deploy 的布局在导出之后变过/);
    assert.match(pa.errors.join("；"), /--prefer local/);
    assert.match(pa.errors.join("；"), /--prefer source/);
    assert.deepEqual(r.snapshot(), before, "拒绝时一个字节都不动");
    // --prefer source：网的改动照写，这张图留文件里的布局（B 的）
    const g = structuredClone(A.graph);
    g.nodes = g.nodes.map((n) => (n.id === "a" ? { ...n, name: "A（改名）" } : n));
    const ps = applyBundle({ ...A, graph: g }, r.dir, { prefer: "source" });
    assert.deepEqual(ps.errors, []);
    const fileS = JSON.parse(readFileSync(join(r.dir, "deploy.json"), "utf8"));
    assert.deepEqual([fileS.layout.nodes.a.x, JSON.parse(readFileSync(join(r.dir, "graph.json"), "utf8")).nodes.find((n) => n.id === "a").name], [42, "A（改名）"]);
    assert.match(ps.layoutChosen.join(), /留文件里的布局/);
    // 之后的包都基于改过的网（A2 = A 的布局 + 改名后的网）
    const A2 = { ...A, graph: g, baseRevision: graphRevision(g) };
    // --prefer local：用整包里的布局
    const pl = applyBundle(A2, r.dir, { prefer: "local" });
    assert.deepEqual(pl.errors, []);
    assert.equal(JSON.parse(readFileSync(join(r.dir, "deploy.json"), "utf8")).layout.nodes.a.x, 10);
    // 图稿重新转换：文件里的布局变了（布局版本跟着变），基于旧布局的包同样被拦
    const C = { ...A2, views: { deploy: structuredClone(r.docs.deploy.layout) } };
    const doc = JSON.parse(readFileSync(join(r.dir, "deploy.json"), "utf8"));
    doc.layout.nodes.a.x = 77;
    doc.layoutRevision = layoutRevision(doc.layout);
    writeFileSync(join(r.dir, "deploy.json"), JSON.stringify(doc, null, 2) + "\n");
    const pc = applyBundle(C, r.dir);
    assert.match(pc.errors.join("；"), /布局在导出之后变过/);
    // 旧版原型导出的包：没带布局版本，说不清基于哪一版
    const { layoutRevisions, ...old } = r.bundle();
    const po = applyBundle(old, r.dir);
    assert.match(po.errors.join("；"), /整包没带视图 deploy 的布局版本/);
    // --force：明确要覆盖，写得进去
    const pf = applyBundle(old, r.dir, { force: true });
    assert.deepEqual([pf.errors, pf.written.includes("deploy.json")], [[], true]);
  } finally {
    rmSync(r.dir, { recursive: true, force: true });
    rmSync(r.backupDir, { recursive: true, force: true });
  }
});

test("第 11 轮 写回的备份不随构建发布：放在最近的项目根（package.json 所在目录）下的 .diagrams-backup，不在 public/ 里；临时目录里照旧放输出目录旁边；旧位置的备份自动搬过来，一个不丢", () => {
  const r = smallRepo();
  const root = mkdtempSync(join(tmpdir(), "atlas-proj-"));
  try {
    writeFileSync(join(root, "package.json"), "{}\n");
    const dir = join(root, "public", "diagrams");
    mkdirSync(dir, { recursive: true });
    for (const f of readdirSync(r.dir)) copyFileSync(join(r.dir, f), join(dir, f));
    assert.equal(backupDirFor(dir), join(root, ".diagrams-backup"));
    assert.ok(!backupDirFor(dir).startsWith(join(root, "public") + "/") && !backupDirFor(dir).startsWith(join(root, "public") + "\\"), "备份目录不在 public 下");
    assert.equal(backupDirFor(r.dir), join(tmpdir(), "." + basename(r.dir) + "-backup"), "没有 package.json 的临时目录：输出目录旁边");
    // 以前放在 public/.diagrams-backup 的旧备份
    const legacy = join(root, "public", ".diagrams-backup");
    mkdirSync(legacy);
    writeFileSync(join(legacy, "graph.json"), "旧备份\n");
    // 一次有改动的写回
    const b = r.bundle();
    b.graph.nodes = b.graph.nodes.map((n) => (n.id === "a" ? { ...n, name: "A（改）" } : n));
    const done = applyBundle(b, dir);
    assert.deepEqual(done.errors, []);
    assert.deepEqual([done.backupDir, done.movedFrom?.count], [join(root, ".diagrams-backup"), 1]);
    assert.equal(readFileSync(join(root, ".diagrams-backup", "from-public", "graph.json"), "utf8"), "旧备份\n", "旧备份原样搬过来（放在 from-public/ 子目录，不和这次换下来的重名）");
    assert.equal(done.movedFrom.to, join(root, ".diagrams-backup", "from-public"));
    assert.equal(readFileSync(join(root, ".diagrams-backup", "graph.json"), "utf8"), readFileSync(join(r.dir, "graph.json"), "utf8"), "这次换下来的文件也备份在同一处（写之前的原样）");
    assert.ok(!existsSync(legacy), "旧位置清掉了");
    // 再写一次（基于现在的文件重新导出）：没有东西可搬，不报错
    const now = JSON.parse(readFileSync(join(dir, "graph.json"), "utf8"));
    const again = applyBundle(r.bundle({ baseRevision: now.revision, graph: { ...now, nodes: now.nodes.map((n) => (n.id === "a" ? { ...n, name: "A（再改）" } : n)) } }), dir);
    assert.deepEqual([again.errors, again.movedFrom], [[], null]);
  } finally {
    rmSync(r.dir, { recursive: true, force: true });
    rmSync(r.backupDir, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
});

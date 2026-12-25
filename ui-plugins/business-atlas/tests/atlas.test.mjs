import assert from "node:assert/strict";
import { test } from "node:test";

import { blankState, createEndpoint, createJourney, createModule, createRole, createService, createStep } from "../src/shared/model.ts";
import { applyOp, OpError } from "../src/shared/ops.ts";
import { sampleState } from "../src/shared/sample.ts";
// 固定「今天」：示例的请求量按这一天往前数，和原型导出的测试数据对得上

import {
  deleteImpact,
  endpointImpact,
  journeyGraph,
  moduleEndpoints,
  moduleUsage,
  rollup,
  search,
  statsFor,
} from "../src/shared/selectors.ts";
import { validateState } from "../src/shared/validate.ts";

const sample = () => sampleState("2026-12-25");
const byName = (state, name) => state.modules.find((m) => m.name === name);
const throws = (fn, pattern) => assert.throws(fn, pattern);

test("操作总能保持数据通过校验：从空系统建出领域、模块、旅程、服务、接口", () => {
  let state = blankState("新系统");
  const commit = (op) => {
    state = applyOp(state, op);
    assert.deepEqual(validateState(state), [], `操作 ${op.type} 之后校验应通过`);
  };
  commit({ type: "module.create", module: createModule({ id: "d1", name: "教学管理" }) });
  commit({ type: "module.create", module: createModule({ id: "d1a", name: "课程编辑器", parentId: "d1" }) });
  commit({ type: "module.create", module: createModule({ id: "d1b", name: "发布中心", parentId: "d1" }) });
  const page = { id: "p1", name: "课程编辑", route: "/courses/edit", note: "" };
  commit({ type: "page.save", page });
  commit({ type: "module.update", id: "d1a", patch: { pageIds: ["p1"], description: "编辑课程" } });
  // 页面可以被多个模块复用
  commit({ type: "module.update", id: "d1b", patch: { pageIds: ["p1"] } });

  const role = createRole({ id: "r1", name: "教师" });
  const journey = createJourney({
    id: "j1",
    name: "开课",
    goal: "教师开一门课",
    roles: [role],
    phases: [{ id: "ph1", name: "准备" }],
    steps: [
      createStep({ id: "s1", moduleId: "d1a", roleId: "r1", phaseId: "ph1", title: "创建课程", action: "填写资料" }),
      createStep({ id: "s2", moduleId: "d1b", roleId: "r1", phaseId: "ph1", title: "提交审核", action: "提交" }),
      // 同一模块在同一条旅程里再出现一次
      createStep({ id: "s3", moduleId: "d1a", roleId: "r1", phaseId: "ph1", title: "修改课程", action: "按意见修改" }),
    ],
    connections: [{ id: "c1", from: "s2", to: "s1", kind: "return", label: "退回修改" }],
  });
  commit({ type: "journey.save", journey });
  assert.deepEqual(moduleUsage(state, "d1a").map((u) => u.indexes), [[0, 2]]);

  commit({ type: "service.save", service: createService({ id: "svc", name: "课程服务", code: "course-service", repo: "" }) });
  const endpoint = createEndpoint({ id: "ep1", serviceId: "svc", method: "POST", path: "/courses/publish", moduleIds: ["d1b"] });
  commit({ type: "endpoint.save", endpoint });
  assert.ok(state.services[0].moduleIds.includes("d1b"), "勾选模块后自动关联服务");
  commit({ type: "traffic.set", endpointId: "ep1", date: "2026-12-20", count: 0 });
  assert.deepEqual(state.traffic.ep1["2026-12-20"], { count: 0 }, "0 是一条有效记录");
  throws(() => applyOp(state, { type: "traffic.set", endpointId: "ep1", date: "2026-12-21", count: -1 }), /非负整数/);
  throws(() => applyOp(state, { type: "traffic.set", endpointId: "ep1", date: "2026/12/21", count: 1 }), /日期格式/);
  commit({ type: "traffic.set", endpointId: "ep1", date: "2026-12-20", count: null });
  assert.equal(state.traffic.ep1, undefined, "清除后不留空的日期桶");
});

test("移动模块不能形成循环，也不能移到自己下面", () => {
  let state = blankState("x");
  for (const m of [
    createModule({ id: "a", name: "A" }),
    createModule({ id: "b", name: "B", parentId: "a" }),
    createModule({ id: "c", name: "C", parentId: "b" }),
  ])
    state = applyOp(state, { type: "module.create", module: m });
  throws(() => applyOp(state, { type: "module.move", id: "a", parentId: "a", index: 0 }), /自己下面/);
  throws(() => applyOp(state, { type: "module.move", id: "a", parentId: "c", index: 0 }), /循环/);
  throws(() => applyOp(state, { type: "module.update", id: "b", patch: { parentId: "c" } }), /移动/);
  const moved = applyOp(state, { type: "module.move", id: "c", parentId: null, index: 0 });
  assert.equal(moved.modules.find((m) => m.id === "c").parentId, null);
  assert.deepEqual(
    moved.modules.filter((m) => m.parentId === null).map((m) => m.id),
    ["c", "a"],
    "放到同级第 0 位",
  );
});

test("删除模块：步骤变成能力缺口，服务和历史请求量保留；删服务才带走接口和请求量", () => {
  const base = sample();
  const messages = byName(base, "消息中心");
  const review = byName(base, "审核工作台");
  const send = base.endpoints.find((e) => e.path === "/messages/send");
  assert.ok(send.moduleIds.includes(messages.id) && send.moduleIds.includes(review.id), "POST /messages/send 被两个模块共用");

  const lines = deleteImpact(base, { kind: "module", id: messages.id });
  assert.ok(lines.some((l) => /旅程步骤将变为未绑定/.test(l)), lines.join("\n"));
  assert.ok(lines.some((l) => /微服务的关联/.test(l)), lines.join("\n"));

  const gone = applyOp(base, { type: "module.delete", id: messages.id });
  assert.deepEqual(validateState(gone), []);
  const journey = gone.journeys.find((j) => j.id === "j_course_to_enroll");
  assert.deepEqual(
    journey.steps.filter((s) => s.title === "收到待办" || s.title === "收到审核结果").map((s) => [s.moduleId, s.kind]),
    [
      [null, "gap"],
      [null, "gap"],
    ],
  );
  assert.equal(gone.endpoints.find((e) => e.id === send.id).moduleIds.includes(review.id), true, "另一个模块的关联保留");
  assert.equal(gone.traffic[send.id]["2026-12-25"].count, base.traffic[send.id]["2026-12-25"].count, "历史请求量保留");

  const svc = base.services.find((s) => s.code === "message-service");
  const noSvc = applyOp(base, { type: "service.delete", id: svc.id });
  assert.equal(noSvc.endpoints.some((e) => e.serviceId === svc.id), false);
  assert.equal(noSvc.traffic[send.id], undefined, "接口没了，它的请求量也一并删除");
  assert.equal(base.traffic[send.id]["2026-12-25"].count, 12560, "不修改入参");
});

test("解除服务关联会一并去掉接口上的勾选，接口和记录都还在", () => {
  const base = sample();
  const messages = byName(base, "消息中心");
  const svc = base.services.find((s) => s.code === "message-service");
  const unlinked = applyOp(base, { type: "service.link", serviceId: svc.id, moduleId: messages.id, linked: false });
  assert.equal(svc.moduleIds.includes(messages.id), true);
  assert.equal(unlinked.services.find((s) => s.id === svc.id).moduleIds.includes(messages.id), false);
  for (const e of unlinked.endpoints.filter((x) => x.serviceId === svc.id)) assert.equal(e.moduleIds.includes(messages.id), false);
  assert.equal(Object.keys(unlinked.traffic).length, Object.keys(base.traffic).length);
  // 消息服务下的接口都不再勾选；别的服务（用户服务）的接口不受影响
  assert.deepEqual(
    moduleEndpoints(unlinked, messages.id).map((e) => e.path),
    base.endpoints.filter((e) => e.moduleIds.includes(messages.id) && e.serviceId !== svc.id).map((e) => e.path),
  );
  assert.ok(moduleEndpoints(unlinked, messages.id).length > 0);
});

test("统计：只算当天有记录的不同接口，共享接口跨模块不重复计数，区分 0 / 未记录 / 示例", () => {
  const state = sample();
  const messages = byName(state, "消息中心");
  const review = byName(state, "审核工作台");
  const send = state.endpoints.find((e) => e.path === "/messages/send");
  const date = "2026-12-25";

  const m = rollup(state, [messages.id], date);
  const r = rollup(state, [review.id], date);
  const both = rollup(state, [messages.id, review.id], date);
  assert.equal(m.endpoints.length, 4);
  assert.equal(both.endpoints.length, new Set([...m.endpoints, ...r.endpoints].map((e) => e.id)).size, "接口按 ID 去重");
  const shared = m.endpoints.filter((e) => r.endpoints.some((x) => x.id === e.id));
  assert.ok(shared.length >= 1 && shared.some((e) => e.id === send.id));
  const naive = m.stats.total + r.stats.total;
  const double = shared.reduce((sum, e) => sum + state.traffic[e.id][date].count, 0);
  assert.equal(both.stats.total, naive - double, "共享接口只算一次");
  assert.ok(both.stats.total < naive);
  assert.equal(m.stats.total, 53101, "与原型的数字一致");
  assert.equal(m.stats.recorded, m.stats.covered, "示例里每个接口当天都有记录");
  assert.equal(m.stats.sample, true, "示例数据带标记");

  // 0 是记录；未记录不参与合计
  const traffic = { a: { d: { count: 0 } }, b: { d: { count: 7, sample: true } } };
  const ep = (id) => ({ id });
  assert.deepEqual(statsFor([ep("a"), ep("b"), ep("c")], traffic, "d"), { recorded: 2, covered: 3, total: 7, sample: true });
  assert.deepEqual(statsFor([ep("a")], traffic, "d"), { recorded: 1, covered: 1, total: 0, sample: false });
  assert.deepEqual(statsFor([ep("c")], traffic, "d"), { recorded: 0, covered: 1, total: null, sample: false });
  assert.deepEqual(statsFor([ep("a"), ep("a")], traffic, "d").covered, 1, "同一接口传两次也只算一个");
});

test("从接口反查：列出关联的模块、旅程和步骤", () => {
  const state = sample();
  const send = state.endpoints.find((e) => e.path === "/messages/send");
  const impact = endpointImpact(state, send.id);
  assert.deepEqual(
    impact.modules.map((m) => m.module.name).sort(),
    ["审核工作台", "消息中心", "选课中心"].sort(),
  );
  assert.ok(impact.steps >= 4, `涉及 ${impact.steps} 个步骤`);
  assert.equal(impact.service.code, "message-service");
  assert.equal(endpointImpact(state, "nope"), null);
});

test("旅程连线：相邻主线步骤默认通过，可选步骤另接，退回线确定判定点", () => {
  const journey = sample().journeys.find((j) => j.id === "j_course_to_enroll");
  const graph = journeyGraph(journey);
  const find = (title) => journey.steps.findIndex((s) => s.title === title);
  const kinds = Object.fromEntries(graph.edges.filter((e) => e.explicit).map((e) => [`${journey.steps[e.from].title}>${journey.steps[e.to].title}`, e.kind + ":" + e.label]));
  assert.equal(kinds["审核课程>创建课程"], "return:退回修改");
  assert.equal(kinds["审核课程>收到审核结果"], "pass:通过");
  assert.equal(kinds["提交审核>线下催办"], "optional:");
  // 可选步骤不占主线：主线从「提交审核」直接到「收到待办」
  assert.ok(graph.edges.some((e) => e.from === find("提交审核") && e.to === find("收到待办") && !e.explicit));
  assert.equal(graph.decision, find("审核课程"));
});

test("搜索：模块名、服务标识、接口路径都能搜到，并带出关联模块", () => {
  const state = sample();
  assert.ok(search(state, "消息").modules.some((m) => m.name === "消息中心"));
  assert.ok(search(state, "message-service").modules.some((m) => m.name === "消息中心"));
  const hit = search(state, "/messages/send");
  assert.equal(hit.endpoints.length, 1);
  assert.deepEqual(
    hit.endpoints[0].modules.map((m) => m.name).sort(),
    ["审核工作台", "消息中心", "选课中心"].sort(),
  );
  assert.ok(search(state, "选课").journeys.length >= 1);
  assert.deepEqual(search(state, "   "), { journeys: [], modules: [], endpoints: [] });
});

test("删除影响说明覆盖各类对象", () => {
  const state = sample();
  const messages = byName(state, "消息中心");
  const svc = state.services[0];
  const ep = state.endpoints[0];
  const journey = state.journeys[0];
  assert.ok(deleteImpact(state, { kind: "capability", id: state.capabilities[0].id })[0].match(/\d+ 个模块/));
  assert.ok(deleteImpact(state, { kind: "page", id: state.pages[0].id })[0].match(/\d+ 个模块/));
  assert.ok(deleteImpact(state, { kind: "journey", id: journey.id })[0].includes("步骤绑定的模块保留"));
  assert.ok(deleteImpact(state, { kind: "service", id: svc.id }).length >= 1);
  assert.ok(deleteImpact(state, { kind: "endpoint", id: ep.id }).length >= 1);
  assert.deepEqual(deleteImpact(state, { kind: "module", id: "nope" }), []);
  assert.ok(deleteImpact(state, { kind: "module", id: messages.id }).length >= 2);
});

test("未知操作和不存在的对象会报错", () => {
  const state = sample();
  assert.throws(() => applyOp(state, { type: "nope" }), OpError);
  assert.throws(() => applyOp(state, { type: "module.delete", id: "nope" }), /不存在/);
  assert.throws(() => applyOp(state, { type: "module.create", module: createModule({ name: "" }) }), /名称不能为空/);
});

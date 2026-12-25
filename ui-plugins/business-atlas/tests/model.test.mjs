import assert from "node:assert/strict";
import { test } from "node:test";

import { blankState, createCapability, createEndpoint, createModule, createPage, createService, normalizeState, sanitizeState } from "../src/shared/model.ts";
import { sampleState } from "../src/shared/sample.ts";
import { validateState } from "../src/shared/validate.ts";

const cap = (name) => createCapability({ name });
const mod = (id, name, parentId = null) => createModule({ id, name, parentId });

test("空系统通过校验，带默认系统信息", () => {
  const state = blankState("测试系统", "说明");
  assert.equal(state.system.name, "测试系统");
  assert.equal(state.system.kind, "business-atlas");
  assert.deepEqual(validateState(state), []);
  assert.equal(normalizeState(JSON.parse(JSON.stringify(state))).modules.length, 0);
});

test("内置示例通过校验，ID 稳定且不重复", () => {
  const state = sampleState("2026-12-25");
  assert.deepEqual(validateState(state), []);
  const ids = [...state.modules, ...state.journeys, ...state.services, ...state.endpoints, ...state.capabilities, ...state.pages].map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length, "各类对象 ID 不重复");
  // 两次生成的示例 ID 相同：不依赖数组下标或随机数
  assert.deepEqual(sampleState("2026-12-25").modules.map((m) => m.id), state.modules.map((m) => m.id));
  // 同一模块在旅程里重复出现
  const journey = state.journeys.find((j) => j.id === "j_course_to_enroll");
  const used = journey.steps.map((s) => s.moduleId).filter(Boolean);
  assert.ok(new Set(used).size < used.length, "有模块在同一条旅程里出现多次");
});

test("校验能发现循环引用、重名服务和重复接口", () => {
  const state = blankState("x");
  state.modules = [mod("a", "A"), mod("b", "B", "a")];
  assert.deepEqual(validateState(state), []);
  state.modules[0].parentId = "b";
  const issues = validateState(state);
  assert.ok(issues.some((i) => i.path.includes("parentId") || /循环/.test(i.message)), JSON.stringify(issues));

  state.modules = [mod("a", "A")];
  state.services = [createService({ id: "s1", name: "服务", code: "pay" }), createService({ id: "s2", name: "服务2", code: "PAY" })];
  assert.ok(validateState(state).some((i) => /标识/.test(i.message)), "服务标识不区分大小写唯一");

  state.services = [state.services[0]];
  state.endpoints = [
    createEndpoint({ id: "e1", serviceId: "s1", method: "GET", path: "/x" }),
    createEndpoint({ id: "e2", serviceId: "s1", method: "GET", path: "/x" }),
  ];
  assert.ok(validateState(state).some((i) => /相同的接口/.test(i.message)), "同一服务下方法加路径唯一");

  state.endpoints = [createEndpoint({ id: "e1", serviceId: "s1", method: "GET", path: "x" })];
  assert.ok(validateState(state).some((i) => i.path.includes("path")), "路径必须以 / 开头");
});

test("normalizeState 容忍缺字段，遇到坏结构给出路径", () => {
  const state = normalizeState({
    system: { name: "旧系统" },
    modules: [{ id: "m1", name: "只有名字" }],
    services: [{ name: "缺 ID 的服务", code: "a" }],
  });
  assert.equal(state.modules[0].parentId, null);
  assert.deepEqual(state.modules[0].capabilityIds, []);
  assert.ok(state.services[0].id, "缺 ID 时自动生成");
  assert.throws(() => normalizeState({ modules: "不是数组" }), /modules/);
});

test("sanitizeState 清理悬空引用并留下说明", () => {
  const state = blankState("x");
  const gone = mod("gone", "被删掉的");
  state.modules = [mod("a", "A"), mod("b", "B", gone)];
  state.capabilities = [cap("能力")];
  state.pages = [createPage({ name: "页面" })];
  state.modules[0].capabilityIds = [state.capabilities[0].id, "missing-cap"];
  state.modules[0].pageIds = ["missing-page"];
  const { state: clean, notes } = sanitizeState(state);
  assert.deepEqual(clean.modules[1].parentId, null, "上级不存在时提到顶层");
  assert.deepEqual(clean.modules[0].capabilityIds, [state.capabilities[0].id]);
  assert.deepEqual(clean.modules[0].pageIds, []);
  assert.ok(notes.length >= 3, notes.join("\n"));
  assert.deepEqual(validateState(clean), []);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { countOutline, decodeEntities, parseHtmlOutline } from "../src/shared/html-outline.ts";
import { BACKUP_FORMAT, buildImportPlan, detectFormat } from "../src/shared/importer.ts";
import { blankState, createModule } from "../src/shared/model.ts";
import { sampleState } from "../src/shared/sample.ts";
// 固定「今天」：示例的请求量按这一天往前数，和原型导出的测试数据对得上

import { validateState } from "../src/shared/validate.ts";

const servicesText = readFileSync(new URL("./fixtures/prototype-services.json", import.meta.url), "utf8");
const outlineText = readFileSync(new URL("./fixtures/outline.html", import.meta.url), "utf8");
const services = JSON.parse(servicesText);

test("识别三种来源，认不出时说明原因", () => {
  assert.equal(detectFormat(servicesText), "prototype-services");
  assert.equal(detectFormat(outlineText), "html-outline");
  assert.equal(detectFormat(JSON.stringify({ format: BACKUP_FORMAT, state: sampleState("2026-12-25") })), "backup");
  assert.throws(() => detectFormat(""), /空的/);
  assert.throws(() => detectFormat("{bad json"), /不是有效的 JSON/);
  assert.throws(() => detectFormat('{"foo":1}'), /无法识别/);
  assert.throws(() => detectFormat("[1,2]"), /无法识别/);
});

test("原型导出导入已有示例：全部匹配、没有重复、不改动任何记录", () => {
  const state = sampleState("2026-12-25");
  const plan = buildImportPlan(state, servicesText);
  assert.equal(plan.format, "prototype-services");
  const summary = plan.preview.summary;
  assert.equal(summary.matchedModules, 12);
  assert.equal(summary.newModules, 0);
  assert.equal(summary.unresolvedModules, 0);
  assert.equal(summary.existingServices, 7);
  assert.equal(summary.existingEndpoints, 21);
  assert.equal(summary.addedDays, 0);
  assert.equal(summary.keptDays, 147);
  assert.deepEqual(plan.preview.duplicates, []);
  assert.deepEqual(plan.preview.warnings, []);
  const modules = plan.preview.modules;
  assert.ok(modules.every((m) => m.status === "matched"));
  // 写入之后数据不变
  const next = plan.apply(state);
  assert.deepEqual(next.services, state.services);
  assert.deepEqual(next.endpoints, state.endpoints);
  assert.deepEqual(next.traffic, state.traffic);
  assert.deepEqual(next.modules, state.modules);
});

test("导入到空系统：服务和接口会建出来；模块没指定去处时不乱建", () => {
  const state = blankState("空系统");
  state.modules = [createModule({ id: "d1", name: "教学管理" })];
  const plan = buildImportPlan(state, servicesText);
  const summary = plan.preview.summary;
  assert.equal(summary.newServices, 7);
  assert.equal(summary.newEndpoints, 21);
  assert.equal(summary.newModules, 0);
  assert.equal(summary.unresolvedModules, 12);
  assert.ok(plan.preview.warnings.some((w) => /没有找到/.test(w)), plan.preview.warnings.join("\n"));
  const next = plan.apply(state);
  assert.deepEqual(validateState(next), []);
  assert.equal(next.endpoints.find((e) => e.path === "/messages/send").moduleIds.length, 0, "没匹配到模块就不勾选");
  assert.equal(Object.keys(next.traffic).length, 21, "请求量随接口一起导入");
});

test("指定新建位置后，未匹配的模块建在所选领域下并关联接口；重复导入不产生重复数据", () => {
  const state = blankState("空系统");
  state.modules = [createModule({ id: "d1", name: "教学管理" })];
  const plan = buildImportPlan(state, servicesText, { createMissing: true, createUnder: "d1" });
  assert.equal(plan.preview.summary.newModules, 12);
  assert.equal(plan.preview.summary.unresolvedModules, 0);
  assert.ok(plan.preview.modules.every((m) => m.status === "will-create"));
  const next = plan.apply(state);
  assert.deepEqual(validateState(next), []);
  assert.equal(next.modules.length, 13);
  assert.ok(next.modules.filter((m) => m.id !== "d1").every((m) => m.parentId === "d1"));
  const send = next.endpoints.find((e) => e.path === "/messages/send");
  assert.equal(send.moduleIds.length, 3, "三个调用方模块都勾选上");
  // 再导入同一个文件：什么都不会变
  const again = buildImportPlan(next, servicesText, { createMissing: true, createUnder: "d1" });
  assert.equal(again.preview.summary.newModules, 0);
  assert.equal(again.preview.summary.matchedModules, 12);
  assert.equal(again.preview.summary.newEndpoints, 0);
  const twice = again.apply(next);
  assert.deepEqual(twice.modules, next.modules);
  assert.deepEqual(twice.endpoints, next.endpoints);
});

test("同名模块有多个时标为「多个同名」，可以人工指定对应哪一个", () => {
  const state = blankState("x");
  state.modules = [
    createModule({ id: "a", name: "课程编辑器" }),
    createModule({ id: "b", name: "课程编辑器", parentId: "a" }),
  ];
  const plan = buildImportPlan(state, servicesText);
  const row = plan.preview.modules.find((m) => m.name === "课程编辑器");
  assert.equal(row.status, "ambiguous");
  assert.deepEqual([...row.candidates].sort(), ["课程编辑器", "课程编辑器"]);
  assert.ok(plan.preview.warnings.some((w) => /同名/.test(w)));
  const resolved = buildImportPlan(state, servicesText, { resolve: { 课程编辑器: "b" } });
  assert.equal(resolved.preview.modules.find((m) => m.name === "课程编辑器").status, "resolved");
});

test("已有的人工记录不会被覆盖：只补充缺失的日期", () => {
  const state = sampleState("2026-12-25");
  const send = state.endpoints.find((e) => e.path === "/messages/send");
  // 界面里手工改过一天，又清掉了另一天
  state.traffic[send.id]["2026-12-25"] = { count: 999 };
  delete state.traffic[send.id]["2026-12-24"];
  // 文件里还有一天是现有数据里没有的
  const edited = structuredClone(services);
  const file = edited.services.find((s) => s.code === "message-service").apis.find((a) => a.path === "/messages/send");
  file.days["2026-12-18"] = { count: 321, sample: true };

  const plan = buildImportPlan(state, JSON.stringify(edited));
  const row = plan.preview.services.find((s) => s.code === "message-service").endpoints.find((e) => e.path === "/messages/send");
  assert.equal(row.daysToAdd, 2, "补回被清掉的那天，加上新的一天");
  assert.equal(row.days - row.daysToAdd, 6, "其余 6 天保持不变");
  const next = plan.apply(state);
  assert.deepEqual(next.traffic[send.id]["2026-12-25"], { count: 999 }, "手工改过的那天原样保留");
  assert.equal(next.traffic[send.id]["2026-12-18"].count, 321);
  assert.equal(next.traffic[send.id]["2026-12-24"].count, file.days["2026-12-24"].count, "被清掉的那天按文件补回");
});

test("文件里的重复和坏数据：合并重复、跳过坏项，并在预览里说明", () => {
  const dup = structuredClone(services);
  dup.modules.push("课程编辑器");
  dup.services.push(structuredClone(dup.services[0]), { name: "坏服务", code: "bad code!", apis: [] });
  dup.services[0].apis.push({ ...dup.services[0].apis[0] }, { method: "FETCH", path: "/x", refs: [0], days: {} }, { method: "GET", path: "no slash", refs: [0], days: {} });
  const plan = buildImportPlan(blankState("x"), JSON.stringify(dup), { createMissing: true, createUnder: null });
  assert.ok(plan.preview.duplicates.some((d) => /course-service/.test(d)));
  assert.ok(plan.preview.duplicates.some((d) => /重复/.test(d) && /courses/.test(d)));
  assert.ok(plan.preview.warnings.some((w) => /标识/.test(w)), plan.preview.warnings.join("\n"));
  assert.ok(plan.preview.warnings.some((w) => /请求方法/.test(w)));
  assert.ok(plan.preview.warnings.some((w) => /路径/.test(w)));
  const next = plan.apply(blankState("x"));
  assert.deepEqual(validateState(next), []);
  assert.equal(next.services.filter((s) => s.code === "course-service").length, 1);
  assert.equal(next.endpoints.some((e) => e.path === "/x"), false);
  assert.equal(next.endpoints.some((e) => e.path === "no slash"), false);
});

test("预览凭据：选项或内容变了，凭据就变", () => {
  const state = sampleState("2026-12-25");
  const a = buildImportPlan(state, servicesText);
  const b = buildImportPlan(state, servicesText);
  const c = buildImportPlan(state, servicesText, { createMissing: true, createUnder: null });
  const d = buildImportPlan(state, servicesText.replace("12560", "12561"));
  assert.equal(a.token, b.token);
  assert.notEqual(a.token, c.token);
  assert.notEqual(a.token, d.token);
});

test("备份文件：预览给出差异，写入后整体替换，旅程等信息一并恢复", () => {
  const source = sampleState("2026-12-25");
  const backup = JSON.stringify({ format: BACKUP_FORMAT, version: 1, exportedAt: "2026-12-25T00:00:00.000Z", revision: 7, state: source });
  const target = blankState("目标系统");
  target.modules = [createModule({ id: "only", name: "只在这里有的模块" })];
  const plan = buildImportPlan(target, backup);
  assert.equal(plan.format, "backup");
  const changes = plan.preview.changes;
  assert.equal(changes.modules.added.length, source.modules.length);
  assert.deepEqual(changes.modules.removed, ["只在这里有的模块"]);
  assert.equal(changes.journeys.added.length, source.journeys.length);
  const next = plan.apply(target);
  assert.deepEqual(next.modules, source.modules);
  assert.deepEqual(next.journeys, source.journeys);
  assert.equal(next.system.name, source.system.name, "系统名称也来自备份");
  assert.equal(target.system.name, "目标系统", "不修改入参");
});

test("HTML 功能版图：按层级匹配已有模块，新建缺失的模块并把链接记为页面，不执行脚本", () => {
  const state = sampleState("2026-12-25");
  const before = state.modules.length;
  const plan = buildImportPlan(state, outlineText, { createMissing: true, createUnder: null });
  assert.equal(plan.format, "html-outline");
  assert.equal(plan.preview.source.title, "功能地图");
  assert.equal(plan.preview.source.nodes, 11);
  assert.equal(plan.preview.summary.newModules, 7);
  assert.equal(plan.preview.summary.existingModules, 4);
  const next = plan.apply(state);
  assert.deepEqual(validateState(next), []);
  assert.equal(next.modules.length, before + 7);
  const common = next.modules.find((m) => m.name === "公共服务");
  const messages = next.modules.find((m) => m.name === "消息中心" && m.parentId === common.id);
  assert.ok(messages, "「公共服务 / 消息中心」按层级匹配到已有模块");
  assert.equal(next.modules.some((m) => m.name.includes("假") || m.name.includes("脚本")), false);
  const plaza = next.modules.find((m) => m.name === "发布中心" && m.parentId !== next.modules.find((m) => m.name === "教学管理").id);
  assert.ok(plaza, "另一个「教学管理 & 教务」下的发布中心是新建的");
  const page = next.pages.find((p) => p.route === "/publish");
  assert.ok(page && plaza.pageIds.includes(page.id), "链接记成页面并关联到新模块");
  // 不选新建时，未匹配的整支跳过并提示
  const skipped = buildImportPlan(state, outlineText);
  assert.equal(skipped.preview.summary.newModules, 0);
  assert.ok(skipped.preview.warnings.some((w) => /一并跳过/.test(w)), skipped.preview.warnings.join("\n"));
});

test("HTML 解析：标题分组、嵌套列表、省略的 </li>、实体、脚本和注释都不当成目录", () => {
  const outline = parseHtmlOutline(outlineText);
  assert.equal(outline.title, "功能地图");
  assert.equal(outline.roots.length, 3);
  assert.equal(outline.roots[0].name, "教学管理 & 教务");
  const editor = outline.roots[0].children[0];
  assert.equal(editor.name, "课程编辑器");
  assert.equal(editor.href, "/courses");
  assert.deepEqual(
    editor.children.map((c) => [c.name, c.href]),
    [
      ["课程列表", "/courses/list"],
      ["课程预览", "/courses/preview"],
      ["没有链接的条目", ""],
    ],
    "省略 </li> 时下一条目自动接上",
  );
  assert.equal(outline.roots[1].children.length, 2);
  assert.equal(outline.roots[1].children[1].name, "账号管理 管理账号");
  assert.equal(countOutline(outline.roots), 11);
  assert.deepEqual(outline.warnings, []);
  assert.equal(decodeEntities("&lt;a&gt;&nbsp;&amp;&#20013;"), "<a> &中");
  // 没有任何列表或标题的页面
  const empty = parseHtmlOutline("<html><body><p>只是一段话</p></body></html>");
  assert.deepEqual(empty.roots, []);
  assert.ok(empty.warnings.length >= 1);
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { createEndpoint, createModule, createService } from "../src/shared/model.ts";
import { MemoryStorage } from "../src/server/storage.ts";
import { AtlasService } from "../src/server/service.ts";
import { SystemStore } from "../src/server/store.ts";

const HOME = "/home/me";
const newService = (storage) => new AtlasService(storage, "/home/me/.prefs.json", { home: HOME, suggest: (name) => `${HOME}/${name}` });
const ok = (payload) => {
  assert.equal(payload.ok, true, JSON.stringify(payload));
  return payload.data;
};
const fails = (payload, code) => {
  assert.equal(payload.ok, false, JSON.stringify(payload));
  if (code) assert.equal(payload.error.code, code, JSON.stringify(payload.error));
  return payload.error;
};
const dir = (path) => ({ directory: path });
/** 工具参数里的模块要带全字段，和界面保存时一样。 */
const mod = (id, name, parentId = null, extra = {}) => createModule({ id, name, parentId, ...extra });

test("工具清单：名称合法、说明长度合规、只读与破坏性标注齐全", async () => {
  const { TOOLS } = await import("../src/server/service.ts");
  const names = TOOLS.map((t) => t.name);
  assert.equal(new Set(names).size, names.length, "工具名不重复");
  for (const tool of TOOLS) {
    assert.match(tool.name, /^[A-Za-z0-9][A-Za-z0-9_.-]*$/, tool.name);
    assert.ok(tool.title.length <= 256 && tool.description.length <= 4096, tool.name);
    assert.equal(typeof tool.annotations.readOnlyHint, "boolean");
    assert.equal(typeof tool.annotations.destructiveHint, "boolean");
  }
  for (const name of ["system_status", "history_list", "import_preview"]) assert.ok(TOOLS.find((t) => t.name === name).annotations.readOnlyHint, name);
});

test("从空白系统开始：新建、保存修改、重新打开后数据还在", async () => {
  const storage = new MemoryStorage();
  const service = newService(storage);
  await service.init();

  const empty = ok(await service.call("system_status", {}));
  assert.equal(empty.current, null);
  assert.deepEqual(empty.recent, []);
  assert.equal(empty.home, HOME);
  assert.equal(empty.sample, "高校人才");
  assert.equal(empty.suggest, `${HOME}/高校人才`);
  fails(await service.call("commit", { baseRevision: 0, summary: "x", op: { type: "system.update", name: "x", description: "" } }), "no_system");

  const created = ok(await service.call("system_create", { directory: "/home/me/新版图", name: "我的版图", description: "试试" }));
  assert.equal(created.state.system.name, "我的版图");
  assert.equal(created.state.system.revision, 0);
  assert.equal(created.state.modules.length, 0);
  assert.equal(created.sample, false);
  fails(await service.call("system_create", { directory: "/home/me/新版图", name: "再来" }), "already_exists");

  const rev = (r) => ({ baseRevision: r });
  const a = ok(await service.call("commit", { ...rev(0), summary: "新建领域", op: { type: "module.create", module: mod("d1", "教学管理") } }));
  assert.equal(a.state.system.revision, 1);
  const b = ok(
    await service.call("commit", {
      ...rev(1),
      summary: "新建模块",
      op: { type: "module.create", module: mod("d1a", "课程编辑器", "d1", { description: "编辑课程", icon: "book-plus" }) },
    }),
  );
  assert.equal(b.state.modules.length, 2);
  // 重复保存同一份内容不会出错，修订号照常前进
  const c = ok(await service.call("commit", { ...rev(2), summary: "改名字", op: { type: "module.update", id: "d1a", patch: { name: "课程编辑器（改）" } } }));
  assert.equal(c.state.modules[1].name, "课程编辑器（改）");

  // 模拟重启：新的服务实例从上次打开的目录恢复
  const restarted = newService(storage);
  await restarted.init();
  const status = ok(await restarted.call("system_status", {}));
  assert.equal(status.current.directory, "/home/me/新版图");
  assert.equal(status.current.revision, 3);
  assert.equal(status.recent.length, 1);
  const history = ok(await restarted.call("history_list", {}));
  assert.equal(history.changes.length, 4, "创建 + 三次保存");
  assert.equal(history.changes[0].summary, "改名字");
});

test("参数不合法、未来日期、不存在的对象：给出看得懂的错误，数据不变", async () => {
  const storage = new MemoryStorage();
  const service = newService(storage);
  const created = ok(await service.call("system_create", { directory: "/home/me/校验", name: "校验" }));
  assert.equal(created.state.system.revision, 0);
  fails(await service.call("nope", {}), "unknown_tool");
  const bad = fails(await service.call("commit", { baseRevision: 0, summary: "x", op: { type: "module.create", module: mod("", "") } }), "invalid");
  assert.match(bad.message, /名称/);
  fails(await service.call("commit", { baseRevision: 0, summary: "x", op: { type: "module.delete", id: "不存在" } }), "invalid");
  fails(await service.call("commit", { baseRevision: 0, summary: "x", op: { type: "state.replace", state: {} } }), "invalid_argument", "整份替换不对外暴露");
  fails(await service.call("commit", { baseRevision: 7, summary: "x", op: { type: "system.update", name: "y", description: "" } }), "revision_conflict");

  const { today } = await import("../src/shared/dates.ts");
  const rev = (r) => ({ baseRevision: r });
  ok(await service.call("commit", { ...rev(0), summary: "服务", op: { type: "service.save", service: { id: "s", name: "消息服务", code: "message-service", repo: "", moduleIds: [] } } }));
  ok(
    await service.call("commit", {
      ...rev(1),
      summary: "接口",
      op: { type: "endpoint.save", endpoint: { id: "e", serviceId: "s", method: "POST", path: "/messages/send", description: "", doc: "", moduleIds: [] } },
    }),
  );
  const future = fails(await service.call("commit", { ...rev(2), summary: "x", op: { type: "traffic.set", endpointId: "e", date: "2999-01-01", count: 3 } }), "invalid");
  assert.match(future.message, /未来/);
  fails(await service.call("commit", { ...rev(2), summary: "x", op: { type: "traffic.set", endpointId: "e", date: "2026-12-01", count: 1.5 } }), "invalid_argument");
  const zero = ok(await service.call("commit", { ...rev(2), summary: "记 0", op: { type: "traffic.set", endpointId: "e", date: "2026-12-01", count: 0 } }));
  assert.deepEqual(zero.state.traffic.e["2026-12-01"], { count: 0 });
  const todayPayload = ok(await service.call("commit", { ...rev(3), summary: "今天", op: { type: "traffic.set", endpointId: "e", date: today(), count: 5, sample: true } }));
  assert.deepEqual(todayPayload.state.traffic.e[today()], { count: 5, sample: true });
  // 标识重复的服务存不进去
  fails(await service.call("commit", { ...rev(4), summary: "x", op: { type: "service.save", service: { id: "s2", name: "重复", code: "MESSAGE-SERVICE", repo: "", moduleIds: [] } } }), "invalid_state");
});

test("浏览目录、打开已有系统、最近列表", async () => {
  const storage = new MemoryStorage();
  const service = newService(storage);
  ok(await service.call("system_create", { directory: "/home/me/A", name: "A" }));
  ok(await service.call("system_create", { directory: "/home/me/B", name: "B", sample: true }));
  const home = ok(await service.call("system_browse", {}));
  assert.equal(home.exists, true);
  assert.deepEqual(
    home.entries.map((e) => [e.name, e.isSystem]),
    [
      ["A", true],
      ["B", true],
    ],
  );
  const missing = ok(await service.call("system_browse", { path: "/home/me/不存在" }));
  assert.equal(missing.exists, false);
  fails(await service.call("system_browse", { path: "/etc\0/passwd" }), "invalid_path");

  const reopened = ok(await service.call("system_open", dir("/home/me/A")));
  assert.equal(reopened.state.system.name, "A");
  const status = ok(await service.call("system_status", {}));
  assert.equal(status.current.directory, "/home/me/A");
  assert.deepEqual(
    status.recent.map((r) => r.directory),
    ["/home/me/A", "/home/me/B"],
  );
  const notSystem = fails(await service.call("system_open", dir("/home/me")), "not_a_system");
  assert.equal(notSystem.detail.recoverable, false, "不是系统目录时不提供「修复」");
  const closed = ok(await service.call("system_close", {}));
  assert.deepEqual(closed, {});
  assert.equal(ok(await service.call("system_status", {})).current, null);
});

test("打开损坏的目录：说明可以修复，并列出可用备份；修复后能继续用", async () => {
  const storage = new MemoryStorage();
  const service = newService(storage);
  const created = ok(await service.call("system_create", { directory: "/home/me/坏", name: "坏掉的", sample: true }));
  ok(await service.call("commit", { baseRevision: 0, summary: "改一下", op: { type: "system.update", name: "坏掉的2", description: "" } }));
  await storage.write("/home/me/坏/services.json", "]]] 不是 json");
  await service.call("system_close", {});

  const error = fails(await service.call("system_open", dir("/home/me/坏")), "corrupted");
  assert.equal(error.detail.recoverable, true);
  assert.equal(error.detail.backups.length, 2, JSON.stringify(error.detail));
  assert.match(error.message, /services\.json/);

  const rescued = ok(await service.call("rescue", { directory: "/home/me/坏" }));
  assert.ok(rescued.notes.some((n) => /从备份/.test(n)), rescued.notes.join("\n"));
  assert.equal(rescued.state.services.length, created.state.services.length);
  assert.equal(rescued.state.system.name, "坏掉的2", "恢复到最近一次保存");
  assert.equal(rescued.state.system.revision, 2, "修复本身是一次新的保存");
});

test("导入：先预览拿到凭据，凭据不符拒绝写入，写入后与预览一致", async () => {
  const storage = new MemoryStorage();
  const service = newService(storage);
  ok(await service.call("system_create", { directory: "/home/me/导入", name: "导入测试" }));
  const text = JSON.stringify({
    modules: ["消息中心", "审核工作台", "课程编辑器"],
    services: [{ id: "s0", name: "消息服务", code: "message-service", links: [0, 1], apis: [{ id: "a0", method: "POST", path: "/messages/send", refs: [0, 1], days: { "2026-12-20": { count: 12, sample: true } } }] }],
  });
  const preview = ok(await service.call("import_preview", { name: "services.json", text }));
  assert.equal(preview.format, "prototype-services");
  assert.ok(preview.token.length >= 16);
  assert.equal(preview.revision, 0);
  // 三个模块名里「课程编辑器」没有被任何服务引用，不算未匹配
  assert.equal(preview.preview.summary.unresolvedModules, 2);

  fails(await service.call("import_apply", { baseRevision: 0, name: "x", text, token: "错的凭据" }), "preview_changed");
  // 预览之后新增了一个同名模块，映射结果变了：旧凭据失效，必须重新预览
  ok(await service.call("commit", { baseRevision: 0, summary: "新建消息中心", op: { type: "module.create", module: mod("m_msg", "消息中心") } }));
  fails(await service.call("import_apply", { baseRevision: 1, name: "x", text, token: preview.token }), "preview_changed");

  // 勾了「新建」但没选放在哪个领域下：仍然不会新建
  const noParent = ok(await service.call("import_preview", { name: "services.json", text, options: { createMissing: true } }));
  assert.equal(noParent.preview.summary.matchedModules, 1, "新模块被匹配上");
  assert.equal(noParent.preview.summary.newModules, 0, "没选领域就不新建");
  const options = { createMissing: true, createUnder: "m_msg" };
  const again = ok(await service.call("import_preview", { name: "services.json", text, options }));
  assert.equal(again.preview.summary.newModules, 1, "只剩审核工作台需要新建");
  const applied = ok(await service.call("import_apply", { baseRevision: 1, name: "services.json", text, token: again.token, options }));
  assert.equal(applied.state.system.revision, 2);
  assert.equal(applied.state.modules.length, 2);
  assert.equal(applied.state.endpoints.length, 1);
  assert.equal(applied.state.endpoints[0].moduleIds.length, 2);
  assert.match(applied.change.summary, /导入/);
  fails(await service.call("import_preview", { name: "x", text: "不是 json 也不是 html" }), "invalid");
});

test("导出备份与恢复", async () => {
  const storage = new MemoryStorage();
  const service = newService(storage);
  ok(await service.call("system_create", { directory: "/home/me/备份", name: "备份测试" }));
  ok(await service.call("commit", { baseRevision: 0, summary: "加模块", op: { type: "module.create", module: mod("m1", "一") } }));
  ok(await service.call("commit", { baseRevision: 1, summary: "再加", op: { type: "module.create", module: mod("m2", "二") } }));
  const file = ok(await service.call("export_backup", {}));
  assert.equal(file.format, "business-atlas-backup");
  const exported = JSON.parse(await storage.read(file.path));
  assert.equal(exported.state.modules.length, 2);

  const history = ok(await service.call("history_list", {}));
  const restored = ok(await service.call("history_restore", { baseRevision: 2, backup: history.backups[1] }));
  assert.deepEqual(
    restored.state.modules.map((m) => m.name),
    ["一"],
  );
  assert.equal(restored.state.system.revision, 3);
  fails(await service.call("history_restore", { baseRevision: 3, backup: "../secret.json" }), "invalid");
  // 导出的文件可以再导入回来
  const text = await storage.read(file.path);
  const preview = ok(await service.call("import_preview", { name: file.name, text }));
  assert.equal(preview.format, "backup");
  assert.equal(preview.preview.changes.modules.added.length, 1, "把「二」找回来");
});

test("载入示例：内置「高校人才」与空白系统相互独立", async () => {
  const storage = new MemoryStorage();
  const service = newService(storage);
  const sample = ok(await service.call("system_create", { directory: "/home/me/示例", sample: true }));
  assert.equal(sample.state.system.name, "高校人才");
  assert.equal(sample.state.journeys.length, 3);
  assert.equal(sample.sample, true);
  ok(await service.call("commit", { baseRevision: 0, summary: "改示例", op: { type: "module.update", id: "dom_teaching_1", patch: { name: "改名后的模块" } } }));
  // 新建另一个空白系统不受影响
  const blank = ok(await service.call("system_create", { directory: "/home/me/空白", name: "空白" }));
  assert.equal(blank.state.modules.length, 0);
  assert.equal(blank.state.journeys.length, 0);
  const back = ok(await service.call("system_open", dir("/home/me/示例")));
  assert.equal(back.state.modules.find((m) => m.id === "dom_teaching_1").name, "改名后的模块");
});

test("共用的接口在两个模块里看到的是同一份记录", async () => {
  const storage = new MemoryStorage();
  const service = newService(storage);
  const store = new SystemStore(storage, "/home/me/共享");
  await store.create(blank());
  const loaded = await service.call("system_open", dir("/home/me/共享"));
  assert.equal(loaded.ok, true);

  const rev = (r) => ({ baseRevision: r });
  const link = (moduleId) => ({ type: "endpoint.link", endpointId: "ep_send", moduleId, linked: true });
  const one = ok(await service.call("commit", { ...rev(0), summary: "关联消息中心", op: link("m_msg") }));
  const two = ok(await service.call("commit", { ...rev(1), summary: "关联审核工作台", op: link("m_review") }));
  assert.deepEqual(two.state.endpoints[0].moduleIds, ["m_msg", "m_review"]);
  const day = "2026-12-20";
  const set = ok(await service.call("commit", { ...rev(2), summary: "改请求量", op: { type: "traffic.set", endpointId: "ep_send", date: day, count: 4321 } }));
  // 只改了这一天，另一天不变；两个模块读到的都是 4321
  assert.equal(set.state.traffic.ep_send[day].count, 4321);
  assert.equal(set.state.traffic.ep_send["2026-12-19"].count, 100);
  assert.equal(one.state.traffic.ep_send[day].count, 5, "之前的状态对象不受影响");
  const unlink = ok(await service.call("commit", { ...rev(3), summary: "解除消息中心", op: { type: "endpoint.link", endpointId: "ep_send", moduleId: "m_msg", linked: false } }));
  assert.deepEqual(unlink.state.endpoints[0].moduleIds, ["m_review"]);
  assert.equal(unlink.state.traffic.ep_send[day].count, 4321, "历史记录保留");
});

const blank = () => {
  const state = { system: { kind: "business-atlas", schemaVersion: 1, id: "sys", name: "共享", description: "", createdAt: "2026-12-25T00:00:00.000Z", updatedAt: "2026-12-25T00:00:00.000Z", revision: 0 } };
  const module = (id, name, parentId = null) => createModule({ id, name, parentId });
  return {
    ...state,
    capabilities: [],
    pages: [],
    journeys: [],
    modules: [module("dom", "公共服务"), module("dom2", "教务管理"), module("m_msg", "消息中心", "dom"), module("m_review", "审核工作台", "dom2")],
    services: [createService({ id: "svc_msg", name: "消息服务", code: "message-service", moduleIds: ["m_msg"] })],
    endpoints: [createEndpoint({ id: "ep_send", serviceId: "svc_msg", method: "POST", path: "/messages/send", moduleIds: ["m_msg"] })],
    traffic: { ep_send: { "2026-12-19": { count: 100 }, "2026-12-20": { count: 5 } } },
  };
};

import assert from "node:assert/strict";
import { test } from "node:test";

import { blankState, createEndpoint, createModule, createService } from "../src/shared/model.ts";
import { BACKUP_FORMAT, SystemStore as Store, backupFile } from "../src/server/store.ts";
import { MemoryStorage, StorageError } from "../src/server/storage.ts";

const DIR = "/data/版图";
const make = async () => {
  const storage = new MemoryStorage();
  const store = new Store(storage, DIR);
  const loaded = await store.create(blankState("测试版图", "说明"));
  return { storage, store, loaded };
};
const addModule = (name) => (state) => ({ ...state, modules: [...state.modules, createModule({ name })] });

test("新建系统：按对象类型分文件保存，留一条变更记录和第一份备份", async () => {
  const { storage } = await make();
  const system = JSON.parse(await storage.read(`${DIR}/system.json`));
  assert.equal(system.revision, 0);
  for (const file of ["system.json", "capabilities.json", "modules.json", "pages.json", "journeys.json", "services.json", "endpoints.json", "traffic.json"]) {
    assert.equal(await storage.exists(`${DIR}/${file}`), true, `${file} 应该存在`);
  }
  assert.equal(system.kind, "business-atlas");
  assert.equal(system.name, "测试版图");
  const changes = (await storage.read(`${DIR}/changes.jsonl`)).trim().split("\n");
  assert.equal(changes.length, 1);
  assert.equal(JSON.parse(changes[0]).summary, "创建系统");
});

test("不覆盖已有内容：已是系统、目录非空、路径是文件时都拒绝", async () => {
  const storage = new MemoryStorage();
  const store = new Store(storage, DIR);
  await store.create(blankState("a"));
  await assert.rejects(() => new Store(storage, DIR).create(blankState("b")), (e) => e.code === "already_exists");
  await storage.write("/data/别的/readme.txt", "x");
  await assert.rejects(() => new Store(storage, "/data/别的").create(blankState("b")), (e) => e.code === "directory_not_empty");
  await storage.write("/data/文件.txt", "x");
  await assert.rejects(() => new Store(storage, "/data/文件.txt").create(blankState("b")), (e) => e.code === "not_a_directory");
  await assert.rejects(() => new Store(storage, "/data/不存在").load(), (e) => e.code === "not_a_system");
});

test("保存：修订号递增、文件更新、每次一份完整备份；重新打开读到的内容一致", async () => {
  const { storage, store } = await make();
  const first = await store.commit({ baseRevision: 0, summary: "加一个领域", op: "module.create", mutate: addModule("教学管理") });
  assert.equal(first.state.system.revision, 1);
  assert.equal(first.change.summary, "加一个领域");
  await store.commit({ baseRevision: 1, summary: "再加一个", op: "module.create", mutate: addModule("公共服务") });

  const disk = JSON.parse(await storage.read(`${DIR}/modules.json`));
  assert.equal(disk.kind, "modules");
  assert.deepEqual(
    disk.items.map((m) => m.name),
    ["教学管理", "公共服务"],
  );
  const reopened = await new Store(storage, DIR).load();
  assert.deepEqual(reopened.state, (await store.peek()).state);
  assert.equal(reopened.state.system.revision, 2);
  assert.equal(reopened.state.modules.length, 2);
  assert.deepEqual(reopened.notes, []);

  const backups = await store.listBackups();
  assert.equal(backups.length, 3, "创建 + 两次保存");
  assert.ok(backups.every((name) => /^\d{6}-\d{8}-\d{6}\.json$/.test(name)), backups.join(","));
  const snapshot = JSON.parse(await storage.read(`${DIR}/backups/${backups[1]}`));
  assert.equal(snapshot.format, BACKUP_FORMAT);
  assert.equal(snapshot.state.modules.length, 1, "备份是那次保存之后的完整状态");

  const changes = await store.listChanges();
  assert.deepEqual(
    changes.map((c) => c.revision),
    [2, 1, 0],
    "新的在前",
  );
});

test("并发保护：拿旧修订号保存会被拒绝，不会覆盖别人的修改", async () => {
  const { store } = await make();
  await store.commit({ baseRevision: 0, summary: "窗口 A", op: "module.create", mutate: addModule("A") });
  await assert.rejects(
    () => store.commit({ baseRevision: 0, summary: "窗口 B", op: "module.create", mutate: addModule("B") }),
    (e) => e.code === "revision_conflict" && e.detail.found === 0 && e.detail.expected === 1,
  );
  assert.equal((await store.peek()).state.modules.length, 1);
});

test("锁文件：别的窗口正在保存时提示稍后再试；过期锁自动清理", async () => {
  const { storage, store } = await make();
  await storage.lock(`${DIR}/.atlas-lock`);
  await assert.rejects(() => store.commit({ baseRevision: 0, summary: "x", op: "x", mutate: addModule("A") }), (e) => e.code === "busy");
  assert.equal(await storage.exists(`${DIR}/.atlas-lock`), true, "别人的锁不会被删掉");
  // 把锁的时间拨回 20 秒前，视为持有者已崩溃
  storage.files.get(`${DIR}/.atlas-lock`).time = Date.now() - 20_000;
  const result = await store.commit({ baseRevision: 0, summary: "x", op: "x", mutate: addModule("A") });
  assert.equal(result.state.system.revision, 1);
  assert.equal(await storage.exists(`${DIR}/.atlas-lock`), false, "保存结束后释放锁");
});

test("写到一半中断：下次打开自动补完，不丢也不重复记", async () => {
  class Flaky extends MemoryStorage {
    failOnce = false;
    async commitTemp(tmp, path) {
      if (this.failOnce && /modules\.json$/.test(path)) {
        this.failOnce = false;
        throw new StorageError("io", "模拟磁盘写入中断");
      }
      return super.commitTemp(tmp, path);
    }
  }
  const storage = new Flaky();
  const store = new Store(storage, DIR);
  await store.create(blankState("中断测试"));
  storage.failOnce = true;
  await assert.rejects(() => store.commit({ baseRevision: 0, summary: "加模块", op: "module.create", mutate: addModule("中断前加的") }), /中断/);
  assert.equal(await storage.exists(`${DIR}/.atlas-journal.json`), true, "事务日志还在，说明保存没完成");

  const reopened = new Store(storage, DIR);
  const loaded = await reopened.load();
  assert.ok(loaded.notes.some((n) => /补完一次未完成的保存/.test(n)), loaded.notes.join("\n"));
  assert.deepEqual(
    loaded.state.modules.map((m) => m.name),
    ["中断前加的"],
  );
  assert.equal(loaded.state.system.revision, 1);
  assert.equal(await storage.exists(`${DIR}/.atlas-journal.json`), false);
  const lines = (await storage.read(`${DIR}/changes.jsonl`)).trim().split("\n");
  assert.equal(lines.length, 2, "变更记录不重复");
  assert.equal(JSON.parse(await storage.read(`${DIR}/system.json`)).revision, 1, "修订号已跟上");
  const temps = [...storage.files.keys()].filter((k) => /\.tmp-/.test(k));
  assert.deepEqual(temps, [], "临时文件被清理");
});

test("文件损坏：打开时报错并指出文件；修复后从备份恢复，且能继续保存", async () => {
  const { storage, store } = await make();
  await store.commit({ baseRevision: 0, summary: "加模块", op: "module.create", mutate: addModule("还在的模块") });
  await storage.write(`${DIR}/journeys.json`, "{ 坏掉的 json");

  await assert.rejects(() => new Store(storage, DIR).load(), (e) => e.code === "corrupted" || e.code === "invalid_state");
  const broken = new Store(storage, DIR);
  const rescued = await broken.rescue();
  assert.ok(rescued.notes.some((n) => /从备份/.test(n)), rescued.notes.join("\n"));
  assert.deepEqual(
    rescued.state.modules.map((m) => m.name),
    ["还在的模块"],
  );
  const after = await broken.load();
  assert.equal(after.state.system.revision, rescued.state.system.revision);
  const next = await broken.commit({ baseRevision: after.state.system.revision, summary: "继续用", op: "module.create", mutate: addModule("修复后加的") });
  assert.equal(next.state.modules.length, 2);
});

test("没有任何备份时修复：重建为空系统，损坏的文件改名留档", async () => {
  const storage = new MemoryStorage();
  await storage.write(`${DIR}/system.json`, JSON.stringify({ kind: "business-atlas", name: "半截", revision: 3 }));
  await storage.write(`${DIR}/services.json`, "not json");
  const loaded = await new Store(storage, DIR).rescue();
  assert.ok(loaded.notes.some((n) => /重建为空系统/.test(n)), loaded.notes.join("\n"));
  assert.equal(loaded.state.modules.length, 0);
  assert.ok((await storage.list(DIR)).some((e) => e.name.startsWith("services.json.broken-")), "坏文件改名保留");
  assert.ok(loaded.state.system.revision >= 4, "修订号接着往上走");
});

test("恢复到某份备份：恢复本身也是一次保存，可以再改回来", async () => {
  const { store } = await make();
  await store.commit({ baseRevision: 0, summary: "第一版", op: "module.create", mutate: addModule("一") });
  await store.commit({ baseRevision: 1, summary: "第二版", op: "module.create", mutate: addModule("二") });
  const backups = await store.listBackups();
  const restored = await store.restore({ baseRevision: 2, backup: backups[1] });
  assert.equal(restored.state.system.revision, 3);
  assert.deepEqual(
    restored.state.modules.map((m) => m.name),
    ["一"],
  );
  assert.equal(restored.change.op, "system.restore");
  const again = await store.restore({ baseRevision: 3, backup: backups[2] });
  assert.equal(again.state.modules.length, 2);
  await assert.rejects(() => store.restore({ baseRevision: 4, backup: "../../etc/passwd" }), (e) => e.code === "invalid");
  await assert.rejects(() => store.restore({ baseRevision: 4, backup: "000099-20260101-000000.json" }), (e) => e.code === "not_found");
});

test("导出备份：带格式标记和完整状态；备份只保留最近 60 份", async () => {
  const { storage, store } = await make();
  for (let i = 0; i < 62; i++) await store.commit({ baseRevision: i, summary: `第 ${i + 1} 次`, op: "module.create", mutate: addModule(`模块${i}`) });
  const file = await store.exportBackup();
  assert.match(file.path, /\/exports\/atlas-\d{8}-\d{6}\.json$/);
  const exported = JSON.parse(await storage.read(file.path));
  assert.equal(exported.format, BACKUP_FORMAT);
  assert.equal(exported.state.modules.length, 62);
  const backups = await store.listBackups();
  assert.equal(backups.length, 60);
  assert.equal(backups[0], backupFile(0), "最初创建时的那一份始终保留");
  assert.equal(backups[1], backupFile(4), "其余只保留最近的 59 份");
  const changes = await store.listChanges(500);
  assert.equal(changes.length, 63, "变更记录不裁剪");
});

test("服务与接口的关联随文件保存，重新打开后保持", async () => {
  const { storage, store } = await make();
  await store.commit({
    baseRevision: 0,
    summary: "建服务和接口",
    op: "state.replace",
    mutate: (state) => ({
      ...state,
      modules: [...state.modules, createModule({ id: "m", name: "消息中心" })],
      services: [createService({ id: "s", name: "消息服务", code: "message-service", moduleIds: ["m"] })],
      endpoints: [createEndpoint({ id: "e", serviceId: "s", method: "POST", path: "/messages/send", moduleIds: ["m"] })],
      traffic: { e: { "2026-12-20": { count: 0 }, "2026-12-21": { count: 12, sample: true } } },
    }),
  });
  const { state } = await new Store(storage, DIR).load();
  assert.deepEqual(state.services[0].moduleIds, ["m"]);
  assert.deepEqual(state.endpoints[0].moduleIds, ["m"]);
  assert.deepEqual(state.traffic.e, { "2026-12-20": { count: 0 }, "2026-12-21": { count: 12, sample: true } });
});

test("只写有变化的文件；内容没变的保存不留备份和记录", async () => {
  const { storage, store } = await make();
  const before = new Map([...storage.files].map(([k, v]) => [k, v.time]));
  const result = await store.commit({ baseRevision: 0, summary: "什么都没改", op: "noop", mutate: (state) => state });
  // 修订号照常前进，但数据文件不会被重写
  assert.equal(result.state.system.revision, 1);
  assert.equal(storage.files.get(`${DIR}/pages.json`).time, before.get(`${DIR}/pages.json`));
  assert.equal(storage.files.get(`${DIR}/modules.json`).time, before.get(`${DIR}/modules.json`));
  assert.equal((await store.listBackups()).length, 2, "每个修订号都有一份快照");
});

test("保存前的校验不通过时放弃写入，磁盘保持原样", async () => {
  const { storage, store } = await make();
  await assert.rejects(
    () =>
      store.commit({
        baseRevision: 0,
        summary: "坏数据",
        op: "module.create",
        mutate: (state) => ({
          ...state,
          services: [createService({ id: "s1", name: "服务", code: "dup" }), createService({ id: "s2", name: "服务", code: "dup" })],
        }),
      }),
    (e) => e.code === "invalid_state",
  );
  assert.equal(JSON.parse(await storage.read(`${DIR}/system.json`)).revision, 0);
  assert.equal((await store.peek()).state.modules.length, 0);
});

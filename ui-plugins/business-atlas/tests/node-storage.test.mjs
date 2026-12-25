import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";

import { blankState, createModule } from "../src/shared/model.ts";
import { NodeStorage } from "../src/server/node-storage.ts";
import { SystemStore } from "../src/server/store.ts";

const made = [];
const tempDir = async () => {
  const dir = await mkdtemp(join(tmpdir(), "atlas-test-"));
  made.push(dir);
  return dir;
};
afterEach(async () => {
  for (const dir of made.splice(0)) await rm(dir, { recursive: true, force: true });
});

test("真实文件系统：写入先落临时文件再改名，目录不存在时自动创建", async () => {
  const root = await tempDir();
  const storage = new NodeStorage();
  const file = join(root, "a/b/数据.json");

  await assert.rejects(() => storage.read(file), (e) => e.code === "not_found");
  assert.equal(await storage.exists(file), false);
  assert.equal(await storage.isDirectory(join(root, "a")), false);

  await storage.write(file, "第一版");
  assert.equal(await storage.read(file), "第一版");
  assert.equal(await storage.exists(file), true);
  assert.equal(await storage.isDirectory(join(root, "a")), true);
  assert.deepEqual((await readdir(join(root, "a/b"))).sort(), ["数据.json"], "改名之后不留临时文件");

  await storage.write(file, "第二版");
  assert.equal(await storage.read(file), "第二版", "同名文件被整体替换");
  assert.ok((await storage.age(file)) < 5000);

  // 临时文件是隐藏文件，内容完整，改名后生效
  const tmp = await storage.writeTemp(file, "暂存");
  assert.ok(tmp.split("/").at(-1).startsWith(".数据.json.tmp-"), tmp);
  assert.equal(await storage.read(file), "第二版", "写临时文件不影响原文件");
  assert.equal(await storage.read(tmp), "暂存");
  await storage.commitTemp(tmp, file);
  assert.equal(await storage.read(file), "暂存");
  await assert.rejects(() => storage.commitTemp(tmp, file), (e) => e.code === "not_found");

  const listing = await storage.list(join(root, "a/b"));
  assert.deepEqual(listing.map((e) => e.name), ["数据.json"]);
  assert.equal(listing[0].directory, false);
  await assert.rejects(() => storage.list(join(root, "不存在")), (e) => e.code === "not_found");

  // 锁文件独占创建
  const lock = join(root, ".lock");
  assert.equal(await storage.lock(lock), true);
  assert.equal(await storage.lock(lock), false);
  assert.equal(await storage.age(lock) !== null, true);
  assert.equal(await storage.age(join(root, "没有这个文件")), null);
  await storage.remove(lock);
  assert.equal(await storage.exists(lock), false);
  await storage.remove(lock);

  // 没有权限写入时给出读写错误而不是崩溃
  await storage.write(join(root, "是一个文件"), "x");
  await assert.rejects(() => storage.write(join(root, "是一个文件/下级.json"), "x"), (e) => e.code === "io");
  await storage.removeTree(join(root, "a"));
  assert.equal(await storage.exists(join(root, "a")), false);
});

test("规范化目录：解析已存在部分的符号链接，保留尚不存在的部分，拒绝相对路径", async () => {
  const root = await tempDir();
  const storage = new NodeStorage();
  const real = await realpath(root);
  await symlink(real, join(root, "link-to-self"));
  const resolved = await storage.resolveDirectory(`${root}/link-to-self/新目录/子目录`);
  assert.equal(resolved, `${real}/新目录/子目录`);
  assert.equal(await storage.resolveDirectory(`${root}/a/b/`), `${real}/a/b`);
  await assert.rejects(() => storage.resolveDirectory("relative/path"), /绝对路径/);
});

test("真实文件系统上的完整往返：新建、保存、换个实例重新打开、旧修订号被拒绝", async () => {
  const root = await tempDir();
  const storage = new NodeStorage();
  const dir = await storage.resolveDirectory(`${root}/我的版图`);
  const store = new SystemStore(storage, dir);
  const created = await store.create(blankState("磁盘上的版图"));
  assert.equal(created.state.system.revision, 0);
  const onDisk = JSON.parse(await readFile(join(dir, "system.json"), "utf8"));
  assert.equal(onDisk.name, "磁盘上的版图");

  const saved = await store.commit({ baseRevision: 0, summary: "加模块", op: "module.create", mutate: (state) => ({ ...state, modules: [...state.modules, createModule({ id: "m1", name: "磁盘模块" })] }) });
  assert.equal(saved.state.system.revision, 1);
  const names = (await readdir(dir)).sort();
  assert.ok(names.includes("system.json") && names.includes("modules.json") && names.includes("changes.jsonl") && names.includes("backups"), names.join(","));
  assert.equal(names.some((n) => n.includes(".tmp-")), false, "保存完成后没有残留的临时文件");
  assert.equal(names.includes(".atlas-journal.json"), false, "事务日志在保存完成后移除");

  // 另一个实例（相当于另一个窗口）重新打开
  const other = new SystemStore(storage, dir);
  const loaded = await other.load();
  assert.equal(loaded.state.modules[0].name, "磁盘模块");
  await assert.rejects(() => store.commit({ baseRevision: 0, summary: "过期的保存", op: "module.update", mutate: (s) => s }), (e) => e.code === "revision_conflict");
  const change = JSON.parse((await readFile(join(dir, "changes.jsonl"), "utf8")).trim().split("\n").at(-1));
  assert.equal(change.summary, "加模块");
  assert.equal(JSON.parse(await readFile(join(dir, "system.json"), "utf8")).revision, 1);
});

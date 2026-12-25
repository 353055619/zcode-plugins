import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { cp, mkdtemp, mkdir, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const here = dirname(fileURLToPath(import.meta.url));
const source = resolve(here, "../..");
const repo = resolve(source, "../..");
const install = join(repo, "plugins", "business-atlas");
const serverPath = join(install, "dist", "server.mjs");
const PANEL_URI = "ui://business-atlas/app.html";
const APP_MIME = "text/html;profile=mcp-app";

const temp = async () => mkdtemp(join(tmpdir(), "atlas-artifact-"));

/** 用真实的 MCP 连接启动构建出来的服务端。env 里指定临时目录，不会碰用户真实的数据。 */
async function launch({ data, home, cwd, server = serverPath } = {}) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [server],
    cwd,
    env: { ...process.env, HOME: home, USERPROFILE: home, ZCODE_ATLAS_DATA: data, ZCODE_PROJECT_DIR: cwd, ZCODE_PLUGIN_DATA: "${ZCODE_PLUGIN_DATA}" },
    stderr: "pipe",
  });
  const logs = [];
  transport.stderr?.on("data", (chunk) => logs.push(String(chunk)));
  const client = new Client({ name: "atlas-artifact-test", version: "1.0.0" });
  await client.connect(transport);
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const structured = result.structuredContent;
    const text = result.content?.find((c) => c.type === "text")?.text ?? "";
    return { result, structured, text };
  };
  const close = async () => {
    await client.close();
  };
  return { client, call, close, logs };
}

test("安装目录结构正确，清单、包、市场三处版本一致", async () => {
  const manifest = JSON.parse(readFileSync(join(install, ".zcode-plugin", "plugin.json"), "utf8"));
  const pkg = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
  const marketplace = JSON.parse(readFileSync(join(repo, "marketplace.json"), "utf8"));
  assert.equal(manifest.name, pkg.name);
  assert.equal(manifest.version, pkg.version);
  const entry = marketplace.plugins.find((p) => p.name === manifest.name);
  assert.ok(entry, "市场里登记了这个插件");
  assert.equal(entry.source, "./plugins/business-atlas");
  assert.equal(entry.version, manifest.version);

  const info = JSON.parse(readFileSync(join(install, "dist", "build-info.json"), "utf8"));
  assert.equal(info.version, manifest.version);
  for (const file of ["dist/server.mjs", "dist/ui/app.html", "README.md", "LICENSE", "licenses/THIRD-PARTY-NOTICES.txt"]) {
    assert.ok(existsSync(join(install, file)), `缺少 ${file}`);
  }
  // 安装目录里不放源码、依赖和调试映射：拷到别处也能直接运行
  const walk = async (dir, out = []) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await walk(path, out);
      else out.push(path);
    }
    return out;
  };
  const files = await walk(install);
  assert.ok(!files.some((f) => f.endsWith(".map")), "没有 source map");
  assert.ok(!files.some((f) => f.endsWith(".ts") || f.endsWith(".tsx")), "没有源码");
  const server = readFileSync(serverPath, "utf8");
  assert.ok(!/from\s+["']\.{1,2}\//.test(server), "服务端产物不引用包外的相对文件");

  const mcp = manifest.mcpServers[manifest.name];
  assert.equal(mcp.command, "node");
  assert.deepEqual(mcp.args, ["${ZCODE_PLUGIN_ROOT}/dist/server.mjs"]);
  const surface = manifest.ui.surfaces.find((s) => s.id === "atlas");
  assert.equal(surface.resourceUri, PANEL_URI);
  assert.equal(surface.server, manifest.name);
});

test("真实 MCP 连接：握手、列出工具和资源、读页面、跑通新建 → 保存 → 重开", async () => {
  const root = await temp();
  try {
    const home = join(root, "home");
    const data = join(root, "data");
    await mkdir(home, { recursive: true });
    const first = await launch({ data, home, cwd: root });
    try {
      const hello = first.client.getServerVersion();
      assert.equal(hello.name, "business-atlas");
      assert.equal(hello.version, JSON.parse(readFileSync(join(install, "dist", "build-info.json"), "utf8")).version);
      const caps = first.client.getServerCapabilities();
      assert.ok(caps.tools && caps.resources);

      const { tools } = await first.client.listTools();
      const names = tools.map((t) => t.name);
      assert.ok(names.includes("open_atlas"), "对话里可调用 open_atlas");
      for (const name of ["system_status", "system_create", "system_open", "commit", "import_preview", "import_apply", "history_restore"]) assert.ok(names.includes(name), name);
      for (const tool of tools) {
        assert.match(tool.name, /^[A-Za-z0-9][A-Za-z0-9_.-]*$/);
        assert.ok(tool.description.length <= 4096, `${tool.name} 的说明不超过 4096 字符`);
        assert.ok((tool.title ?? "").length <= 256);
        const ui = tool._meta?.ui;
        assert.ok(ui && Array.isArray(ui.visibility), `${tool.name} 带 _meta.ui.visibility`);
      }
      const open = tools.find((t) => t.name === "open_atlas");
      assert.deepEqual(open._meta.ui.visibility, ["model", "app"]);
      assert.equal(open._meta.ui.resourceUri, PANEL_URI);
      assert.equal(open._meta.ui.surface, "atlas");
      assert.ok(tools.filter((t) => t.name !== "open_atlas").every((t) => t._meta.ui.visibility.length === 1 && t._meta.ui.visibility[0] === "app"), "其余工具只给页面用");

      const { resources } = await first.client.listResources();
      assert.ok(resources.some((r) => r.uri === PANEL_URI));
      const page = await first.client.readResource({ uri: PANEL_URI });
      const html = page.contents[0];
      assert.equal(html.mimeType, APP_MIME);
      assert.equal(html.uri, PANEL_URI);
      assert.ok(html.text.length > 100_000, "页面是打包后的完整内容");
      assert.ok(html.text.length <= 4 * 1024 * 1024, "不超过宿主 4 MiB 上限");
      assert.ok(!/<script[^>]+src=/.test(html.text), "脚本全部内联，不依赖外部地址");
      assert.ok(page.contents[0]._meta?.ui && page.contents[0]._meta.ui.prefersBorder === false);

      // 还没选目录时也能回答
      const idle = await first.call("open_atlas");
      assert.equal(idle.structured.opened, true);
      assert.equal(idle.structured.system, null);

      const status = await first.call("system_status");
      assert.equal(status.structured.current, null);
      assert.equal(status.structured.sample, "高校人才");

      const created = await first.call("system_create", { directory: join(root, "版图"), name: "产物测试", description: "" });
      assert.equal(created.structured.state.system.name, "产物测试");
      assert.equal(created.structured.state.system.revision, 0);
      const mod = { parentId: null, capabilityIds: [], description: "", pageIds: [], docs: [], icon: "book", collapsed: false };
      const saved = await first.call("commit", { baseRevision: 0, summary: "新建领域", op: { type: "module.create", module: { id: "d1", name: "教学管理", ...mod } } });
      assert.equal(saved.structured.state.system.revision, 1);
      assert.match(saved.text, /新建领域（修订 1）/);
      const failed = await first.call("commit", { baseRevision: 0, summary: "过期", op: { type: "system.update", name: "x", description: "" } });
      assert.equal(failed.result.isError, true);
      assert.equal(failed.structured.error.code, "revision_conflict");
      assert.match(failed.text, /\[revision_conflict\]/);

      // 参数不合法：由工具层给出中文说明，而不是协议层的校验报错
      const invalid = await first.call("commit", { baseRevision: 1, summary: "坏数据", op: { type: "module.create", module: { id: "", name: "没有 ID", ...mod } } });
      assert.equal(invalid.result.isError, true);
      assert.equal(invalid.structured.error.code, "invalid_argument");
      assert.match(invalid.structured.error.message, /参数不合法/);
      assert.ok(!/Input validation error/.test(invalid.text));
      const shape = tools.find((t) => t.name === "commit").inputSchema;
      assert.deepEqual(Object.keys(shape.properties ?? {}).sort(), ["baseRevision", "op", "summary"], "仍然向宿主声明参数结构");

      const opened = await first.call("open_atlas");
      assert.equal(opened.structured.system.name, "产物测试");
      assert.match(opened.text, /1 个功能模块/);

      // 数据确实落在指定的本地目录里，按对象分文件
      const files = (await readdir(join(root, "版图"))).sort();
      for (const name of ["system.json", "modules.json", "journeys.json", "services.json", "endpoints.json", "traffic.json", "changes.jsonl", "backups"]) assert.ok(files.includes(name), name);
      assert.equal(JSON.parse(await readFile(join(root, "版图", "modules.json"), "utf8")).items[0].name, "教学管理");
      assert.equal(existsSync(join(root, "prefs.json")), false, "偏好不写进系统目录");
      assert.ok(existsSync(join(data, "prefs.json")), "最近打开的目录记在插件数据目录");
    } finally {
      await first.close();
    }

    // 换一个进程重新启动（相当于重启 ZCode）：自动恢复上次打开的系统
    const again = await launch({ data, home, cwd: root });
    try {
      const status = await again.call("system_status");
      assert.equal(status.structured.current.directory, join(root, "版图"));
      assert.equal(status.structured.current.revision, 1);
      assert.equal(status.structured.recent.length, 1);
      const opened = await again.call("open_atlas");
      assert.equal(opened.structured.system.revision, 1);
      const history = await again.call("history_list");
      assert.equal(history.structured.changes.length, 2);
    } finally {
      await again.close();
    }
    assert.equal(first.logs.join("").trim(), "", "启动过程没有往 stderr 写日志");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("把安装目录拷到仓库之外也能运行；没给数据目录时退回到用户目录下的默认位置", async () => {
  const root = await temp();
  try {
    const copy = join(root, "somewhere-else", "business-atlas");
    await mkdir(dirname(copy), { recursive: true });
    await cp(install, copy, { recursive: true });
    const home = join(root, "home");
    const project = join(root, "某个项目");
    await mkdir(home, { recursive: true });
    await mkdir(project, { recursive: true });
    // 故意不给可用的数据目录：环境变量里留着没被替换的占位符
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [join(copy, "dist", "server.mjs")],
      cwd: project,
      env: { ...process.env, HOME: home, USERPROFILE: home, ZCODE_ATLAS_DATA: "${ZCODE_PLUGIN_DATA}", ZCODE_PLUGIN_DATA: "${ZCODE_PLUGIN_DATA}" },
      stderr: "pipe",
    });
    const client = new Client({ name: "atlas-artifact-test", version: "1.0.0" });
    await client.connect(transport);
    try {
      const result = await client.callTool({ name: "system_create", arguments: { directory: "~/我的版图", name: "搬走以后", sample: true } });
      assert.ok(!result.isError, JSON.stringify(result.content));
      assert.equal(result.structuredContent.state.system.name, "搬走以后", "载入示例时可以用自己起的名字");
      assert.equal(result.structuredContent.state.journeys.length, 3);
      assert.ok(existsSync(join(home, ".zcode", "plugin-data", "business-atlas", "prefs.json")), "偏好写到用户目录下的默认位置");
      assert.ok(existsSync(join(home, "我的版图", "system.json")), "~ 展开成用户目录");
      assert.equal(existsSync(join(root, "somewhere-else", "我的版图")), false, "不会把数据写进插件自己的目录");
      assert.equal(existsSync(join(root, "某个项目", "prefs.json")), false, "不会把数据写进项目目录");
    } finally {
      await client.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("产物与源码同步：安装目录里的版本号就是刚构建的版本", async () => {
  const pkg = JSON.parse(await readFile(join(source, "package.json"), "utf8"));
  const manifest = JSON.parse(await readFile(join(install, ".zcode-plugin", "plugin.json"), "utf8"));
  assert.equal(pkg.version, manifest.version);
  const html = await readFile(join(install, "dist", "ui", "app.html"), "utf8");
  assert.ok(html.includes("business-atlas"), "页面里带着插件名");
  assert.equal(await readFile(join(install, "README.md"), "utf8"), await readFile(join(source, "README.md"), "utf8"), "说明文档随构建拷贝");
});

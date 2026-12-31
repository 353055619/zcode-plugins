// 架构图的浏览器验收（第 11 轮「存档数据保护」）：
// 逻辑图改名 + 删除原始实体，刷新后改动都在（不再误判成"存档对不上"）；删除原始边、移出本图、跨图的实体删除再撤销、换图、关闭重开、导出都全网一致；
// 真的对不上的旧存档：先看到提示，能原样导出、按它打开；第一次普通编辑之前整体存进 backup，之后能取回、能导出；
// 两个标签页、恢复原图 / 取回、写入失败时改动不丢。
// 每一段都用全新的浏览器上下文（自己的 IndexedDB），不碰你平时浏览器里的存档。
// 用法：先起服务 `npm run dev:4a`，再在 atlas-prototype 目录运行 `npm run check:4a:archive`。依赖同 browser-check.mjs。
import "./node-config.mjs";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  applyBundle,
  validateGraph,
  validateView,
} from "../../.agents/skills/diagram-to-atlas/scripts/convert.mjs";
const playwright =
  process.env.PLAYWRIGHT_CORE ??
  new URL(
    "../../atlas-lab/tests/node_modules/playwright-core/index.mjs",
    import.meta.url,
  ).href;
const { chromium } = await import(playwright);

const here = new URL("./public/diagrams/", import.meta.url);
const read = (f) => readFileSync(new URL(f, here), "utf8");
const graphFile = JSON.parse(read("graph.json"));
const index = JSON.parse(read("index.json"));
const fileView = (id) => JSON.parse(read(id + ".json"));
const base = (process.env.BASE ?? "http://127.0.0.1:5194") + "/";
const results = [];
const check = (name, ok, detail = "") =>
  results.push((ok ? "PASS " : "FAIL ") + name + (detail ? "：" + detail : ""));
const browser = await chromium.launch({ channel: "chrome", headless: true });
let context,
  errors = [];
async function fresh() {
  if (context) await context.close();
  context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
  });
  errors = [];
}
const watch = (p) => {
  p.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  p.on("dialog", (d) => d.accept());
};
const page = async (query) => {
  const p = await context.newPage();
  watch(p);
  await p.goto(base + query, { waitUntil: "networkidle" });
  await p.waitForTimeout(900);
  return p;
};
const open = async (p, query) => {
  await p.goto(base + query, { waitUntil: "networkidle" });
  await p.waitForTimeout(900);
};
const reload = async (p) => {
  await p.reload({ waitUntil: "networkidle" });
  await p.waitForTimeout(900);
};
const name = (p) =>
  p
    .locator(".diagramDetails input.name")
    .inputValue()
    .catch(() => "");
const rename = async (p, text) => {
  await p.locator(".diagramDetails input.name").fill(text);
  await p.waitForTimeout(600);
};
const status = (p) =>
  p
    .locator(".diagramToolbar .count")
    .innerText()
    .catch(() => "");
const buttons = (p) =>
  p
    .locator(".diagramToolbar button")
    .allInnerTexts()
    .then((t) => t.map((x) => x.trim()));
const cards = (p, text) =>
  p.locator(".node.diagramNode", { hasText: text }).count();
const go = async (p, title) => {
  const tab = p.locator(".tabs button", { hasText: title }).first();
  if (await tab.isVisible()) await tab.click();
  else await p.locator(".tabSelect").selectOption({ label: title });
  await p.waitForTimeout(900);
};
const stored = (p) =>
  p.evaluate(
    () =>
      new Promise((ok) => {
        const req = indexedDB.open("atlas-graph");
        req.onsuccess = () => {
          const db = req.result,
            out = {};
          const names = [...db.objectStoreNames];
          if (!names.length) return ok(out);
          let left = names.length;
          for (const n of names) {
            const r = db.transaction(n).objectStore(n).getAll();
            r.onsuccess = () => {
              out[n] = r.result;
              if (!--left) {
                db.close();
                ok(out);
              }
            };
          }
        };
        req.onerror = () => ok({});
      }),
  );
const graphOf = (db) => db.graph?.[0]?.graph ?? null;
const nodeName = (db, id) =>
  graphOf(db)?.nodes.find((n) => n.id === id)?.name ?? null;
const ids = (g) => ({
  nodes: g.nodes.map((n) => n.id).sort(),
  edges: g.edges.map((e) => e.id).sort(),
});
const downloadJson = async (p, click) => {
  const [d] = await Promise.all([p.waitForEvent("download"), click()]);
  const path = join(tmpdir(), "atlas-archive-" + Date.now() + ".json");
  await d.saveAs(path);
  const json = JSON.parse(readFileSync(path, "utf8"));
  rmSync(path, { force: true });
  return { name: d.suggestedFilename(), json };
};
// 工具条和侧栏里的按钮都算（删除实体、确认在侧栏）
const clickButton = (p, text) =>
  p.locator(".diagramToolbar button, aside button", { hasText: text }).first().click();

try {
  // ---- 1. 你报的五步：逻辑图把「资源中心」改名 → 删掉原始实体「ICT 学院」→ 刷新 → 再改「学院名录」→ 刷新 ----
  await fresh();
  let p = await page("?view=diagram&id=ict-logical&node=more-0");
  check("① 选中 资源中心", (await name(p)) === "资源中心", await name(p));
  await rename(p, "资源中心甲");
  await open(p, "?view=diagram&id=ict-logical&node=org");
  await clickButton(p, "删除实体");
  await clickButton(p, "确认");
  await p.waitForTimeout(800);
  let db = await stored(p);
  check(
    "② 改名和删除都写进了刚写的存档（基于的文件版本 = 当前文件）",
    nodeName(db, "more-0") === "资源中心甲" &&
      !graphOf(db).nodes.some((n) => n.id === "org") &&
      !graphOf(db).edges.some((e) => e.from === "org" || e.to === "org") &&
      db.graph[0].baseRevision === graphFile.revision,
  );
  await reload(p);
  db = await stored(p);
  check(
    "③ 刷新：两个改动都在，存档照常载入，不再说「对不上」",
    (await cards(p, "资源中心甲")) === 1 &&
      (await cards(p, "ICT 学院")) === 0 &&
      (await status(p)) === "有本地修改" &&
      nodeName(db, "more-0") === "资源中心甲" &&
      !graphOf(db).nodes.some((n) => n.id === "org"),
    await status(p),
  );
  check(
    "③ 刷新：没有「导出本机存档」「按旧存档打开」这些救急按钮",
    !(await buttons(p)).some((b) => /本机存档/.test(b)),
  );
  await open(p, "?view=diagram&id=ict-logical&node=dir");
  await rename(p, "学院名录乙");
  await reload(p);
  db = await stored(p);
  check(
    "④ 再改「学院名录」再刷新：三处改动都在",
    (await cards(p, "学院名录乙")) === 1 &&
      (await cards(p, "资源中心甲")) === 1 &&
      (await cards(p, "ICT 学院")) === 0 &&
      nodeName(db, "dir") === "学院名录乙" &&
      nodeName(db, "more-0") === "资源中心甲",
  );
  check(
    "④ 仓里没有任何「保留」记录（没发生过覆盖）",
    !(db.backup ?? []).length,
    JSON.stringify((db.backup ?? []).map((b) => b.id)),
  );
  // 换图再回来、关掉页面重开
  await go(p, "部署视图");
  await go(p, "逻辑视图");
  check(
    "⑤ 换图再回来：改动都在",
    (await cards(p, "学院名录乙")) === 1 && (await cards(p, "资源中心甲")) === 1,
  );
  await p.close();
  p = await page("?view=diagram&id=ict-logical");
  check(
    "⑤ 关掉重开：改动都在",
    (await cards(p, "学院名录乙")) === 1 &&
      (await cards(p, "资源中心甲")) === 1 &&
      (await cards(p, "ICT 学院")) === 0,
  );
  // 导出：网 + 布局 + 布局版本，交回到临时副本零错误
  const { json: bundle } = await downloadJson(p, () =>
    clickButton(p, "导出"),
  );
  const g = bundle.graph;
  check(
    "⑥ 导出的整包带着全部改动",
    bundle.schema === "atlas-graph-bundle/1" &&
      bundle.baseRevision === graphFile.revision &&
      g.nodes.find((n) => n.id === "more-0")?.name === "资源中心甲" &&
      g.nodes.find((n) => n.id === "dir")?.name === "学院名录乙" &&
      !g.nodes.some((n) => n.id === "org") &&
      !g.edges.some((e) => e.from === "org" || e.to === "org") &&
      !bundle.views["ict-logical"].nodes.org &&
      typeof bundle.layoutRevisions["ict-logical"] === "string" &&
      bundle.layoutRevisions["ict-logical"] === fileView("ict-logical").layoutRevision,
  );
  const dir = mkdtempSync(join(tmpdir(), "atlas-archive-"));
  cpSync(here, dir, { recursive: true });
  const applied = applyBundle(bundle, dir);
  const written = JSON.parse(readFileSync(join(dir, "graph.json"), "utf8"));
  const writtenView = JSON.parse(readFileSync(join(dir, "ict-logical.json"), "utf8"));
  check(
    "⑥ 整包交回到临时副本：零错误，文件里的网和逻辑图就是改过的样子，校验通过",
    applied.errors.length === 0 &&
      !written.nodes.some((n) => n.id === "org") &&
      written.nodes.find((n) => n.id === "dir")?.name === "学院名录乙" &&
      !writtenView.layout.nodes.org &&
      validateGraph(written).length === 0 &&
      validateView(written, writtenView).length === 0,
    applied.errors.join("；"),
  );
  rmSync(dir, { recursive: true, force: true });
  check("①–⑥ 页面没有报错", !errors.length, errors.join(" | ").slice(0, 300));

  // ---- 2. 删除原始边、移出本图：全网一致，换图 / 刷新 / 导出都一致 ----
  await fresh();
  p = await page("?view=diagram&id=ict-deployment&edge=ict-deployment:config");
  check("选中原始边 config", (await p.locator(".diagramDetails h2").first().innerText()).includes("关系"));
  await clickButton(p, "删除关系");
  await p.waitForTimeout(800);
  db = await stored(p);
  check(
    "⑦ 删除原始边：网里没了，没被当成「存档对不上」",
    !graphOf(db).edges.some((e) => e.id === "ict-deployment:config") &&
      db.graph[0].baseRevision === graphFile.revision &&
      (await status(p)) === "有本地修改",
    await status(p),
  );
  await open(p, "?view=diagram&id=ict-deployment&node=academy-admin");
  await clickButton(p, "移出本图");
  await p.waitForTimeout(800);
  db = await stored(p);
  check(
    "⑧ 移出本图：实体还在网里、还在开发视图里，只是不画在部署图上",
    !!graphOf(db).nodes.find((n) => n.id === "academy-admin") &&
      !graphOf(db).nodes.find((n) => n.id === "academy-admin").views.includes("ict-deployment") &&
      graphOf(db).nodes.find((n) => n.id === "academy-admin").views.includes("ict-development") &&
      !db.views.find((v) => v.id === "ict-deployment").layout.nodes["academy-admin"] &&
      (await cards(p, "Academy Admin")) === 0,
  );
  await reload(p);
  db = await stored(p);
  check(
    "⑧ 刷新：移出和删边都在",
    !graphOf(db).edges.some((e) => e.id === "ict-deployment:config") &&
      !graphOf(db).nodes.find((n) => n.id === "academy-admin").views.includes("ict-deployment") &&
      (await cards(p, "Academy Admin")) === 0 &&
      (await status(p)) === "有本地修改",
    await status(p),
  );
  await go(p, "开发视图");
  check("⑧ 换到开发视图：Academy Admin 还在", (await cards(p, "Academy Admin")) === 1);
  await open(p, "?view=diagram&id=ict-development&node=academy-admin");
  await clickButton(p, "移出本图");
  await p.waitForTimeout(800);
  db = await stored(p);
  check(
    "⑨ 两张图都移出：实体还在网里（哪张图都不画），关系还在",
    graphOf(db).nodes.find((n) => n.id === "academy-admin")?.views.length === 0 &&
      graphOf(db).edges.some((e) => e.from === "academy-admin" || e.to === "academy-admin"),
  );
  await open(p, "?view=diagram&id=ict-development&node=academy-admin");
  const asideButtons = await p.locator("aside button").allInnerTexts();
  check(
    "⑨ 再选中它：侧栏给出「放到本图」，网里留着它的关系",
    asideButtons.includes("放到本图") && (await cards(p, "Academy Admin")) === 0,
    asideButtons.join(" "),
  );
  await clickButton(p, "放到本图");
  await p.waitForTimeout(800);
  db = await stored(p);
  check(
    "⑨ 放回开发视图：又画上了，刷新也在",
    (await cards(p, "Academy Admin")) === 1 &&
      graphOf(db).nodes.find((n) => n.id === "academy-admin")?.views.join() === "ict-development" &&
      !!db.views.find((v) => v.id === "ict-development").layout.nodes["academy-admin"],
  );
  await reload(p);
  check(
    "⑨ 刷新：放回的状态在，部署图里仍然是移出的",
    (await cards(p, "Academy Admin")) === 1 && (await status(p)) === "有本地修改",
    await status(p),
  );
  await open(p, "?view=diagram&id=ict-deployment");
  check("⑨ 换到部署视图：还是移出的", (await cards(p, "Academy Admin")) === 0);
  check("⑦–⑨ 页面没有报错", !errors.length, errors.join(" | ").slice(0, 300));

  // ---- 3. 跨图的实体删除再撤销 / 重做：Academy API 在进程、开发、部署三张图和 S3/S4/S5 泳道里 ----
  await fresh();
  p = await page("?view=diagram&id=ict-deployment&node=academy-api");
  await clickButton(p, "删除实体");
  await clickButton(p, "确认");
  await p.waitForTimeout(800);
  db = await stored(p);
  check(
    "⑩ 删除 Academy API：网里实体和它的关系都没了",
    !graphOf(db).nodes.some((n) => n.id === "academy-api") &&
      !graphOf(db).edges.some((e) => e.from === "academy-api" || e.to === "academy-api") &&
      (await cards(p, "Academy API")) === 0,
  );
  await p.locator(".diagramToolbar button[aria-label='撤销']").click();
  await p.waitForTimeout(800);
  db = await stored(p);
  const restoredIds = ids(graphOf(db));
  check(
    "⑪ 撤销：实体、关系全部回来，和文件里的网一模一样",
    JSON.stringify(restoredIds) === JSON.stringify(ids(graphFile)),
  );
  await p.locator(".diagramToolbar button[aria-label='重做']").click();
  await p.waitForTimeout(800);
  db = await stored(p);
  check(
    "⑪ 重做：又删干净",
    !graphOf(db).nodes.some((n) => n.id === "academy-api") &&
      !graphOf(db).edges.some((e) => e.from === "academy-api" || e.to === "academy-api"),
  );
  for (const [title, view] of [["进程视图", "ict-process"], ["开发视图", "ict-development"], ["S3 教师开班", "journey-s3"]]) {
    await open(p, "?view=diagram&id=" + view);
    check("⑫ 换到「" + title + "」：没有 Academy API", (await cards(p, "Academy API")) === 0);
  }
  await reload(p);
  db = await stored(p);
  check(
    "⑫ 刷新：全网仍然一致",
    !graphOf(db).nodes.some((n) => n.id === "academy-api") &&
      !graphOf(db).edges.some((e) => e.from === "academy-api" || e.to === "academy-api") &&
      (await cards(p, "Academy API")) === 0 &&
      (await status(p)) === "有本地修改",
    await status(p),
  );
  check("⑩–⑫ 页面没有报错", !errors.length, errors.join(" | ").slice(0, 300));

  // ---- 4. 真的对不上的旧存档：基于另一版文件、缺了文件里的 Academy API、多了文件里从来没有的实体 ----
  const oldGraph = structuredClone(graphFile);
  oldGraph.nodes = oldGraph.nodes
    .filter((n) => n.id !== "academy-api")
    .map((n) => (n.id === "academy-gateway" ? { ...n, name: "Academy Gateway（旧）" } : n));
  oldGraph.nodes.push({ id: "legacy-only", name: "只在旧存档里的系统", detail: "", kind: "node", props: {}, views: ["ict-deployment"] });
  oldGraph.edges = oldGraph.edges.filter((e) => e.from !== "academy-api" && e.to !== "academy-api");
  delete oldGraph.revision;
  const oldLayout = structuredClone(fileView("ict-deployment").layout);
  for (const id of Object.keys(oldLayout.nodes)) if (!oldGraph.nodes.some((n) => n.id === id)) delete oldLayout.nodes[id];
  for (const id of Object.keys(oldLayout.edges)) if (!oldGraph.edges.some((e) => e.id === id)) delete oldLayout.edges[id];
  oldLayout.nodes["legacy-only"] = { x: 60, y: 60, w: 170, h: 60 };
  await fresh();
  p = await page("?view=diagram&id=ict-deployment");
  await p.evaluate(
    async ([g, layout]) => {
      const db = await new Promise((ok, fail) => {
        const req = indexedDB.open("atlas-graph", 2);
        req.onupgradeneeded = () => {
          for (const s of ["graph", "views", "backup"])
            if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s, { keyPath: "id" });
        };
        req.onsuccess = () => ok(req.result);
        req.onerror = () => fail(req.error);
      });
      await new Promise((ok) => {
        const tx = db.transaction(["graph", "views"], "readwrite");
        tx.objectStore("graph").put({ id: "graph", baseRevision: "old-version", savedAt: 1, graph: g });
        tx.objectStore("views").put({ id: "ict-deployment", revision: "old-version", savedAt: 1, layout });
        tx.oncomplete = () => ok();
      });
      db.close();
    },
    [oldGraph, oldLayout],
  );
  await reload(p);
  const before = await buttons(p);
  check(
    "⑬ 对不上的旧存档：说清楚了，载入的是文件版本（Academy API 在、名字是新的）",
    (await status(p)).startsWith("本机存档和当前数据对不上") &&
      (await cards(p, "Academy API")) === 1 &&
      (await cards(p, "Academy Gateway")) === 1 &&
      (await cards(p, "Academy Gateway（旧）")) === 0 &&
      (await cards(p, "只在旧存档里")) === 0,
    await status(p),
  );
  check(
    "⑬ 给出「导出本机存档」「按旧存档打开」",
    before.includes("导出本机存档") && before.includes("按旧存档打开") && !before.includes("取回旧存档"),
    before.join(" "),
  );
  const { json: local1 } = await downloadJson(p, () => clickButton(p, "导出本机存档"));
  check(
    "⑭ 导出本机存档：原始记录原样带走，不加工",
    local1.schema === "atlas-graph-local/1" &&
      JSON.stringify(local1.graph) === JSON.stringify({ id: "graph", baseRevision: "old-version", savedAt: 1, graph: oldGraph }) &&
      JSON.stringify(local1.views[0].layout) === JSON.stringify(oldLayout),
  );
  await clickButton(p, "按旧存档打开");
  await p.waitForTimeout(1300);
  check(
    "⑮ 按旧存档打开：看到的是旧存档（旧名字、没有 Academy API、有旧存档独有的实体）",
    (await cards(p, "Academy Gateway（旧）")) === 1 &&
      (await cards(p, "Academy API")) === 0 &&
      (await cards(p, "只在旧存档里")) === 1,
  );
  db = await stored(p);
  check(
    "⑮ 只是打开，没改动就不动仓里的东西",
    db.graph[0].savedAt === 1 && db.graph[0].baseRevision === "old-version",
  );
  await reload(p);
  check("⑮ 刷新：回到文件版本 + 提示（没改过就不用旧存档覆盖）", (await status(p)).startsWith("本机存档和当前数据对不上"), await status(p));
  // 一次普通编辑：覆盖之前旧存档整体进了 backup
  const alb = graphFile.nodes.find((n) => n.id === "back-alb").name;
  await open(p, "?view=diagram&id=ict-deployment&node=back-alb");
  await rename(p, alb + "乙");
  await p.waitForTimeout(800);
  db = await stored(p);
  const kept = (db.backup ?? []).find((b) => String(b.id).startsWith("kept-"));
  check(
    "⑯ 一次普通编辑之后：旧存档已原样存进 backup（网 + 布局 + 它基于的版本），仓里的网是文件版本 + 这次改动",
    !!kept &&
      JSON.stringify(kept.graph) === JSON.stringify(oldGraph) &&
      JSON.stringify(kept.views["ict-deployment"]) === JSON.stringify(oldLayout) &&
      kept.baseRevision === "old-version" &&
      db.graph[0].baseRevision === graphFile.revision &&
      nodeName(db, "back-alb") === alb + "乙" &&
      !!graphOf(db).nodes.find((n) => n.id === "academy-api"),
  );
  check(
    "⑯ 状态改成「已完整保留」，给出「导出本机存档」「取回旧存档」",
    (await status(p)).startsWith("之前对不上的旧存档已完整保留") &&
      (await buttons(p)).includes("取回旧存档") &&
      !(await buttons(p)).includes("按旧存档打开"),
    await status(p),
  );
  await reload(p);
  check(
    "⑰ 刷新后仍然知道旧存档保留着",
    (await status(p)).startsWith("之前对不上的旧存档已完整保留") &&
      (await buttons(p)).includes("取回旧存档") &&
      (await cards(p, alb + "乙")) === 1,
    await status(p),
  );
  const { json: local2 } = await downloadJson(p, () => clickButton(p, "导出本机存档"));
  check(
    "⑰ 导出本机存档：连保留下来的旧存档一起带走",
    JSON.stringify(local2.backup.find((b) => String(b.id).startsWith("kept-")).graph) === JSON.stringify(oldGraph) &&
      JSON.stringify(local2.graph.graph) === JSON.stringify(graphOf(db)),
  );
  await clickButton(p, "取回旧存档");
  await p.waitForTimeout(1300);
  db = await stored(p);
  check(
    "⑱ 取回旧存档：页面和仓里都是旧存档",
    (await cards(p, "Academy Gateway（旧）")) === 1 &&
      (await cards(p, "Academy API")) === 0 &&
      (await cards(p, "只在旧存档里")) === 1 &&
      JSON.stringify(graphOf(db)) === JSON.stringify(oldGraph) &&
      db.graph[0].baseRevision === "old-version",
  );
  const last = (db.backup ?? []).find((b) => b.id === "last");
  check(
    "⑱ 取回之前仓里的那份（文件版本 + 刚才的改动）先存成了 last，没有丢",
    !!last && last.graph?.nodes.find((n) => n.id === "back-alb")?.name === alb + "乙",
  );
  check(
    "⑱ 取回之后旧存档的保留记录还在（还能导出 / 再取回）",
    (db.backup ?? []).some((b) => String(b.id).startsWith("kept-")) && (await buttons(p)).includes("导出本机存档"),
  );
  // 恢复原图：回到文件版本，旧存档仍可导出、可取回
  await clickButton(p, "恢复原图");
  await p.waitForTimeout(1000);
  db = await stored(p);
  check(
    "⑲ 恢复原图：回到文件版本，仓清空，旧存档的保留记录不动",
    (await cards(p, "Academy API")) === 1 &&
      (await cards(p, "Academy Gateway（旧）")) === 0 &&
      !db.graph?.length &&
      !db.views?.length &&
      (db.backup ?? []).some((b) => String(b.id).startsWith("kept-")) &&
      (await buttons(p)).includes("取回旧存档"),
    (await buttons(p)).join(" "),
  );
  await clickButton(p, "取回旧存档");
  await p.waitForTimeout(1300);
  check(
    "⑲ 再取回：旧存档回来了",
    (await cards(p, "Academy Gateway（旧）")) === 1 && (await cards(p, "Academy API")) === 0 && (await cards(p, "只在旧存档里")) === 1,
  );
  check("⑬–⑲ 页面没有报错", !errors.length, errors.join(" | ").slice(0, 300));

  // ---- 5. 恢复原图 → 取回本机修改（没有旧存档的平常情形） ----
  await fresh();
  p = await page("?view=diagram&id=ict-deployment&node=academy-admin");
  await rename(p, "Academy Admin 乙");
  await clickButton(p, "恢复原图");
  await p.waitForTimeout(1000);
  db = await stored(p);
  check(
    "⑳ 恢复原图：回到文件版本，改动存成了 last",
    (await name(p)) === "Academy Admin" &&
      (await status(p)) === "改动只存本浏览器" &&
      db.backup?.some((b) => b.id === "last" && b.graph.nodes.find((n) => n.id === "academy-admin")?.name === "Academy Admin 乙"),
    await status(p),
  );
  check("⑳ 给出「取回本机修改」", (await buttons(p)).includes("取回本机修改"));
  await clickButton(p, "取回本机修改");
  await p.waitForTimeout(1000);
  await reload(p);
  db = await stored(p);
  check(
    "㉑ 取回本机修改：改动回来，刷新也在",
    (await name(p)) === "Academy Admin 乙" && nodeName(db, "academy-admin") === "Academy Admin 乙",
  );
  check("⑳–㉑ 页面没有报错", !errors.length, errors.join(" | ").slice(0, 300));

  // ---- 6. 两个标签页：后保存的那个不覆盖先保存的，两边的改动都拿得回来 ----
  await fresh();
  const p1 = await page("?view=diagram&id=ict-deployment&node=academy-admin");
  const p2 = await page("?view=diagram&id=ict-deployment&node=back-alb");
  await rename(p1, "Academy Admin 丙");
  await p1.waitForTimeout(400);
  await rename(p2, alb + "丙");
  await p2.waitForTimeout(1000);
  db = await stored(p1);
  check(
    "㉒ 后保存的标签页：报冲突，先保存的改动还在仓里",
    (await status(p2)).includes("另一个标签页") &&
      nodeName(db, "academy-admin") === "Academy Admin 丙" &&
      nodeName(db, "back-alb") === alb,
    await status(p2),
  );
  const { json: draft } = await downloadJson(p2, () => clickButton(p2, "导出本页改动"));
  check(
    "㉒ 「导出本页改动」：这一页的改动能带走",
    draft.graph.nodes.find((n) => n.id === "back-alb")?.name === alb + "丙",
  );
  await clickButton(p2, "载入最新版本");
  await p2.waitForTimeout(1000);
  db = await stored(p1);
  check(
    "㉓ 载入最新版本：看到的是先保存的那份，仓没被动",
    (await name(p2)) === alb && nodeName(db, "academy-admin") === "Academy Admin 丙" && !(await status(p2)).includes("另一个标签页"),
    await status(p2),
  );
  check("㉒–㉓ 页面没有报错", !errors.length, errors.join(" | ").slice(0, 300));

  // ---- 7. 写入失败：改动留在页面里能导出，关页面 / 切后台时重试成功 ----
  await fresh();
  p = await page("?view=diagram&id=ict-deployment&node=academy-admin");
  await p.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...a) {
      if (window.__failPut) {
        window.__failPut = false;
        throw new Error("模拟：磁盘已满");
      }
      return put.apply(this, a);
    };
  });
  await p.evaluate(() => (window.__failPut = true));
  await rename(p, "Academy Admin 丁");
  await p.waitForTimeout(900);
  db = await stored(p);
  check(
    "㉔ 写入失败：说出来，页面上的改动还在，仓里没写进去",
    (await status(p)).includes("本机保存失败") &&
      (await name(p)) === "Academy Admin 丁" &&
      nodeName(db, "academy-admin") !== "Academy Admin 丁",
    await status(p),
  );
  const { json: draft2 } = await downloadJson(p, () => clickButton(p, "导出本页改动"));
  check(
    "㉔ 「导出本页改动」：带着这次改动",
    draft2.graph.nodes.find((n) => n.id === "academy-admin")?.name === "Academy Admin 丁",
  );
  await p.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await p.waitForTimeout(900);
  db = await stored(p);
  check(
    "㉕ 切后台 / 关页面时重试：这次写进去了",
    nodeName(db, "academy-admin") === "Academy Admin 丁" && (await status(p)) === "有本地修改",
    await status(p),
  );
  await reload(p);
  check("㉕ 刷新：改动在", (await cards(p, "Academy Admin 丁")) === 1);
  check("㉔–㉕ 页面没有报错", !errors.length, errors.join(" | ").slice(0, 300));
} catch (error) {
  results.push("FAIL 中断：" + String(error?.message ?? error).split("\n")[0]);
} finally {
  await browser.close();
}
const failed = results.filter((r) => r.startsWith("FAIL"));
for (const r of results) console.log(r);
console.log(
  "\n第 11 轮 存档保护：" + (results.length - failed.length) + " 项通过，" + failed.length + " 项失败",
);
process.exit(failed.length ? 1 : 0);

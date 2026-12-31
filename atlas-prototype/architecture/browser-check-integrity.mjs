// 架构图的浏览器验收（第 5 轮「数据完整性回归」）：移出最后一张图的实体留得住、搜得到、放得回来，关系不丢；
// 说明清空能保存；「添加已有」不把这张图里的分区实体放成卡片；别的图的步骤放进本图泳道不动它原来那张图的执行者；
// 导出的整包带 baseRevision，交回转换脚本：合法写得进，过期 / 损坏默认拒绝、零写入，--force 才写，换下来的旧文件有备份。
// 每一段都用全新的浏览器上下文（自己的 IndexedDB）；命令行只在 public/diagrams 的临时副本上跑，不碰原文件。
// 第 6 轮加：五张旅程实际渲染时没有连线穿过文字或卡片（设 SHOTS 目录会留整页截图）。
// 第 11 轮加：只拖过卡片的旧整包盖不掉新布局（导出 A → 拖 → 导出 B → 交回 B → 交回 A 被拦，--prefer / --force 才动）；写回的备份不在 public 下。
// 用法：先起服务 `npm run dev:4a`，再在 atlas-prototype 目录运行 `npm run check:4a:integrity`。依赖同 browser-check.mjs。
import "./node-config.mjs";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { edgePoints } from "./diagram.js";
const playwright =
  process.env.PLAYWRIGHT_CORE ??
  new URL(
    "../../atlas-lab/tests/node_modules/playwright-core/index.mjs",
    import.meta.url,
  ).href;
if (!existsSync(new URL(playwright))) {
  console.error(
    "找不到 playwright-core：" +
      playwright +
      "；先在 atlas-lab/tests 里 npm install，或用环境变量 PLAYWRIGHT_CORE 指到它的 index.mjs",
  );
  process.exit(2);
}
const { chromium } = await import(playwright);

const here = new URL("./public/diagrams/", import.meta.url);
const graphFile = JSON.parse(readFileSync(new URL("graph.json", here), "utf8"));
const fileView = (id) =>
  JSON.parse(readFileSync(new URL(id + ".json", here), "utf8"));
const cli = new URL(
  "../../.agents/skills/diagram-to-atlas/scripts/convert.mjs",
  import.meta.url,
).pathname;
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
const page = async (query) => {
  const p = await context.newPage();
  p.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  p.on("dialog", (d) => d.accept());
  await open(p, query);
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
const status = (p) =>
  p
    .locator(".diagramToolbar .count")
    .innerText()
    .catch(() => "");
const select = async (p, title) => {
  for (let i = 0; i < 3; i++) {
    if (
      (await p.locator(".diagramDetails input.name").count()) &&
      (await name(p)) === title
    )
      return true;
    await p.locator(".node.diagramNode", { hasText: title }).first().click();
    await p.waitForTimeout(400);
  }
  return (await name(p)) === title;
};
const cardTitle = (p, title) =>
  p.evaluate((t) => {
    const c = [...document.querySelectorAll(".node.diagramNode")].find((n) =>
      n.textContent.includes(t),
    );
    return c ? c.querySelector("b, strong, .title")?.textContent.trim() : null;
  }, title);
const cardText = (p, title) =>
  p.evaluate(
    (t) =>
      [...document.querySelectorAll(".node.diagramNode")]
        .find((n) => n.textContent.includes(t))
        ?.textContent.replace(/\s+/g, " ")
        .trim() ?? null,
    title,
  );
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
const execOf = (db, id) =>
  (db.graph?.[0]?.graph?.edges ?? [])
    .filter((e) => e.to === id && e.id.endsWith(":exec"))
    .map((e) => e.id + "←" + e.from)
    .sort();
const toolbar = (p, text) =>
  p.locator(".diagramToolbar button", { hasText: text });
const downloadJson = async (p, click) => {
  const [d] = await Promise.all([p.waitForEvent("download"), click()]);
  const path = join(tmpdir(), "atlas-integrity-" + Date.now() + ".json");
  await d.saveAs(path);
  return {
    name: d.suggestedFilename(),
    path,
    json: JSON.parse(readFileSync(path, "utf8")),
  };
};

try {
  // ---- 1. 移出最后一张图（逻辑图的 ICT 学院只在逻辑图里）：实体和关系留着，刷新还在，搜得到，放回来 ----
  await fresh();
  let p = await page("?view=diagram&id=ict-logical&node=org");
  check(
    "选中 ICT 学院（只在逻辑图里）",
    (await name(p)) === "ICT 学院",
    await name(p),
  );
  const neighbours = graphFile.edges
    .filter((e) => e.from === "org" || e.to === "org")
    .map(
      (e) =>
        graphFile.nodes.find((n) => n.id === (e.from === "org" ? e.to : e.from))
          .name,
    );
  await p
    .locator(".diagramDetails .row button", { hasText: "移出本图" })
    .click();
  await p.waitForTimeout(600);
  check(
    "移出本图：卡片没了，状态是有本地修改（不是「没有保存」）",
    (await cardTitle(p, "ICT 学院")) === null &&
      (await status(p)).includes("有本地修改") &&
      !(await status(p)).includes("没有保存"),
    await status(p),
  );
  let db = await stored(p);
  check(
    "本机存档：实体还在、关系一条不少、哪张图都不在",
    db.graph?.[0]?.graph?.nodes?.find((n) => n.id === "org")?.views?.length ===
      0 &&
      graphFile.edges
        .filter((e) => e.from === "org" || e.to === "org")
        .every((e) => db.graph[0].graph.edges.some((x) => x.id === e.id)),
  );
  await reload(p);
  check(
    "刷新后还是移出的状态，地址栏不再选它",
    (await cardTitle(p, "ICT 学院")) === null &&
      !(await p.evaluate(() => location.search)).includes("org") &&
      (await status(p)).includes("有本地修改"),
    (await p.evaluate(() => location.search)) + " · " + (await status(p)),
  );
  await p.locator(".search input").fill("org");
  await p.waitForTimeout(400);
  const hit = p.locator(".results button", { hasText: "ICT 学院" }).first();
  check(
    "搜索：按 id 搜到它，标着「未画出」",
    (await hit.count()) === 1 &&
      (await hit.locator("em").innerText()) === "未画出",
    await hit.innerText().catch(() => ""),
  );
  await hit.click();
  await p.waitForTimeout(500);
  const aside = await p.locator("aside").innerText();
  check(
    "点它：不切图，侧栏打开它，关系都列着，有「放到本图」",
    (await name(p)) === "ICT 学院" &&
      (await p.evaluate(() => location.search)).includes("ict-logical") &&
      neighbours.some((n) => aside.includes(n)) &&
      (await p
        .locator(".diagramDetails button.notice", { hasText: "放到本图" })
        .count()) === 1,
    aside.replace(/\s+/g, " ").slice(0, 160),
  );
  await p
    .locator(".diagramDetails button.notice", { hasText: "放到本图" })
    .click();
  await p.waitForTimeout(600);
  db = await stored(p);
  check(
    "放到本图：卡片回来，重新登记在逻辑图里",
    (await cardTitle(p, "ICT 学院")) === "ICT 学院" &&
      db.graph[0].graph.nodes.find((n) => n.id === "org").views.join() ===
        "ict-logical" &&
      db.views.some((v) => v.id === "ict-logical" && v.layout.nodes.org),
  );
  await reload(p);
  check(
    "刷新后还在图上",
    (await cardTitle(p, "ICT 学院")) === "ICT 学院",
    await status(p),
  );

  // ---- 2. 清空说明：能保存，刷新后画布和详情都是空的 ----
  p = await page("?view=diagram&id=ict-deployment&node=academy-api");
  check(
    "Academy API 卡片带着说明「课程与班级」",
    (await cardText(p, "Academy API"))?.includes("课程与班级"),
    await cardText(p, "Academy API"),
  );
  await p
    .locator(".diagramDetails label", { hasText: "说明" })
    .locator("input")
    .fill("");
  await p.waitForTimeout(600);
  db = await stored(p);
  check(
    "清空说明：保存成功（状态不是「没有保存」），存档里说明是空的",
    !(await status(p)).includes("没有保存") &&
      db.graph?.[0]?.graph?.nodes?.find((n) => n.id === "academy-api")
        ?.detail === "" &&
      db.views.find((v) => v.id === "ict-deployment").layout.nodes[
        "academy-api"
      ].text.detail === "",
    await status(p),
  );
  await reload(p);
  check(
    "刷新后画布和详情都是空说明",
    !(await cardText(p, "Academy API"))?.includes("课程与班级") &&
      (await select(p, "Academy API")) &&
      (await p
        .locator(".diagramDetails label", { hasText: "说明" })
        .locator("input")
        .inputValue()) === "",
    await cardText(p, "Academy API"),
  );

  // ---- 3. 「添加已有」不把这张图里的分区实体（代码仓、泳道）放成卡片 ----
  p = await page("?view=diagram&id=ict-development");
  await toolbar(p, "添加已有").click();
  await p.locator(".diagramToolbar .picker input").fill("academy-web");
  await p.waitForTimeout(300);
  const chips = () =>
    p.evaluate(() =>
      [...document.querySelectorAll(".diagramToolbar .chips button")].map((b) =>
        b.textContent.replace(/\s+/g, " ").trim(),
      ),
    );
  // 搜 "academy-web"：同名的代码仓实体（在这张图里是分区）不能出现；搜 "ICT 学院"：别的图的实体照常能拿
  const devChips = await chips();
  await p.locator(".diagramToolbar .picker input").fill("ICT 学院");
  await p.waitForTimeout(300);
  const devChips2 = await chips();
  check(
    "开发图：代码仓 academy-web 是这里的分区，不在候选里；别的图的实体（ICT 学院）在",
    !devChips.some((c) => c.includes("代码仓")) &&
      devChips.some((c) => c.includes("学院前端")) &&
      devChips2.some((c) => c.includes("ICT 学院")),
    devChips.join(" | ") + " ‖ " + devChips2.join(" | "),
  );
  p = await page("?view=diagram&id=journey-s3");
  await toolbar(p, "添加已有").click();
  await p.locator(".diagramToolbar .picker input").fill("Academy API");
  await p.waitForTimeout(300);
  const s3Chips = await p.evaluate(() =>
    [...document.querySelectorAll(".diagramToolbar .chips button")].map((b) =>
      b.textContent.replace(/\s+/g, " ").trim(),
    ),
  );
  check(
    "S3：Academy API 是这里的泳道，不在候选里（放进去就成了自己泳道的成员）",
    !s3Chips.some((c) => c.startsWith("Academy API")),
    s3Chips.join(" | ") || "无匹配",
  );

  // ---- 4. S3 的步骤「创建教学班级」作为已有节点放进 S4 的学生泳道：S3 的执行者不动；从 S4 移出只删 S4 这条 ----
  p = await page("?view=diagram&id=journey-s4");
  await toolbar(p, "添加已有").click();
  await p.locator(".diagramToolbar .picker input").fill("创建教学班级");
  await p
    .locator(".diagramToolbar .chips button", { hasText: "创建教学班级" })
    .first()
    .click();
  await p.waitForTimeout(500);
  check(
    "放进 S4：卡片在，选中它",
    (await cardTitle(p, "创建教学班级")) === "创建教学班级" &&
      (await name(p)) === "创建教学班级",
    await name(p),
  );
  const zoneSelect = p
    .locator(".diagramDetails label", { hasText: "分区" })
    .locator("select");
  await zoneSelect.selectOption({ label: "学生" });
  await p.waitForTimeout(600);
  db = await stored(p);
  check(
    "放进学生泳道：S4 多一条自己的执行关系（学生），S3 的（Academy API）原样；保存成功",
    JSON.stringify(execOf(db, "s3-create")) ===
      JSON.stringify([
        "journey-s3:s3-create:exec←academy-api",
        "journey-s4:s3-create:exec←student",
      ]) && !(await status(p)).includes("没有保存"),
    JSON.stringify(execOf(db, "s3-create")) + " · " + (await status(p)),
  );
  await p
    .locator(".diagramDetails .row button", { hasText: "移出本图" })
    .click();
  await p.waitForTimeout(600);
  db = await stored(p);
  check(
    "从 S4 移出：只剩 S3 的执行关系，实体和它的别的关系都在",
    JSON.stringify(execOf(db, "s3-create")) ===
      JSON.stringify(["journey-s3:s3-create:exec←academy-api"]) &&
      db.graph[0].graph.nodes.find((n) => n.id === "s3-create").views.join() ===
        "ict-scenario,journey-s3" &&
      db.graph[0].graph.edges.some(
        (e) => e.id === "journey-s3:arrow-s3-create--s3-return",
      ),
    JSON.stringify(execOf(db, "s3-create")) +
      " · " +
      (
        db.graph[0].graph.nodes.find((n) => n.id === "s3-create")?.views ?? []
      ).join(),
  );
  await reload(p);
  db = await stored(p);
  check(
    "刷新后还是这样",
    JSON.stringify(execOf(db, "s3-create")) ===
      JSON.stringify(["journey-s3:s3-create:exec←academy-api"]) &&
      (await cardTitle(p, "创建教学班级")) === null,
    JSON.stringify(execOf(db, "s3-create")),
  );

  // ---- 5. 导出的整包带 baseRevision；交回转换脚本：合法写得进，过期 / 损坏默认拒绝、零写入，--force 才写，旧文件有备份 ----
  await fresh();
  p = await page("?view=diagram&id=ict-deployment&node=academy-api");
  await select(p, "Academy API");
  await p.locator(".diagramDetails input.name").fill("Academy API·改");
  await p.waitForTimeout(600);
  const bundle = await downloadJson(p, () => toolbar(p, "导出").click());
  check(
    "导出的整包：schema 对、带 baseRevision、带这张图的布局和改过的网",
    bundle.json.schema === "atlas-graph-bundle/1" &&
      bundle.json.baseRevision === graphFile.revision &&
      bundle.json.views["ict-deployment"] &&
      bundle.json.graph.nodes.find((n) => n.id === "academy-api").name ===
        "Academy API·改",
    bundle.name + " · baseRevision " + bundle.json.baseRevision,
  );
  // 临时副本上跑命令行
  const work = join(tmpdir(), "atlas-integrity-" + Date.now());
  const dir = join(work, "diagrams");
  cpSync(here, dir, { recursive: true });
  const read = (f) => readFileSync(join(dir, f), "utf8");
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  const snapshot = () => Object.fromEntries(files.map((f) => [f, read(f)]));
  const run = (args) =>
    spawnSync(
      process.execPath,
      [cli, "--apply-bundle", bundle.path, "--out", dir, ...args],
      { encoding: "utf8" },
    );
  let before = snapshot();
  const ok = run([]);
  check(
    "交回（临时副本）：合法的改动写得进去（改名只动网，视图文件没变就不写）",
    ok.status === 0 &&
      /已写回 1 个文件：graph.json/.test(ok.stdout) &&
      JSON.parse(read("graph.json")).nodes.find((n) => n.id === "academy-api")
        .name === "Academy API·改" &&
      snapshot()["ict-deployment.json"] === before["ict-deployment.json"],
    (ok.stdout + ok.stderr).trim().split("\n").join(" | "),
  );
  const backup = join(work, ".diagrams-backup");
  check(
    "换下来的旧文件原样备份在 .diagrams-backup",
    existsSync(join(backup, "graph.json")) &&
      readFileSync(join(backup, "graph.json"), "utf8") ===
        before["graph.json"] &&
      readdirSync(backup).join() === "graph.json",
    readdirSync(backup).join(),
  );
  const after = snapshot();
  const stale = run([]);
  check(
    "同一份整包再交一次：文件已经变了，默认拒绝、零写入，说清楚原因",
    stale.status === 1 &&
      /基于旧版本的文件导出/.test(stale.stderr) &&
      JSON.stringify(snapshot()) === JSON.stringify(after),
    (stale.stderr || stale.stdout).trim().split("\n").join(" / "),
  );
  const forced = run(["--force"]);
  check(
    "--force：写得回去（内容相同所以这次没重写）",
    forced.status === 0 && /没有写|已写回/.test(forced.stdout),
    forced.stdout.trim(),
  );
  const corrupted = { ...bundle.json, schema: "atlas-graph/2" };
  const bad1 = join(work, "bad-schema.json");
  mkdirSync(work, { recursive: true });
  writeFileSync(bad1, JSON.stringify(corrupted));
  const r1 = spawnSync(
    process.execPath,
    [cli, "--apply-bundle", bad1, "--out", dir],
    { encoding: "utf8" },
  );
  const current = snapshot();
  const bad2 = join(work, "bad-layout.json");
  writeFileSync(
    bad2,
    JSON.stringify({
      ...bundle.json,
      views: {
        "ict-logical": {
          ...JSON.parse(read("ict-logical.json")).layout,
          nodes: {
            ...JSON.parse(read("ict-logical.json")).layout.nodes,
            qaBad: { x: 0, y: 0, w: 10, h: 10 },
          },
        },
      },
    }),
  );
  const r2 = spawnSync(
    process.execPath,
    [cli, "--apply-bundle", bad2, "--out", dir],
    { encoding: "utf8" },
  );
  check(
    "来包损坏（不认识的 schema、第 2 张图里凭空多出的 qaBad 布局）：拒绝、零写入、指出位置",
    r1.status === 1 &&
      /schema/.test(r1.stderr) &&
      r2.status === 1 &&
      /ict-logical.*qaBad/.test(r2.stderr) &&
      JSON.stringify(snapshot()) === JSON.stringify(current),
    (r1.stderr + " ‖ " + r2.stderr)
      .replace(/没有写回，文件都没动：\n/g, "")
      .trim()
      .slice(0, 220),
  );
  const r3 = spawnSync(
    process.execPath,
    [cli, "--apply-bundle", bad2, "--out", dir, "--force"],
    { encoding: "utf8" },
  );
  check(
    "--force 也不放过损坏的包",
    r3.status === 1 &&
      /qaBad/.test(r3.stderr) &&
      JSON.stringify(snapshot()) === JSON.stringify(current),
    r3.stderr.replace(/没有写回，文件都没动：\n/, "").trim(),
  );
  rmSync(work, { recursive: true, force: true });

  // ---- 5b. 只拖过卡片的旧整包盖不掉新布局（第 11 轮）：导出 A → 拖卡片 → 导出 B → 交回 B → 再交回 A：默认拒绝、--prefer source 留文件的布局、--force 才覆盖 ----
  await fresh();
  p = await page("?view=diagram&id=ict-deployment");
  const exportJson = () => downloadJson(p, () => toolbar(p, "导出").click());
  // 拖 Academy API 的卡片，但不出它所在的分区（出了分区会改掉托管关系，网就变了，那是另一回事）
  const dragCard = async (dx, dy) => {
    const card = p.locator(".node.diagramNode").filter({ hasText: "Academy API" }).first();
    const box = await card.boundingBox();
    const x0 = box.x + box.width / 2,
      y0 = box.y + box.height / 2;
    await p.mouse.move(x0, y0);
    await p.mouse.down();
    for (let k = 1; k <= 4; k++) await p.mouse.move(x0 + k * dx, y0 + k * dy);
    await p.mouse.up();
    await p.waitForTimeout(500);
  };
  const layoutOnly = (pack) => JSON.stringify(pack.json.graph) === JSON.stringify(graphFile);
  let packA = null;
  for (const [dx, dy] of [[5, 3], [-5, -3], [5, -3], [-5, 3]]) {
    await dragCard(dx, dy);
    packA = await exportJson();
    if (layoutOnly(packA)) break;
  }
  let packB = null;
  for (const [dx, dy] of [[5, 3], [-5, -3], [5, -3], [-5, 3]]) {
    await dragCard(dx, dy);
    packB = await exportJson();
    if (layoutOnly(packB) && packB.json.views["ict-deployment"].nodes["academy-api"].x !== packA.json.views["ict-deployment"].nodes["academy-api"].x) break;
  }
  const ax = packA.json.views["ict-deployment"].nodes["academy-api"].x,
    bx = packB.json.views["ict-deployment"].nodes["academy-api"].x;
  check(
    "导出 A、拖卡片、导出 B：两个包的网和文件一样、只有 B 的布局挪了，都带着布局基于的版本",
    ax !== bx &&
      layoutOnly(packA) &&
      layoutOnly(packB) &&
      packA.json.baseRevision === graphFile.revision &&
      packA.json.layoutRevisions["ict-deployment"] === fileView("ict-deployment").layoutRevision &&
      packB.json.layoutRevisions["ict-deployment"] === fileView("ict-deployment").layoutRevision,
    JSON.stringify({ ax, bx, rev: packA.json.layoutRevisions["ict-deployment"] }),
  );
  const work2 = join(tmpdir(), "atlas-integrity-ab-" + Date.now());
  const dir2 = join(work2, "diagrams");
  cpSync(here, dir2, { recursive: true });
  const read2 = (f) => readFileSync(join(dir2, f), "utf8");
  const snap2 = () =>
    Object.fromEntries(readdirSync(dir2).filter((f) => f.endsWith(".json")).map((f) => [f, read2(f)]));
  const run2 = (pack, ...args) =>
    spawnSync(process.execPath, [cli, "--apply-bundle", pack.path, "--out", dir2, ...args], { encoding: "utf8" });
  const appliedB = run2(packB);
  check(
    "先交回 B：网没变只写布局，视图文件的布局版本跟着换",
    appliedB.status === 0 &&
      /已写回 1 个文件：ict-deployment.json/.test(appliedB.stdout) &&
      JSON.parse(read2("ict-deployment.json")).layout.nodes["academy-api"].x === bx &&
      JSON.parse(read2("ict-deployment.json")).layoutRevision !== fileView("ict-deployment").layoutRevision,
    (appliedB.stderr || appliedB.stdout).trim().split("\n").join(" | ").slice(0, 200),
  );
  const afterB = snap2();
  const appliedA = run2(packA);
  check(
    "再交回只拖过卡片的 A：默认拒绝、零写入，说清是哪张图的布局变过",
    appliedA.status === 1 &&
      /ict-deployment.*布局在导出之后变过/.test(appliedA.stderr) &&
      JSON.stringify(snap2()) === JSON.stringify(afterB),
    (appliedA.stderr || "").replace(/没有写回，文件都没动：\n/g, "").trim().slice(0, 260),
  );
  const preferSource = run2(packA, "--prefer", "source");
  check(
    "--prefer source：A 交回去了，部署图的布局留 B 的",
    preferSource.status === 0 &&
      /留文件里的布局/.test(preferSource.stdout) &&
      JSON.parse(read2("ict-deployment.json")).layout.nodes["academy-api"].x === bx,
    (preferSource.stderr || preferSource.stdout).trim().split("\n").join(" | ").slice(0, 220),
  );
  const preferLocal = run2(packA, "--prefer", "local");
  check(
    "--prefer local：按整包里的布局（A 的）",
    preferLocal.status === 0 &&
      /用整包里的布局/.test(preferLocal.stdout) &&
      JSON.parse(read2("ict-deployment.json")).layout.nodes["academy-api"].x === ax,
    (preferLocal.stderr || preferLocal.stdout).trim().split("\n").join(" | ").slice(0, 220),
  );
  // 文件换成 B 的布局，再看 --force
  writeFileSync(join(dir2, "ict-deployment.json"), afterB["ict-deployment.json"]);
  const forcedA = run2(packA, "--force");
  check(
    "--force：明说要覆盖，A 的布局盖上去，换下来的 B 布局有备份",
    forcedA.status === 0 &&
      JSON.parse(read2("ict-deployment.json")).layout.nodes["academy-api"].x === ax &&
      existsSync(join(work2, ".diagrams-backup", "ict-deployment.json")) &&
      JSON.parse(readFileSync(join(work2, ".diagrams-backup", "ict-deployment.json"), "utf8")).layout.nodes["academy-api"].x === bx,
    (forcedA.stderr || forcedA.stdout).trim().split("\n").join(" | ").slice(0, 220),
  );
  check(
    "备份目录在输出目录外面（临时目录：放在它旁边），输出目录里没有备份",
    !existsSync(join(dir2, ".diagrams-backup")) && !readdirSync(dir2).some((f) => f.startsWith(".")),
    readdirSync(dir2).filter((f) => f.startsWith(".")).join(),
  );
  // 真实项目结构：<项目根>/package.json + <项目根>/public/diagrams → 备份在 <项目根>/.diagrams-backup，public/ 里没有
  const root3 = join(tmpdir(), "atlas-integrity-proj-" + Date.now());
  mkdirSync(join(root3, "public"), { recursive: true });
  writeFileSync(join(root3, "package.json"), "{}\n");
  cpSync(here, join(root3, "public", "diagrams"), { recursive: true });
  // 以前留在 public/.diagrams-backup 的旧备份：交回时自动搬到新位置的 from-public/，一个不丢
  mkdirSync(join(root3, "public", ".diagrams-backup"));
  writeFileSync(join(root3, "public", ".diagrams-backup", "graph.json"), "旧备份\n");
  const inProject = spawnSync(
    process.execPath,
    [cli, "--apply-bundle", packB.path, "--out", join(root3, "public", "diagrams")],
    { encoding: "utf8" },
  );
  check(
    "真实项目结构：备份在项目根的 .diagrams-backup（不随构建发布），public/.diagrams-backup 里的旧备份搬进 from-public/",
    inProject.status === 0 &&
      existsSync(join(root3, ".diagrams-backup", "ict-deployment.json")) &&
      readFileSync(join(root3, ".diagrams-backup", "from-public", "graph.json"), "utf8") === "旧备份\n" &&
      !existsSync(join(root3, "public", ".diagrams-backup")) &&
      /不随构建发布/.test(inProject.stdout) &&
      /旧备份已从/.test(inProject.stdout),
    (inProject.stderr || inProject.stdout).trim().split("\n").join(" | ").slice(0, 300),
  );
  rmSync(work2, { recursive: true, force: true });
  rmSync(root3, { recursive: true, force: true });

  // ---- 6. 实际渲染：五张旅程里没有一条连线穿过文字或别的卡片（在浏览器里量真实的几何：卡片位置 → 比例和原点，再把每条折线映射到屏幕）----
  const shotsDir = process.env.SHOTS;
  if (shotsDir) mkdirSync(shotsDir, { recursive: true });
  // 线段和矩形（向里缩 1px）有没有交集
  const segHitsBox = ([p, q], r) => {
    let t0 = 0,
      t1 = 1;
    const d = [q.x - p.x, q.y - p.y],
      lo = [r.x + 1, r.y + 1],
      hi = [r.x + r.w - 1, r.y + r.h - 1],
      start = [p.x, p.y];
    for (let i = 0; i < 2; i++) {
      if (Math.abs(d[i]) < 1e-9) {
        if (start[i] < lo[i] || start[i] > hi[i]) return false;
        continue;
      }
      let a = (lo[i] - start[i]) / d[i],
        b = (hi[i] - start[i]) / d[i];
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, b);
      if (t0 > t1) return false;
    }
    return true;
  };
  for (const n of [1, 2, 3, 4, 5]) {
    const id = "journey-s" + n,
      view = JSON.parse(readFileSync(new URL(id + ".json", here), "utf8")),
      doc = { ...view, graph: graphFile },
      first = Object.values(view.layout.nodes)[0];
    await fresh();
    p = await page("?view=diagram&id=" + id);
    const m = await p.evaluate(
      ({ first }) => {
        const card = document.querySelector(".node.diagramNode");
        const r = card.getBoundingClientRect();
        const rect = (el) => {
          const b = el.getBoundingClientRect();
          return { x: b.left, y: b.top, w: b.width, h: b.height };
        };
        return {
          anchor: { x: r.left, y: r.top, w: r.width },
          labels: [...document.querySelectorAll(".board .label")].map((el) => ({
            ...rect(el),
            text: el.textContent.trim(),
            edge: el.classList.contains("edgeLabel"),
          })),
          cards: [...document.querySelectorAll(".node.diagramNode")].map(rect),
        };
      },
      { first },
    );
    const scale = m.anchor.w / first.w,
      ox = m.anchor.x - first.x * scale,
      oy = m.anchor.y - first.y * scale,
      toScreen = (pt) => ({ x: ox + pt.x * scale, y: oy + pt.y * scale });
    const screenBox = (b) => ({
      x: ox + b.x * scale,
      y: oy + b.y * scale,
      w: b.w * scale,
      h: b.h * scale,
    });
    // 每条线上自己的标签（视图坐标里的位置对得上的那个）
    const own = new Map();
    for (const [eid, L] of Object.entries(view.layout.edges)) {
      if (!L.label) continue;
      const want = screenBox(L.label),
        hit = m.labels.find(
          (l) =>
            l.edge &&
            Math.abs(l.x + l.w / 2 - (want.x + want.w / 2)) < 3 &&
            Math.abs(l.y + l.h / 2 - (want.y + want.h / 2)) < 3,
        );
      if (hit) own.set(eid, hit);
    }
    const problems = [];
    let lines = 0,
      texts = 0;
    for (const [eid, L] of Object.entries(view.layout.edges)) {
      const e = graphFile.edges.find((x) => x.id === eid),
        pts = edgePoints(doc, e).map(toScreen);
      lines++;
      for (const l of m.labels) {
        if (l === own.get(eid)) continue;
        texts++;
        for (let i = 1; i < pts.length; i++)
          if (segHitsBox([pts[i - 1], pts[i]], l)) {
            problems.push(eid + " 穿过文字「" + l.text + "」");
            break;
          }
      }
      for (const c of m.cards)
        for (let i = 1; i < pts.length; i++)
          if (segHitsBox([pts[i - 1], pts[i]], c)) {
            problems.push(eid + " 穿过卡片");
            break;
          }
    }
    check(
      id + "：实际渲染里 " + lines + " 条线不穿文字、不穿卡片",
      problems.length === 0 &&
        m.cards.length === Object.keys(view.layout.nodes).length &&
        own.size ===
          Object.values(view.layout.edges).filter((L) => L.label).length,
      problems.join("；") ||
        lines +
          " 条线 · " +
          m.labels.length +
          " 个标签 · " +
          m.cards.length +
          " 张卡片",
    );
    if (shotsDir)
      await p.screenshot({ path: join(shotsDir, id + ".png"), fullPage: true });
  }

  // ---- 7. 部署位置沿边追得到、目标入口搜得到、类型分组、教师是同一个实体、旅程回场景落在索引卡 ----
  await fresh();
  // 别处的关系多于 8 条时先只列 8 条：展开再读
  const expand = async () => {
    const more = p.locator(".diagramDetails button.more");
    if (await more.count()) {
      await more.click();
      await p.waitForTimeout(250);
    }
  };
  const asideText = async () =>
    (await expand(), await p.locator("aside").innerText()).replace(/\s+/g, " ");
  // 属性和说明是输入框，值不在 innerText 里
  const propValue = (key) =>
    p
      .locator("aside input[aria-label='属性 " + key + "']")
      .inputValue()
      .catch(() => "");
  const detailValue = () =>
    p
      .locator(".diagramDetails label", { hasText: "说明" })
      .locator("input")
      .inputValue()
      .catch(() => "");
  p = await page("?view=diagram&id=ict-deployment&node=academy-api");
  let a = await asideText();
  check(
    "选中 Academy API：关系里托管（通用区 · 学院 APP ID）、构建（三份 Docker 镜像 · 部署为）、业务调用（Academy Gateway）分得清",
    /通用区 · 学院 APP ID · 托管/.test(a) &&
      /三份 Docker 镜像 · 部署为/.test(a) &&
      /Academy Gateway/.test(a) &&
      (await p.locator(".diagramDetails input.name").inputValue()) ===
        "Academy API",
    a.slice(0, 200),
  );
  // 没画出来的关系（托管）点一下进关系详情：里面有依据，说清由摆放决定、不能删；两头是跳转按钮，分区作为端点也能跳
  await p
    .locator("aside .elsewhere button", { hasText: "通用区 · 学院 APP ID" })
    .first()
    .click();
  await p.waitForTimeout(600);
  a = await asideText();
  check(
    "点「托管」先看到关系详情：通用区 · 学院 APP ID → Academy API，依据写的是部署图里的分区，由摆放决定、没有删除按钮",
    /通用区 · 学院 APP ID\s*(→\s*)?Academy API/.test(a) &&
      /依据：部署视图：卡片画在分区「通用区 \/ 学院 APP ID」里/.test(a) &&
      /由卡片所在的分区决定/.test(a) &&
      (await p
        .locator("aside .diagramDetails button", { hasText: "删除" })
        .count()) === 0,
    a.slice(0, 300),
  );
  await p
    .locator("aside .diagramDetails .path button.end", {
      hasText: "通用区 · 学院 APP ID",
    })
    .click();
  await p.waitForTimeout(600);
  a = await asideText();
  const pool = {
    形态: await propValue("部署形态"),
    核对: await propValue("待核对"),
    来源: await propValue("来源"),
  };
  check(
    "再点关系里的「通用区 · 学院 APP ID」：停在部署视图，选中这个分区，属性里有部署形态和待核对，没有编造的数字",
    (await name(p)) === "通用区 · 学院 APP ID" &&
      (await p.evaluate(() => location.search)).includes("node=pool-academy") &&
      pool.形态 === "Docker 应用节点池（部署图）" &&
      pool.核对 === "实际 APP ID、节点与副本数（部署图页脚）" &&
      !/\d/.test(pool.形态 + pool.核对 + pool.来源),
    JSON.stringify(pool),
  );
  const groups = await p
    .locator(".diagramDetails label", { hasText: "类型" })
    .locator("optgroup")
    .evaluateAll((els) => els.map((e) => e.label));
  check(
    "类型下拉按大类分组：角色 / 业务对象 / 软件 / 平台 / 部署位置…",
    groups.join("/") ===
      "角色/业务对象/软件/平台/部署位置/基础设施/代码资产/场景/其他",
    groups.join("/"),
  );
  // 数据库、仓库：从 Academy API 沿边一路点过去
  // 沿边点过去：本图里画着的线，点一下选中对面；没画出来的（执行、托管、部署为、构建）点一下先进关系详情，再点那一头跳过去
  const hop = async (text, expectName, expectNode) => {
    await p.locator("aside button", { hasText: text }).first().click();
    await p.waitForTimeout(600);
    const end = p.locator("aside .diagramDetails .path button.end", {
      hasText: text,
    });
    if (await end.count()) {
      await end.first().click();
      await p.waitForTimeout(700);
    }
    const ok =
      (await name(p)) === expectName &&
      (await p.evaluate(() => location.search)).includes("node=" + expectNode);
    check(
      "沿边：" + text + " → " + expectName,
      ok,
      (await name(p)) + " " + (await p.evaluate(() => location.search)),
    );
  };
  await open(p, "?view=diagram&id=ict-deployment&node=academy-api");
  await hop("Academy DB", "Academy DB", "academy-db");
  await open(p, "?view=diagram&id=ict-deployment&node=academy-api");
  await hop("Academy Gateway", "Academy Gateway", "academy-gateway");
  await hop("三份 Docker 镜像", "三份 Docker 镜像", "artifact-2");
  await hop(
    "academy-server 代码仓",
    "academy-server 代码仓",
    "repo-academy-server",
  );
  // S3 索引 → 创建教学班级 → Academy API → 部署位置
  await open(p, "?view=diagram&id=ict-scenario&node=S3-index");
  await hop("创建教学班级", "创建教学班级", "s3-create");
  await hop("Academy API", "Academy API", "academy-api");
  await hop("通用区 · 学院 APP ID", "通用区 · 学院 APP ID", "pool-academy");
  // 教师在逻辑图和 S3 旅程里是同一个实体
  await open(p, "?view=diagram&id=ict-logical");
  await p
    .locator("button.zoneLabel, button.zoneTitle", { hasText: "教师" })
    .first()
    .click();
  await p.waitForTimeout(500);
  a = await asideText();
  const logicalTeacher =
    (await name(p)) === "教师" &&
    (await p.evaluate(() => location.search)).includes("node=teacher") &&
    (await detailValue()) === "关联学院、开班、下载教学资料";
  await open(p, "?view=diagram&id=journey-s3");
  await p
    .locator("button.zoneLabel, button.zoneTitle", { hasText: "教师" })
    .first()
    .click();
  await p.waitForTimeout(500);
  a = await asideText();
  check(
    "教师：逻辑图的角色框和 S3 的泳道是同一个实体（说明来自逻辑图，出现在两张图里）",
    logicalTeacher &&
      (await name(p)) === "教师" &&
      (await p.evaluate(() => location.search)).includes("node=teacher") &&
      (await detailValue()) === "关联学院、开班、下载教学资料" &&
      /逻辑视图/.test(a) &&
      /S3 教师开班/.test(a),
    (await detailValue()) +
      " · " +
      a.slice(a.indexOf("出现在"), a.indexOf("出现在") + 60),
  );
  // 目标入口可定位
  await p.locator(".search input").fill("developer.huawei.com");
  await p.waitForTimeout(400);
  const entry = p.locator(".results button", { hasText: "目标入口" }).first();
  check(
    "搜索 developer.huawei.com → 目标入口",
    (await entry.count()) === 1,
    await entry.innerText().catch(() => ""),
  );
  await entry.click();
  await p.waitForTimeout(500);
  a = await asideText();
  check(
    "目标入口：地址在属性里，沿边有公网浏览器 / 学院前端 / 旧站兼容页进来",
    (await name(p)) === "目标入口" &&
      (await propValue("地址")) ===
        "https://developer.huawei.com/cn/talent/ict-academy" &&
      /公网浏览器/.test(a) &&
      /学院前端/.test(a) &&
      /旧站兼容页/.test(a),
    (await propValue("地址")) + " · " + a.slice(a.indexOf("其他关系")),
  );
  // 旅程回场景落在索引卡
  for (const n of [1, 2, 3, 4, 5]) {
    await open(p, "?view=diagram&id=journey-s" + n);
    await toolbar(p, "场景视图").click();
    await p.waitForTimeout(700);
    check(
      "S" + n + " 旅程 → 场景视图：落在索引卡上",
      (await name(p)) ===
        "S" +
          n +
          " " +
          ["旧链接访问", "申请入驻", "教师开班", "入班学习", "身份查询超时"][
            n - 1
          ] &&
        (await p.evaluate(() => location.search)).includes(
          "node=S" + n + "-index",
        ),
      (await name(p)) + " " + (await p.evaluate(() => location.search)),
    );
  }

  // ---- 8. 实际画出来的箭头方向（第 8 轮）：在画布上量像素——箭头在终点那头，起点那头没有；勾上「双向」后两头都有 ----
  {
    const view = JSON.parse(
      readFileSync(new URL("ict-deployment.json", here), "utf8"),
    );
    const E = view.layout.edges["ict-deployment:app-route"], // 应用网关 → Academy API
      e = graphFile.edges.find((x) => x.id === "ict-deployment:app-route");
    await fresh();
    // 沿线方向，在离端点 5 个视图像素的地方垂直于线扫一截：这段里是这条线颜色的像素按透明度加起来有多宽。箭头那里是一个三角，比线本身宽得多
    const measure = () =>
      p.evaluate(
        ({ E, e, nodes, zones }) => {
          const canvas = document.querySelector("canvas");
          const ratio = canvas.width / canvas.getBoundingClientRect().width;
          const rect = (id) =>
            nodes[id] ?? Object.values(zones).find((z) => z.entity === id);
          const anchor = (r, a) =>
            a.side === "left"
              ? { x: r.x, y: r.y + r.h * a.t }
              : a.side === "right"
                ? { x: r.x + r.w, y: r.y + r.h * a.t }
                : a.side === "top"
                  ? { x: r.x + r.w * a.t, y: r.y }
                  : { x: r.x + r.w * a.t, y: r.y + r.h };
          // 比例和原点：第一张卡片在屏幕上的位置 ÷ 它在视图里的位置（卡片在 DOM 里的顺序和布局里的顺序一样）
          const [firstId, first] = Object.entries(nodes)[0];
          const card = document.querySelector(".node.diagramNode");
          const cr = card.getBoundingClientRect();
          void firstId;
          const scale = cr.width / first.w,
            ox = cr.left - first.x * scale,
            oy = cr.top - first.y * scale;
          const pts = [
            anchor(rect(e.from), E.from),
            ...(E.via ?? []),
            anchor(rect(e.to), E.to),
          ].map((q) => ({ x: ox + q.x * scale, y: oy + q.y * scale }));
          const cb = canvas.getBoundingClientRect();
          const rgb = [1, 3, 5].map((i) =>
            parseInt(E.stroke.slice(i, i + 2), 16),
          );
          const ctx = canvas.getContext("2d");
          const ink = (q) => {
            const d = ctx.getImageData(
              Math.round((q.x - cb.left) * ratio),
              Math.round((q.y - cb.top) * ratio),
              1,
              1,
            ).data;
            return d[3] > 20 &&
              Math.abs(d[0] - rgb[0]) +
                Math.abs(d[1] - rgb[1]) +
                Math.abs(d[2] - rgb[2]) <
                120
              ? d[3] / 204
              : 0;
          };
          // 垂直于线扫一截，把这条线颜色的像素按透明度加起来 = 线在这里有多粗（像素）
          const cov = (a, b, t) => {
            const len = Math.hypot(b.x - a.x, b.y - a.y),
              u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len },
              n = { x: -u.y, y: u.x },
              c = { x: a.x + u.x * len * t, y: a.y + u.y * len * t };
            let w = 0;
            for (let k = -64; k <= 64; k += 0.25)
              w += ink({ x: c.x + n.x * k, y: c.y + n.y * k });
            return +(w * 0.25).toFixed(1);
          };
          const A = pts[0],
            B = pts[1],
            C = pts[pts.length - 2],
            D = pts[pts.length - 1];
          const d = 5 * scale; // 离端点 5 个视图像素
          return {
            scale: +scale.toFixed(2),
            line: Math.min(
              cov(A, B, 0.3),
              cov(A, B, 0.6),
              cov(C, D, 0.4),
              cov(C, D, 0.7),
            ),
            tail: cov(A, B, d / Math.hypot(B.x - A.x, B.y - A.y)),
            head: cov(D, C, d / Math.hypot(D.x - C.x, D.y - C.y)),
          };
        },
        { E, e, nodes: view.layout.nodes, zones: view.layout.zones },
      );
    // 量的时候不选中这条线（选中会加粗高亮）；部署图整张缩放后只有 27% 左右，线不到一像素粗，放大到 250% 再量
    const zoomed = async (query) => {
      await open(p, query);
      for (
        let k = 0;
        k < 12 &&
        +(await p.locator(".zoom button").nth(1).innerText()).replace("%", "") <
          250;
        k++
      ) {
        await p.locator("button[title='放大']").click();
        await p.waitForTimeout(150);
      }
      await p.waitForTimeout(400);
    };
    p = await page("?view=diagram&id=ict-deployment");
    await zoomed("?view=diagram&id=ict-deployment");
    let m = await measure();
    check(
      "实际画出：app-route 的箭头在终点（Academy API）那头，起点那头只是线",
      m.head > m.line * 1.8 && m.tail < m.line * 1.4,
      JSON.stringify(m),
    );
    await zoomed(
      "?view=diagram&id=ict-deployment&edge=ict-deployment:app-route",
    );
    await p
      .locator(".diagramDetails .flags label", { hasText: "双向" })
      .locator("input")
      .check();
    await p.waitForTimeout(300);
    await p.keyboard.press("Escape");
    await p.waitForTimeout(500);
    m = await measure();
    check(
      "勾上「双向」：起点那头也画出箭头",
      m.head > m.line * 1.8 && m.tail > m.line * 1.8,
      JSON.stringify(m),
    );
  }

  // ---- 9. 同源重导（第 8 轮）：在看板里改连线标签、挪卡片 → 导出整包 → 临时副本上交回 → 再转没改过的原图稿：人工改动都在 ----
  {
    await fresh();
    p = await page(
      "?view=diagram&id=ict-deployment&edge=ict-deployment:store-data",
    );
    await p
      .locator(".diagramDetails input[aria-label='连线标签']")
      .fill("保存（人工编辑）");
    await p.waitForTimeout(400);
    // 拖动 Academy API 的卡片：指针按下 → 挪 → 松开
    const card = p
      .locator(".node.diagramNode")
      .filter({ hasText: "Academy API" })
      .first();
    const box = await card.boundingBox();
    const x0 = box.x + box.width / 2,
      y0 = box.y + box.height / 2;
    await p.mouse.move(x0, y0);
    await p.mouse.down();
    for (let k = 1; k <= 8; k++) await p.mouse.move(x0 + k * 10, y0 + k * 4);
    await p.mouse.up();
    await p.waitForTimeout(500);
    const bundle = await downloadJson(p, () => toolbar(p, "导出").click());
    const moved = bundle.json.views["ict-deployment"].nodes["academy-api"],
      was = JSON.parse(
        readFileSync(new URL("ict-deployment.json", here), "utf8"),
      ).layout.nodes["academy-api"];
    const relabelled = bundle.json.graph.edges.find(
      (e) => e.id === "ict-deployment:store-data",
    ).label;
    check(
      "看板里改了标签、挪了卡片，导出的整包带着这两处",
      relabelled === "保存（人工编辑）" &&
        moved.x !== was.x &&
        moved.y !== was.y,
      JSON.stringify({ relabelled, x: moved.x, y: moved.y }),
    );
    // 临时副本：交回，再转没改过的图稿（图稿和映射也复制一份过去，复核清单写在图旁边）
    const work = join(tmpdir(), "atlas-integrity-resync-" + Date.now());
    const dir = join(work, "diagrams");
    cpSync(here, dir, { recursive: true });
    const applied = spawnSync(
      process.execPath,
      [cli, "--apply-bundle", bundle.path, "--out", dir],
      { encoding: "utf8" },
    );
    const baselineBefore = JSON.parse(
      readFileSync(join(dir, "ict-deployment.json"), "utf8"),
    ).baseline;
    check(
      "交回临时副本：网和布局写进去，基线原样留着",
      applied.status === 0 &&
        JSON.parse(readFileSync(join(dir, "ict-deployment.json"), "utf8"))
          .baseline !== undefined &&
        JSON.stringify(
          JSON.parse(readFileSync(join(dir, "ict-deployment.json"), "utf8"))
            .baseline,
        ) === JSON.stringify(baselineBefore),
      (applied.stderr || applied.stdout).trim().split("\n")[0],
    );
    const diagram = fileURLToPath(
      new URL(
        "../../ict-academy-4plus1/diagrams/04 部署视图.excalidraw",
        import.meta.url,
      ),
    );
    cpSync(diagram, join(work, "04 部署视图.excalidraw"));
    cpSync(
      diagram.replace(/\.excalidraw$/, ".mapping.json"),
      join(work, "04 部署视图.mapping.json"),
    );
    const again = spawnSync(
      process.execPath,
      [
        cli,
        join(work, "04 部署视图.excalidraw"),
        "--out",
        dir,
        "--id",
        "ict-deployment",
        "--title",
        "部署视图",
        "--view",
        "deployment",
      ],
      { encoding: "utf8" },
    );
    const view2 = JSON.parse(
        readFileSync(join(dir, "ict-deployment.json"), "utf8"),
      ),
      graph2 = JSON.parse(readFileSync(join(dir, "graph.json"), "utf8")),
      report = existsSync(join(work, "ict-deployment.review.md"))
        ? readFileSync(join(work, "ict-deployment.review.md"), "utf8")
        : "（没写复核清单：" +
          (again.stderr || again.stdout)
            .trim()
            .split("\n")
            .slice(0, 3)
            .join(" / ") +
          "）";
    check(
      "再转没改过的图稿：标签还是「保存（人工编辑）」，卡片还在挪过的位置",
      again.status === 0 &&
        graph2.edges.find((e) => e.id === "ict-deployment:store-data").label ===
          "保存（人工编辑）" &&
        view2.layout.nodes["academy-api"].x === moved.x &&
        view2.layout.nodes["academy-api"].y === moved.y,
      again.status +
        " " +
        (again.stderr || again.stdout)
          .trim()
          .split("\n")
          .slice(0, 2)
          .join(" / "),
    );
    check(
      "再转之后基线还是图稿的样子（没跟着人工改动走），复核清单里没有被盖回去的条目",
      JSON.stringify(view2.baseline) === JSON.stringify(baselineBefore) &&
        !/被盖回去|图稿改了、看板里也改了/.test(
          report
            .split("\n")
            .filter((l) => l.startsWith("## "))
            .join(),
        ),
      report
        .split("\n")
        .filter((l) => l.startsWith("## "))
        .join(" | "),
    );
    // 图稿改了、看板里也改了：默认不写，二选一
    const scene = JSON.parse(readFileSync(diagram, "utf8"));
    scene.elements = scene.elements.map((e) =>
      e.id === "service" ? { ...e, x: e.x + 30, y: e.y - 20 } : e,
    );
    writeFileSync(join(work, "04 部署视图.excalidraw"), JSON.stringify(scene));
    const clash = spawnSync(
      process.execPath,
      [
        cli,
        join(work, "04 部署视图.excalidraw"),
        "--out",
        dir,
        "--id",
        "ict-deployment",
        "--title",
        "部署视图",
        "--view",
        "deployment",
      ],
      { encoding: "utf8" },
    );
    check(
      "图稿把 Academy API 挪了、看板里也挪过：默认不写，差异说得清、给出选择",
      clash.status === 1 &&
        /图稿改了、看板里也改了：卡片 academy-api（Academy API）的位置和大小/.test(
          clash.stderr,
        ) &&
        /--prefer local/.test(clash.stderr) &&
        JSON.parse(readFileSync(join(dir, "ict-deployment.json"), "utf8"))
          .layout.nodes["academy-api"].x === moved.x,
      (clash.stderr || clash.stdout).trim().split("\n").slice(0, 2).join(" / "),
    );
    // 两种选择各在一个副本上试（选定一种之后基线就更新了，另一种选择要在原来的状态上试）
    const dirLocal = dir + "-local",
      dirSource = dir + "-source";
    cpSync(dir, dirLocal, { recursive: true });
    cpSync(dir, dirSource, { recursive: true });
    const preferRun = (d, prefer) =>
      spawnSync(
        process.execPath,
        [
          cli,
          join(work, "04 部署视图.excalidraw"),
          "--out",
          d,
          "--id",
          "ict-deployment",
          "--title",
          "部署视图",
          "--view",
          "deployment",
          "--prefer",
          prefer,
        ],
        { encoding: "utf8" },
      );
    const local = preferRun(dirLocal, "local");
    const reviewLocal = readFileSync(
      join(work, "ict-deployment.review.md"),
      "utf8",
    );
    const source = preferRun(dirSource, "source");
    const reviewSource = readFileSync(
      join(work, "ict-deployment.review.md"),
      "utf8",
    );
    check(
      "--prefer local 留看板里的（x=" +
        moved.x +
        "），--prefer source 用图稿的（x=" +
        (was.x + 30) +
        "），复核清单记着怎么选的",
      local.status === 0 &&
        JSON.parse(readFileSync(join(dirLocal, "ict-deployment.json"), "utf8"))
          .layout.nodes["academy-api"].x === moved.x &&
        source.status === 0 &&
        JSON.parse(readFileSync(join(dirSource, "ict-deployment.json"), "utf8"))
          .layout.nodes["academy-api"].x ===
          was.x + 30 &&
        /--prefer local：留了看板里的[\s\S]*卡片 academy-api/.test(
          reviewLocal,
        ) &&
        /--prefer source：用了图稿的[\s\S]*卡片 academy-api/.test(reviewSource),
      [
        local.status,
        source.status,
        reviewLocal.includes("--prefer local"),
        reviewSource.includes("--prefer source"),
      ].join("/"),
    );
  }
} catch (e) {
  results.push("CRASH " + e.message.split("\n")[0]);
}
console.log(results.join("\n"));
console.log(
  errors.length
    ? "控制台报错：\n" + errors.map((e) => JSON.stringify(e)).join("\n")
    : "控制台无报错",
);
await browser.close();
process.exit(
  results.some((r) => r.startsWith("FAIL") || r.startsWith("CRASH")) ||
    errors.length
    ? 1
    : 0,
);

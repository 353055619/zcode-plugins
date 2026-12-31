// 架构图的浏览器验收（第 4 轮「用户编辑保护」）：空名草稿不拖垮整网、说明改动画布和详情一致、旧版本 / 对不上的本机存档不拼半成品且能原样导出、
// 两个标签页先后改同一张网不互相覆盖、新建重名给复用提示、按稳定 ID 搜得到。
// 每一段都用全新的浏览器上下文（自己的 IndexedDB），不碰你平时浏览器里的存档。
// 用法：先起服务 `npm run dev:4a`，再在 atlas-prototype 目录运行 `npm run check:4a:protect`。依赖同 browser-check.mjs。
import "./node-config.mjs";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
const deployment = JSON.parse(
  readFileSync(new URL("ict-deployment.json", here), "utf8"),
);
const graphFile = JSON.parse(readFileSync(new URL("graph.json", here), "utf8"));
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
const detail = (p) =>
  p
    .locator(".diagramDetails label", { hasText: "说明" })
    .locator("input")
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
const go = async (p, title) => {
  const tab = p.locator(".tabs button", { hasText: title }).first();
  if (await tab.isVisible()) await tab.click();
  else await p.locator(".tabSelect").selectOption({ label: title });
  await p.waitForTimeout(900);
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
// 直接往这个上下文的 IndexedDB 写一条"旧版本"的本机存档（只动隔离上下文）
const injectLocal = (p, { graph, layout, viewId }) =>
  p.evaluate(
    async ([g, layout, viewId]) => {
      const db = await new Promise((ok, fail) => {
        const req = indexedDB.open("atlas-graph", 2);
        req.onupgradeneeded = () => {
          for (const s of ["graph", "views", "backup"])
            if (!req.result.objectStoreNames.contains(s))
              req.result.createObjectStore(s, { keyPath: "id" });
        };
        req.onsuccess = () => ok(req.result);
        req.onerror = () => fail(req.error);
      });
      await new Promise((ok) => {
        const tx = db.transaction(["graph", "views"], "readwrite");
        tx.objectStore("graph").put({
          id: "graph",
          baseRevision: "old",
          savedAt: 1,
          graph: g,
        });
        tx.objectStore("views").put({
          id: viewId,
          revision: "old",
          savedAt: 1,
          layout,
        });
        tx.oncomplete = () => ok();
      });
      db.close();
    },
    [graph, layout, viewId],
  );
const downloadJson = async (p, click) => {
  const [d] = await Promise.all([p.waitForEvent("download"), click()]);
  const path = join(tmpdir(), "atlas-protect-" + Date.now() + ".json");
  await d.saveAs(path);
  return {
    name: d.suggestedFilename(),
    json: JSON.parse(readFileSync(path, "utf8")),
  };
};

try {
  // ---- 1. 空名草稿不能使整网失效：先给 Academy API 加属性，再把「前端 ALB」的名称清空，切图、刷新，属性还在 ----
  await fresh();
  let p = await page("?view=diagram&id=ict-deployment");
  check("选中 Academy API", await select(p, "Academy API"), await name(p));
  await p.locator(".diagramDetails input[aria-label='属性名']").fill("负责人");
  await p.locator(".diagramDetails input[aria-label='属性值']").fill("验收组");
  await p.locator(".diagramDetails button[aria-label='添加属性']").click();
  await p.waitForTimeout(400);
  check(
    "加了属性 负责人=验收组",
    (await p
      .locator(".diagramDetails input[aria-label='属性 负责人']")
      .inputValue()) === "验收组",
  );
  check("选中 前端 ALB", await select(p, "前端 ALB"), await name(p));
  await p.locator(".diagramDetails input.name").fill("");
  await p.waitForTimeout(300);
  check(
    "名称清空只是输入框里的草稿：画布上卡片还叫 前端 ALB",
    (await cardTitle(p, "前端 ALB")) === "前端 ALB" && (await name(p)) === "",
  );
  let db = await stored(p);
  check(
    "本机存档里的网没有空名字，Academy API 的属性在",
    !db.graph?.[0]?.graph?.nodes?.some((n) => !String(n.name ?? "").trim()) &&
      db.graph?.[0]?.graph?.nodes?.find((n) => n.id === "academy-api")?.props
        ?.负责人 === "验收组",
  );
  await go(p, "开发视图");
  await reload(p);
  await go(p, "部署视图");
  check(
    "切图再刷新：负责人属性还在",
    (await select(p, "Academy API")) &&
      (await p
        .locator(".diagramDetails input[aria-label='属性 负责人']")
        .inputValue()) === "验收组",
    await status(p),
  );
  check(
    "前端 ALB 的名称还在",
    (await cardTitle(p, "前端 ALB")) === "前端 ALB" &&
      !(await cardTitle(p, "新节点")),
  );
  check(
    "状态：有本地修改",
    (await status(p)).includes("有本地修改"),
    await status(p),
  );

  // ---- 2. 改说明：画布和详情一致 ----
  await select(p, "Academy API");
  await p
    .locator(".diagramDetails label", { hasText: "说明" })
    .locator("input")
    .fill("课程与班级（改）");
  await go(p, "开发视图");
  await reload(p);
  await go(p, "部署视图");
  check(
    "刷新后画布上的说明是新的",
    (await cardText(p, "Academy API"))?.includes("课程与班级（改）"),
    await cardText(p, "Academy API"),
  );
  check(
    "刷新后详情里的说明也是新的（不是文件里的旧值）",
    (await select(p, "Academy API")) &&
      (await detail(p)) === "课程与班级（改）",
    await detail(p),
  );

  // ---- 3. 旧版本的本机存档（112 节点那版的形状：网里缺了文件新放进这张图的实体）→ 不拼半成品，提示 + 导出 ----
  await fresh();
  p = await page("?view=diagram&id=ict-deployment");
  const oldGraph = {
    ...graphFile,
    nodes: graphFile.nodes.filter((n) => n.id !== "front-alb"),
    edges: graphFile.edges.filter(
      (e) => e.from !== "front-alb" && e.to !== "front-alb",
    ),
  };
  const oldLayout = structuredClone(deployment.layout);
  oldLayout.nodes["academy-api"].x += 60;
  delete oldLayout.nodes["front-alb"];
  oldLayout.nodes["academy-api"].text = { detail: "旧版本里的说明" };
  await injectLocal(p, {
    graph: oldGraph,
    layout: oldLayout,
    viewId: "ict-deployment",
  });
  await reload(p);
  check(
    "对不上的本机存档：提示已载入文件版本",
    (await status(p)).includes("对不上") &&
      (await status(p)).includes("已载入文件版本"),
    await status(p),
  );
  check(
    "画布显示文件里的说明（不是本机存档的旧说明）",
    (await cardText(p, "Academy API"))?.includes("课程与班级") &&
      !(await cardText(p, "Academy API"))?.includes("旧版本"),
    await cardText(p, "Academy API"),
  );
  check(
    "文件里的 前端 ALB 在",
    (await cardTitle(p, "前端 ALB")) === "前端 ALB",
  );
  db = await stored(p);
  check(
    "本机存档原样留着，没被改写",
    db.graph?.[0]?.savedAt === 1 &&
      db.views?.[0]?.layout?.nodes?.["academy-api"]?.x ===
        oldLayout.nodes["academy-api"].x,
  );
  check(
    "有「导出本机存档」",
    (await p
      .locator(".diagramToolbar button", { hasText: "导出本机存档" })
      .count()) === 1,
  );
  const raw = await downloadJson(p, () =>
    p.locator(".diagramToolbar button", { hasText: "导出本机存档" }).click(),
  );
  check(
    "导出的本机存档是原样的记录",
    raw.json.schema === "atlas-graph-local/1" &&
      raw.json.graph?.savedAt === 1 &&
      raw.json.graph?.graph?.nodes?.length === oldGraph.nodes.length &&
      raw.json.views?.[0]?.layout?.nodes?.["academy-api"]?.x ===
        oldLayout.nodes["academy-api"].x,
    raw.name,
  );
  await p.locator(".diagramToolbar button", { hasText: "恢复原图" }).click();
  await p.waitForTimeout(900);
  db = await stored(p);
  check(
    "备份里有那份旧存档（原样）",
    db.backup?.[0]?.graph?.nodes?.length === oldGraph.nodes.length + 0 &&
      !db.graph?.length &&
      !db.views?.length,
    Object.keys(db).join(","),
  );
  check(
    "恢复后提示消失",
    !(await status(p)).includes("对不上"),
    await status(p),
  );

  // ---- 4. 两个标签页先后改同一张网：旧页不覆盖新页，有提示、能导出、能载入最新 ----
  await fresh();
  const a = await page("?view=diagram&id=ict-process");
  const b = await page("?view=diagram&id=ict-process");
  await select(a, "Academy API");
  await a.locator(".diagramDetails input.name").fill("API-A");
  await a.waitForTimeout(500);
  await b.bringToFront();
  await select(b, "Academy API");
  await b.locator(".diagramDetails input.name").fill("API-B");
  await b.waitForTimeout(600);
  check(
    "旧页（B）保存时报冲突，不静默覆盖",
    (await status(b)).includes("另一个标签页改过"),
    await status(b),
  );
  db = await stored(a);
  check(
    "本机存档里是 A 页的值",
    db.graph?.[0]?.graph?.nodes?.find((n) => n.id === "academy-api")?.name ===
      "API-A",
  );
  check(
    "冲突时有「导出本页改动」「载入最新版本」",
    (await b
      .locator(".diagramToolbar button", { hasText: "导出本页改动" })
      .count()) === 1 &&
      (await b
        .locator(".diagramToolbar button", { hasText: "载入最新版本" })
        .count()) === 1,
  );
  const draft = await downloadJson(b, () =>
    b.locator(".diagramToolbar button", { hasText: "导出本页改动" }).click(),
  );
  check(
    "导出的本页改动里有 B 的值",
    draft.json.graph?.nodes?.find((n) => n.id === "academy-api")?.name ===
      "API-B",
    draft.name,
  );
  await b
    .locator(".diagramToolbar button", { hasText: "载入最新版本" })
    .click();
  await b.waitForTimeout(900);
  check(
    "载入最新版本：B 显示 A 的值，提示消失",
    (await cardTitle(b, "API-A")) === "API-A" &&
      !(await status(b)).includes("标签页"),
    await status(b),
  );
  // B 没改过时回到前台：直接换成最新的，不报冲突
  await a.bringToFront();
  await select(a, "API-A");
  await a.locator(".diagramDetails input.name").fill("API-A2");
  await a.waitForTimeout(500);
  // 无头浏览器里切标签页不会触发 visibilitychange / focus（真实浏览器会），这里手动触发一次；此外页面可见时每 4 秒也会自己看一眼
  await b.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
  await b.waitForTimeout(900);
  check(
    "没改过的页回到前台自动换成最新（API-A2），不报冲突",
    (await cardTitle(b, "API-A2")) === "API-A2" &&
      !(await status(b)).includes("标签页"),
    (await cardTitle(b, "API-A2")) + " · " + (await status(b)),
  );

  // ---- 5. 新建重名：提示可复用；已有实体按稳定 ID 搜得到 ----
  await fresh();
  p = await page("?view=diagram&id=ict-deployment");
  await p.locator(".diagramToolbar button", { hasText: "新建" }).click();
  await p.waitForTimeout(500);
  await p.locator(".diagramDetails input.name").fill("Academy Admin");
  await p.waitForTimeout(400);
  const hint = await p
    .locator(".diagramDetails .hint")
    .innerText()
    .catch(() => "");
  check(
    "新建的实体和已有的重名：提示已有「Academy Admin」及它在哪些图",
    /网里已有同名的实体/.test(hint) &&
      /Academy Admin/.test(hint) &&
      /部署视图/.test(hint),
    hint.replace(/\s+/g, " "),
  );
  check(
    "卡片还在（同名不自动归并）",
    (await p
      .locator(".node.diagramNode", { hasText: "Academy Admin" })
      .count()) === 2,
  );
  const pos = await p.evaluate(() =>
    [...document.querySelectorAll(".node.diagramNode")].map(
      (n) => n.getBoundingClientRect().left,
    ),
  );
  await p
    .locator(".diagramDetails .hint button", { hasText: "改用已有的" })
    .click();
  await p.waitForTimeout(500);
  check(
    "改用已有的：新建的删掉、已有的放进来，卡片不再重复",
    (await p
      .locator(".node.diagramNode", { hasText: "Academy Admin" })
      .count()) === 1 &&
      (await name(p)) === "Academy Admin" &&
      (await p.locator(".diagramDetails .hint").count()) === 0,
    await name(p),
  );
  await p.locator(".search input").fill("academy-db");
  await p.waitForTimeout(400);
  const found = await p.evaluate(() =>
    [...document.querySelectorAll(".results button")].map((x) =>
      x.textContent.replace(/\s+/g, " ").trim(),
    ),
  );
  check(
    "按稳定 ID 搜：academy-db → Academy DB",
    found.some((x) => /^Academy DB/.test(x)),
    found.join(" | "),
  );
  // ---- 7. 第 9 轮：派生关系按真实来源保护（从别的图进入也不能删）；手工的「执行」能删；分区下拉真的挪卡片、刷新一致、撤销回原样；连线先给复用 ----
  await fresh();
  let q = await page("?view=diagram&id=ict-deployment&node=academy-api");
  check(
    "部署图里选中 Academy API",
    await select(q, "Academy API"),
    await name(q),
  );
  // 别处的关系多于 8 条时先只列 8 条：展开再看
  if (await q.locator(".diagramDetails button.more").count()) {
    await q.locator(".diagramDetails button.more").click();
    await q.waitForTimeout(300);
  }
  await q
    .locator(".diagramDetails button", { hasText: "创建教学班级" })
    .first()
    .click();
  await q.waitForTimeout(500);
  const edgeText = (await q.locator(".diagramDetails").innerText()).replace(
    /\s+/g,
    " ",
  );
  check(
    "从部署图进入 S3 的「执行」关系：没有删除键，写明由 S3 的分区决定，并能跳过去",
    !(await q
      .locator(".diagramDetails button", { hasText: "删除关系" })
      .count()) &&
      /分区/.test(edgeText) &&
      (await q
        .locator(".diagramDetails button", { hasText: "到「S3 教师开班」去" })
        .count()) === 1,
    edgeText.slice(0, 160),
  );
  await q
    .locator(".diagramDetails button", { hasText: "到「S3 教师开班」去" })
    .click();
  await q.waitForTimeout(900);
  check(
    "跳到 S3 并选中创建教学班级：上游还有 Academy API · 执行（关系没丢）",
    new URL(q.url()).searchParams.get("id") === "journey-s3" &&
      (await select(q, "创建教学班级")) &&
      /Academy API · 执行/.test(await q.locator(".diagramDetails").innerText()),
    q.url(),
  );
  await open(
    q,
    "?view=diagram&id=ict-deployment&edge=journey-s3:s3-create:exec",
  );
  check(
    "用链接直接进入别的图的执行关系：同样没有删除键",
    !(await q
      .locator(".diagramDetails button", { hasText: "删除关系" })
      .count()) &&
      (await q
        .locator(".diagramDetails button", { hasText: "到「S3 教师开班」去" })
        .count()) === 1,
  );
  // 分区下拉：创建教学班级从 Academy API 泳道改到学院前端
  await fresh();
  q = await page("?view=diagram&id=journey-s3&node=s3-create");
  check(
    "S3 里选中创建教学班级",
    await select(q, "创建教学班级"),
    await name(q),
  );
  const card = () =>
    q
      .locator(".node.diagramNode", { hasText: "创建教学班级" })
      .first()
      .boundingBox();
  const zoneSelect = () =>
    q.locator(".diagramDetails label", { hasText: "分区" }).locator("select");
  const side = async () =>
    (await q.locator(".diagramDetails").innerText()).replace(/\s+/g, " ");
  const before = await card();
  check(
    "改之前：在 Academy API 泳道，执行者是 Academy API",
    (await zoneSelect().inputValue()) === "lane-3" &&
      /Academy API · 执行/.test(await side()),
  );
  await zoneSelect().selectOption({ label: "学院前端" });
  await q.waitForTimeout(700);
  const after = await card();
  check(
    "下拉改到学院前端：卡片真的挪进了那条泳道（屏幕位置跟着走），执行者变成学院前端",
    (await zoneSelect().inputValue()) === "lane-1" &&
      after.y < before.y - 100 &&
      /学院前端 · 执行/.test(await side()) &&
      !/Academy API · 执行/.test(await side()),
    JSON.stringify({ before: [before.x, before.y], after: [after.x, after.y] }),
  );
  // 撤销（历史只在页面里，刷新就没了，所以先撤）：卡片回到原位置、执行者回到 Academy API
  await q.locator(".diagramToolbar button[aria-label='撤销']").click();
  await q.waitForTimeout(700);
  await select(q, "创建教学班级");
  const undone = await card();
  check(
    "撤销：卡片回到原位置、执行者回到 Academy API",
    (await zoneSelect().inputValue()) === "lane-3" &&
      Math.abs(undone.y - before.y) < 2 &&
      Math.abs(undone.x - before.x) < 2 &&
      /Academy API · 执行/.test(await side()),
    JSON.stringify({
      before: [before.x, before.y],
      undone: [undone.x, undone.y],
    }),
  );
  // 再改一次，刷新：分区、位置、执行者都还在
  await zoneSelect().selectOption({ label: "学院前端" });
  await q.waitForTimeout(700);
  const again = await card();
  await reload(q);
  await select(q, "创建教学班级");
  const afterReload = await card();
  check(
    "刷新后分区、位置、执行者都对得上",
    (await zoneSelect().inputValue()) === "lane-1" &&
      Math.abs(afterReload.y - again.y) < 2 &&
      Math.abs(afterReload.x - again.x) < 2 &&
      /学院前端 · 执行/.test(await side()),
    JSON.stringify({
      again: [again.x, again.y],
      afterReload: [afterReload.x, afterReload.y],
    }),
  );
  // 手工连出来的「执行」：能改名、能删，删了不碰派生的那条
  // （卡片现在在学院前端泳道，执行关系是 学院前端 → 创建教学班级；反着连也能认出来）
  await q.locator(".diagramDetails .picker input").fill("学院前端");
  await q.waitForTimeout(400);
  await q
    .locator(".diagramDetails .picker button", { hasText: "学院前端" })
    .first()
    .click();
  await q.waitForTimeout(500);
  const offerExec = (
    await q
      .locator(".connectOffer")
      .innerText()
      .catch(() => "")
  ).replace(/\s+/g, " ");
  check(
    "连到学院前端：它俩已经有「执行」关系（方向相反），先给复用，另建另算",
    /学院前端 → 创建教学班级（方向相反）：已经有 1 条关系/.test(offerExec) &&
      /执行/.test(offerExec) &&
      (await q
        .locator(".connectOffer button", { hasText: "另建一条新的关系" })
        .count()) === 1,
    offerExec.slice(0, 120),
  );
  await q
    .locator(".connectOffer button", { hasText: "另建一条新的关系" })
    .click();
  await q.waitForTimeout(500);
  await select(q, "创建教学班级");
  await q
    .locator(".diagramDetails button", { hasText: "→ 学院前端" })
    .first()
    .click();
  await q.waitForTimeout(500);
  check(
    "另建的那条能打开关系详情",
    (await q
      .locator(".diagramDetails input[aria-label='连线标签']")
      .count()) === 1,
  );
  await q.locator(".diagramDetails input[aria-label='连线标签']").fill("执行");
  await q.waitForTimeout(300);
  await q.locator(".diagramDetails button", { hasText: "删除关系" }).click();
  await q.waitForTimeout(500);
  await select(q, "创建教学班级");
  const sideAfter = await side();
  check(
    "手工的「执行」删掉了，派生的那条还在",
    !(await q
      .locator(".diagramDetails button", { hasText: "删除关系" })
      .count()) && (sideAfter.match(/学院前端 · 执行/g) ?? []).length === 1,
    sideAfter.slice(0, 200),
  );
  // 连线先给复用：部署图里 Academy API → 用户中心 已有「查询学院角色」
  await fresh();
  q = await page("?view=diagram&id=ict-deployment&node=academy-api");
  await select(q, "Academy API");
  const downs = async () => Number((await side()).match(/下游 (\d+)/)?.[1]);
  const d0 = await downs();
  await q.locator(".diagramDetails .picker input").fill("用户中心");
  await q.waitForTimeout(400);
  await q
    .locator(".diagramDetails .picker button", { hasText: "用户中心" })
    .first()
    .click();
  await q.waitForTimeout(500);
  const offer = (
    await q
      .locator(".connectOffer")
      .innerText()
      .catch(() => "")
  ).replace(/\s+/g, " ");
  check(
    "连接到已有的用户中心：先给复用（列出「查询学院角色」· 本图，可选中），另建另算",
    /Academy API → 用户中心：已经有 1 条关系/.test(offer) &&
      /查询学院角色/.test(offer) &&
      (await q.locator(".connectOffer button", { hasText: "选中" }).count()) ===
        1 &&
      (await q
        .locator(".connectOffer button", { hasText: "另建一条新的关系" })
        .count()) === 1,
    offer.slice(0, 160),
  );
  check("没另建之前下游数不变", (await downs()) === d0);
  await q
    .locator(".connectOffer button", { hasText: "另建一条新的关系" })
    .click();
  await q.waitForTimeout(500);
  check(
    "另建：真的多了一条平行关系",
    (await downs()) === d0 + 1 &&
      (await q.locator(".connectOffer").count()) === 0,
    String(d0) + " → " + (await downs()),
  );
  // 工具栏「连线」模式：两头已有关系也先给复用
  await q.locator(".diagramToolbar button", { hasText: "连线" }).click();
  await q
    .locator(".node.diagramNode", { hasText: "Academy API" })
    .first()
    .click();
  await q.waitForTimeout(300);
  await q
    .locator(".node.diagramNode", { hasText: "Academy DB" })
    .first()
    .click();
  await q.waitForTimeout(600);
  const offer2 = (
    await q
      .locator(".connectOffer")
      .innerText()
      .catch(() => "")
  ).replace(/\s+/g, " ");
  check(
    "连线模式点 Academy API 再点 Academy DB：先给复用，不直接画出重复的",
    /Academy API → Academy DB：已经有 \d+ 条关系/.test(offer2),
    offer2.slice(0, 120),
  );
  // 取消后数一数：连线模式没顺手多建一条（连线模式的第二下会选中终点，所以回头选中 Academy API 再数）
  await q.locator(".connectOffer button", { hasText: "取消" }).click();
  await q.waitForTimeout(400);
  await select(q, "Academy API");
  check(
    "连线模式取消后没有多出关系",
    (await downs()) === d0 + 1,
    String(d0) + " → " + (await downs()),
  );
  // 连线模式还开着（第二下选中了 Academy DB，再点 Academy API 就是新的起点）
  await q
    .locator(".node.diagramNode", { hasText: "Academy DB" })
    .first()
    .click();
  await q.waitForTimeout(600);
  await q.locator(".connectOffer button", { hasText: "选中" }).first().click();
  await q.waitForTimeout(500);
  check(
    "「选中」打开已有那条关系的详情",
    (await q
      .locator(".diagramDetails input[aria-label='连线标签']")
      .count()) === 1 && (await q.locator(".connectOffer").count()) === 0,
  );
} catch (e) {
  results.push("CRASH " + e.message.split("\n")[0]);
}
console.log(results.join("\n"));
console.log(
  errors.length ? "控制台报错：\n" + errors.join("\n") : "控制台无报错",
);
await browser.close();
process.exit(
  results.some((r) => r.startsWith("FAIL") || r.startsWith("CRASH")) ||
    errors.length
    ? 1
    : 0,
);

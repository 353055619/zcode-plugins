// 架构图的浏览器验收（第 2 轮「编辑与同步的完整性」）：改动立刻落盘，刷新 / 切视图 / 连续跨图编辑 / 撤销 / 导出之间不丢、不错配；
// 恢复原图前先备份、能取回；文件更新后本机修改还在；泳道标题跟改名走，「执行」关系跟卡片摆放走；移出本图不删实体、能重新添加。
// 每一段都用全新的浏览器上下文（自己的 IndexedDB），不碰你平时浏览器里的修改。
// 用法：先起服务 `npm run dev:4a`，再在 atlas-prototype 目录运行 `npm run check:4a:sync`。
// 依赖 atlas-lab 里装的 playwright-core 和系统 Chrome（环境变量 PLAYWRIGHT_CORE / BASE 同 browser-check.mjs）。
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const playwright = process.env.PLAYWRIGHT_CORE ?? new URL("../../atlas-lab/tests/node_modules/playwright-core/index.mjs", import.meta.url).href;
if (!existsSync(new URL(playwright))) {
  console.error("找不到 playwright-core：" + playwright + "；先在 atlas-lab/tests 里 npm install，或用环境变量 PLAYWRIGHT_CORE 指到它的 index.mjs");
  process.exit(2);
}
const { chromium } = await import(playwright);

const here = fileURLToPath(new URL("./public/diagrams/", import.meta.url));
const index = JSON.parse(readFileSync(here + "index.json", "utf8"));
const title = (id) => index.diagrams.find((d) => d.id === id).title;
const skill = fileURLToPath(new URL("../../.agents/skills/diagram-to-atlas/scripts/convert.mjs", import.meta.url));

const results = [];
const check = (name, ok, detail = "") => results.push((ok ? "PASS " : "FAIL ") + name + (detail ? "：" + detail : ""));
const browser = await chromium.launch({ channel: "chrome", headless: true });
let context,
  page,
  errors = [];
// 每段一个全新的上下文：自己的 IndexedDB，从头开始
async function fresh() {
  if (context) await context.close();
  context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
  page = await context.newPage();
  errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("dialog", (d) => d.accept());
}
const base = (process.env.BASE ?? "http://127.0.0.1:5194") + "/?view=diagram&id=";
const open = async (id) => {
  await page.goto(base + id, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
};
// 不等任何保存，直接刷新
const reloadNow = () => page.reload({ waitUntil: "networkidle" });
const settled = () => page.waitForTimeout(600);
// 切图：标签页看得见就点标签，看不见（侧栏打开或窗口窄时换成了下拉）就从下拉选
const tab = async (name) => {
  const button = page.locator(".tabs button", { hasText: name }).first();
  if (await button.isVisible()) await button.click();
  else await page.locator(".tabSelect").selectOption({ label: name });
  await page.waitForTimeout(700);
};
const card = (name) => page.locator(".node.diagramNode", { hasText: name }).first();
const cards = () =>
  page.evaluate(() =>
    [...document.querySelectorAll(".node.diagramNode")].map((n) => ({
      title: n.querySelector("b, strong, .title")?.textContent.trim() ?? "",
      dim: getComputedStyle(n).opacity < 0.9,
    })),
  );
const aside = () => page.evaluate(() => document.querySelector("aside")?.innerText.replace(/\s+/g, " ") ?? "");
const input = () => page.locator(".diagramDetails input.name");
const name = () => input().inputValue();
const status = () => page.locator(".diagramToolbar .count").innerText();
const lanes = () => page.locator(".zone.diagramZone .zoneLabel").allTextContents();
const toolbar = (text) => page.locator(".diagramToolbar button", { hasText: text });
// 选中一张卡片；已经选中时再点会取消，所以先看侧栏
const select = async (title) => {
  for (let i = 0; i < 3; i++) {
    if ((await input().count()) && (await name()) === title) return true;
    await card(title).click();
    await page.waitForTimeout(400);
  }
  return (await input().count()) > 0 && (await name()) === title;
};
const rename = async (from, to) => {
  await select(from);
  await input().fill(to);
};
// 本机存档（IndexedDB）里现在有什么
const stored = () =>
  page.evaluate(
    () =>
      new Promise((ok) => {
        const req = indexedDB.open("atlas-graph");
        req.onsuccess = () => {
          const db = req.result,
            names = [...db.objectStoreNames],
            out = {};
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
            r.onerror = () => {
              if (!--left) {
                db.close();
                ok(out);
              }
            };
          }
        };
        req.onerror = () => ok({ error: String(req.error) });
      }),
  );
const named = (db, name) => !!db.graph?.[0]?.graph?.nodes?.some((n) => n.name === name);
const section = (text, from, to) => text.slice(text.indexOf(from), text.indexOf(to));

try {
  // 1. 改完立刻刷新
  await fresh();
  await open("ict-process");
  await rename("Academy API", "Academy API 甲");
  await reloadNow();
  await settled();
  check("改完立刻刷新：名称还在", await select("Academy API 甲"), await name());
  check("状态：有本地修改", (await status()).includes("有本地修改"), await status());
  let db = await stored();
  check("本机存档里有网和这张图的布局", named(db, "Academy API 甲") && db.views?.some((v) => v.id === "ict-process"), Object.keys(db).join(","));

  // 2. 改完立刻切图，再刷新：别的图的泳道标题跟着变（S4 自己的叫法「学院应用 · API」让位，改回来叫法也回来）
  await fresh();
  await open("ict-process");
  await rename("Academy API", "Academy API 乙");
  await tab(title("journey-s3"));
  await reloadNow();
  await settled();
  await tab(title("journey-s3"));
  check("切走后刷新：S3 泳道标题是新名称", (await lanes()).includes("Academy API 乙"), (await lanes()).join(" | "));
  await tab(title("journey-s4"));
  check("S4 自己的叫法让位给新名称", (await lanes()).includes("Academy API 乙") && !(await lanes()).includes("学院应用 · API"), (await lanes()).join(" | "));
  await tab(title("ict-process"));
  await rename("Academy API 乙", "Academy API");
  await tab(title("journey-s4"));
  check("改回原名，S4 的叫法回来", (await lanes()).includes("学院应用 · API"), (await lanes()).join(" | "));

  // 3. 快速连续跨图编辑：每张图改完立刻切下一张，最后刷新
  await fresh();
  await open("ict-process");
  await rename("Academy API", "接口甲");
  await tab(title("ict-deployment"));
  await rename("Academy Admin", "管理甲");
  await tab(title("ict-development"));
  await rename("版本化契约包", "契约甲");
  await reloadNow();
  await settled();
  await tab(title("ict-process"));
  check("刷新后进程视图：接口甲", await select("接口甲"), await name());
  await tab(title("ict-deployment"));
  check("刷新后部署视图：管理甲", await select("管理甲"), await name());
  await tab(title("ict-development"));
  check("刷新后开发视图：契约甲", await select("契约甲"), await name());
  db = await stored();
  check(
    "本机存档：网里三个新名称都在，三张图的布局各一份",
    ["接口甲", "管理甲", "契约甲"].every((n) => named(db, n)) && ["ict-process", "ict-deployment", "ict-development"].every((id) => db.views.some((v) => v.id === id)),
    Object.keys(db).join(",") + " · views " + db.views?.map((v) => v.id).join("/"),
  );

  // 4. 撤销后刷新：留下的是撤销后的
  await fresh();
  await open("ict-process");
  await rename("Academy API", "撤销测试");
  await page.waitForTimeout(200);
  await page.locator(".diagramToolbar button[aria-label='撤销']").click();
  await page.waitForTimeout(200);
  await reloadNow();
  await settled();
  check("撤销后刷新：名称回到原样", (await select("Academy API")) && !(await cards()).some((c) => c.title === "撤销测试"), await name());

  // 5. 改完立刻导出：整包里有最后一笔；交回转换脚本零错误写回
  await fresh();
  await open("ict-process");
  await rename("Academy API", "导出测试");
  const [download] = await Promise.all([page.waitForEvent("download"), toolbar("导出").click()]);
  const bundlePath = join(tmpdir(), "atlas-browser-check-bundle.json");
  await download.saveAs(bundlePath);
  const bundle = JSON.parse(readFileSync(bundlePath, "utf8"));
  check("改完立刻导出：整包里是最后一笔", bundle.graph.nodes.find((n) => n.id === "academy-api")?.name === "导出测试" && !!bundle.views["ict-process"], Object.keys(bundle.views).join(","));
  if (existsSync(skill)) {
    const dir = mkdtempSync(join(tmpdir(), "atlas-apply-"));
    try {
      cpSync(here, dir, { recursive: true });
      const out = execFileSync("node", [skill, "--apply-bundle", bundlePath, "--out", dir], { encoding: "utf8" });
      const back = JSON.parse(readFileSync(join(dir, "graph.json"), "utf8"));
      check("整包交回 --apply-bundle：零错误写回", back.nodes.find((n) => n.id === "academy-api")?.name === "导出测试" && !out.includes("数据有问题"), out.split("\n")[0]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  } else results.push("SKIP 整包写回：找不到转换脚本 " + skill);

  // 6. 恢复原图 → 取回本机修改（刷新之后再恢复也行）
  await fresh();
  await open("ict-process");
  await rename("Academy API", "要找回的改名");
  await page.waitForTimeout(300);
  await reloadNow();
  await settled();
  check("刷新后本机修改还在", await select("要找回的改名"), await name());
  await toolbar("恢复原图").click();
  await page.waitForTimeout(800);
  check("恢复原图：回到文件里的名称", (await select("Academy API")) && !(await cards()).some((c) => c.title === "要找回的改名"), await name());
  check("出现「取回本机修改」", (await toolbar("取回本机修改").count()) === 1);
  db = await stored();
  check("清掉之前存了一份备份，本机存档已清空", named({ graph: db.backup }, "要找回的改名") && !db.graph?.length && !db.views?.length, Object.keys(db).join(","));
  await toolbar("取回本机修改").click();
  await page.waitForTimeout(800);
  check("取回本机修改：改名回来了", await select("要找回的改名"), await name());
  check("取回后「取回」按钮消失", (await toolbar("取回本机修改").count()) === 0);

  // 7. 文件更新了（比如同事重新转换了图）：本机修改照常显示并提示；恢复原图载入新文件，本机修改还能取回
  await fresh();
  await open("ict-process");
  await rename("Academy API", "本机改名");
  await page.waitForTimeout(300);
  const graphFile = JSON.parse(readFileSync(here + "graph.json", "utf8"));
  await page.route("**/diagrams/graph.json", (route) => route.fulfill({ json: { ...graphFile, revision: "new-file" } }));
  await reloadNow();
  await settled();
  check("文件更新后本机修改还在", await select("本机改名"), await name());
  check("提示文件已更新", (await status()).includes("文件已更新"), await status());
  await toolbar("恢复原图").click();
  await page.waitForTimeout(800);
  check("恢复原图载入新文件", await select("Academy API"), await name());
  await toolbar("取回本机修改").click();
  await page.waitForTimeout(800);
  check("本机修改取得回", await select("本机改名"), await name());
  await page.unroute("**/diagrams/graph.json");

  // 8. 泳道里谁执行，看卡片摆在哪：S3 的「创建教学班级」
  await fresh();
  await open("journey-s3");
  check("选中创建教学班级", await select("创建教学班级"), await name());
  let text = await aside();
  check("原来由 Academy API 执行", /← Academy API · 执行/.test(text), section(text, "其他关系", "连接到"));
  const zone = page.locator(".diagramDetails label", { hasText: "分区" }).locator("select");
  check("分区下拉显示所在泳道", (await zone.locator("option:checked").innerText()) === "Academy API", await zone.locator("option:checked").innerText());
  await zone.selectOption("lane-1");
  await page.waitForTimeout(400);
  text = await aside();
  check("改到学院前端泳道：执行关系改从学院前端出发，只剩一条", /← 学院前端 · 执行/.test(text) && !/Academy API · 执行/.test(text), section(text, "其他关系", "连接到"));
  await page.locator("aside .chips button", { hasText: "学院前端 · 执行" }).first().click();
  await page.waitForTimeout(400);
  text = await aside();
  check("关系详情说明它由摆放决定，没有删除按钮", /由卡片所在的分区决定/.test(text) && !(await page.locator("aside button", { hasText: "删除关系" }).count()), text.slice(0, 120));
  await reloadNow();
  await settled();
  check("刷新后还是学院前端执行", (await select("创建教学班级")) && /← 学院前端 · 执行/.test(await aside()));
  await zone.selectOption("");
  await page.waitForTimeout(400);
  check("挪出泳道：执行关系没了", !/· 执行/.test(await aside()), section(await aside(), "其他关系", "连接到"));

  // 9. 新建实体、连线、移出本图：实体和关系留在网里，能重新添加、把线画回来；删除实体才彻底删
  await fresh();
  await open("ict-process");
  await toolbar("新建").click();
  await page.waitForTimeout(500);
  check("新建的卡片出现并选中", (await name()) === "新节点", await name());
  await input().fill("验收新实体");
  await page.waitForTimeout(200);
  await toolbar("连线").click();
  await page.waitForTimeout(200);
  await card("验收新实体").click();
  await page.waitForTimeout(200);
  await card("Academy API").click();
  await page.waitForTimeout(400);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  await select("验收新实体");
  text = await aside();
  check("连了一条线：新实体的下游有 Academy API（画在本图）", /下游 1 Academy API/.test(text), section(text, "上游", "连接到"));
  await page.locator(".diagramDetails .row button", { hasText: "移出本图" }).click();
  await page.waitForTimeout(400);
  check("移出本图：卡片没了", !(await page.locator(".node.diagramNode", { hasText: "验收新实体" }).count()));
  await toolbar("添加已有").click();
  await page.locator(".diagramToolbar input[aria-label='搜索实体…']").fill("验收新实体");
  await page.waitForTimeout(300);
  check("「添加已有」里能找到它：实体还在网里", (await page.locator(".diagramToolbar .chips button", { hasText: "验收新实体" }).count()) === 1);
  await page.locator(".diagramToolbar .chips button", { hasText: "验收新实体" }).click();
  await page.waitForTimeout(500);
  text = await aside();
  check("重新添加：卡片回来，关系还在（本图未画）", /→ Academy API/.test(text) && /本图未画 1/.test(text), section(text, "上游", "连接到"));
  // 「本图未画」里的关系：点名字是跳到对方，旁边的小笔才进关系详情
  await page.locator("aside .elsewhere", { hasText: "→ Academy API" }).locator("button.icon").click();
  await page.waitForTimeout(300);
  await page.locator("aside button", { hasText: "画到本图" }).click();
  await page.waitForTimeout(400);
  await select("验收新实体");
  text = await aside();
  check("画到本图：线回来了", /下游 1 Academy API/.test(text) && !/本图未画 1/.test(text), section(text, "上游", "连接到"));
  await reloadNow();
  await settled();
  check("刷新后实体和线都在", (await select("验收新实体")) && /下游 1 Academy API/.test(await aside()));
  await page.locator(".diagramDetails .row button", { hasText: "删除实体" }).click();
  await page.locator(".diagramDetails .warn button", { hasText: "确认" }).click();
  await page.waitForTimeout(400);
  await toolbar("添加已有").click();
  await page.locator(".diagramToolbar input[aria-label='搜索实体…']").fill("验收新实体");
  await page.waitForTimeout(300);
  check("删除实体：网里也没了", (await page.locator(".diagramToolbar .chips", { hasText: "无匹配" }).count()) === 1);
} catch (e) {
  results.push("CRASH " + e.message.split("\n")[0] + " · 侧栏 " + (await aside()).slice(0, 300));
  if (page) await page.screenshot({ path: join(tmpdir(), "atlas-browser-check-sync-crash.png") }).catch(() => {});
}
console.log(results.join("\n"));
console.log(errors.length ? "控制台报错：\n" + errors.join("\n") : "控制台无报错");
await browser.close();
process.exit(results.some((r) => r.startsWith("FAIL") || r.startsWith("CRASH")) || errors.length ? 1 : 0);

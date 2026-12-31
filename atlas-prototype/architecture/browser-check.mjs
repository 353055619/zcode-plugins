// 架构图的浏览器验收（第 1 轮「唯一实体与关系」）：场景索引→阶段→步骤→服务→部署/数据的追溯，文案按视图保留，
// 改名 / 删除 / 撤销跨图生效，关系详情显示依据，代码仓是绑定了实体的分区。
// 用法：先起服务 `npm run dev:4a`，再在 atlas-prototype 目录运行 `npm run check:4a:browser`。
// 依赖 atlas-lab 里装的 playwright-core 和系统 Chrome；装在别处时用环境变量 PLAYWRIGHT_CORE 指到它的 index.mjs，BASE 换服务地址。
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const playwright = process.env.PLAYWRIGHT_CORE ?? new URL("../../atlas-lab/tests/node_modules/playwright-core/index.mjs", import.meta.url).href;
if (!existsSync(new URL(playwright))) {
  console.error("找不到 playwright-core：" + playwright + "；先在 atlas-lab/tests 里 npm install，或用环境变量 PLAYWRIGHT_CORE 指到它的 index.mjs");
  process.exit(2);
}
const { chromium } = await import(playwright);

const results = [];
const check = (name, ok, detail = "") => results.push((ok ? "PASS " : "FAIL ") + name + (detail ? "：" + detail : ""));
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
const base = (process.env.BASE ?? "http://127.0.0.1:5194") + "/?view=diagram&id=";
const shot = (name) => join(tmpdir(), name);
const open = async (id) => {
  await page.goto(base + id, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
};
// 切图：标签页看得见就点标签，看不见（侧栏打开或窗口窄时换成了下拉）就从下拉选
const tab = async (name) => {
  const button = page.locator(".tabs button", { hasText: name }).first();
  if (await button.isVisible()) await button.click();
  else await page.locator(".tabSelect").selectOption({ label: name });
  await page.waitForTimeout(900);
};
const card = (name) => page.locator(".node.diagramNode", { hasText: name }).first();
const cards = () =>
  page.evaluate(() =>
    [...document.querySelectorAll(".node.diagramNode")].map((n) => ({
      title: n.querySelector("b, strong, .title")?.textContent.trim() ?? "",
      text: n.textContent.replace(/\s+/g, " ").trim(),
      dim: getComputedStyle(n).opacity < 0.9,
    })),
  );
const aside = () => page.evaluate(() => document.querySelector("aside")?.innerText.replace(/\s+/g, " ") ?? "");
const name = () => page.locator("input.name").inputValue();
// 选中一张卡片；已经选中时再点会取消，所以先看侧栏
const select = async (title) => {
  for (let i = 0; i < 3; i++) {
    if ((await page.locator("input.name").count()) && (await name()) === title) return true;
    await card(title).click();
    await page.waitForTimeout(500);
  }
  return (await page.locator("input.name").count()) > 0 && (await name()) === title;
};
const lit = async () => (await cards()).filter((c) => !c.dim).map((c) => c.title);

try {
  // 1. 场景索引卡有边了：四个阶段按列名连着，参与者也连着
  await open("ict-scenario");
  check("选中 S3 索引卡", await select("S3 教师开班"), await name());
  let text = await aside();
  check(
    "S3 索引卡连到四个阶段（按列名）",
    ["在目录选择课程 · 入口", "选择「我要开班」 · 关键操作", "创建教学班级 · 业务结果", "重试不重复建班 · 验收条件"].every((s) => text.includes(s)),
    text.slice(text.indexOf("上游"), text.indexOf("连接到")),
  );
  check("S3 索引卡连到参与者教师", /教师 · 参与者/.test(text));
  // 点「业务结果」那一格：选中的就是旅程里的同一个实体
  await page.locator("aside .chips button", { hasText: "创建教学班级 · 业务结果" }).first().click();
  await page.waitForTimeout(500);
  check("点业务结果选中「创建教学班级」（同一张图里，不画线）", (await name()) === "创建教学班级" && (await page.evaluate(() => document.querySelectorAll(".label.edgeLabel").length)) === 0, await name());
  text = await aside();
  check("它出现在场景视图和 S3 旅程", /出现在.*场景视图.*S3 教师开班/.test(text), text.match(/出现在[^属]*/)?.[0]);
  check("它的其他关系里有 Academy API 执行、创建教学班级→班级、S3 旅程", /Academy API · 执行/.test(text) && /→ 教学班级 · 创建/.test(text) && /S3 教师开班 \d/.test(text), text.match(/其他关系.*连接到/)?.[0]);
  // 场景卡的说法保留：选择「我要开班」在场景表里的说明是「服务端复核授权」
  await select("选择「我要开班」");
  check("场景图里的卡片保留场景表的说法", (await cards()).some((c) => c.title === "选择「我要开班」" && c.text.includes("服务端复核授权")), JSON.stringify((await cards()).find((c) => c.title === "选择「我要开班」")));

  // 2. 从场景图跳到 S3 旅程：同一张卡，旅程自己的说法
  await page.locator("aside .chips button", { hasText: "S3 教师开班" }).first().click();
  await page.waitForTimeout(900);
  check("跳到 S3 旅程后选中同一个实体", (await name()) === "选择「我要开班」" && (await page.locator(".node.diagramNode.anchor").count()) === 1, "高亮卡片 " + (await page.locator(".node.diagramNode.anchor").count()));
  check("旅程图里的卡片保留旅程的说法", (await cards()).some((c) => c.title === "选择「我要开班」" && c.text.includes("从课程详情发起")), JSON.stringify((await cards()).find((c) => c.title === "选择「我要开班」")));
  // 3. 旅程图里改名：实体变了，场景图的卡片跟着变
  await page.locator(".diagramDetails input.name").fill("点开班");
  await page.waitForTimeout(300);
  await select("创建教学班级");
  text = await aside();
  check("旅程里选中「创建教学班级」：其他关系里有 Academy API 执行、→ 教学班级 · 创建", /Academy API · 执行/.test(text) && /→ 教学班级 · 创建/.test(text), text.slice(text.indexOf("其他关系"), text.indexOf("连接到")));
  // 4. 删除再撤销（同一个视图里）
  await page.locator(".diagramDetails .row button", { hasText: "删除实体" }).click();
  await page.locator(".diagramDetails .warn button", { hasText: "确认" }).click();
  await page.waitForTimeout(400);
  check("删除后旅程图里的卡片没了", !(await cards()).some((c) => c.title === "创建教学班级"));
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(500);
  check("撤销后卡片回来", (await cards()).some((c) => c.title === "创建教学班级"));
  await tab("场景视图");
  check("场景图里的卡片跟着改名", (await cards()).some((c) => c.title === "点开班" && c.text.includes("服务端复核授权")), JSON.stringify((await cards()).find((c) => /点开班|选择「我要开班」/.test(c.title))));
  check("删除并撤销后场景图里的「创建教学班级」还在", (await cards()).some((c) => c.title === "创建教学班级"));

  // 5. 逻辑图：院校申请 → 伙伴系统（声明的关系，带依据）
  await open("ict-logical");
  check("选中院校合作申请", await select("院校合作申请"), await name());
  text = await aside();
  check("侧栏里有「→ 伙伴系统 · 提交」", /→ 伙伴系统 · 提交/.test(text), text.match(/其他关系.*连接到/)?.[0]);
  await page.locator("aside .chips button", { hasText: "→ 伙伴系统 · 提交" }).first().click();
  await page.waitForTimeout(400);
  text = await aside();
  check("关系详情显示依据", /依据：院校合作申请的说明「伙伴系统受理与审核」/.test(text) && /院校合作申请 → 伙伴系统/.test(text), text.slice(0, 160));

  // 6. 开发图：三个代码仓是绑定了实体的分区，构建边从它们出发
  await open("ict-development");
  await select("前端静态包");
  text = await aside();
  check("前端静态包的上游是 academy-web 代码仓 · 构建", /academy-web 代码仓 · 构建/.test(text), text.slice(text.indexOf("上游"), text.indexOf("下游")));
  await page.locator("aside .chips button", { hasText: "academy-web 代码仓 · 构建" }).first().click();
  await page.waitForTimeout(500);
  check("选中代码仓实体", (await name()) === "academy-web 代码仓", await name());
  text = await aside();
  check("代码仓出现在开发视图（分区），包含三个前端模块", /出现在.*开发视图\s*（分区）/.test(text) && /路由与页面 · 包含/.test(text) && /业务模块 · 包含/.test(text) && /接口客户端 · 包含/.test(text), text.slice(text.indexOf("出现在")));
  const lights = await lit();
  check("选中代码仓时亮着的是它的成员和产物", ["路由与页面", "业务模块", "接口客户端", "前端静态包", "版本化契约包"].every((t) => lights.includes(t)) && lights.length <= 6, lights.join(" | "));
  await page.screenshot({ path: shot("atlas-identity-dev.png") });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  await page.screenshot({ path: shot("atlas-identity-dev-plain.png") });
} catch (e) {
  results.push("CRASH " + e.message.split("\n")[0] + " · 侧栏 " + (await aside()).slice(0, 300));
  await page.screenshot({ path: shot("atlas-identity-crash.png") });
  console.log("截图：" + shot("atlas-identity-crash.png"));
}
console.log(results.join("\n"));
console.log(errors.length ? "控制台报错：\n" + errors.join("\n") : "控制台无报错");
await browser.close();
process.exit(results.some((r) => r.startsWith("FAIL") || r.startsWith("CRASH")) || errors.length ? 1 : 0);

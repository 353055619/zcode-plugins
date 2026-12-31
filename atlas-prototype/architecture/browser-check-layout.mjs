// 架构图的浏览器验收（第 3 轮「让这张网好用」）：默认入口和搜索只呈现当前图谱；地址栏同步、刷新 / 前进 / 后退；
// 关系沿端点跳转（含没画在本图上的）；泳道标题可点选；四个宽度下的版式（一行工具栏、缩放不被挡、切图可达、首屏可读）并留截图。
// 每一段都用全新的浏览器上下文，不碰你平时浏览器里的修改。
// 用法：先起服务 `npm run dev:4a`，再在 atlas-prototype 目录运行 `npm run check:4a:layout`。
// 截图存到环境变量 SHOTS 指的目录（默认系统临时目录下的 atlas-4a-shots）。依赖同 browser-check.mjs（atlas-lab 里的 playwright-core + 系统 Chrome）。
import "./node-config.mjs";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
const catalog = JSON.parse(
  readFileSync(new URL("index.json", here), "utf8"),
).diagrams;
const graph = JSON.parse(readFileSync(new URL("graph.json", here), "utf8"));
const shots = process.env.SHOTS ?? join(tmpdir(), "atlas-4a-shots");
mkdirSync(shots, { recursive: true });
const base = (process.env.BASE ?? "http://127.0.0.1:5194") + "/";
const results = [];
const check = (name, ok, detail = "") =>
  results.push((ok ? "PASS " : "FAIL ") + name + (detail ? "：" + detail : ""));
const browser = await chromium.launch({ channel: "chrome", headless: true });
let context,
  page,
  errors = [];
async function fresh(width, height, touch = false) {
  if (context) await context.close();
  context = await browser.newContext({
    viewport: { width, height },
    acceptDownloads: true,
    hasTouch: touch,
  });
  page = await context.newPage();
  errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("dialog", (d) => d.accept());
}
const open = async (query) => {
  await page.goto(base + query, { waitUntil: "networkidle" });
  await page.waitForTimeout(900);
};
const url = () => page.evaluate(() => location.search);
const name = () =>
  page
    .locator(".diagramDetails input.name")
    .inputValue()
    .catch(() => "");
const shot = (label) => page.screenshot({ path: join(shots, label + ".png") });
// 切图：标签页看得见就点标签，看不见（换成了下拉）就从下拉选
const go = async (title) => {
  const tab = page.locator(".tabs button", { hasText: title }).first();
  if (await tab.isVisible()) await tab.click();
  else await page.locator(".tabSelect").selectOption({ label: title });
  await page.waitForTimeout(900);
};
const currentTitle = () =>
  page
    .locator(".crumb strong")
    .innerText()
    .then((s) => s.trim());
// 画在画布上的线有没有真的画出来：沿线取点，看画布像素
const drawnOnCanvas = (viewId, edgeId) => {
  const view = JSON.parse(
    readFileSync(
      new URL(catalog.find((d) => d.id === viewId).file, here),
      "utf8",
    ),
  );
  const e = graph.edges.find((x) => x.id === edgeId);
  const pts = edgePoints({ ...view, graph }, e);
  return page.evaluate(
    ([pts, W]) => {
      const canvas = document.querySelector(".board canvas");
      const r = canvas.getBoundingClientRect();
      const k = canvas.width / r.width;
      const ctx = canvas.getContext("2d");
      let ink = 0;
      for (let i = 1; i < pts.length; i++)
        for (let t = 0; t <= 1; t += 0.02) {
          const x = Math.round(
            (pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t) * (r.width / W) * k,
          );
          const y = Math.round(
            (pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t) * (r.width / W) * k,
          );
          if (ctx.getImageData(x, y, 1, 1).data[3] > 0) ink++;
        }
      return { ink, total: pts.length * 50 };
    },
    [pts, view.size.width],
  );
};

try {
  // ---- 入口和搜索 ----
  await fresh(1440, 900);
  await open("");
  let m = await page.evaluate(() => ({
    cls: document.querySelector(".app").className,
    nav: document.querySelectorAll("nav button").length,
    demo: !!document.querySelector("header .demo, header button.demo"),
    brand: document.querySelector(".brand").textContent.trim(),
    crumb: document.querySelector(".crumb strong").textContent.trim(),
    group: document.querySelector(".crumb .group")?.textContent.trim(),
    title: document.title,
    cards: document.querySelectorAll(".node.diagramNode").length,
  }));
  check(
    "默认入口进入架构图（没有左侧导航、演示、环境切换）",
    m.cls.includes("graph") && m.nav === 0 && !m.demo && m.cards > 0,
    JSON.stringify(m),
  );
  check(
    "顶栏写清项目、分组和当前视图，浏览器标题也跟着视图走",
    m.brand === "ICT 学院" &&
      m.group === "4+1 视图" &&
      m.crumb === "逻辑视图" &&
      m.title === "逻辑视图 · 4+1 视图 · ICT 学院",
    m.brand + " · " + m.group + " › " + m.crumb + " · " + m.title,
  );
  await page.locator(".search input").fill("Academy");
  await page.waitForTimeout(400);
  const found = await page.evaluate(() =>
    [...document.querySelectorAll(".results button")].map(
      (b) => b.querySelector("span")?.firstChild?.textContent?.trim() ?? "",
    ),
  );
  check(
    "搜索只呈现这张网里的实体",
    found.length > 0 &&
      found.every((n) => graph.nodes.some((g) => g.name === n)),
    found.join(" | "),
  );
  await page.locator(".search input").fill("svc");
  await page.waitForTimeout(400);
  check(
    "搜索搜不到旧的演示数据（svc、setw、lab）",
    (await page.evaluate(
      () => document.querySelectorAll(".results button").length,
    )) === 0,
  );
  await shot("entry-1440");
  await open("?view=developer");
  m = await page.evaluate(() => ({
    nav: document.querySelectorAll("nav button").length,
    demo: !!document.querySelector("button.demo"),
  }));
  check(
    "显式旧链接（?view=developer）照常：旧导航和演示都在",
    m.nav >= 5 && m.demo,
    JSON.stringify(m),
  );

  // ---- 地址栏同步、跳转 ----
  await fresh(1440, 900);
  await open("?view=diagram&id=ict-process");
  await page
    .locator(".node.diagramNode", { hasText: "Academy API" })
    .first()
    .click();
  await page.waitForTimeout(500);
  check(
    "选中节点写进地址栏",
    (await url()) === "?view=diagram&id=ict-process&node=academy-api",
    await url(),
  );
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(900);
  check(
    "刷新后还是这张图、这个节点",
    (await name()) === "Academy API",
    await name(),
  );
  await go("部署视图");
  check(
    "切图写进地址栏（这张图里也有它，选中保留）",
    (await url()) === "?view=diagram&id=ict-deployment&node=academy-api",
    await url(),
  );
  await page.goBack();
  await page.waitForTimeout(900);
  check(
    "后退：回到进程视图并选中 Academy API",
    (await name()) === "Academy API" && (await url()).includes("ict-process"),
    (await name()) + " " + (await url()),
  );
  await page.goForward();
  await page.waitForTimeout(900);
  check(
    "前进：又到部署视图",
    (await url()).includes("ict-deployment") &&
      (await currentTitle()) === "部署视图",
    await url(),
  );
  await page.locator(".search input").fill("伙伴系统");
  await page.waitForTimeout(400);
  await page
    .locator(".results button", { hasText: /^伙伴系统/ })
    .first()
    .click();
  await page.waitForTimeout(900);
  check(
    "搜索跳转：地址栏是伙伴系统所在的视图 + 伙伴系统",
    (await url()) === "?view=diagram&id=ict-deployment&node=partner-system",
    await url(),
  );
  await page
    .locator("aside .chips button", { hasText: "部署视图" })
    .first()
    .click();
  await page.waitForTimeout(900);
  check(
    "侧栏「出现在」跳转：地址栏同步",
    (await url()) === "?view=diagram&id=ict-deployment&node=partner-system",
    await url(),
  );
  await open("?view=diagram&id=ict-logical");
  await page
    .locator(".node.diagramNode", { hasText: "院校合作申请" })
    .first()
    .click();
  await page.waitForTimeout(500);
  await page
    .locator("aside .elsewhere", { hasText: "→ 伙伴系统 · 提交" })
    .locator("button.icon")
    .click();
  await page.waitForTimeout(500);
  const ends = await page.locator(".diagramDetails .path .end").allInnerTexts();
  check(
    "关系详情：两端是按钮，标出所在的图（没画在本图上的关系也能走）",
    ends.length === 2 && /伙伴系统/.test(ends[1]) && /部署视图/.test(ends[1]),
    JSON.stringify(ends),
  );
  await shot("edge-ends-1440");
  await page.locator(".diagramDetails .path .end").nth(1).click();
  await page.waitForTimeout(900);
  check(
    "点关系的终点：跳到伙伴系统所在的图并选中",
    (await name()) === "伙伴系统" &&
      (await url()).includes("node=partner-system"),
    await url(),
  );
  await open("?view=diagram&id=ict-scenario");
  await page
    .locator(".node.diagramNode", { hasText: "S3 教师开班" })
    .first()
    .click();
  await page.waitForTimeout(500);
  const links = await page
    .locator(".diagramDetails button.jump")
    .allInnerTexts();
  check(
    "场景索引卡有「打开旅程图 S3」（沿关系找）",
    links.length === 1 && /打开旅程图 S3/.test(links[0]),
    JSON.stringify(links),
  );
  await page.locator(".diagramDetails button.jump").first().click();
  await page.waitForTimeout(900);
  check(
    "点它到 S3 旅程（地址栏同步）",
    (await url()) === "?view=diagram&id=journey-s3",
    await url(),
  );
  await page.locator(".diagramToolbar button", { hasText: "场景视图" }).click();
  await page.waitForTimeout(900);
  check(
    "旅程 → 场景视图：选中的是 S3 索引卡",
    (await name()) === "S3 教师开班" && (await url()).includes("node=S3-index"),
    await name(),
  );
  await open("?view=diagram&id=ict-scenario&node=s3-create");
  check(
    "场景里的步骤卡直接打开：选中创建教学班级",
    (await name()) === "创建教学班级",
    await name(),
  );
  await page.locator(".diagramDetails button.jump").first().click();
  await page.waitForTimeout(900);
  check(
    "跳到 S3 并选中同一个步骤",
    (await name()) === "创建教学班级" &&
      (await url()).includes("node=s3-create"),
    await url(),
  );
  await open("?view=diagram&id=ict-logical&node=partner-system");
  check(
    "地址栏指的实体不在这张图里：不选中，地址栏也对齐",
    (await page.locator(".diagramDetails").count()) === 0 &&
      (await url()) === "?view=diagram&id=ict-logical",
    await url(),
  );
  await open(
    "?view=diagram&id=journey-s3&edge=journey-s3%3Aarrow-s3-verify--s3-create",
  );
  check(
    "地址栏指的关系：打开就选中这条线",
    (await page.locator(".diagramDetails .path").count()) === 1,
    await page
      .locator(".diagramDetails .path")
      .innerText()
      .catch(() => ""),
  );
  // 泳道标题点选
  await open("?view=diagram&id=journey-s3");
  await page
    .locator("button.zoneLabel, button.zoneTitle", { hasText: "Academy API" })
    .first()
    .click();
  await page.waitForTimeout(500);
  check(
    "点泳道标题：选中 Academy API 实体",
    (await name()) === "Academy API" &&
      (await url()).includes("node=academy-api"),
    await url(),
  );
  const lit = await page.evaluate(() =>
    [...document.querySelectorAll(".node.diagramNode")]
      .filter((n) => getComputedStyle(n).opacity >= 0.9)
      .map((n) => n.querySelector("b, strong, .title")?.textContent.trim()),
  );
  check(
    "选中泳道实体：亮着的是它执行的步骤",
    lit.length >= 2 && lit.every((t) => /复核|创建|重试|拒绝/.test(t)),
    JSON.stringify(lit),
  );
  // 开发图：三条构建边真的画出来了（从代码仓分区框出发），分区标题能点
  await open("?view=diagram&id=ict-development");
  for (const i of [0, 1, 2]) {
    const d = await drawnOnCanvas(
      "ict-development",
      "ict-development:build-" + i,
    );
    check(
      "开发图第 " + (i + 1) + " 条构建边画出来了",
      d.ink > d.total * 0.3,
      "线上取样 " + d.total + " 点，" + d.ink + " 点有墨",
    );
  }
  await page
    .locator("button.zoneLabel, button.zoneTitle", { hasText: "academy-web" })
    .first()
    .click();
  await page.waitForTimeout(500);
  check(
    "点代码仓分区标题：选中 academy-web 代码仓",
    (await name()) === "academy-web 代码仓",
    await name(),
  );
  await shot("development-1440");

  // ---- 四个宽度的版式 ----
  for (const [width, height] of [
    [1440, 900],
    [1280, 720],
    [840, 900],
    [390, 844],
  ]) {
    // 手机宽度按触屏走（连点两下放大）
    await fresh(width, height, width < 500);
    for (const id of [
      "ict-logical",
      "ict-process",
      "journey-s5",
      "ict-development",
    ]) {
      await open("?view=diagram&id=" + id);
      const l = await page.evaluate(() => {
        const box = (sel) =>
          document.querySelector(sel)?.getBoundingClientRect();
        const zoom = box(".zoom"),
          toolbar = document.querySelector(".diagramToolbar");
        const tb = toolbar?.getBoundingClientRect();
        const tbRows = toolbar
          ? new Set(
              [...toolbar.querySelectorAll("button")].map((b) =>
                Math.round(b.getBoundingClientRect().top / 8),
              ),
            ).size
          : 0;
        const center = (r) =>
          document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        const card = document.querySelector(".node.diagramNode");
        const cr = card?.getBoundingClientRect();
        return {
          overflow: document.documentElement.scrollWidth - innerWidth,
          zoomVisible:
            !!zoom && zoom.width > 0 && !!center(zoom)?.closest(".zoom"),
          toolbarRows: tbRows,
          toolbarH: tb?.height,
          toolbarW: tb?.width,
          toolbarIn: !!tb && tb.right <= innerWidth + 1,
          // 工具栏右端没有被切掉：内容都在盒子里（窄屏时换行）
          toolbarCut: toolbar ? toolbar.scrollWidth - toolbar.clientWidth : 0,
          // 整张图都在画布里：每张卡片都在画布范围内
          board: box(".board"),
          switcher:
            !!document.querySelector(".tabSelect")?.getBoundingClientRect()
              .width ||
            (getComputedStyle(document.querySelector(".tabs")).visibility !==
              "hidden" &&
              !!document
                .querySelector(".tabs .selected")
                ?.getBoundingClientRect().width),
          cardLeft: cr?.left,
          cardRight: cr?.right,
          cardW: cr?.width,
          cards: document.querySelectorAll(".node.diagramNode").length,
        };
      });
      const card = await page.evaluate(() => {
        const c = document.querySelector(".node.diagramNode");
        return c
          ? {
              cssW: parseFloat(getComputedStyle(c).width),
              rectW: c.getBoundingClientRect().width,
              font: parseFloat(
                getComputedStyle(c.querySelector("b, strong, .title") ?? c)
                  .fontSize,
              ),
            }
          : null;
      });
      const screenFont = card
        ? Math.round(((card.font * card.rectW) / card.cssW) * 10) / 10
        : 0;
      // 整张图在画布里：所有卡片都在画布范围内，页脚说明（最后一条说明文字）也在
      const inside = await page.evaluate(() => {
        const b = document.querySelector(".board").getBoundingClientRect();
        const els = [
          ...document.querySelectorAll(".node.diagramNode, .label.note"),
        ];
        const out = els.filter((el) => {
          const r = el.getBoundingClientRect();
          return (
            r.left < b.left - 1 ||
            r.right > b.right + 1 ||
            r.top < b.top - 1 ||
            r.bottom > b.bottom + 1
          );
        });
        return {
          total: els.length,
          out: out.length,
          pct: document
            .querySelector(".zoom button:nth-child(2)")
            ?.textContent.trim(),
        };
      });
      check(
        width + " 宽 " + id + "：页面不横向溢出",
        l.overflow <= 0,
        "溢出 " + l.overflow + "px",
      );
      check(
        width + " 宽 " + id + "：工具栏右端不切、缩放看得见点得着",
        l.toolbarIn && l.toolbarCut <= 1 && l.toolbarH <= 100 && l.zoomVisible,
        "行数 " +
          l.toolbarRows +
          " · 高 " +
          l.toolbarH +
          " · 切掉 " +
          l.toolbarCut +
          "px · 缩放 " +
          l.zoomVisible,
      );
      check(
        width +
          " 宽 " +
          id +
          "：适应画布 = 整张图（卡片和说明）都在画布里，缩放写的是真实比例",
        inside.out === 0 && inside.total > 0 && /^\d+%$/.test(inside.pct),
        inside.total + " 个元素，出界 " + inside.out + " · " + inside.pct,
      );
      if (width >= 840)
        check(
          width + " 宽 " + id + "：首屏卡片标题看得清（字 ≥ 11px）",
          screenFont >= 11 && l.cards > 0,
          "字 " + screenFont + "px",
        );
      else {
        // 手机上整张图只是个缩影；像真机那样连点两下一张卡片（触屏）放大到看得清
        const box = await page
          .locator(".node.diagramNode")
          .first()
          .boundingBox();
        await page.touchscreen.tap(
          box.x + box.width / 2,
          box.y + box.height / 2,
        );
        await page.waitForTimeout(120);
        await page.touchscreen.tap(
          box.x + box.width / 2,
          box.y + box.height / 2,
        );
        await page.waitForTimeout(500);
        const zoomed = await page.evaluate(() => {
          const c = document.querySelector(".node.diagramNode");
          const f =
            (parseFloat(getComputedStyle(c.querySelector("b")).fontSize) *
              c.getBoundingClientRect().width) /
            parseFloat(getComputedStyle(c).width);
          return {
            font: Math.round(f * 10) / 10,
            back: !!document
              .querySelector(".zoom button.back")
              ?.getBoundingClientRect().width,
            pct: document
              .querySelector(".zoom button:nth-child(2)")
              ?.textContent.trim(),
          };
        });
        await shot(width + "-" + id + "-zoomed");
        await page.locator(".zoom button.back").click();
        await page.waitForTimeout(500);
        const back = await page.evaluate(() =>
          document
            .querySelector(".zoom button:nth-child(2)")
            ?.textContent.trim(),
        );
        check(
          width +
            " 宽 " +
            id +
            "：双击卡片放大到看得清、有「返回全图」，点了回到整张图",
          zoomed.font >= 11 && zoomed.back && back === inside.pct,
          "放大后字 " + zoomed.font + "px · " + zoomed.pct + " → " + back,
        );
      }
      check(width + " 宽 " + id + "：切图控件可用", !!l.switcher);
      await shot(width + "-" + id);
    }
    // 十张图都能切到；打开侧栏后照样能切
    await open("?view=diagram&id=journey-s5");
    let reached = 0;
    for (const d of catalog) {
      await go(d.title);
      if ((await currentTitle()) === d.title) reached++;
    }
    check(
      width + " 宽：十张图都能切到",
      reached === catalog.length,
      reached + "/" + catalog.length,
    );
    await go("S5 身份查询超时");
    await page.locator(".node.diagramNode").nth(1).click();
    await page.waitForTimeout(600);
    await shot(width + "-journey-s5-aside");
    await go("逻辑视图");
    check(
      width + " 宽：打开侧栏后还能切图",
      (await currentTitle()) === "逻辑视图" &&
        (await page.locator("aside").count()) >= 0,
      await currentTitle(),
    );
  }
} catch (e) {
  results.push("CRASH " + e.message.split("\n")[0]);
  if (page) await shot("crash").catch(() => {});
}
console.log(results.join("\n"));
console.log("截图：" + shots);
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

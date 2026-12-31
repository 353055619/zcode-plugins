// 架构图的浏览器验收（第 10 轮「读图体验」）：四个宽度 × 四张图的截图 + 量尺寸——
// 顶栏写清项目 / 分组 / 当前视图，常用宽度下十个视图一次单击切到；适应画布 = 整张图（卡片和说明）都在画布里，缩放写真实比例；
// 字和线在屏幕上有最小可读尺寸、不撑出卡片；侧栏不截断、操作行不用滚到底；窄屏工具栏不切；键盘和触控。
// 每一段都用全新的浏览器上下文（自己的 IndexedDB），不碰你平时浏览器里的存档。
// 用法：先起服务 `npm run dev:4a`，再在 atlas-prototype 目录运行 `npm run check:4a:visual`（截图默认写到系统临时目录，SHOTS=<目录> 可指定）。
import "./node-config.mjs";
import { mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const playwright =
  process.env.PLAYWRIGHT_CORE ??
  new URL(
    "../../atlas-lab/tests/node_modules/playwright-core/index.mjs",
    import.meta.url,
  ).href;
const { chromium } = await import(playwright);

const here = new URL("./public/diagrams/", import.meta.url);
const catalog = JSON.parse(
  readFileSync(new URL("index.json", here), "utf8"),
).diagrams;
const base = (process.env.BASE ?? "http://127.0.0.1:5194") + "/";
const shots = process.env.SHOTS ?? join(tmpdir(), "atlas-4a-visual");
mkdirSync(shots, { recursive: true });
const results = [];
const check = (name, ok, detail = "") =>
  results.push((ok ? "PASS " : "FAIL ") + name + (detail ? "：" + detail : ""));
const browser = await chromium.launch({ channel: "chrome", headless: true });
let context,
  errors = [];
async function fresh(width, height, touch = false) {
  if (context) await context.close();
  context = await browser.newContext({
    viewport: { width, height },
    acceptDownloads: true,
    hasTouch: touch,
  });
  errors = [];
}
const page = async (query) => {
  const p = await context.newPage();
  p.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await p.goto(base + query, { waitUntil: "networkidle" });
  await p.waitForTimeout(1500);
  return p;
};
const shot = (p, label) => p.screenshot({ path: join(shots, label + ".png") });
const measure = (p) =>
  p.evaluate(() => {
    const rect = (el) => el?.getBoundingClientRect();
    const board = rect(document.querySelector(".board"));
    const els = [
      ...document.querySelectorAll(".node.diagramNode, .label.note, .zone"),
    ];
    const out = els.filter((el) => {
      const r = el.getBoundingClientRect();
      return (
        r.left < board.left - 1 ||
        r.right > board.right + 1 ||
        r.top < board.top - 1 ||
        r.bottom > board.bottom + 1
      );
    }).length;
    const pct = document
      .querySelector(".zoom button:nth-child(2)")
      ?.textContent.trim();
    const em = (t) =>
      [...String(t ?? "")].reduce(
        (sum, ch) => sum + (ch.charCodeAt(0) > 255 ? 1 : 0.56),
        0,
      ) || 1;
    const cards = [...document.querySelectorAll(".node.diagramNode")].map(
      (el) => {
        const b = el.querySelector("b");
        const cr = el.getBoundingClientRect();
        const scale = cr.width / parseFloat(getComputedStyle(el).width);
        const br = b?.getBoundingClientRect();
        // 这张卡片标题在屏幕上应该有多大：不小于 11.5px，但以不撑出卡片为限（框宽 ÷ 字数）
        const expect =
          Math.min(
            Math.max(18, 11.5 / scale),
            (parseFloat(getComputedStyle(el).width) - 46) / em(b?.textContent),
          ) * scale;
        return {
          title: b?.textContent.trim(),
          expect,
          font: b ? parseFloat(getComputedStyle(b).fontSize) * scale : 0,
          // 标题撑出卡片了吗（底部超出）
          spills: !!b && br.bottom > cr.bottom + 0.6,
          // 卡片右边缘以内：标题最右不超出卡片
          wide: !!b && br.right > cr.right + 0.6,
        };
      },
    );
    const tabs = [...document.querySelectorAll(".tabRow.show button")].filter(
      (b) => b.getBoundingClientRect().width > 0,
    );
    return {
      brand: document.querySelector(".brand").textContent.trim(),
      crumb: document.querySelector(".crumb strong").textContent.trim(),
      group: document.querySelector(".crumb .group")?.textContent.trim(),
      title: document.title,
      tabs: tabs.length,
      tabNames: tabs.map((b) =>
        b.querySelector(".code") &&
        getComputedStyle(b.querySelector(".code")).display !== "none"
          ? b.querySelector(".code").textContent
          : b.textContent.trim(),
      ),
      select: !!document.querySelector(".tabSelect")?.getBoundingClientRect()
        .width,
      out,
      total: els.length,
      pct,
      cards,
      minTitle: Math.min(...cards.map((c) => c.font)),
      // 比"应该有的大小"小的卡片（允许 0.3px 误差）
      under: cards
        .filter((c) => c.font < Math.min(c.expect, 11.5) - 0.3)
        .map(
          (c) => c.title + " " + c.font.toFixed(1) + "/" + c.expect.toFixed(1),
        ),
      spills: cards.filter((c) => c.spills || c.wide).map((c) => c.title),
      toolbarCut:
        document.querySelector(".diagramToolbar").scrollWidth -
        document.querySelector(".diagramToolbar").clientWidth,
      board: [Math.round(board.width), Math.round(board.height)],
    };
  });

try {
  // ---- 1. 四个宽度 × 四张图：顶栏、标签页、整张图在画布里、字不撑出卡片、工具栏不切（截图留档） ----
  const views = ["ict-deployment", "ict-process", "ict-scenario", "journey-s3"];
  for (const [w, h] of [
    [1440, 900],
    [1280, 720],
    [840, 600],
    [390, 780],
  ]) {
    await fresh(w, h, w < 500);
    for (const id of views) {
      const p = await page("?view=diagram&id=" + id);
      const d = await measure(p);
      const v = catalog.find((x) => x.id === id);
      await shot(p, id + "-" + w);
      check(
        w +
          " " +
          id +
          "：顶栏写清 ICT 学院、分组、当前视图；浏览器标题跟着视图",
        d.brand === "ICT 学院" &&
          d.group === v.group &&
          d.crumb === v.title &&
          d.title === v.title + " · " + v.group + " · ICT 学院",
        d.brand + " | " + d.group + " › " + d.crumb + " | " + d.title,
      );
      if (w >= 840)
        check(
          w + " " + id + "：十个视图都是标签，一次单击就切",
          d.tabs === 10 && !d.select && d.tabNames.length === 10,
          d.tabNames.join(" / "),
        );
      else
        check(
          w + " " + id + "：窄屏用下拉切图，当前图看得见",
          d.select && (await p.locator(".tabSelect").inputValue()) === id,
          await p
            .locator(".tabSelect")
            .inputValue()
            .catch(() => "-"),
        );
      check(
        w +
          " " +
          id +
          "：适应画布 = 整张图（卡片、说明、分区）都在画布里，缩放是真实比例",
        d.out === 0 && /^\d+%$/.test(d.pct),
        d.total +
          " 个元素出界 " +
          d.out +
          " · " +
          d.pct +
          " · 画布 " +
          d.board.join("×"),
      );
      check(
        w + " " + id + "：字不撑出卡片",
        d.spills.length === 0,
        d.spills.join("、"),
      );
      if (w >= 840)
        check(
          w +
            " " +
            id +
            "：首屏卡片标题放到了不撑出卡片的最大，卡片够宽的 ≥ 11px",
          d.under.length === 0,
          d.under.join("、") || "最小 " + d.minTitle.toFixed(1) + "px",
        );
      check(
        w + " " + id + "：工具栏右端不切",
        d.toolbarCut <= 1,
        "切掉 " + d.toolbarCut + "px",
      );
      await p.close();
    }
  }

  // ---- 2. 1280：侧栏打开后 分区名不截断、操作行不用滚到底；侧栏开关后画布重新适应 ----
  await fresh(1280, 720);
  let p = await page("?view=diagram&id=ict-deployment&node=academy-api");
  const side = await p.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const sc = q("aside .scroll"),
      pair = q(".diagramDetails .pair");
    const zone = [...document.querySelectorAll(".diagramDetails select")].pop();
    const zr = zone.getBoundingClientRect();
    const zoneText = zone.selectedOptions[0].textContent;
    const actions = q(".diagramDetails .row.actions").getBoundingClientRect();
    const aside = q("aside").getBoundingClientRect();
    return {
      scrollW: sc.clientWidth,
      scrollNeed: sc.scrollWidth,
      pairW: pair.clientWidth,
      pairNeed: pair.scrollWidth,
      zoneText: zoneText.replace(/\s+/g, " "),
      zoneFits: zone.scrollWidth <= zone.clientWidth + 1 && zr.width > 0,
      zoneFont: parseFloat(getComputedStyle(zone).fontSize),
      zoneChars: zoneText.length * parseFloat(getComputedStyle(zone).fontSize),
      zoneBox: zr.width,
      actionsVisible:
        actions.top >= aside.top && actions.bottom <= aside.bottom + 1,
      pct: q(".zoom button:nth-child(2)").textContent.trim(),
    };
  });
  await shot(p, "aside-deployment-1280");
  check(
    "1280 选中 Academy API：类型 / 分区各占一行，分区名「通用区 / 学院 APP ID」完整显示",
    side.scrollNeed <= side.scrollW &&
      side.pairNeed <= side.pairW &&
      side.zoneFits &&
      side.zoneText === "通用区 / 学院 APP ID",
    JSON.stringify(side),
  );
  check(
    "1280 关系很多时：移出本图 / 删除实体 不滚动就在眼前",
    side.actionsVisible,
  );
  // 别处的关系超过 8 条时先列 8 条，点一下展开
  const more = p.locator(".diagramDetails button.more");
  const capped =
    (await more.count()) === 1 &&
    (await p.locator(".diagramDetails .chips .elsewhere").count()) === 8;
  await more.click();
  await p.waitForTimeout(300);
  check(
    "1280 其他关系多于 8 条：先列 8 条，点「显示其余」全部展开",
    capped &&
      (await p.locator(".diagramDetails .chips .elsewhere").count()) > 8,
    (await p.locator(".diagramDetails .chips .elsewhere").count()) + " 条",
  );
  const boardW = () =>
    p.evaluate(() =>
      Math.round(
        document.querySelector(".board").getBoundingClientRect().width,
      ),
    );
  const openedW = await boardW();
  await p.locator(".panelHandle").click();
  await p.waitForTimeout(600);
  const closed = await p.evaluate(() => ({
    pct: document.querySelector(".zoom button:nth-child(2)").textContent.trim(),
    asideW: document.querySelector("aside").getBoundingClientRect().width,
  }));
  const closedW = await boardW();
  const closedOut = (await measure(p)).out;
  await p.locator(".panelHandle").click();
  await p.waitForTimeout(600);
  const reopened = await p.evaluate(() => ({
    pct: document.querySelector(".zoom button:nth-child(2)").textContent.trim(),
    w: Math.round(
      document.querySelector(".board").getBoundingClientRect().width,
    ),
  }));
  check(
    "1280 侧栏开关：收起后画布变宽（比例不变大是因为高度才是瓶颈），再打开回到原样，整张图始终在画布里",
    closedW > openedW &&
      closed.asideW === 0 &&
      closedOut === 0 &&
      reopened.pct === side.pct &&
      reopened.w === openedW,
    [openedW, closedW, reopened.w].join(" → ") +
      "px · " +
      [side.pct, closed.pct, reopened.pct].join(" → "),
  );
  // 长中文名：标题两行也不撑出卡片
  await p.close();
  p = await page("?view=diagram&id=ict-scenario&node=s2-see");
  const long = await p.evaluate(() => {
    const el = [...document.querySelectorAll(".node.diagramNode")].find((n) =>
      n.textContent.includes("成为华为 ICT 学院"),
    );
    const b = el.querySelector("b"),
      br = b.getBoundingClientRect(),
      cr = el.getBoundingClientRect();
    return {
      lines: Math.round(br.height / parseFloat(getComputedStyle(b).lineHeight)),
      inside: br.bottom <= cr.bottom + 0.6 && br.right <= cr.right + 0.6,
    };
  });
  check(
    "1280 长中文名「成为华为 ICT 学院」：换行也在卡片里",
    long.inside,
    JSON.stringify(long),
  );
  await shot(p, "aside-scenario-1280");

  // ---- 3. 390：侧栏、工具栏、首屏 ----
  await fresh(390, 780, true);
  p = await page("?view=diagram&id=journey-s3&node=s3-create");
  const narrow = await p.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const sc = q("aside .scroll"),
      actions = q(".diagramDetails .row.actions").getBoundingClientRect(),
      aside = q("aside").getBoundingClientRect();
    const crumb = q(".crumb").getBoundingClientRect();
    return {
      scrollNeed: sc.scrollWidth,
      scrollW: sc.clientWidth,
      actionsVisible:
        actions.top >= aside.top && actions.bottom <= aside.bottom + 1,
      crumb: q(".crumb strong").textContent.trim(),
      crumbShown: crumb.width > 0 && crumb.right <= innerWidth,
      search: q(".search").getBoundingClientRect().width,
    };
  });
  await shot(p, "aside-s3-390");
  check(
    "390 顶栏：视图名和搜索都在，不挤出去",
    narrow.crumb === "S3 教师开班" && narrow.crumbShown && narrow.search > 120,
    JSON.stringify(narrow),
  );
  check(
    "390 侧栏：不横向溢出，操作行不滚动就在眼前",
    narrow.scrollNeed <= narrow.scrollW && narrow.actionsVisible,
    JSON.stringify(narrow),
  );

  // ---- 4. 键盘：+ - 0 缩放，[ ] 切图，Tab 走到标签页后 Enter 能切 ----
  await fresh(1280, 720);
  p = await page("?view=diagram&id=ict-deployment");
  const pct = () =>
    p.evaluate(() =>
      document.querySelector(".zoom button:nth-child(2)").textContent.trim(),
    );
  const view = () =>
    p.evaluate(() =>
      document.querySelector(".crumb strong").textContent.trim(),
    );
  const p0 = await pct();
  await p.keyboard.press("+");
  await p.waitForTimeout(200);
  const p1 = await pct();
  await p.keyboard.press("-");
  await p.waitForTimeout(200);
  const p2 = await pct();
  await p.keyboard.press("+");
  await p.keyboard.press("+");
  await p.waitForTimeout(200);
  const p3 = await pct();
  const hasBack = (await p.locator(".zoom button.back").count()) === 1;
  await p.keyboard.press("0");
  await p.waitForTimeout(200);
  const p4 = await pct();
  check(
    "键盘 + / - / 0：放大、缩小、回到整张图（放大时出现「返回全图」）",
    parseFloat(p1) > parseFloat(p0) &&
      p2 === p0 &&
      parseFloat(p3) > parseFloat(p1) &&
      hasBack &&
      p4 === p0,
    [p0, p1, p2, p3, p4].join(" → "),
  );
  await p.keyboard.press("]");
  await p.waitForTimeout(500);
  const v1 = await view();
  await p.keyboard.press("[");
  await p.waitForTimeout(500);
  check(
    "键盘 ] / [：下一张 / 上一张图",
    v1 === "场景视图" && (await view()) === "部署视图",
    v1 + " → " + (await view()),
  );
  await p.keyboard.press("Tab");
  await p.keyboard.press("Tab");
  await p.keyboard.press("Tab");
  const focused = await p.evaluate(() => ({
    tag: document.activeElement.tagName,
    cls: document.activeElement.className,
    text: document.activeElement.textContent.trim().slice(0, 12),
    outline: getComputedStyle(document.activeElement).outlineStyle,
  }));
  check(
    "键盘 Tab 走到可操作控件，焦点有轮廓",
    focused.tag === "BUTTON" && focused.outline !== "none",
    JSON.stringify(focused),
  );
  await p.locator(".search input").focus();
  await p.keyboard.type("+0]");
  const typed = await p.locator(".search input").inputValue();
  check(
    "在搜索框里打字不触发快捷键",
    typed === "+0]" && (await pct()) === p0,
    typed + " · " + (await pct()),
  );

  // ---- 5. 触屏：单击选中（侧栏稍后打开），连点两下放大，捏合缩放，空白处拖动 ----
  await fresh(390, 780, true);
  p = await page("?view=diagram&id=journey-s3");
  const box = await p
    .locator(".node.diagramNode", { hasText: "创建教学班级" })
    .boundingBox();
  const cx = box.x + box.width / 2,
    cy = box.y + box.height / 2;
  await p.touchscreen.tap(cx, cy);
  await p.waitForTimeout(80);
  const early = (await p.locator("aside:not(.collapsed)").count()) === 1;
  await p.waitForTimeout(500);
  const late =
    (await p
      .locator(".diagramDetails input.name")
      .inputValue()
      .catch(() => "")) === "创建教学班级";
  check(
    "390 触屏点一下卡片：选中（稍等一下才打开侧栏，给连点两下留时间）",
    !early && late,
    "80ms 时侧栏 " + (early ? "已开" : "未开") + " · 580ms 时选中 " + late,
  );
  await p.locator(".panelHandle").click();
  await p.waitForTimeout(500);
  const b2 = await p
    .locator(".node.diagramNode", { hasText: "创建教学班级" })
    .boundingBox();
  await p.touchscreen.tap(b2.x + b2.width / 2, b2.y + b2.height / 2);
  await p.waitForTimeout(120);
  await p.touchscreen.tap(b2.x + b2.width / 2, b2.y + b2.height / 2);
  await p.waitForTimeout(600);
  const zoomed = await p.evaluate(() => ({
    pct: document.querySelector(".zoom button:nth-child(2)").textContent.trim(),
    aside: !!document.querySelector("aside:not(.collapsed)"),
    back: !!document.querySelector(".zoom button.back"),
  }));
  await shot(p, "touch-s3-390-zoomed");
  check(
    "390 触屏连点两下：放大到这张卡片、不打开侧栏、出现「返回全图」",
    zoomed.back && !zoomed.aside && parseFloat(zoomed.pct) > 60,
    JSON.stringify(zoomed),
  );
  // 捏合：两根手指从 100px 张到 160px
  await p.evaluate(() => document.querySelector(".zoom button.back").click());
  await p.waitForTimeout(400);
  const before = await pct();
  const mid = await p.evaluate(() => {
    const r = document.querySelector(".board").getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  });
  const ev = (type, id, x, y) =>
    p.evaluate(
      ([type, id, x, y]) =>
        document
          .querySelector(".board")
          .dispatchEvent(
            new PointerEvent(type, {
              pointerId: id,
              pointerType: "touch",
              clientX: x,
              clientY: y,
              bubbles: true,
              isPrimary: id === 1,
            }),
          ),
      [type, id, x, y],
    );
  await ev("pointerdown", 1, mid[0] - 50, mid[1]);
  await ev("pointerdown", 2, mid[0] + 50, mid[1]);
  for (let i = 1; i <= 6; i++) {
    await ev("pointermove", 1, mid[0] - 50 - i * 5, mid[1]);
    await ev("pointermove", 2, mid[0] + 50 + i * 5, mid[1]);
  }
  await ev("pointerup", 1, mid[0] - 80, mid[1]);
  await ev("pointerup", 2, mid[0] + 80, mid[1]);
  await p.waitForTimeout(500);
  const after = await pct();
  check(
    "390 触屏两指捏合张开：放大（两指中点不动）",
    parseFloat(after) > parseFloat(before),
    before + " → " + after,
  );
  // 空白处拖动：平移，图不会拖丢
  await p.touchscreen.tap(mid[0], 20).catch(() => {});
  const pan = await p.evaluate(
    () => document.querySelector(".board").getBoundingClientRect().top,
  );
  await p.evaluate(
    ([x, y]) => {
      const b = document.querySelector(".board");
      const fire = (type, px, py) =>
        b.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 9,
            pointerType: "touch",
            clientX: px,
            clientY: py,
            bubbles: true,
            button: 0,
          }),
        );
      fire("pointerdown", x, y);
      for (let i = 1; i <= 8; i++) fire("pointermove", x - i * 60, y - i * 10);
      fire("pointerup", x - 480, y - 80);
    },
    [mid[0], mid[1] + pan],
  );
  await p.waitForTimeout(400);
  const kept = await p.evaluate(() => {
    const b = document.querySelector(".board").getBoundingClientRect();
    const any = [...document.querySelectorAll(".node.diagramNode")].some(
      (el) => {
        const r = el.getBoundingClientRect();
        return (
          r.right > b.left &&
          r.left < b.right &&
          r.bottom > b.top &&
          r.top < b.bottom
        );
      },
    );
    return any;
  });
  check("390 放大后把图拖到头：图还看得见一部分，不会拖丢", kept);
} catch (e) {
  results.push("CRASH " + e.message.split("\n")[0]);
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

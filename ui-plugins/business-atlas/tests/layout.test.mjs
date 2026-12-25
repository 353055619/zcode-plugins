import assert from "node:assert/strict";
import { test } from "node:test";

import { createJourney, createModule, createRole, createStep } from "../src/shared/model.ts";
import { sampleState } from "../src/shared/sample.ts";
// 固定「今天」：示例的请求量按这一天往前数，和原型导出的测试数据对得上

import { journeyGraph } from "../src/shared/selectors.ts";
import { duration, timeline } from "../src/ui/anim.ts";
import { applyView, cutPolyline, layoutLanes, layoutMap, polylineLength, routeWires, stepNumbers } from "../src/ui/layout.ts";

const mod = (id, parentId = null, extra = {}) => createModule({ id, name: id, parentId, ...extra });
const overlaps = (a, b) => a.x - a.w / 2 < b.x + b.w / 2 - 0.5 && b.x - b.w / 2 < a.x + a.w / 2 - 0.5 && a.y - a.h / 2 < b.y + b.h / 2 - 0.5 && b.y - b.h / 2 < a.y + a.h / 2 - 0.5;
const assertNoOverlap = (tiles, label) => {
  const list = Object.values(tiles);
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) assert.equal(overlaps(list[i], list[j]), false, `${label}：方块 ${i} 和 ${j} 重叠`);
};

test("版图布局：示例数据放得下，方块互不重叠，都在舞台内", () => {
  const state = sampleState("2026-12-25");
  const size = { w: 1000, h: 760 };
  const layout = layoutMap(state.modules, size);
  assert.equal(layout.k, 1);
  // 业务领域本身是左侧的领域标签，不占方块；下级功能各有一个方块
  assert.equal(Object.keys(layout.tiles).length, state.modules.length - 4);
  assert.equal(layout.bands.length, 4, "每个顶层模块一行");
  assertNoOverlap(layout.tiles, "示例");
  for (const tile of Object.values(layout.tiles)) {
    assert.ok(tile.x - tile.w / 2 >= 0 && tile.x + tile.w / 2 <= size.w + 0.5, "不超出左右边界");
    assert.ok(tile.y - tile.h / 2 >= 42 && tile.y + tile.h / 2 <= size.h + 0.5, "不超出上下边界");
  }
  assert.ok(layout.size.w <= size.w + 0.5 && layout.size.h <= size.h + 0.5);
  const bands = layout.bands.map((b) => b.y);
  assert.ok(layout.bands.every((b) => b.x === 0 && b.w === size.w), "领域的分隔线横跨整个舞台");
  assert.equal(layout.perLine, Math.floor((1000 - 226) / 150), "每行列数按宽度和最小列宽算");
  assert.deepEqual([...bands].sort((a, b) => a - b), bands, "领域从上到下排列");
});

test("深度不一致的版图：父级横跨子级列，行列数由数据决定", () => {
  const modules = [
    mod("a"),
    mod("a1", "a"),
    mod("a1x", "a1"),
    mod("a1y", "a1"),
    mod("a2", "a"),
    mod("a3", "a"),
    mod("b"),
    mod("b1", "b"),
    mod("c"),
  ];
  const layout = layoutMap(modules, { w: 1200, h: 800 });
  assert.equal(Object.keys(layout.tiles).length, modules.length - 3);
  assertNoOverlap(layout.tiles, "深度不一致");
  assert.equal(layout.bands.length, 3);
  // a1 居中盖在 a1x、a1y 上方：中心落在两个子级之间，宽度有上限
  const t = layout.tiles;
  assert.ok(t.a1x.x < t.a1.x && t.a1.x < t.a1y.x);
  assert.ok(t.a1.w <= 320);
  assert.ok(t.a1.y < t.a1x.y, "子级画在父级下面一行");
  assert.ok(t.a1.y === t.a2.y && t.a2.y === t.a3.y, "同级的模块在同一行");
  assert.ok(t.a1x.x < t.a1y.x && t.a1y.x < t.a2.x && t.a2.x < t.a3.x, "叶子各占一列，从左到右");
  // b 只有一层：行高比 a 矮；c 没有下级：仍然占一行，位置照样往下排
  assert.ok(layout.bands[1].h < layout.bands[0].h);
  assert.ok(layout.bands[2].h < layout.bands[1].h, "没有下级的领域只占一行标签的高度");
  assert.ok(t.b1.y > t.a1x.y);
  assert.ok(layout.bands[2].y > layout.bands[1].y && layout.bands[2].y > t.b1.y + t.b1.h / 2);
});

test("折叠与放大：折叠的下级记入 hidden；内容多时整体缩小到放得下", () => {
  const modules = [mod("a"), mod("a1", "a", { collapsed: true }), mod("a1x", "a1"), mod("a2", "a")];
  const layout = layoutMap(modules, { w: 1000, h: 600 });
  assert.deepEqual(Object.keys(layout.tiles).sort(), ["a1", "a2"], "被折叠的下级没有方块");
  assert.deepEqual(layout.hidden, { a1: 1 }, "只有折叠起来的模块才记「藏了多少个下级」");

  const wide = [];
  for (let i = 0; i < 40; i++) wide.push(i === 0 ? mod("r") : mod(`r${i}`, "r"));
  const small = layoutMap(wide, { w: 900, h: 600 });
  assert.ok(small.perLine < 40, "40 列在 900 宽里一行放不下");
  assert.ok(small.tiles.r1.w >= 80, `折行之后方块仍有可读的宽度（实际 ${Math.round(small.tiles.r1.w)}）`);
  assert.ok(small.size.w <= 900 + 0.5, "宽度始终放得下");
  assert.ok(small.k >= 0.5 - 1e-9, "缩到下限就不再缩");
  assertNoOverlap(small.tiles, "折行后");
  const rows = new Set(Object.values(small.tiles).map((t) => Math.round(t.y)));
  assert.equal(rows.size, Math.ceil(39 / small.perLine), "列数除以每行列数就是行数");
  // 列从左到右排满一行再换行：同一行的方块从左到右排开，下一行在下面
  const sorted = Object.values(small.tiles).sort((a, b) => a.y - b.y || a.x - b.x);
  assert.ok(sorted[small.perLine].y > sorted[0].y + 50);
  for (let i = 1; i < sorted.length; i++) if (sorted[i].y === sorted[i - 1].y) assert.ok(sorted[i].x > sorted[i - 1].x);
  // 缩小之后一行能放下更多列：每行列数比不缩时多
  assert.ok(small.perLine > Math.floor(900 / 150) - 1, `每行 ${small.perLine} 列`);

  const tall = Array.from({ length: 12 }, (_, i) => mod(`d${i}`));
  const shrunk = layoutMap(tall, { w: 1400, h: 700 });
  assert.ok(shrunk.k < 1 && shrunk.size.h <= 700 - 42 + 0.5, "领域很多时按高度缩小");
  // 高到缩到下限还放不下：不再继续缩小，内容超出窗口，交给平移
  const huge = Array.from({ length: 40 }, (_, i) => [mod(`d${i}`, null), mod(`d${i}a`, `d${i}`)]).flat();
  const capped = layoutMap(huge, { w: 1400, h: 700 });
  assert.ok(capped.k >= 0.5 - 1e-9, `缩放有下限（实际 ${capped.k.toFixed(2)}）`);
  assert.ok(capped.size.h > 700 - 42, "超出窗口的部分靠平移查看");
  assert.ok(capped.tiles.d1a.w >= 150 * 0.5 - 14, "方块宽度可读");
  assert.ok(capped.tiles.d1a.w <= 320, "方块不会无限变宽");

  const empty = layoutMap([], { w: 900, h: 600 });
  assert.deepEqual(empty.tiles, {});
  // 空数据或尺寸为 0 时不报错
  assert.doesNotThrow(() => layoutMap(wide, { w: 0, h: 0 }));
});

test("泳道布局：角色为行、阶段为列，同格多个步骤上下堆叠，缺角色或阶段时补「未安排」", () => {
  const role = createRole({ id: "r", name: "教师" });
  const step = (id, roleId, phaseId, moduleId = null) => createStep({ id, roleId, phaseId, moduleId, title: id, action: "" });
  const journey = createJourney({
    id: "j",
    name: "j",
    roles: [role],
    phases: [{ id: "p1", name: "一" }, { id: "p2", name: "二" }],
    steps: [step("s1", "r", "p1", "m"), step("s2", "r", "p1", "m"), step("s3", "r", "p1", "m"), step("s4", "r", "p2", "m"), step("s5", null, "p2", "m"), step("s6", "r", null, "m"), step("s7", null, null, "m")],
    connections: [],
  });
  const size = { w: 1000, h: 800 };
  const L = layoutLanes(journey, size);
  assert.equal(L.rows, 2);
  assert.equal(L.cols, 3);
  assert.ok(L.extraRow && L.extraCol);
  assert.equal(L.slots.length, 7);
  assertNoOverlap(Object.fromEntries(L.slots.map((s, i) => [i, s])), "泳道");
  assert.ok(L.slots[0].y < L.slots[1].y && L.slots[1].y < L.slots[2].y, "同格步骤上下排");
  assert.ok(Math.abs(L.slots[0].x - L.slots[1].x) < 0.5, "同列");
  assert.ok(L.slots[3].x > L.slots[0].x, "第二列在右边");
  assert.ok(L.slots[4].y > L.slots[0].y, "没安排角色的步骤落在最后一行");
  assert.ok(L.slots[5].x > L.slots[3].x, "没安排阶段的步骤落在最后一列");
  assert.ok(L.matrix.w <= size.w + 0.5 && L.matrix.h <= size.h + 0.5);
  assert.ok(L.k <= 1);
  for (const s of L.slots) {
    assert.ok(s.x - s.w / 2 >= 0 && s.x + s.w / 2 <= size.w + 0.5 && s.y - s.h / 2 >= 0 && s.y + s.h / 2 <= size.h + 0.5, "格子里的方块留在舞台内");
  }
});

test("示例旅程的泳道：三行五列，消息中心的两个步骤在不同格子，线下步骤也有位置", () => {
  const journey = sampleState("2026-12-25").journeys.find((j) => j.id === "j_course_to_enroll");
  const L = layoutLanes(journey, { w: 1374, h: 792 });
  assert.equal(L.rows, 3);
  assert.equal(L.cols, 5);
  assert.ok(!L.extraRow && !L.extraCol);
  const find = (title) => journey.steps.findIndex((s) => s.title === title);
  const a = L.slots[find("收到待办")];
  const b = L.slots[find("收到审核结果")];
  assert.ok(b.y < a.y && a.x < b.x, "收到审核结果在教师行，收到待办在管理员行；发布课程列在教务审核列右边");
  assert.ok(L.slots[find("线下催办")], "没有模块的步骤也有格子");
  // 步骤很多时整体缩小
  const many = createJourney({ id: "m", name: "m", roles: [role("a"), role("b"), role("c"), role("d"), role("e"), role("f")], phases: Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, name: `p${i}` })), steps: [] });
  for (let i = 0; i < 48; i++) many.steps.push(createStep({ id: `s${i}`, roleId: "a", phaseId: `p${i % 8}`, moduleId: "m", title: `s${i}`, action: "" }));
  const M = layoutLanes(many, { w: 900, h: 600 });
  assert.ok(M.k < 1);
  assert.ok(M.matrix.w <= 900.5 && M.matrix.h <= 600.5);
  const slots = Object.fromEntries(M.slots.map((s, i) => [i, s]));
  assertNoOverlap(slots, "缩小后的泳道");
  function role(id) {
    return createRole({ id, name: id });
  }
});

test("连线：同行走直线，退回线从侧面出去、绕到所在列下方再从侧面进入目标", () => {
  const r = (x, y) => ({ x, y, w: 100, h: 60 });
  const edge = (id, from, to, kind = "pass", label = "") => ({ id, from, to, kind, label, explicit: true });
  const straight = routeWires({ edges: [edge("e", 0, 1)], decision: null }, [r(100, 100), r(300, 100)]);
  assert.equal(straight[0].bend, false);
  assert.equal(straight[0].points.length, 2);
  assert.equal(straight[0].points[0].x, 150, "从右边出发");
  assert.equal(straight[0].points[1].x, 250, "到左边结束");

  const back = routeWires({ edges: [edge("e", 1, 0, "return", "退回修改")], decision: 1 }, [r(100, 100), r(300, 100)]);
  assert.equal(back[0].bend, true);
  assert.deepEqual(back[0].points, [
    { x: 350, y: 100 },
    { x: 364, y: 100 },
    { x: 364, y: 148 },
    { x: 164, y: 148 },
    { x: 164, y: 100 },
    { x: 150, y: 100 },
  ], "目标在左边：从起点右侧出去，到两个方块下面，再从目标右侧进入");
  assert.equal(back[0].label.y, 148, "标注在绕行通道上");
  assert.equal(back[0].label.x, 264, "标注在两段竖线中间");

  const down = routeWires({ edges: [edge("e", 0, 2, "return", "")], decision: 0 }, [r(100, 100), r(300, 100), r(300, 400)]);
  assert.equal(down[0].bend, true);
  assert.equal(down[0].points[2].y, 148, "横线从起点下方走（离两个方块最近），竖线沿目标那一列旁的空隙下去");
  assert.deepEqual(down[0].points.at(-1), { x: 250, y: 400 }, "最后从左边进入目标方块");
  const up = routeWires({ edges: [edge("e", 2, 0, "return", "")], decision: 2 }, [r(100, 100), r(300, 100), r(300, 400)]);
  assert.equal(up[0].bend, true);
  assert.deepEqual(up[0].points[0], { x: 350, y: 400 }, "目标在左边，就从起点右侧出去");
  assert.equal(up[0].points[2].y, 448, "横线从起点下方走，上下一样远时走下方");
  assert.deepEqual(up[0].points.at(-1), { x: 150, y: 100 }, "从右边回到目标");

  // 同一格里叠着两个方块时，退回线不能穿过下面那个：全程留在这一列的外侧
  const stacked = [r(100, 100), r(100, 240), r(300, 100), r(300, 240)];
  const same = routeWires({ edges: [edge("e", 3, 0, "return", "退回")], decision: 3 }, stacked);
  const xs = same[0].points.map((p) => p.x);
  assert.deepEqual(xs.slice(1, 5), [364, 364, 164, 164], "竖线走在列旁的空隙里，不进任何方块的范围");
  assert.ok(!xs.slice(1, 6).some((x) => (x > 50 && x < 150) || (x > 250 && x < 350)), "绕行全程不穿过两列里的任何方块");
  assert.equal(same[0].points[2].y, 288, "横线从起点所在那一列最下面的方块下面绕过去，不贴着方块边");
  assert.equal(same[0].label.x, 264);

  // 知道行范围时（泳道布局）：通道只避开起点和目标所在的几行，不会为了躲开下面别的行而绕远
  const bands = [0, 200, 400].map((top) => ({ top, bottom: top + 200 }));
  const lanes = { k: 1, rowBands: bands };
  const cross = routeWires({ edges: [edge("e", 0, 1, "return", "")], decision: 0 }, [r(300, 340), r(100, 100), r(300, 500), r(300, 410)], lanes);
  assert.equal(cross[0].points[2].y, 292, "目标在上一行时从起点上方走，不会为了躲开下面别的行而绕到整个泳道外");
  const clamp = routeWires({ edges: [edge("e", 0, 1, "return", "")], decision: 0 }, [r(300, 340), r(100, 340), r(300, 500), r(300, 410)], lanes);
  assert.equal(clamp[0].points[2].y, 375, "走下方时夹在起点方块和下一行的方块中间，不压到下一行");
  const tall = routeWires({ edges: [edge("e", 0, 3, "return", "")], decision: 0 }, [r(100, 100), r(300, 40), r(300, 160), r(500, 100)], lanes);
  assert.equal(tall[0].points[2].y, 208, "同一行中间叠着更高的方块时，从它们下面绕过去");
  const stack = (y) => ({ x: 300, y, w: 100, h: 60 });
  const tight = routeWires({ edges: [edge("e", 0, 3, "return", "")], decision: 0 }, [r(100, 100), stack(105), stack(170), r(500, 100)], lanes);
  assert.equal(tight[0].points[2].y, 52, "上面的空位离两个方块更近时改从上面走");

  const vertical = routeWires({ edges: [edge("e", 0, 2)], decision: null }, [r(100, 100), r(300, 100), r(100, 400)]);
  assert.equal(vertical[0].points.length, 2, "同列直接竖着连");

  // 跨行跨列：原型走法没被挡住时保持原样（横到目标那一列，再竖着进入目标）
  const elbow = routeWires({ edges: [edge("e", 0, 1)], decision: null }, [r(100, 300), r(300, 100)]);
  assert.deepEqual(elbow[0].points, [{ x: 150, y: 300 }, { x: 300, y: 300 }, { x: 300, y: 130 }]);
  assert.equal(elbow[0].label.x, 300, "标注在拐角");
  // 目标下面叠着另一个方块：竖线走列旁的空隙，从目标侧面进入
  const around = routeWires({ edges: [edge("e", 0, 1)], decision: null }, [r(100, 300), r(300, 100), r(300, 240)]);
  assert.deepEqual(around[0].points, [{ x: 150, y: 300 }, { x: 236, y: 300 }, { x: 236, y: 100 }, { x: 250, y: 100 }]);
  assert.equal(around[0].label.x, 236);
  // 起点那一行也不通：沿起点旁的空隙走到目标那一行再横着进入
  const beside = routeWires({ edges: [edge("e", 0, 1)], decision: null }, [r(100, 300), r(300, 100), r(300, 240), r(200, 300)]);
  assert.deepEqual(beside[0].points, [{ x: 150, y: 300 }, { x: 164, y: 300 }, { x: 164, y: 100 }, { x: 250, y: 100 }]);

  // 起点或终点没有格子时跳过
  assert.deepEqual(routeWires({ edges: [edge("e", 0, 5)], decision: null }, [r(0, 0)]), []);
});

test("折线进度与时间轴", () => {
  const points = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }];
  assert.equal(polylineLength(points), 200);
  assert.equal(polylineLength(cutPolyline(points, 0)), 0, "进度为 0 时画不出来");
  assert.equal(cutPolyline(points, 1).length, 3);
  assert.equal(polylineLength(cutPolyline(points, 0.5)), 100);
  assert.equal(cutPolyline(points, 2).length, 3, "超过 1 按 1 算");

  const tl = timeline(7, 8);
  assert.equal(tl.off(0), 0);
  assert.equal(tl.on(1), 1);
  assert.equal(tl.glow(0), 0);
  assert.equal(tl.temp(0), 0);
  assert.equal(tl.temp(1), 0, "临时虚线最后会消失");
  assert.ok(tl.temp(0.1) > 0.5);
  for (let k = 0; k < 7; k++) {
    assert.equal(tl.tile(0, k), 0);
    assert.equal(tl.tile(1, k), 1, "最后一个方块也会到位");
  }
  for (let i = 0; i < 8; i++) assert.equal(tl.wire(1, i), 1);
  assert.equal(tl.clone(0), 0);
  assert.equal(tl.clone(1), 1);
  // 各条曲线都在 0–1 之间，并且随进度单调不减（临时虚线除外，它先亮后灭）
  const series = [(p) => tl.off(p), (p) => tl.on(p), (p) => tl.glow(p), (p) => tl.tile(p, 3), (p) => tl.clone(p), (p) => tl.wire(p, 2)];
  const last = series.map(() => -1);
  for (let i = 0; i <= 100; i++) {
    const p = i / 100;
    series.forEach((fn, k) => {
      const value = fn(p);
      assert.ok(value >= 0 && value <= 1 && value >= last[k] - 1e-9, `曲线 ${k} 在进度 ${p} 出现倒退`);
      last[k] = value;
    });
    assert.ok(tl.temp(p) >= 0 && tl.temp(p) <= 1);
  }
  assert.ok(duration(12, false) > duration(7, false));
  assert.ok(duration(7, true) < duration(7, false), "返回更快");
  // 步骤很多时错峰间隔收缩，不会超出 1
  const long = timeline(30, 20);
  for (let k = 0; k < 30; k++) assert.equal(long.tile(1, k), 1);
  for (let i = 0; i < 20; i++) assert.equal(long.wire(1, i), 1);
});

test("步骤序号与视图变换", () => {
  const journey = sampleState("2026-12-25").journeys.find((j) => j.id === "j_course_to_enroll");
  const numbers = stepNumbers(journey);
  assert.equal(numbers[2], null, "可选步骤不占号");
  assert.deepEqual(numbers.filter(Boolean), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(journeyGraph(journey).decision, numbers.indexOf(4));
  const rect = { x: 10, y: 20, w: 100, h: 50 };
  assert.deepEqual(applyView(rect, { k: 1, x: 0, y: 0 }), rect);
  assert.deepEqual(applyView(rect, { k: 2, x: -10, y: 0 }), { x: 10, y: 40, w: 200, h: 100 });
});

import "./node-config.mjs";
import assert from "node:assert/strict";
import { lanes, nodes } from "./model.js";
import { layout, all } from "./layout.js";
import { indexRows, visibleRange } from "./windowing.js";
// Isolated synthetic business map. No changes to the application dataset.
for (let i = lanes.length; i < 500; i++) {
  lanes.push(["测试分组 " + i, ...lanes[0].slice(1)]);
  for (let j = i * 4; j < i * 4 + 4; j++)
    nodes["b" + j] = {
      ...nodes.b0,
      id: "b" + j,
      name: "跨院系联合培养学生项目审批与成果审核 " + j,
    };
}
const before = performance.now();
const graph = layout(0, 0, all, false),
  slice = indexRows(graph.cards);
const elapsed = performance.now() - before;
assert.equal(graph.cards.length, 2000);
const seen = new Set();
let peak = 0;
for (let top = 0; top >= 720 - graph.H - 360; top -= 360) {
  const [a, b] = visibleRange(top, 720, 1, graph.H);
  const visible = slice(a - 60, b + 60);
  peak = Math.max(peak, visible.length);
  for (const c of visible) seen.add(c.id);
  for (const c of graph.cards)
    if (Math.abs(c.y + top - 360) < 360 + c.h / 2) assert(visible.includes(c));
}
assert.equal(seen.size, 2000);
assert(peak < 100);
console.log(
  "2000 modules, layout + index (ms)",
  elapsed.toFixed(2),
  "peak window",
  peak,
);

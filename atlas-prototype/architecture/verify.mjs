import { layout, all } from "./layout.js";
import {
  nodes,
  areas,
  records,
  traceRows,
  applyEnv,
  envs,
  edges,
  serviceIds,
  profile,
  versions,
  relatedServices,
  byPrefix,
} from "./model.js";
import assert from "node:assert/strict";
let count = 0;
for (const env of envs) {
  applyEnv(env);
  assert.equal(nodes.gw.sub, profile(env).gateway);
  assert.equal(
    new Set(serviceIds.map((_, i) => versions(i, env).host)).size,
    13,
  );
  assert.equal(
    edges.filter((e) => e.b === "mq").length,
    { DEV: 3, SIT: 4, PROD: 5 }[env],
  );
  for (const s of serviceIds) assert(nodes[s].rows.length);
  for (const id of [null, ...Object.keys(nodes)])
    for (const compact of [false, true])
      for (const [a, area] of areas.entries())
        for (const t of area[3].keys()) {
          const scope = id ? traceRows([id]) : all;
          const graph = layout(
            a,
            t,
            scope,
            compact,
            Math.floor(records[scope[0]].i / 4),
            "all",
            id ? [id] : [],
          );
          assert(graph.cards.length && graph.cards.some((c) => c.hit));
          assert.equal(graph.map.size, graph.cards.length);
          for (const c of graph.cards) {
            assert(nodes[c.id]);
            assert(c.y + c.h / 2 <= graph.H + 1);
            if (compact) assert(c.hit, [id, a, t, c.id].join());
          }
          if (t === 3 && a === 1 && id) {
            const expect = relatedServices([id], scope);
            assert.equal(
              graph.cards.filter((c) => c.hit && c.id.startsWith("svc")).length,
              expect.size,
            );
          }
          for (const edge of graph.links)
            assert(graph.map.has(edge.a) && graph.map.has(edge.b));
          count++;
        }
  assert.deepEqual(byPrefix("b", traceRows(["tbl4"])), ["b8", "b9", "b10"]);
  assert.equal(byPrefix("tbl", traceRows(["b8"])).length, 4);
}
console.log(count, "view combinations checked");

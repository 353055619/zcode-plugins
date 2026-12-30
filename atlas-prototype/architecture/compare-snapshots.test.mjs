import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { compareSnapshots, loadSnapshot } from "./compare-snapshots.mjs";

const fixture = () => loadSnapshot(fileURLToPath(new URL("./public", import.meta.url)));
const api = { name: "Synthetic API", platform: "API Gateway", provider: "TEST", type: "机器接口", method: "GET", path: "/synthetic", yaml: "" };

test("same snapshot and reordered entity lists have zero differences", () => {
  const a = fixture(), b = structuredClone(a);
  b.deployment.units.reverse();
  b.deployment.web.reverse();
  b.deployment.development.repositories.reverse();
  for (const unit of b.deployment.units) unit.services.reverse();
  for (const repo of b.deployment.development.repositories) repo.modules.reverse();
  assert.deepEqual(compareSnapshots(a, b).counts, { added: 0, removed: 0, changed: 0 });
});

test("reports a change in effective runtime for exactly the affected environment", () => {
  const a = fixture(), b = structuredClone(a);
  const key = "ubms";
  const workload = b.deployment.runtime.workloads[key];
  workload.environments ??= {};
  const dev = workload.environments.DEV ??= {};
  dev.cpu = 7.25;
  const report = compareSnapshots(a, b);
  assert.deepEqual(report.changes, [{ status: "changed", kind: "effective-workload", id: "DEV:ubms", fields: ["/cpu"] }]);
});

test("API additions, edits and identity changes are distinct", () => {
  const a = fixture(), b = structuredClone(a);
  a.registry.SIT = [api];
  b.registry.SIT = [{ ...api, name: "Changed" }];
  b.registry.DEV = [api];
  const first = compareSnapshots(a, b);
  assert.deepEqual(first.counts, { added: 1, removed: 0, changed: 1 });
  assert.deepEqual(first.changes.find(x => x.status === "changed").fields, ["/name"]);
  b.registry.SIT[0].path = "/different";
  assert.deepEqual(compareSnapshots(a, b).counts, { added: 2, removed: 1, changed: 0 });
});

test("rejects invalid and duplicate identities rather than producing misleading report", () => {
  const a = fixture(), b = structuredClone(a);
  b.registry.SIT = [api, api];
  assert.throws(() => compareSnapshots(a, b), /Duplicate identity/);
  b.registry.SIT = [{ ...api, method: "NOPE" }];
  assert.throws(() => compareSnapshots(a, b));
});


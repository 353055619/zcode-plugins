import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { captureDependencies, compareDependencies } from "./dependency-snapshots.mjs";

const publish = { from: "service:assess", to: "mw:mq", mode: "发布" };
const fixture = () => captureDependencies("DEV");

test("capture uses stable services and points to the source configuration", async () => {
  const dev = await fixture(), sit = await captureDependencies("SIT");
  assert.equal(dev.environment, "DEV");
  assert.equal(dev.source.pointer, "architecture/model.js#graphFor");
  assert.match(dev.source.sha256["architecture/model.js"], /^[a-f0-9]{64}$/);
  assert.ok(dev.edges.every(e => e.from.startsWith("service:")));
  assert.ok(!dev.edges.some(e => JSON.stringify(e) === JSON.stringify(publish)));
  assert.ok(sit.edges.some(e => JSON.stringify(e) === JSON.stringify(publish)));
});

test("one synthetic DEV-to-DEV addition, independent of order, has one stable ID and evidence", async () => {
  const a = await fixture(), b = structuredClone(a);
  b.source = { kind: "configuration", pointer: "synthetic test fixture" };
  b.edges.push(publish);
  b.edges.reverse();
  const report = compareDependencies(a, b);
  assert.equal(report.comparison, "same-environment");
  assert.deepEqual(report.counts, { added: 1, removed: 0 });
  assert.deepEqual(report.changes, [{
    status: "added", id: JSON.stringify([publish.from, publish.to, publish.mode]),
    ...publish, evidence: b.source,
  }]);
  assert.match(report.interpretation, /not a verified request path or release/);
  assert.deepEqual(compareDependencies(b, a).counts, { added: 0, removed: 1 });
});

test("real DEV to SIT comparison is labeled cross-environment, not a version history", async () => {
  const report = compareDependencies(await fixture(), await captureDependencies("SIT"));
  assert.equal(report.comparison, "cross-environment");
  assert.deepEqual(report.counts, { added: 3, removed: 1 });
  assert.ok(report.changes.some(e => e.status === "added" && e.id === JSON.stringify([
    publish.from, publish.to, publish.mode,
  ])));
});

test("no false changes from reordering; mode changes are removed and added", async () => {
  const a = await fixture(), b = structuredClone(a);
  b.edges.reverse();
  assert.deepEqual(compareDependencies(a, b).counts, { added: 0, removed: 0 });
  b.edges[0].mode = "synthetic";
  assert.deepEqual(compareDependencies(a, b).counts, { added: 1, removed: 1 });
});

test("rejects duplicates, unsupported environment and missing provenance", async () => {
  const a = await fixture(), b = structuredClone(a);
  b.edges.push(b.edges[0]);
  assert.throws(() => compareDependencies(a, b), /Duplicate dependency identity/);
  assert.throws(() => compareDependencies(a, { ...a, source: null }), /source pointer/);
  assert.throws(() => compareDependencies(a, { ...a, environment: "TEST" }), /Unknown environment/);
  await assert.rejects(captureDependencies("TEST"), /Unknown environment/);
});

test("CLI returns valid JSON for the current configuration", () => {
  const cli = fileURLToPath(new URL("./dependency-snapshots.mjs", import.meta.url));
  const run = spawnSync(process.execPath, [cli, "capture", "DEV"], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  const snapshot = JSON.parse(run.stdout);
  assert.equal(snapshot.kind, "dependency-snapshot");
  assert.equal(snapshot.environment, "DEV");
});

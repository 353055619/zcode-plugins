import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ENVS = ["DEV", "SIT", "PROD"];
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const nonempty = v => typeof v === "string" && v.length > 0 && v.trim() === v;
const edgeId = ({ from, to, mode }) => JSON.stringify([from, to, mode]);
const sorted = edges => [...edges].sort((a, b) => order(edgeId(a), edgeId(b)));
const fail = message => { throw new Error(message); };
function checkEnvironment(env) {
  if (!ENVS.includes(env)) fail("Unknown environment: " + env);
}
function normalize(snapshot) {
  if (snapshot?.schemaVersion !== 1 || snapshot.kind !== "dependency-snapshot")
    fail("Expected dependency-snapshot schema version 1");
  checkEnvironment(snapshot.environment);
  if (!snapshot.source || snapshot.source.kind !== "configuration" ||
      !nonempty(snapshot.source.pointer))
    fail("Missing configuration source pointer");
  // Preserve only known provenance fields, not arbitrary source attachments.
  const source = { kind: snapshot.source.kind, pointer: snapshot.source.pointer };
  if (snapshot.source.sha256 !== undefined) {
    const entries = Object.entries(snapshot.source.sha256 ?? {});
    if (!entries.length || entries.some(([file, digest]) =>
        !nonempty(file) || typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest)))
      fail("Invalid source SHA-256");
    source.sha256 = Object.fromEntries(entries.sort(([a], [b]) => order(a, b)));
  }
  if (!Array.isArray(snapshot.edges)) fail("Expected an edge array");
  const map = new Map();
  for (const input of snapshot.edges) {
    const { from, to, mode } = input ?? {};
    if (!/^service:.+$/.test(from ?? "") || !/^(service|mw|sdk|ext):.+$/.test(to ?? "") ||
        ![from, to, mode].every(nonempty)) fail("Invalid dependency edge");
    const edge = { from, to, mode };
    const id = edgeId(edge);
    if (map.has(id)) fail("Duplicate dependency identity: " + id);
    map.set(id, edge);
  }
  return { environment: snapshot.environment, source, map };
}

/** Capture the current local prototype configuration, not traffic or a live system. */
export async function captureDependencies(environment) {
  checkEnvironment(environment);
  await import("./node-config.mjs");
  const { graphFor, deps } = await import("./model.js");
  const { deploymentConfig } = await import("./config.js");
  function endpoint(id) {
    if (/^svc\d+$/.test(id)) {
      const key = deploymentConfig.modules.get(id)?.key;
      if (!key) fail("Missing stable service key for " + id);
      return "service:" + key;
    }
    if (!Object.hasOwn(deps, id)) fail("Unknown dependency " + id);
    return deps[id][0] + ":" + id;
  }
  const filenames = ["model.js", "config.js", "public/deployment.json"];
  const source = {
    kind: "configuration",
    pointer: "architecture/model.js#graphFor",
    sha256: Object.fromEntries(filenames.map(file => [
      "architecture/" + file,
      createHash("sha256").update(readFileSync(new URL("./" + file, import.meta.url))).digest("hex"),
    ])),
  };
  const snapshot = {
    schemaVersion: 1,
    kind: "dependency-snapshot",
    environment,
    source,
    edges: sorted(graphFor(environment).map(([a, b, mode]) => ({
      from: endpoint(a), to: endpoint(b), mode,
    }))),
  };
  normalize(snapshot);
  return snapshot;
}

export function compareDependencies(before, after) {
  const a = normalize(before), b = normalize(after);
  const keys = [...new Set([...a.map.keys(), ...b.map.keys()])].sort(order);
  const changes = [];
  const counts = { added: 0, removed: 0 };
  for (const id of keys) {
    if (a.map.has(id) && b.map.has(id)) continue;
    const status = b.map.has(id) ? "added" : "removed";
    const side = status === "added" ? b : a;
    counts[status]++;
    changes.push({ status, id, ...side.map.get(id), evidence: side.source });
  }
  return {
    schemaVersion: 1,
    kind: "dependency-comparison",
    comparison: a.environment === b.environment ? "same-environment" : "cross-environment",
    before: { environment: a.environment, source: a.source },
    after: { environment: b.environment, source: b.source },
    counts,
    changes,
    interpretation: "Configuration-derived potential impact only; not a verified request path or release.",
    identity: "Stable source service key, typed target key, and relation mode. Mode changes are removal and addition.",
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [command, ...args] = process.argv.slice(2);
    let result;
    if (command === "capture" && args.length === 1) {
      result = await captureDependencies(args[0]);
    } else if (command === "compare" && args.length === 2) {
      const read = file => JSON.parse(readFileSync(file, "utf8"));
      result = compareDependencies(read(args[0]), read(args[1]));
    } else fail("Usage: node architecture/dependency-snapshots.mjs capture <DEV|SIT|PROD>\n       node architecture/dependency-snapshots.mjs compare <before.json> <after.json>");
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

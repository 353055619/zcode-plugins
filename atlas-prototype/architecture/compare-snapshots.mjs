import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { configure } from "./config.js";
import { normalize, uniqueKey } from "./registry.js";

const ENVS = ["DEV", "SIT", "PROD"];
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const sortEntries = (obj) => Object.entries(obj ?? {}).sort(([a], [b]) => order(a, b));
const own = (obj, key) => Object.hasOwn(obj ?? {}, key);
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const canonical = (value) =>
  Array.isArray(value) ? value.map(canonical) :
  isObject(value) ? Object.fromEntries(sortEntries(value).map(([key, val]) => [key, canonical(val)])) :
  value;
const same = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

// Only report changed field paths, not old/new values that might contain internal metadata.
function fields(a, b, prefix = "") {
  if (same(a, b)) return [];
  if (isObject(a) && isObject(b)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort(order);
    return keys.flatMap(key => {
      const path = prefix + "/" + key.replaceAll("~", "~0").replaceAll("/", "~1");
      return own(a, key) && own(b, key) ? fields(a[key], b[key], path) : [path];
    });
  }
  return [prefix || "/"];
}

function put(map, kind, id, value) {
  const key = JSON.stringify([kind, id]);
  if (map.has(key)) throw Error("Duplicate identity: " + kind + " " + id);
  map.set(key, { kind, id, value });
}

function project(deployment, registry) {
  const validated = configure(deployment);
  const map = new Map();
  for (const kind of ["layers", "zones", "access"]) {
    for (const [id, value] of sortEntries(deployment[kind]))
      put(map, kind, id, { name: value });
  }
  for (const web of deployment.web) put(map, "web", web.id, web);
  for (const unit of deployment.units) {
    put(map, "application", unit.id, { name: unit.name, zone: unit.zone });
    for (const key of unit.services) {
      const index = validated.serviceNames.indexOf(unit.id + " " + deployment.services[key]);
      put(map, "service", key, { name: deployment.services[key], app: unit.id, zone: unit.zone });
      for (const env of ENVS)
        put(map, "effective-workload", env + ":" + key, validated.workloads["svc" + index][env]);
    }
    const index = deployment.units.indexOf(unit);
    for (const env of ENVS)
      put(map, "effective-workload", env + ":gateway:" + unit.id, validated.workloads["unit" + index][env]);
  }
  for (const [name, stack] of sortEntries(deployment.development.stacks))
    put(map, "stack", name, stack);
  for (const repo of deployment.development.repositories) {
    const { modules, ...attributes } = repo;
    put(map, "repository", repo.name, attributes);
    for (const module of modules)
      put(map, "source-module", module.key, { repository: repo.name, ...module });
  }
  put(map, "routing", "policy", validated.routing);
  if (typeof registry?.includeExamples !== "boolean") throw Error("api-registry.json: includeExamples must be boolean");
  put(map, "registry", "settings", { includeExamples: registry.includeExamples });
  for (const env of ENVS) {
    if (!Array.isArray(registry[env])) throw Error("api-registry.json: missing " + env);
    for (const raw of registry[env]) {
      const row = normalize(raw);
      // Existing registry uses this composite identity; a method/path change is remove + add.
      put(map, "api", env + ":" + uniqueKey(row), row);
    }
  }
  return map;
}

export function compareSnapshots(before, after) {
  const left = project(before.deployment, before.registry);
  const right = project(after.deployment, after.registry);
  const keys = [...new Set([...left.keys(), ...right.keys()])].sort(order);
  const changes = [];
  const counts = { added: 0, removed: 0, changed: 0 };
  for (const key of keys) {
    const a = left.get(key), b = right.get(key), item = b ?? a;
    const delta = a && b ? fields(a.value, b.value) : [];
    if (a && b && !delta.length) continue;
    const status = !a ? "added" : !b ? "removed" : "changed";
    counts[status]++;
    changes.push({ status, kind: item.kind, id: item.id, ...(status === "changed" ? { fields: delta } : {}) });
  }
  return { schemaVersion: 1, scope: "deployment-and-file-api-registry", counts, changes,
    limitations: ["Only supplied JSON configuration is compared; no live or browser data is read.",
      "No dependency impact is inferred. Registry identity changes are removal and addition.",
      "Changed field paths are shown without values; identifiers may still contain internal metadata."] };
}

export function loadSnapshot(dir) {
  const read = (file) => JSON.parse(readFileSync(join(dir, file), "utf8"));
  return { deployment: read("deployment.json"), registry: read("api-registry.json") };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (process.argv.length !== 4) throw Error("Usage: node architecture/compare-snapshots.mjs <before-dir> <after-dir>");
    console.log(JSON.stringify(compareSnapshots(loadSnapshot(process.argv[2]), loadSnapshot(process.argv[3])), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}


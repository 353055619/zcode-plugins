import { resolveRuntime } from "./runtime.js";
// These stable keys map to service indices in the demo journey records.
const keys =
  "ubms assess baseAdmin agent sandbox cert file notify iam report compute course sync setwAdmin labAdmin".split(
    " ",
  );
export let deploymentConfig;
export function configure(input) {
  const fail = (message) => {
    throw new Error("deployment.json · " + message);
  };
  const label = (s, key) => {
    if (typeof s !== "string" || !s.trim()) fail(key + " 不能为空");
  };
  const checkKeys = (obj, fields, group) => {
    for (const k of fields) label(obj?.[k], group + "." + k);
    for (const k of Object.keys(obj))
      if (!fields.includes(k)) fail(group + " 含未知字段 " + k);
  };
  const { layers, zones, access, web, units, services } = input;
  checkKeys(
    layers,
    ["access", "persistence", "web", "api", "database"],
    "layers",
  );
  checkKeys(access, ["ing", "albF", "proxy", "albB"], "access");
  checkKeys(zones, ["dmz", "trusted"], "zones");
  checkKeys(services, keys, "services");
  const used = new Set(),
    names = new Set(),
    serviceNames = [];
  function checkNode(n) {
    label(n.id, "id");
    label(n.name, n.id + ".name");
    if (!Object.hasOwn(zones, n.zone)) fail(n.id + " 的区域不存在 " + n.zone);
    if (names.has(n.id)) fail("重复 ID " + n.id);
    names.add(n.id);
  }
  if (!Array.isArray(web) || web.length !== 2) fail("web 需要两份 WCM");
  for (const n of web) checkNode(n);
  if (!names.has("front") || !names.has("frontIn"))
    fail("缺少 front 或 frontIn");
  if (!Array.isArray(units) || !units.length) fail("缺少 APP ID");
  const mapped = units.map((u) => {
    checkNode(u);
    if (!/^[A-Z][A-Z0-9-]*$/.test(u.id)) fail("APP ID 格式错误 " + u.id);
    if (!Array.isArray(u.services) || !u.services.length)
      fail(u.id + " 缺少微服务");
    const ids = u.services.map((key) => {
      const id = keys.indexOf(key);
      if (id < 0) fail("未知服务 " + key);
      if (used.has(key)) fail("重复归属 " + key);
      used.add(key);
      if (!/^[a-zA-Z][a-zA-Z0-9-]*$/.test(services[key]))
        fail("服务名格式错误 " + key);
      serviceNames[id] = u.id + " " + services[key];
      return id;
    });
    if (u.services.filter((k) => services[k] === "Admin").length !== 1)
      fail(u.id + " 需要一个 Admin");
    return { ...u, services: ids };
  });
  if (used.size !== keys.length)
    fail("未分配的服务 " + keys.filter((k) => !used.has(k)).join(", "));
  if (new Set(serviceNames.map((n) => n.toLowerCase())).size !== keys.length)
    fail("同一 APP 下服务重名");
  const workloads = {};
  const workloadKeys = [...keys, ...units.map((u) => "gateway:" + u.id)];
  for (const key of Object.keys(input.runtime?.workloads ?? {}))
    if (!workloadKeys.includes(key)) fail("未知工作负载 " + key);
  for (const [i, key] of workloadKeys.entries()) {
    const code =
      i < keys.length
        ? serviceNames[i].toLowerCase().replace(" ", "-")
        : units[i - keys.length].id.toLowerCase() + "-gateway";
    const id = i < keys.length ? "svc" + i : "unit" + (i - keys.length);
    workloads[id] = Object.fromEntries(
      ["DEV", "SIT", "PROD"].map((env) => [
        env,
        resolveRuntime(input.runtime, key, code, env),
      ]),
    );
  }
  const { stacks, repositories } = input.development ?? {};
  const modules = new Map(),
    repos = new Map();
  const targets = new Map(
    workloadKeys.map((key, i) => [
      key,
      i < keys.length ? "svc" + i : "unit" + (i - keys.length),
    ]),
  );
  targets.set("web0", "web0").set("web1", "web1");
  if (!Array.isArray(repositories)) fail("缺少 development.repositories");
  for (const repo of repositories) {
    for (const field of ["name", "branch", "url"]) label(repo[field], field);
    const id = "git:" + repo.name;
    if (repos.has(id) || !repo.modules?.length)
      fail("重复或空仓库 " + repo.name);
    repos.set(id, {
      ...repo,
      id,
      members: repo.modules.map((m) => {
        const target = targets.get(m.key);
        if (!target || modules.has(target))
          fail("未知或重复的源码模块 " + m.key);
        label(m.path, m.key + ".path");
        label(m.stack, m.key + ".stack");
        const stack = stacks?.[m.stack];
        checkKeys(
          stack,
          ["language", "runtime", "framework", "build"],
          m.stack,
        );
        modules.set(target, { ...m, id: target, repo: id, profile: stack });
        return target;
      }),
    });
  }
  if (modules.size !== targets.size)
    fail(
      "缺少源码模块 " +
        [...targets]
          .filter(([, id]) => !modules.has(id))
          .map(([key]) => key)
          .join(", "),
    );
  const routing = input.routing ?? { defaultAuth: "未配置", auth: {} };
  label(routing.defaultAuth, "routing.defaultAuth");
  for (const [id, policy] of Object.entries(routing.auth ?? {}))
    label(policy, "routing.auth." + id);
  deploymentConfig = {
    modules,
    repos,
    routing: { ...routing, auth: routing.auth ?? {} },
    workloads,
    layers,
    zones,
    access,
    web,
    units: mapped,
    serviceNames,
  };
  return deploymentConfig;
}

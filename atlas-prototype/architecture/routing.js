import {
  nodes,
  records,
  units,
  unitFor,
  profile,
  envs,
  workload,
  serviceIds,
  currentEnv,
} from "./model.js";
import { deploymentConfig } from "./config.js";

const prefix = (path) => path.replace(/\/\*\*$/, "").replace(/\/$/, "");
const matches = (path, root) => path === root || path.startsWith(root + "/");
export function catalog(env) {
  const routes = serviceIds.map((id, s) => {
    const unit = unitFor(s),
      gateway = "unit" + unit,
      service = workload(id, env);
    const outer = prefix(service.route),
      base = prefix(workload(gateway, env).route);
    const inner = base + "/" + service.code.slice(units[unit].id.length + 1);
    const apis = [
      ...new Set(records.filter((r) => r.s === s).map((r) => r.api)),
    ].map((api) => {
      const [method, path] = nodes[api].sub.split(" ");
      return {
        id: api,
        method,
        path,
        url: "https://" + profile(env).gateway + outer + path,
      };
    });
    return { id, s, unit, gateway, service, outer, base, inner, apis };
  });
  return routes;
}
export function resolveRequest(raw, method, env, routes = catalog(env)) {
  const input = raw.trim(),
    host = profile(env).gateway;
  if (!input) return null;
  const invalid = (message) => ({ message, ok: false, stage: 0, apis: [] });
  let url;
  try {
    if (/\s/.test(input) || input.startsWith("//")) throw Error();
    url = new URL(
      input.startsWith("/")
        ? input
        : input.includes("://")
          ? input
          : "https://" + input,
      "https://" + host,
    );
    if (
      !["https:", "http:"].includes(url.protocol) ||
      url.username ||
      url.password
    )
      throw Error();
  } catch {
    return invalid("请输入 HTTP(S) 地址或以 / 开头的 API 路径");
  }
  if (url.host !== host) {
    const other = envs.find((e) => profile(e).gateway === url.host);
    return {
      ...invalid(
        other
          ? "该域名属于 " + other + "，请切换环境"
          : "未匹配入口域名，请使用 " + host,
      ),
      other,
    };
  }
  const path = url.pathname.replace(/\/$/, "") || "/";
  const candidates = routes
    .flatMap((r) =>
      [r.outer, r.inner]
        .filter((root) => matches(path, root))
        .map((root) => ({ r, root })),
    )
    .sort((a, b) => b.root.length - a.root.length);
  const first = candidates[0];
  if (!first) {
    const unit = routes
      .filter((r) => matches(path, r.base))
      .sort((a, b) => b.base.length - a.base.length)[0];
    return {
      stage: unit ? 3 : 1,
      gateway: unit?.gateway,
      apis: [],
      path,
      host,
      message: unit
        ? "已到达 " + nodes[unit.gateway].name + "，未匹配微服务"
        : "统一网关未匹配路径",
    };
  }
  if (candidates.some((c) => c.root === first.root && c.r.id !== first.r.id))
    return {
      stage: 1,
      apis: [],
      host,
      path,
      message: "路由前缀冲突，请检查配置",
    };
  const { r, root } = first;
  const rest = path.slice(root.length) || "/";
  const possible = r.apis.filter((a) => a.path === rest);
  const apis = possible.filter((a) => method === "AUTO" || method === a.method);
  const ok = apis.length === 1;
  const message = ok
    ? apis[0].method + " " + apis[0].path + " · " + nodes[apis[0].id].name
    : apis.length
      ? "同路径有多个接口，请选择 " + possible.map((a) => a.method).join(" / ")
      : possible.length
        ? "请求方法不匹配，可用 " + possible.map((a) => a.method).join(" / ")
        : "已到达 " + nodes[r.id].name + "，无匹配接口";
  return {
    ok,
    message,
    host,
    path,
    method,
    protocol: url.protocol.slice(0, -1).toUpperCase(),
    stage: apis.length ? 5 : 4,
    apis,
    gateway: r.gateway,
    route: r,
    root,
    forward: r.inner + rest,
    target: prefix(r.service.contextRoot) + rest,
    auth:
      deploymentConfig.routing.auth[units[r.unit].id] ??
      deploymentConfig.routing.defaultAuth,
  };
}
export function routingLayout(scope, compact, focus, match) {
  const routes = catalog(currentEnv);
  const rows = new Set(scope);
  const selected = focus[0];
  const direct = routes.find(
    (r) =>
      [r.id, "pod" + r.s, "dns" + r.s, "db" + r.s].includes(selected) ||
      r.apis.some((a) => a.id === selected),
  );
  const active = match?.route || (!match ? direct : null);
  const chosen = new Set(
    routes
      .filter((r) =>
        match
          ? r.id === active?.id
          : direct
            ? r === direct
            : r.apis.some((a) => nodes[a.id].rows.some((i) => rows.has(i))),
      )
      .map((r) => r.id),
  );
  const cards = [],
    map = new Map(),
    links = [],
    labels = [],
    regions = [];
  const searching = Boolean(match || focus.length);
  function add(id, x, y, w, h, hit, options = {}) {
    if (compact && !hit) return;
    const card = {
      id,
      x,
      y,
      w,
      h,
      hit,
      small: true,
      compact: true,
      color: "#176bca",
      ...options,
    };
    cards.push(card);
    map.set(id, card);
  }
  function edge(a, b) {
    const A = map.get(a),
      B = map.get(b);
    if (!A || !B) return;
    links.push({ a, b, live: A.hit && B.hit, color: "#2471d9" });
  }
  const pitch = 47,
    H = 70 + routes.length * pitch + units.length * 8,
    W = 1330;
  const X = [96, 302, 493, 720, 966, 1211];
  const center = H * 0.43;
  const seen = (i) => !match || match.stage >= i;
  [
    "请求入口",
    "统一网关",
    "负载均衡",
    "应用网关",
    "微服务",
    "API 接口",
  ].forEach((text, i) => labels.push({ text, x: X[i], y: 24 }));
  add("ing", X[0], center, 176, 78, true, {
    title: "浏览器",
    caption: currentEnv + " · " + (match?.protocol || "HTTPS"),
    small: false,
  });
  add("proxy", X[1], center, 176, 78, seen(1), {
    caption: "路径匹配与重写",
    small: false,
  });
  add("albB", X[2], center, 148, 78, seen(2), {
    caption: "APP ID 分发",
    small: false,
  });
  edge("ing", "proxy");
  edge("proxy", "albB");
  let y = 56;
  for (const [i, u] of units.entries()) {
    const group = "unit" + i,
      cy = y + (u.services.length * pitch) / 2;
    add(
      group,
      X[3],
      cy,
      204,
      80,
      match
        ? match.gateway === group
        : u.services.some((s) => chosen.has("svc" + s)),
      { caption: workload(group, currentEnv).route },
    );
    edge("albB", group);
    for (const s of u.services) {
      const r = routes[s];
      const row = y + pitch / 2;
      add(r.id, X[4], row, 186, 40, chosen.has(r.id), { slim: true });
      edge(group, r.id);
      if (!active) {
        const a = r.apis[0];
        add(a.id, X[5], row, 214, 40, chosen.has(r.id), {
          title:
            nodes[a.id].sub +
            (r.apis.length > 1 ? "  +" + (r.apis.length - 1) : ""),
          slim: true,
          summary: true,
        });
        edge(r.id, a.id);
      }
      y += pitch;
    }
    y += 8;
  }
  if (active) {
    const spacing = 71;
    const top = Math.min(
      H - spacing * active.apis.length,
      Math.max(50, map.get(active.id).y - (spacing * active.apis.length) / 2),
    );
    active.apis.forEach((a, i) => {
      const hit = match
        ? match.apis.some((b) => b.id === a.id)
        : !active.apis.some((b) => b.id === selected) || a.id === selected;
      add(a.id, X[5], top + spacing * (i + 0.5), 216, 60, hit, {
        title: nodes[a.id].sub,
        caption: nodes[a.id].name,
        color: "#008575",
      });
      edge(active.id, a.id);
    });
    labels[5].text = nodes[active.id].name + " · API";
  }
  return {
    W,
    H,
    cards,
    map,
    labels,
    links: links.sort((a, b) => Number(a.live) - Number(b.live)),
    regions,
    searching,
    match,
    center,
  };
}

import {
  nodes,
  layers,
  web,
  units,
  zones,
  mounts,
  records,
  lanes,
} from "./model.js";
const teal = "#058875",
  blue = "#3565ce",
  violet = "#7751c3",
  slate = "#536581";
function chart() {
  const cards = [],
    links = [],
    labels = [],
    regions = [],
    map = new Map();
  function node(id, x, y, w, h, color, hit, extra = {}) {
    const item = { id, x, y, w, h, color, hit, compact: true, ...extra };
    cards.push(item);
    map.set(id, item);
  }
  function edge(a, b, color, live = true) {
    links.push({ a, b, color, live });
  }
  function region(className, x, y, w, h, text, action) {
    regions.push({ className, x, y, w, h, text, action });
  }
  function result(H) {
    return { cards, map, labels, regions, links, H };
  }
  return { node, edge, region, result };
}
export function deployment(scope, compact, kind, focus, services) {
  const { node, edge, region, result } = chart();
  const frontOnly =
    focus.length &&
    focus.every((id) => ["front", "frontIn", "albF"].includes(id));
  const apiOnly =
    focus.length &&
    focus.every((id) => /^(unit|proxy|albB|pod|svc|db|store|dns|api)/.test(id));
  const showFront =
    kind === "frontend" || (kind !== "backend" && (!compact || !apiOnly));
  const showBack =
    kind === "backend" || (kind !== "frontend" && (!compact || !frontOnly));
  const active = new Set(scope.map((i) => records[i].s));
  const exact = focus.filter((id) => /^(unit|svc|pod|db|store)\d+$/.test(id));
  if (exact.length && exact.length === focus.length) {
    active.clear();
    for (const id of exact) {
      const k = +id.match(/\d+$/)[0];
      for (const s of id.startsWith("unit") ? units[k].services : [k])
        active.add(s);
    }
  } else if (focus.some((id) => nodes[id].kind)) {
    for (const id of services) active.add(+id.slice(3));
  }
  const groups = units
    .map((u, i) => ({
      ...u,
      i,
      services: u.services.filter((s) => !compact || active.has(s)),
    }))
    .filter((u) => u.services.length);
  const pitch =
    groups.length > 2 && groups.reduce((a, u) => a + u.services.length, 0) > 10
      ? 42
      : 53;
  const block = (u) => Math.max(106, 35 + u.services.length * pitch);
  const backend = Object.keys(zones)
    .map((zone) => {
      const items = groups.filter((u) => u.zone === zone);
      return {
        zone,
        items,
        height: 34 + items.reduce((sum, u) => sum + block(u) + 9, 0),
      };
    })
    .filter((g) => g.items.length);
  const face = !apiOnly || !showBack,
    api = !frontOnly || !showFront;
  const chosenWeb = web.filter((n) => focus.includes(n.id));
  const frontend = web
    .map(({ id, zone }) => ({
      id,
      zone,
      live: face && (!chosenWeb.length || focus.includes(id)),
    }))
    .filter((item) => !compact || item.live);
  const frontPitch = showBack ? 82 : 139;
  const start = showFront ? frontend.length * frontPitch + 9 : 6;
  const total = backend.reduce((sum, g) => sum + g.height + 12, 0);
  const H = showBack ? Math.max(490, start + total) : 420;
  const top = start + (H - start - total) / 2;
  const fy = showBack ? Math.max(82, start / 2) : H / 2,
    by = top + total / 2;
  const browserY = showBack ? (showFront ? (fy + by) / 2 : by) : fy;
  const firstAccess = showFront ? fy : by;
  const lastAccess = showBack ? by : fy;
  region(
    "accessLayer",
    131,
    firstAccess - 76,
    307,
    lastAccess - firstAccess + 132,
    layers.access,
  );
  node("ing", 62, browserY, 114, 68, slate, true, { small: true });
  if (showFront) {
    node("albF", 285, fy, 154, 66, teal, face, { caption: "资源中转" });
    edge("ing", "albF", teal, face);
    frontend.forEach(({ id, zone, live }, i) => {
      const y = fy + (i - (frontend.length - 1) / 2) * frontPitch;
      region(
        zone + " resourceFrame webFrame",
        450,
        y - frontPitch / 2 + 4,
        584,
        frontPitch - 8,
        zones[zone] + "   /   " + layers.web,
      );
      node(id, 607, y, 228, showBack ? 56 : 78, teal, live);
      edge("albF", id, teal, live);
    });
  }
  if (showBack) {
    node("proxy", 207, by, 128, 66, blue, api, { caption: "API 入口" });
    node("albB", 365, by, 124, 66, blue, api, {
      caption: "负载均衡",
      small: true,
    });
    edge("ing", "proxy", blue, api);
    edge("proxy", "albB", blue, api);
    region("persistenceLayer", 846, top, 188, total - 12, layers.persistence);
    let y = top;
    for (const { zone, items, height } of backend) {
      region(
        zone + " resourceFrame apiFrame",
        450,
        y,
        384,
        height,
        zones[zone] + "   /   " + layers.api,
      );
      y += 34;
      for (const u of items) {
        const size = block(u),
          cy = y + (size + 24) / 2;
        const live = api && u.services.some((s) => active.has(s));
        region(
          "unitBox",
          462,
          y,
          360,
          size,
          "APP ID   " +
            u.id +
            "   /   " +
            u.name +
            "   ·   " +
            u.services.length +
            " 服务",
          "unit" + u.i,
        );
        region("dbGroup", 855, y, 170, 29, u.id + " · " + layers.database);
        node("unit" + u.i, 552, cy, 151, 59, blue, live, {
          small: true,
          caption: "APP ID · " + u.id,
          title: u.id + " Gateway",
        });
        edge("albB", "unit" + u.i, blue, live);
        u.services.forEach((s, i) => {
          const row = cy + (i - (u.services.length - 1) / 2) * pitch;
          const lit = api && active.has(s);
          const opt = {
            small: true,
            slim: pitch === 42,
            caption: nodes["pod" + s].sub,
          };
          node("pod" + s, 736, row, 160, pitch - 5, blue, lit, {
            ...opt,
            title: nodes["svc" + s].name,
          });
          node("db" + s, 940, row, 168, pitch - 5, violet, lit, {
            ...opt,
            slim: false,
            address: true,
            caption: nodes["db" + s].sub,
          });
          edge("unit" + u.i, "pod" + s, blue, lit);
          edge("pod" + s, "db" + s, violet, lit);
        });
        y += size + 9;
      }
      y += 12;
    }
  }
  const graph = result(H);
  if (pitch === 42 && showBack) {
    const stretch = 1.32;
    graph.W = 1040 * stretch;
    for (const box of [...graph.cards, ...graph.regions]) {
      box.x *= stretch;
      box.w *= stretch;
    }
  }
  return graph;
}
export function ownership(scope, compact, kind, focus) {
  const { node, edge, region, result } = chart();
  const selected = new Set(scope.map((i) => records[i].i));
  const sample = [1, 11, 3, 6, 13, 8];
  const base =
    kind === "all"
      ? sample
      : mounts.map((_, i) => i).filter((i) => mounts[i].domain === kind);
  const ids = focus.length
    ? compact
      ? [...selected]
      : [...new Set([...base, ...selected])]
    : base;
  const live = (i) => !focus.length || selected.has(i);
  const siteOrder = ["siteRoot", "siteTalent", "sitePartner"];
  const shown = ids.sort(
    (a, b) =>
      siteOrder.indexOf(mounts[a].sites[0]) -
        siteOrder.indexOf(mounts[b].sites[0]) ||
      mounts[a].owner.localeCompare(mounts[b].owner),
  );
  const H = Math.max(560, 115 + shown.length * 72);
  const columns = [siteOrder, ["owner0", "owner1", "owner2"]];
  region(
    "mountTree",
    10,
    6,
    1020,
    56,
    "开发者门户    developer.huawei.com      ›      Talent 人才站    /cn/talent",
  );
  for (const [i, title] of [
    "挂载门户",
    "页面  ·  业务归属",
    "提供应用  ·  团队",
  ].entries())
    region("columnHeading", [10, 370, 730][i], 74, 300, 32, title);
  columns.forEach((col, k) => {
    const items = col.filter((id) =>
      shown.some((i) =>
        k ? mounts[i].owner === id : mounts[i].sites.includes(id),
      ),
    );
    items.forEach((id, j) => {
      const y = 110 + ((H - 110) * (j + 0.5)) / items.length;
      const active = shown.some(
        (i) =>
          live(i) &&
          (k ? mounts[i].owner === id : mounts[i].sites.includes(id)),
      );
      node(id, k ? 880 : 160, y, 289, 88, k ? teal : blue, active, {
        caption: id === "siteTalent" ? "/cn/talent" : nodes[id].sub,
      });
    });
  });
  shown.forEach((i, j) => {
    const m = mounts[i],
      y = 110 + ((H - 110) * (j + 0.5)) / shown.length;
    node(m.page, 520, y, 258, 60, lanes[Math.floor(i / 4)][2], live(i), {
      caption: nodes[m.domain].name + " · " + nodes["b" + i].name,
    });
    m.sites.forEach((id) => edge(id, m.page, blue, live(i)));
    edge(m.page, m.owner, teal, live(i));
  });
  return result(H);
}

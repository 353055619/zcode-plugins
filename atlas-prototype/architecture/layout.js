import { developerLayout } from "./developer.js";
import { routingLayout } from "./routing.js";
import { deployment, ownership } from "./topology.js";
import {
  nodes,
  records,
  flows,
  lanes,
  lookup,
  serviceIds,
  common,
  types,
  edges,
  deps,
  relatedServices,
} from "./model.js";
const indexes = (n, prefix) => Array.from({ length: n }, (_, i) => prefix + i);
export const all = records.map((_, i) => i);
export function layout(
  area,
  tab,
  scope,
  compact,
  route = 0,
  kind = "all",
  focus = [],
  match = null,
) {
  if (area === 3 && tab === 2)
    return routingLayout(scope, compact, focus, match);
  if (area === 1 && tab === 2) return developerLayout(scope, compact, focus);
  const cards = [],
    labels = [],
    links = [],
    scenes = area === 4;
  const selectedRows = new Set(scope),
    seenLinks = new Set();
  const serviceSet = relatedServices(focus, scope);
  if (area === 3 && tab === 0)
    return deployment(scope, compact, kind, focus, serviceSet);
  if (area === 1 && tab === 4) return ownership(scope, compact, kind, focus);
  const hits = (id) => {
    const key = id.match(/^(svc|pod|db|store)(\d+)$/);
    if (
      key &&
      focus.length &&
      !(area === 3 && tab === 2) &&
      !scenes &&
      area !== 2
    )
      return serviceSet.has("svc" + key[2]);
    return nodes[id].rows.some(
      (r) =>
        selectedRows.has(r) &&
        (!key || "svc" + records[r].s === "svc" + key[2]),
    );
  };
  const include = (id) => !compact || hits(id);
  const add = (id, x, y, w = 196, h = 78, extra = {}) =>
    cards.push({ id, x, y, w, h, hit: hits(id), ...extra });
  const line = (a, b, live = true, returning = false) => {
    const key = a + "|" + b + "|" + live;
    if (seenLinks.has(key)) return;
    seenLinks.add(key);
    links.push({ a, b, live, returning });
  };
  let H = 550;
  if (area === 0 && tab === 1) {
    const ids = flows[route][1].map((i) => "b" + i);
    const roles = ["学生", "教师"];
    roles.forEach((text, r) =>
      labels.push({ x: 53, y: 210 + r * 188, text, role: true }),
    );
    const phases = [
      ["发布", "领取", "诊断", "定制"],
      ["提出假设", "协作分析", "实验", "对比"],
      ["提交", "评阅", "答辩", "认证"],
      ["认证", "选课", "分班", "同步"],
      ["上传", "检索", "实验", "归档"],
      ["分析", "预警", "通知", "同步"],
    ][route];
    ids.forEach((id, k) => {
      const x = 215 + k * 233,
        person = lookup(+id.slice(1));
      labels.push({ x, y: 97, text: phases[k], phase: true });
      if (!include(id)) return;
      add(id, x, person === "学生" ? 210 : 398, 194, 88, {
        journey: nodes[id].sub,
      });
      if (k && include(ids[k - 1]))
        line(ids[k - 1], id, hits(ids[k - 1]) && hits(id));
    });
    if (route === 2 && include("b8") && include("b9"))
      line("b9", "b8", hits("b9") && hits("b8"), true);
  } else if (area === 0) {
    const groups = lanes.map((_, i) =>
      indexes(4, "b")
        .map((_, k) => "b" + (i * 4 + k))
        .filter(include),
    );
    const count = groups.filter((g) => g.length).length;
    H = Math.max(550, 28 + count * 117);
    let r = 0;
    groups.forEach((group, i) => {
      if (!group.length) return;
      const y =
        H / 2 + 14 + (r++ - (count - 1) / 2) * Math.min(155, (H - 24) / count);
      labels.push({
        x: 14,
        y: y - (count > 4 ? 54 : 64),
        text: tab ? flows[i][0] : lanes[i][0],
        domain: i,
        wide: true,
      });
      group.forEach((id, k) => {
        const idx = +id.slice(1);
        add(
          id,
          tab ? 117 + k * 273 : 132 + k * 259,
          y,
          tab ? 207 : 232,
          count > 4 ? 78 : 88,
          { color: lanes[i][2], journey: tab ? lookup(idx) : null },
        );
        if (tab && k > 0 && +group[k - 1].slice(1) === idx - 1)
          line(group[k - 1], id, hits(group[k - 1]) && hits(id));
      });
      if (tab && i === 2 && group.includes("b8") && group.includes("b9"))
        line("b9", "b8", hits("b9") && hits("b8"), true);
    });
  } else if (area === 1 && tab === 3) {
    const groupA = serviceIds.filter((id) => !common.includes(+id.slice(3)));
    const groupB = common.map((n) => "svc" + n);
    const visible = (id) =>
      include(id) &&
      (!deps[id] ||
        kind === "all" ||
        nodes[id].kind === kind ||
        focus.includes(id));
    const active = (e) => e.rows.some((r) => selectedRows.has(r));
    const isComp = (id) => !!deps[id];
    const direct = focus.filter((id) => isComp(id) || id.startsWith("svc"));
    const lit = new Set();
    if (direct.length) {
      for (const id of direct) {
        for (const way of ["a", "b"]) {
          const seen = new Set([id]);
          for (const n of seen)
            for (const e of edges)
              if (e[way] === n) {
                lit.add(e);
                seen.add(way === "a" ? e.b : e.a);
              }
        }
      }
    }
    const selectedEdges = edges.filter((e) => visible(e.a) && visible(e.b));
    const live = (e) =>
      direct.length === focus.length && direct.length > 0
        ? lit.has(e)
        : active(e);
    const connected = new Set([
      ...serviceSet,
      ...direct,
      ...selectedEdges.filter(live).flatMap((e) => [e.a, e.b]),
    ]);
    const columns = [groupA, groupB, Object.keys(deps)].map((ids) =>
      ids.filter((id) => visible(id) && (!compact || connected.has(id))),
    );
    const rows = Math.max(...columns.map((c) => c.length));
    H = Math.max(570, 60 + rows * 60);
    columns.forEach((ids, k) => {
      const x = [146, 520, 894][k],
        pitch = Math.min(104, (H - 51) / ids.length);
      labels.push({
        x,
        y: 18,
        text: [
          "业务微服务",
          "共享微服务",
          kind === "all" ? "平台依赖" : types[kind][0],
        ][k],
        num: ids.length || undefined,
      });
      ids.forEach((id, j) => {
        const dep = nodes[id].kind;
        add(
          id,
          x,
          H / 2 + 22 + (j - (ids.length - 1) / 2) * pitch,
          258,
          Math.min(pitch - 9, 74),
          {
            compact: true,
            hit: focus.length ? connected.has(id) : true,
            color: types[dep][1],
          },
        );
      });
    });
    for (const e of selectedEdges) {
      if (compact && !live(e)) continue;
      links.push({
        ...e,
        live: live(e),
        color: types[nodes[e.b].kind][1],
        skip: groupA.includes(e.a) && isComp(e.b),
      });
    }
  } else if (area === 1 && tab === 1) {
    const services = serviceIds.filter(include);
    const columns = services.length <= 3 ? services.length : 3;
    const heights = Array(columns).fill(7);
    const apiIndex = new Map();
    for (const n of Object.values(nodes)) {
      if (n.area !== 1 || n.tab !== 1 || !include(n.id)) continue;
      for (const service of new Set(n.rows.map((r) => "svc" + records[r].s))) {
        if (!apiIndex.has(service)) apiIndex.set(service, []);
        apiIndex.get(service).push(n);
      }
    }
    for (const id of services) {
      const apis = apiIndex.get(id) || [];
      const col = heights.indexOf(Math.min(...heights)),
        x = 520 + (col - (columns - 1) / 2) * 345;
      add(id, x, heights[col] + 30, 314, 60, {
        compact: true,
        color: "#2059bb",
      });
      heights[col] += 66;
      for (const n of apis) {
        add(n.id, x, heights[col] + 25, 300, 50, { compact: true });
        heights[col] += 54;
      }
      heights[col] += 16;
    }
    H = Math.max(550, ...heights);
  } else {
    let columns, heads, relation;
    if (scenes) {
      heads = ["功能模块", "页面入口", "调用接口", "微服务", "数据表"];
      relation = (r) => [
        "b" + r.i,
        "page" + r.i,
        r.api,
        "svc" + r.s,
        "tbl" + r.e,
      ];
    } else if (area === 1 && tab === 0) {
      heads = ["客户端", "接入层", "服务层", "数据存储"];
      relation = (r) => [r.ids[2], "gw", "svc" + r.s, "db" + r.s];
    } else if (area === 2) {
      heads = tab
        ? ["访问服务", "数据库", "物理表"]
        : ["业务能力", "业务实体", "数据归属"];
      relation = (r) =>
        tab
          ? ["svc" + r.s, "db" + r.s, "tbl" + r.e]
          : ["b" + r.i, "ent" + r.e, "db" + r.s];
    } else {
      heads = ["运行组件", "支撑对象", "编排平台"];
      relation = (r) => [
        ["vue", r.ids[2], "k8s"],
        ["ng", "gw", "k8s"],
        ["java", "svc" + r.s, "k8s"],
        ["sql", "db" + r.s, "k8s"],
      ];
    }
    columns = heads.map(() => []);
    const present = heads.map(() => new Set());
    function insert(k, id) {
      if (!present[k].has(id)) {
        present[k].add(id);
        columns[k].push(id);
      }
    }
    const multi = area === 3 && tab === 1;
    const selected = compact || scenes ? scope : all;
    selected.forEach((i) => {
      const path = relation(records[i]);
      for (const row of multi ? path : [path])
        row.forEach((id, k) => {
          insert(k, id);
          if (k) line(row[k - 1], id, selectedRows.has(i));
        });
    });
    if (area === 1 && tab === 0) {
      for (const i of selected)
        for (const id of records[i].ids.filter((s) => s.startsWith("svc"))) {
          if (!serviceSet.has(id)) continue;
          const n = id.slice(3),
            a = "gw",
            b = id,
            c = "db" + n;
          insert(2, b);
          insert(3, c);
          line(a, b, selectedRows.has(i));
          line(b, c, selectedRows.has(i));
        }
    }
    if (area === 3 && tab === 1) {
      for (const id of serviceSet) {
        const n = id.slice(3);
        for (const [src, dst] of [
          ["java", id],
          ["sql", "db" + n],
        ]) {
          insert(1, dst);
          line(src, dst);
          line(dst, "k8s");
        }
      }
    }
    if (scenes) {
      const ranks = new Map(columns[3].map((id, i) => [id, i])),
        order = new Map();
      for (const { a, b } of links) {
        const svc = ranks.has(a) ? a : b,
          other = svc === a ? b : a;
        if (ranks.has(svc))
          order.set(
            other,
            Math.min(order.get(other) ?? Infinity, ranks.get(svc)),
          );
      }
      for (const index of [2, 4])
        columns[index].sort(
          (a, b) => (order.get(a) ?? -1) - (order.get(b) ?? -1),
        );
    }
    const max = Math.max(...columns.map((c) => c.length));
    H = Math.max(550, 66 + max * (scenes ? 69 : 57));
    const step = 1040 / columns.length;
    columns.forEach((ids, i) => {
      const x = (i + 0.5) * step;
      labels.push({ x, y: 19, text: heads[i], num: ids.length });
      const pitch = Math.min(142, (H - 56) / ids.length);
      ids.forEach((id, k) => {
        const short = ids.length > 6 || pitch < 80;
        add(
          id,
          x,
          H / 2 + 25 + (k - (ids.length - 1) / 2) * pitch,
          Math.min(step - 48, 248),
          Math.min(pitch - 10, 84),
          { compact: short, small: scenes },
        );
      });
    });
  }
  const map = new Map(cards.map((c) => [c.id, c]));
  const valid = links
    .filter((l) => map.has(l.a) && map.has(l.b))
    .sort((a, b) => Number(a.live) - Number(b.live));
  return { cards, labels, links: valid, map, H };
}

import { modules, repos, nodes } from "./model.js";

export function members(id) {
  if (nodes[id]?.targets) return nodes[id].targets;
  if (repos.has(id)) return repos.get(id).members;
  if (id.startsWith("stack:")) {
    const { stack } = modules.get(id.slice(6));
    return [...modules.values()]
      .filter((m) => m.stack === stack)
      .map((m) => m.id);
  }
  const key = id.replace(/^(pod|dns|store|db)(\d+)$/, "svc$2");
  if (modules.has(key)) return [key];
  if (id === "vue") return ["web0", "web1"];
  if (id === "java")
    return [...modules.keys()].filter(
      (k) => modules.get(k).profile.language === "Java",
    );
}

export function developerLayout(scope, compact, focus) {
  const selected = new Set(scope),
    active = new Set();
  for (const key of focus) {
    const targets = members(key);
    if (targets) for (const id of targets) active.add(id);
    else
      for (const id of modules.keys())
        if (nodes["stack:" + id].rows.some((r) => selected.has(r)))
          active.add(id);
  }
  const cards = [],
    links = [],
    regions = [];
  const labels = [
    "代码仓库",
    "应用 / 微服务",
    "语言",
    "运行时",
    "框架",
    "构建工具",
  ].map((text, i) => ({ text, x: [166, 506, 764, 914, 1064, 1214][i], y: 19 }));
  let y = 40;
  for (const repo of repos.values()) {
    const hit = (id) => !focus.length || active.has(id);
    const ids = repo.members.filter((id) => !compact || hit(id));
    if (!ids.length) continue;
    const h = ids.length * 40 + 10;
    regions.push({ className: "devBand", x: 3, y, w: 1298, h });
    cards.push({
      id: repo.id,
      x: 166,
      y: y + h / 2,
      w: 296,
      h: Math.min(60, h - 6),
      hit: ids.some(hit),
      color: "#7042ce",
      compact: true,
    });
    ids.forEach((id, i) => {
      const m = modules.get(id),
        stackId = "stack:" + id;
      const row = {
        y: y + 25 + i * 40,
        h: 34,
        hit: hit(id),
        small: true,
        slim: true,
      };
      cards.push(
        { ...row, id, x: 506, w: 246, color: "#265ecb" },
        {
          ...row,
          id: stackId,
          x: 989,
          w: 616,
          fields: m.components,
          title: nodes[id].name + " 技术栈",
          color: "#078474",
        },
      );
      links.push(
        { a: repo.id, b: id, live: hit(id), color: "#8051d6" },
        { a: id, b: stackId, live: hit(id), color: "#159882" },
      );
    });
    y += h + 5;
  }
  return {
    cards,
    labels,
    regions,
    links,
    map: new Map(cards.map((c) => [c.id, c])),
    W: 1304,
    H: y,
  };
}

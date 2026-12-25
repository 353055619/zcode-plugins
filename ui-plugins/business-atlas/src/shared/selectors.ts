import type {
  AtlasState,
  ConnectionKind,
  Endpoint,
  Id,
  Journey,
  Module,
  Service,
  Step,
  Traffic,
} from "./types.ts";

/* ---------- 功能树 ---------- */

export function roots(modules: Module[]): Module[] {
  return modules.filter((m) => m.parentId === null);
}

/** 直接下级，按数组顺序（即用户排序）。 */
export function children(modules: Module[], parentId: Id | null): Module[] {
  return modules.filter((m) => m.parentId === parentId);
}

/** 从根到直接上级的路径。 */
export function ancestors(modules: Module[], id: Id): Module[] {
  const byId = new Map(modules.map((m) => [m.id, m]));
  const path: Module[] = [];
  const seen = new Set<Id>([id]);
  let cur = byId.get(id)?.parentId ?? null;
  while (cur !== null && !seen.has(cur)) {
    const m = byId.get(cur);
    if (!m) break;
    path.unshift(m);
    seen.add(cur);
    cur = m.parentId;
  }
  return path;
}

/** 全部下级（不含自身），按数组顺序。 */
export function descendants(modules: Module[], id: Id): Module[] {
  const out: Module[] = [];
  const frontier: Id[] = [id];
  for (let i = 0; i < frontier.length; i++) {
    for (const m of modules) {
      if (m.parentId === frontier[i]) {
        out.push(m);
        frontier.push(m.id);
      }
    }
  }
  return out;
}

export function isDescendant(modules: Module[], ancestorId: Id, id: Id): boolean {
  return ancestors(modules, id).some((m) => m.id === ancestorId);
}

/** 所属业务领域（顶层模块）。 */
export function domainOf(modules: Module[], id: Id): Module | null {
  const path = ancestors(modules, id);
  return path[0] ?? null;
}

export function depthOf(modules: Module[], id: Id): number {
  return ancestors(modules, id).length;
}

/** 当前展开状态下可见的模块 ID。 */
export function visibleIds(modules: Module[]): Set<Id> {
  const visible = new Set<Id>();
  const walk = (parentId: Id | null) => {
    for (const m of children(modules, parentId)) {
      visible.add(m.id);
      if (!m.collapsed) walk(m.id);
    }
  };
  walk(null);
  return visible;
}

/** 从 id 向上找最近的可见模块；自身可见时返回自身。 */
export function nearestVisible(modules: Module[], visible: Set<Id>, id: Id): Module | null {
  const byId = new Map(modules.map((m) => [m.id, m]));
  let cur: Module | undefined = byId.get(id);
  while (cur && !visible.has(cur.id)) cur = byId.get(cur.parentId ?? "");
  return cur ?? null;
}

export const unique = <T extends { id: Id }>(items: T[]): T[] => {
  const seen = new Set<Id>();
  return items.filter((item) => (seen.has(item.id) ? false : (seen.add(item.id), true)));
};

/* ---------- 微服务与接口 ---------- */

/** 模块勾选使用的接口。 */
export function moduleEndpoints(state: AtlasState, moduleId: Id): Endpoint[] {
  return state.endpoints.filter((e) => e.moduleIds.includes(moduleId));
}

/** 模块关联的服务。 */
export function moduleServices(state: AtlasState, moduleId: Id): Service[] {
  return state.services.filter((s) => s.moduleIds.includes(moduleId));
}

export function dayCount(traffic: Traffic, endpointId: Id, date: string) {
  return traffic[endpointId]?.[date];
}

export interface Stats {
  /** 当天有记录的接口数。 */
  recorded: number;
  /** 参与统计的接口数（已去重）。 */
  covered: number;
  /** 当天有记录的接口请求量合计；没有记录时为 null。 */
  total: number | null;
  /** 含示例值。 */
  sample: boolean;
}

/** 只统计当天有记录的不同接口；total 是接口全天总计，包含其他调用方。 */
export function statsFor(endpoints: Endpoint[], traffic: Traffic, date: string): Stats {
  const records = unique(endpoints)
    .map((e) => traffic[e.id]?.[date])
    .filter((r): r is NonNullable<typeof r> => r !== undefined);
  return {
    recorded: records.length,
    covered: unique(endpoints).length,
    total: records.length ? records.reduce((sum, r) => sum + r.count, 0) : null,
    sample: records.some((r) => r.sample),
  };
}

export interface Rollup {
  services: Service[];
  endpoints: Endpoint[];
  stats: Stats;
}

/** 跨模块汇总：服务、接口都按 ID 去重，共享接口的请求量只算一次。 */
export function rollup(state: AtlasState, moduleIds: Id[], date: string): Rollup {
  const wanted = new Set(moduleIds);
  const services = state.services.filter((s) => s.moduleIds.some((id) => wanted.has(id)));
  const endpoints = state.endpoints.filter((e) => e.moduleIds.some((id) => wanted.has(id)));
  return { services, endpoints, stats: statsFor(endpoints, state.traffic, date) };
}

/* ---------- 旅程 ---------- */

export interface Usage {
  journey: Journey;
  /** 步骤序号，从 0 开始。 */
  indexes: number[];
}

export function moduleUsage(state: AtlasState, moduleId: Id): Usage[] {
  return state.journeys
    .map((journey) => ({
      journey,
      indexes: journey.steps.flatMap((s, i) => (s.moduleId === moduleId ? [i] : [])),
    }))
    .filter((u) => u.indexes.length > 0);
}

export interface Edge {
  id: Id;
  from: number;
  to: number;
  kind: ConnectionKind;
  label: string;
  /** 用户显式添加的连线。 */
  explicit: boolean;
}

export interface Graph {
  edges: Edge[];
  /** 第一个带退回分支的步骤；从它出发的连线用绿色表示「通过之后」。 */
  decision: number | null;
}

/**
 * 旅程连线：相邻步骤之间隐含「通过」，可选步骤不占主线；
 * 用户显式添加的连线（退回、可选、通过）叠加或替换同起终点的隐含连线。
 */
export function journeyGraph(journey: Journey): Graph {
  const steps = journey.steps;
  const edges: Edge[] = [];
  for (let i = 0; i < steps.length - 1; i++) {
    if (steps[i].optional) continue;
    let j = i + 1;
    while (j < steps.length && steps[j].optional) j++;
    if (j < steps.length) edges.push({ id: `seq-${i}`, from: i, to: j, kind: "pass", label: "", explicit: false });
  }
  for (const c of journey.connections) {
    const from = steps.findIndex((s) => s.id === c.from);
    const to = steps.findIndex((s) => s.id === c.to);
    if (from < 0 || to < 0 || from === to) continue;
    const at = edges.findIndex((e) => e.from === from && e.to === to);
    const edge: Edge = { id: c.id, from, to, kind: c.kind, label: c.label, explicit: true };
    if (at >= 0) edges[at] = edge;
    else edges.push(edge);
  }
  // 第一个可能「退回」的步骤是判定点；从它出发的连线表示通过之后的主线。
  let decision: number | null = null;
  for (const e of edges) {
    if (e.explicit && e.kind === "return" && (decision === null || e.from < decision)) decision = e.from;
  }
  return { edges, decision };
}

/* ---------- 反查 ---------- */

export interface ImpactModule {
  module: Module;
  usage: Usage[];
}

export interface Impact {
  endpoint: Endpoint;
  service: Service | null;
  modules: ImpactModule[];
  /** 涉及的步骤总数。 */
  steps: number;
}

/**
 * 从接口反查业务影响。证据只到模块级，调用方应把结果标为「可能受影响」。
 */
export function endpointImpact(state: AtlasState, endpointId: Id): Impact | null {
  const endpoint = state.endpoints.find((e) => e.id === endpointId);
  if (!endpoint) return null;
  const modules = endpoint.moduleIds.flatMap((id) => {
    const module = state.modules.find((m) => m.id === id);
    return module ? [{ module, usage: moduleUsage(state, id) }] : [];
  });
  return {
    endpoint,
    service: state.services.find((s) => s.id === endpoint.serviceId) ?? null,
    modules,
    steps: modules.reduce((sum, m) => sum + m.usage.reduce((n, u) => n + u.indexes.length, 0), 0),
  };
}

/* ---------- 搜索 ---------- */

export interface SearchResults {
  journeys: Journey[];
  modules: Module[];
  endpoints: { endpoint: Endpoint; modules: Module[] }[];
}

const fold = (value: string) => value.toLowerCase();

/** 模块是否匹配关键词：名称、能力、说明、页面，以及关联的服务标识和勾选的接口路径。 */
export function moduleMatches(state: AtlasState, module: Module, key: string): boolean {
  if (!key) return true;
  const texts = [
    module.name,
    module.description,
    ...state.capabilities.filter((c) => module.capabilityIds.includes(c.id)).flatMap((c) => [c.name, c.description]),
    ...state.pages.filter((p) => module.pageIds.includes(p.id)).flatMap((p) => [p.name, p.route]),
    ...moduleServices(state, module.id).flatMap((s) => [s.name, s.code]),
    ...moduleEndpoints(state, module.id).map((e) => `${e.method} ${e.path}`),
  ];
  return texts.some((t) => fold(t).includes(key));
}

export function search(state: AtlasState, query: string): SearchResults {
  const key = fold(query.trim());
  if (!key) return { journeys: [], modules: [], endpoints: [] };
  const journeys = state.journeys.filter((j) => fold(j.name + " " + j.goal).includes(key));
  const modules = state.modules.filter((m) => moduleMatches(state, m, key));
  const endpoints = state.endpoints
    .filter((e) => {
      const service = state.services.find((s) => s.id === e.serviceId);
      return [`${e.method} ${e.path}`, e.method, e.path, e.description, service?.code ?? "", service?.name ?? ""]
        .some((t) => fold(t).includes(key));
    })
    .map((endpoint) => ({
      endpoint,
      modules: endpoint.moduleIds.flatMap((id) => state.modules.filter((m) => m.id === id)),
    }));
  return { journeys, modules, endpoints };
}

/* ---------- 删除影响 ---------- */

export type Target =
  | { kind: "module"; id: Id }
  | { kind: "capability"; id: Id }
  | { kind: "page"; id: Id }
  | { kind: "journey"; id: Id }
  | { kind: "service"; id: Id }
  | { kind: "endpoint"; id: Id };

/** 删除前的中文影响说明，每条一项。 */
export function deleteImpact(state: AtlasState, target: Target): string[] {
  const out: string[] = [];
  if (target.kind === "module") {
    const module = state.modules.find((m) => m.id === target.id);
    if (!module) return out;
    const sub = descendants(state.modules, target.id);
    if (sub.length) out.push(`同时删除 ${sub.length} 个下级功能：${sub.map((m) => m.name).join("、")}`);
    const ids = new Set([target.id, ...sub.map((m) => m.id)]);
    const usage = state.journeys.flatMap((j) =>
      j.steps.flatMap((s: Step, i: number) => (s.moduleId && ids.has(s.moduleId) ? [`${j.name} · 第 ${i + 1} 步「${s.title}」`] : [])),
    );
    if (usage.length) out.push(`${usage.length} 个旅程步骤将变为未绑定（能力缺口），旅程本身保留：${usage.join("；")}`);
    const services = state.services.filter((s) => s.moduleIds.some((id) => ids.has(id)));
    if (services.length) out.push(`解除 ${services.length} 个微服务的关联：${services.map((s) => s.name).join("、")}；服务和历史请求量保留`);
  } else if (target.kind === "capability") {
    const used = state.modules.filter((m) => m.capabilityIds.includes(target.id));
    out.push(`${used.length} 个模块将不再引用这项能力，模块本身保留`);
  } else if (target.kind === "page") {
    const used = state.modules.filter((m) => m.pageIds.includes(target.id));
    out.push(`${used.length} 个模块将不再关联这个页面，模块本身保留`);
  } else if (target.kind === "journey") {
    const journey = state.journeys.find((j) => j.id === target.id);
    out.push(`删除旅程及其 ${journey?.steps.length ?? 0} 个步骤；步骤绑定的模块保留`);
  } else if (target.kind === "service") {
    const service = state.services.find((s) => s.id === target.id);
    const endpoints = state.endpoints.filter((e) => e.serviceId === target.id);
    const days = endpoints.reduce((n, e) => n + Object.keys(state.traffic[e.id] ?? {}).length, 0);
    out.push(`同时删除该服务的 ${endpoints.length} 个接口和 ${days} 条请求量记录，此操作无法撤销（可先从变更记录恢复）`);
    if (service?.moduleIds.length) out.push(`解除 ${service.moduleIds.length} 个模块的关联，模块本身保留`);
  } else if (target.kind === "endpoint") {
    const endpoint = state.endpoints.find((e) => e.id === target.id);
    const days = Object.keys(state.traffic[target.id] ?? {}).length;
    out.push(`删除接口及 ${days} 条请求量记录；${endpoint?.moduleIds.length ?? 0} 个关联模块保留`);
  }
  return out;
}

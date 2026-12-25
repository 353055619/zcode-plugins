import { nowIso } from "./dates.ts";
import { newId } from "./ids.ts";
import {
  HTTP_METHODS,
  type Id,
  SCHEMA_VERSION,
  SYSTEM_KIND,
  type AtlasState,
  type Capability,
  type Connection,
  type DayCount,
  type DocLink,
  type Endpoint,
  type HttpMethod,
  type Journey,
  type Module,
  type Page,
  type Role,
  type Service,
  type Step,
  type StepKind,
  type SystemInfo,
  type Traffic,
} from "./types.ts";

export const DEFAULT_MODULE_ICON = "box";
export const DEFAULT_ROLE_ICON = "user";
export const MAX_NAME = 120;

/* ---------- 工厂 ---------- */

export function createDocLink(fields: Partial<DocLink> = {}): DocLink {
  return { id: fields.id ? fields.id : newId("doc"), title: fields.title ?? "", url: fields.url ?? "" };
}

export function createCapability(fields: Partial<Capability> = {}): Capability {
  return {
    id: fields.id ? fields.id : newId("cap"),
    name: fields.name ?? "新能力",
    description: fields.description ?? "",
    roles: fields.roles ? [...fields.roles] : [],
    rules: fields.rules ? [...fields.rules] : [],
    docs: fields.docs ? fields.docs.map((d) => ({ ...d })) : [],
  };
}

export function createPage(fields: Partial<Page> = {}): Page {
  return {
    id: fields.id ? fields.id : newId("page"),
    name: fields.name ?? "新页面",
    route: fields.route ?? "",
    note: fields.note ?? "",
  };
}

export function createModule(fields: Partial<Module> = {}): Module {
  return {
    id: fields.id ? fields.id : newId("m"),
    name: fields.name ?? "新功能",
    parentId: fields.parentId ?? null,
    capabilityIds: fields.capabilityIds ? [...fields.capabilityIds] : [],
    description: fields.description ?? "",
    pageIds: fields.pageIds ? [...fields.pageIds] : [],
    docs: fields.docs ? fields.docs.map((d) => ({ ...d })) : [],
    icon: fields.icon ?? DEFAULT_MODULE_ICON,
    collapsed: fields.collapsed ?? false,
  };
}

export function createRole(fields: Partial<Role> = {}): Role {
  return {
    id: fields.id ? fields.id : newId("role"),
    name: fields.name ?? "新角色",
    icon: fields.icon ?? DEFAULT_ROLE_ICON,
  };
}

export function createStep(fields: Partial<Step> = {}): Step {
  const kind: StepKind = fields.moduleId ? "system" : fields.kind === "offline" ? "offline" : "gap";
  return {
    id: fields.id ? fields.id : newId("step"),
    moduleId: fields.moduleId ?? null,
    roleId: fields.roleId ?? null,
    phaseId: fields.phaseId ?? null,
    title: fields.title ?? "新步骤",
    action: fields.action ?? "",
    note: fields.note ?? "",
    kind,
    optional: fields.optional ?? false,
  };
}

export function createJourney(fields: Partial<Journey> = {}): Journey {
  return {
    id: fields.id ? fields.id : newId("j"),
    name: fields.name ?? "新旅程",
    goal: fields.goal ?? "",
    roles: fields.roles ? fields.roles.map((r) => ({ ...r })) : [],
    phases: fields.phases ? fields.phases.map((p) => ({ ...p })) : [],
    steps: fields.steps ? fields.steps.map((s) => ({ ...s })) : [],
    connections: fields.connections ? fields.connections.map((c) => ({ ...c })) : [],
  };
}

export function createService(fields: Partial<Service> = {}): Service {
  return {
    id: fields.id ? fields.id : newId("svc"),
    name: fields.name ?? "新服务",
    code: fields.code ?? "",
    repo: fields.repo ?? "",
    moduleIds: fields.moduleIds ? [...fields.moduleIds] : [],
  };
}

export function createEndpoint(fields: Partial<Endpoint> = {}): Endpoint {
  return {
    id: fields.id ? fields.id : newId("ep"),
    serviceId: fields.serviceId ?? "",
    method: (fields.method ?? "GET") as HttpMethod,
    path: fields.path ?? "/",
    description: fields.description ?? "",
    doc: fields.doc ?? "",
    moduleIds: fields.moduleIds ? [...fields.moduleIds] : [],
  };
}

export function createSystemInfo(fields: Partial<SystemInfo> = {}): SystemInfo {
  const now = fields.createdAt ?? nowIso();
  return {
    kind: SYSTEM_KIND,
    schemaVersion: SCHEMA_VERSION,
    id: fields.id ? fields.id : newId("sys"),
    name: fields.name ?? "未命名系统",
    description: fields.description ?? "",
    createdAt: now,
    updatedAt: fields.updatedAt ?? now,
    revision: fields.revision ?? 0,
  };
}

/** 空白系统：没有任何领域和模块。 */
export function blankState(name: string, description = ""): AtlasState {
  return {
    system: createSystemInfo({ name, description }),
    capabilities: [],
    modules: [],
    pages: [],
    journeys: [],
    services: [],
    endpoints: [],
    traffic: {},
  };
}

/* ---------- 读取时的宽容规范化 ---------- */

class NormalizeError extends Error {}

const fail: (path: string, message: string) => never = (path, message) => {
  throw new NormalizeError(`${path}：${message}`);
};

const str = (value: unknown, path: string, fallback = ""): string => {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "string") fail(path, "应为文本");
  return value;
};

const bool = (value: unknown, path: string, fallback = false): boolean => {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "boolean") fail(path, "应为布尔值");
  return value;
};

const list = (value: unknown, path: string): unknown[] => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) fail(path, "应为数组");
  return value;
};

const strList = (value: unknown, path: string): string[] =>
  list(value, path).map((v, i) => str(v, `${path}[${i}]`));

const rec = (value: unknown, path: string): Record<string, unknown> => {
  if (value === undefined) return {};
  if (value === null || typeof value !== "object" || Array.isArray(value)) fail(path, "应为对象");
  return value as Record<string, unknown>;
};

const docs = (value: unknown, path: string): DocLink[] =>
  list(value, path).map((v, i) => {
    const d = rec(v, `${path}[${i}]`);
    return createDocLink({
      id: str(d.id, `${path}[${i}].id`, newId("doc")),
      title: str(d.title, `${path}[${i}].title`),
      url: str(d.url, `${path}[${i}].url`),
    });
  });

const isMethod = (value: string): value is HttpMethod =>
  (HTTP_METHODS as readonly string[]).includes(value);

/** 把任意输入整理成完整的 AtlasState；结构不对时抛错并指出位置。 */
export function normalizeState(raw: unknown): AtlasState {
  const root = rec(raw, "数据");
  const s = rec(root.system, "system");
  const system: SystemInfo = {
    kind: SYSTEM_KIND,
    schemaVersion: SCHEMA_VERSION,
    id: str(s.id, "system.id", newId("sys")),
    name: str(s.name, "system.name", "未命名系统"),
    description: str(s.description, "system.description"),
    createdAt: str(s.createdAt, "system.createdAt", nowIso()),
    updatedAt: str(s.updatedAt, "system.updatedAt", nowIso()),
    revision: typeof s.revision === "number" && Number.isInteger(s.revision) && s.revision >= 0
      ? s.revision
      : 0,
  };

  const capabilities = list(root.capabilities, "capabilities").map((v, i) => {
    const p = `capabilities[${i}]`;
    const c = rec(v, p);
    return createCapability({
      id: str(c.id, `${p}.id`, newId("cap")),
      name: str(c.name, `${p}.name`),
      description: str(c.description, `${p}.description`),
      roles: strList(c.roles, `${p}.roles`),
      rules: strList(c.rules, `${p}.rules`),
      docs: docs(c.docs, `${p}.docs`),
    });
  });

  const pages = list(root.pages, "pages").map((v, i) => {
    const p = `pages[${i}]`;
    const c = rec(v, p);
    return createPage({
      id: str(c.id, `${p}.id`, newId("page")),
      name: str(c.name, `${p}.name`),
      route: str(c.route, `${p}.route`),
      note: str(c.note, `${p}.note`),
    });
  });

  const modules = list(root.modules, "modules").map((v, i) => {
    const p = `modules[${i}]`;
    const c = rec(v, p);
    return createModule({
      id: str(c.id, `${p}.id`, newId("m")),
      name: str(c.name, `${p}.name`),
      parentId: typeof c.parentId === "string" && c.parentId ? c.parentId : null,
      capabilityIds: strList(c.capabilityIds, `${p}.capabilityIds`),
      description: str(c.description, `${p}.description`),
      pageIds: strList(c.pageIds, `${p}.pageIds`),
      docs: docs(c.docs, `${p}.docs`),
      icon: str(c.icon, `${p}.icon`, DEFAULT_MODULE_ICON),
      collapsed: bool(c.collapsed, `${p}.collapsed`),
    });
  });

  const journeys = list(root.journeys, "journeys").map((v, i) => {
    const p = `journeys[${i}]`;
    const c = rec(v, p);
    const roles = list(c.roles, `${p}.roles`).map((r, k) => {
      const q = rec(r, `${p}.roles[${k}]`);
      return createRole({
        id: str(q.id, `${p}.roles[${k}].id`, newId("role")),
        name: str(q.name, `${p}.roles[${k}].name`),
        icon: str(q.icon, `${p}.roles[${k}].icon`, DEFAULT_ROLE_ICON),
      });
    });
    const phases = list(c.phases, `${p}.phases`).map((r, k) => {
      const q = rec(r, `${p}.phases[${k}]`);
      return { id: str(q.id, `${p}.phases[${k}].id`, newId("phase")), name: str(q.name, `${p}.phases[${k}].name`) };
    });
    const steps = list(c.steps, `${p}.steps`).map((r, k) => {
      const q = rec(r, `${p}.steps[${k}]`);
      const kind = str(q.kind, `${p}.steps[${k}].kind`) as StepKind;
      return createStep({
        id: str(q.id, `${p}.steps[${k}].id`, newId("step")),
        moduleId: typeof q.moduleId === "string" && q.moduleId ? q.moduleId : null,
        roleId: typeof q.roleId === "string" && q.roleId ? q.roleId : null,
        phaseId: typeof q.phaseId === "string" && q.phaseId ? q.phaseId : null,
        title: str(q.title, `${p}.steps[${k}].title`),
        action: str(q.action, `${p}.steps[${k}].action`),
        note: str(q.note, `${p}.steps[${k}].note`),
        kind: kind === "offline" ? "offline" : kind,
        optional: bool(q.optional, `${p}.steps[${k}].optional`),
      });
    });
    const connections = list(c.connections, `${p}.connections`).map((r, k) => {
      const q = rec(r, `${p}.connections[${k}]`);
      const kind = str(q.kind, `${p}.connections[${k}].kind`);
      return {
        id: str(q.id, `${p}.connections[${k}].id`, newId("conn")),
        from: str(q.from, `${p}.connections[${k}].from`),
        to: str(q.to, `${p}.connections[${k}].to`),
        kind: kind === "return" || kind === "optional" || kind === "pass" ? kind : "pass",
        label: str(q.label, `${p}.connections[${k}].label`),
      } as Connection;
    });
    return createJourney({
      id: str(c.id, `${p}.id`, newId("j")),
      name: str(c.name, `${p}.name`),
      goal: str(c.goal, `${p}.goal`),
      roles,
      phases,
      steps,
      connections,
    });
  });

  const services = list(root.services, "services").map((v, i) => {
    const p = `services[${i}]`;
    const c = rec(v, p);
    return createService({
      id: str(c.id, `${p}.id`, newId("svc")),
      name: str(c.name, `${p}.name`),
      code: str(c.code, `${p}.code`),
      repo: str(c.repo, `${p}.repo`),
      moduleIds: strList(c.moduleIds, `${p}.moduleIds`),
    });
  });

  const endpoints = list(root.endpoints, "endpoints").map((v, i) => {
    const p = `endpoints[${i}]`;
    const c = rec(v, p);
    const method = str(c.method, `${p}.method`, "GET");
    return createEndpoint({
      id: str(c.id, `${p}.id`, newId("ep")),
      serviceId: str(c.serviceId, `${p}.serviceId`),
      method: isMethod(method) ? method : "GET",
      path: str(c.path, `${p}.path`),
      description: str(c.description, `${p}.description`),
      doc: str(c.doc, `${p}.doc`),
      moduleIds: strList(c.moduleIds, `${p}.moduleIds`),
    });
  });

  const traffic: Traffic = {};
  for (const [endpointId, days] of Object.entries(rec(root.traffic, "traffic"))) {
    const bucket: Record<string, DayCount> = {};
    for (const [date, entry] of Object.entries(rec(days, `traffic.${endpointId}`))) {
      const d = rec(entry, `traffic.${endpointId}.${date}`);
      if (typeof d.count !== "number") continue;
      bucket[date] = { count: d.count, ...(d.sample ? { sample: true } : {}) };
    }
    traffic[endpointId] = bucket;
  }

  return { system, capabilities, modules, pages, journeys, services, endpoints, traffic };
}

/* ---------- 清理失效引用 ---------- */

const unique = <T,>(items: T[]): T[] => [...new Set(items)];

/**
 * 去掉指向已不存在对象的引用，并修正派生字段。返回清理说明，供界面提示。
 * 只处理「可以安全丢弃」的情况；其余问题交给 validateState 报错。
 */
export function sanitizeState(state: AtlasState): { state: AtlasState; notes: string[] } {
  const notes: string[] = [];
  const count = (before: number, after: number, label: string) => {
    if (before !== after) notes.push(`已清理 ${before - after} 处失效的${label}`);
  };
  const has = (ids: Set<Id>, list: Id[], label: string): Id[] => {
    const kept = unique(list.filter((id) => ids.has(id)));
    count(list.length, kept.length, label);
    return kept;
  };
  const moduleSet = new Set(state.modules.map((m) => m.id));
  const capabilityIds = new Set(state.capabilities.map((c) => c.id));
  const pageIds = new Set(state.pages.map((p) => p.id));
  const serviceIds = new Set(state.services.map((s) => s.id));

  let lostParents = 0;
  const modules = state.modules.map((m) => {
    const parentId = m.parentId && moduleSet.has(m.parentId) && m.parentId !== m.id ? m.parentId : null;
    if (m.parentId && !parentId) lostParents++;
    return {
      ...m,
      capabilityIds: has(capabilityIds, m.capabilityIds, "能力引用"),
      pageIds: has(pageIds, m.pageIds, "页面引用"),
      parentId,
    };
  });
  if (lostParents) notes.push(`有 ${lostParents} 个模块的上级已不存在，已提到顶层`);
  const journeys = state.journeys.map((j) => {
    const roleIds = new Set(j.roles.map((r) => r.id));
    const phaseIds = new Set(j.phases.map((p) => p.id));
    const steps = j.steps.map((s) => {
      const moduleId = s.moduleId && moduleSet.has(s.moduleId) ? s.moduleId : null;
      if (s.moduleId && !moduleId) notes.push(`旅程「${j.name}」的步骤「${s.title}」已不再绑定模块`);
      return {
        ...s,
        moduleId,
        roleId: s.roleId && roleIds.has(s.roleId) ? s.roleId : null,
        phaseId: s.phaseId && phaseIds.has(s.phaseId) ? s.phaseId : null,
        kind: (moduleId ? "system" : s.kind === "offline" ? "offline" : "gap") as StepKind,
      };
    });
    const stepIds = new Set(steps.map((s) => s.id));
    const connections = j.connections.filter(
      (c) => stepIds.has(c.from) && stepIds.has(c.to) && c.from !== c.to,
    );
    count(j.connections.length, connections.length, `旅程「${j.name}」连线`);
    return { ...j, steps, connections };
  });

  const endpoints = state.endpoints.filter((e) => serviceIds.has(e.serviceId));
  count(state.endpoints.length, endpoints.length, "接口");
  const linked = (service: Service, moduleId: Id) => service.moduleIds.includes(moduleId);
  const services = state.services.map((s) => ({ ...s, moduleIds: has(moduleSet, s.moduleIds, "服务关联") }));
  const fixedEndpoints = endpoints.map((e) => {
    const checked = unique(e.moduleIds.filter((id) => moduleSet.has(id)));
    const service = services.find((s) => s.id === e.serviceId);
    if (service) {
      for (const id of checked) if (!linked(service, id)) service.moduleIds.push(id);
    }
    return { ...e, moduleIds: checked };
  });

  const endpointIds = new Set(fixedEndpoints.map((e) => e.id));
  const traffic: Traffic = {};
  let droppedDays = 0;
  for (const [id, days] of Object.entries(state.traffic)) {
    if (!endpointIds.has(id)) continue;
    const bucket: Record<string, DayCount> = {};
    for (const [date, entry] of Object.entries(days)) {
      if (entry && Number.isSafeInteger(entry.count) && entry.count >= 0) bucket[date] = { ...entry };
      else droppedDays++;
    }
    if (Object.keys(bucket).length) traffic[id] = bucket;
  }
  if (droppedDays) notes.push(`已清理 ${droppedDays} 条无效的请求量记录`);

  return {
    state: { ...state, modules, journeys, services, endpoints: fixedEndpoints, traffic },
    notes: unique(notes),
  };
}

/** 深拷贝，避免调用方意外共享引用。 */
export function cloneState(state: AtlasState): AtlasState {
  return normalizeState(state);
}

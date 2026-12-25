import { nowIso } from "./dates.ts";
import { createModule } from "./model.ts";
import { unique } from "./selectors.ts";
import type {
  AtlasState,
  Capability,
  Endpoint,
  Id,
  Journey,
  Module,
  Page,
  Service,
} from "./types.ts";

/** 操作参数不合法时抛出，message 直接给用户看。 */
export class OpError extends Error {
  code: string;
  constructor(message: string, code = "invalid") {
    super(message);
    this.code = code;
  }
}

export type Op =
  | { type: "module.create"; module: Module }
  | { type: "module.update"; id: Id; patch: Partial<Omit<Module, "id">> }
  /** 移动或重排：换上级，并放到新同级列表的第 index 位。 */
  | { type: "module.move"; id: Id; parentId: Id | null; index: number }
  | { type: "module.delete"; id: Id }
  | { type: "capability.save"; capability: Capability }
  | { type: "capability.delete"; id: Id }
  | { type: "page.save"; page: Page }
  | { type: "page.delete"; id: Id }
  /** 整份保存（按 id 新增或替换）。 */
  | { type: "journey.save"; journey: Journey }
  | { type: "journey.delete"; id: Id }
  | { type: "journey.move"; id: Id; index: number }
  | { type: "service.save"; service: Service }
  | { type: "service.delete"; id: Id }
  | { type: "service.link"; serviceId: Id; moduleId: Id; linked: boolean }
  | { type: "endpoint.save"; endpoint: Endpoint }
  | { type: "endpoint.delete"; id: Id }
  | { type: "endpoint.link"; endpointId: Id; moduleId: Id; linked: boolean }
  /** count 为 null 表示清除当天记录。 */
  | { type: "traffic.set"; endpointId: Id; date: string; count: number | null; sample?: boolean }
  | { type: "system.update"; name: string; description: string }
  /** 整体替换，仅用于恢复备份和应用导入结果。 */
  | { type: "state.replace"; state: AtlasState };

export const OP_TYPES = [
  "module.create",
  "module.update",
  "module.move",
  "module.delete",
  "capability.save",
  "capability.delete",
  "page.save",
  "page.delete",
  "journey.save",
  "journey.delete",
  "journey.move",
  "service.save",
  "service.delete",
  "service.link",
  "endpoint.save",
  "endpoint.delete",
  "endpoint.link",
  "traffic.set",
  "system.update",
  "state.replace",
] as const;

const need = (value: unknown, message: string): string => {
  if (typeof value !== "string" || !value.trim()) throw new OpError(message);
  return value;
};

const replaceIn = <T extends { id: Id }>(list: T[], item: T): T[] =>
  list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item];

const without = <T extends { id: Id }>(list: T[], id: Id): T[] => list.filter((x) => x.id !== id);

/** 把 item 放到同级列表的第 index 位；越界时自动截断。 */
function place<T extends { id: Id }>(list: T[], item: T, siblingsOf: (x: T) => Id | null, index: number): T[] {
  const rest = without(list, item.id);
  const parent = siblingsOf(item);
  const sib = rest.map((x, i) => ({ x, i })).filter(({ x }) => siblingsOf(x) === parent);
  const at = Math.max(0, Math.min(index, sib.length));
  const before = sib.slice(0, at);
  const anchor = before.length ? before[before.length - 1].i : -1;
  const after = sib.slice(at);
  const firstAfter = after.length ? after[0].i : -1;
  if (anchor >= 0) {
    const out = [...rest];
    out.splice(anchor + 1, 0, item);
    return out;
  }
  if (firstAfter >= 0) {
    const out = [...rest];
    out.splice(firstAfter, 0, item);
    return out;
  }
  return [...rest, item];
}

/**
 * 把一个操作应用到状态上，返回新状态。不修改入参。
 * 只检查参数本身；结果的引用完整性由 validateState 负责。
 */
export function applyOp(input: AtlasState, op: Op): AtlasState {
  const state = input;
  const next = (patch: Partial<AtlasState>): AtlasState => ({
    ...state,
    ...patch,
    system: { ...state.system, updatedAt: nowIso() },
  });
  const findModule = (id: Id) => state.modules.find((m) => m.id === id);

  switch (op.type) {
    case "module.create": {
      const module = createModule(op.module);
      need(module.name, "模块名称不能为空");
      if (state.modules.some((m) => m.id === module.id)) throw new OpError("模块 ID 已存在");
      if (module.parentId !== null && !findModule(module.parentId)) throw new OpError("上级模块不存在");
      return next({ modules: [...state.modules, module] });
    }
    case "module.update": {
      const current = findModule(op.id);
      if (!current) throw new OpError("模块不存在");
      const patch = op.patch;
      const module: Module = { ...current, ...patch, id: current.id };
      need(module.name, "模块名称不能为空");
      if (module.parentId !== current.parentId) throw new OpError("请用「移动」更改上级模块", "invalid");
      if (module.parentId !== null && !findModule(module.parentId)) throw new OpError("上级模块不存在");
      return next({ modules: state.modules.map((m) => (m.id === module.id ? module : m)) });
    }
    case "module.move": {
      const current = findModule(op.id);
      if (!current) throw new OpError("模块不存在");
      if (op.parentId !== null) {
        if (op.parentId === op.id) throw new OpError("模块不能移动到自己下面");
        if (!findModule(op.parentId)) throw new OpError("目标上级模块不存在");
        let cur: Module | undefined = findModule(op.parentId);
        while (cur) {
          if (cur.id === op.id) throw new OpError("不能移动到自己的下级下面，会形成循环");
          cur = cur.parentId ? findModule(cur.parentId) : undefined;
        }
      }
      if (!Number.isInteger(op.index) || op.index < 0) throw new OpError("排序位置无效");
      const module: Module = { ...current, parentId: op.parentId };
      return next({ modules: place(state.modules, module, (m) => m.parentId, op.index) });
    }
    case "module.delete": {
      if (!findModule(op.id)) throw new OpError("模块不存在");
      const gone = new Set<Id>([op.id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const m of state.modules) {
          if (m.parentId !== null && gone.has(m.parentId) && !gone.has(m.id)) {
            gone.add(m.id);
            grew = true;
          }
        }
      }
      return next({
        modules: state.modules.filter((m) => !gone.has(m.id)),
        journeys: state.journeys.map((j) => ({
          ...j,
          steps: j.steps.map((s) =>
            s.moduleId && gone.has(s.moduleId) ? { ...s, moduleId: null, kind: s.kind === "offline" ? ("offline" as const) : ("gap" as const) } : s,
          ),
        })),
        services: state.services.map((s) => ({ ...s, moduleIds: s.moduleIds.filter((id) => !gone.has(id)) })),
        endpoints: state.endpoints.map((e) => ({ ...e, moduleIds: e.moduleIds.filter((id) => !gone.has(id)) })),
      });
    }
    case "capability.save": {
      const c = op.capability;
      need(c.name, "能力名称不能为空");
      return next({ capabilities: replaceIn(state.capabilities, { ...c }) });
    }
    case "capability.delete": {
      if (!state.capabilities.some((c) => c.id === op.id)) throw new OpError("能力不存在");
      return next({
        capabilities: without(state.capabilities, op.id),
        modules: state.modules.map((m) => (m.capabilityIds.includes(op.id) ? { ...m, capabilityIds: m.capabilityIds.filter((x) => x !== op.id) } : m)),
      });
    }
    case "page.save": {
      need(op.page.name, "页面名称不能为空");
      return next({ pages: replaceIn(state.pages, { ...op.page }) });
    }
    case "page.delete": {
      if (!state.pages.some((p) => p.id === op.id)) throw new OpError("页面不存在");
      return next({
        pages: without(state.pages, op.id),
        modules: state.modules.map((m) => (m.pageIds.includes(op.id) ? { ...m, pageIds: m.pageIds.filter((x) => x !== op.id) } : m)),
      });
    }
    case "journey.save": {
      need(op.journey.name, "旅程名称不能为空");
      return next({ journeys: replaceIn(state.journeys, op.journey) });
    }
    case "journey.delete": {
      if (!state.journeys.some((j) => j.id === op.id)) throw new OpError("旅程不存在");
      return next({ journeys: without(state.journeys, op.id) });
    }
    case "journey.move": {
      const journey = state.journeys.find((j) => j.id === op.id);
      if (!journey) throw new OpError("旅程不存在");
      const rest = without(state.journeys, op.id);
      rest.splice(Math.max(0, Math.min(op.index, rest.length)), 0, journey);
      return next({ journeys: rest });
    }
    case "service.save": {
      const service = op.service;
      need(service.name, "服务名称不能为空");
      need(service.code, "服务标识不能为空");
      return next({
        services: replaceIn(state.services, { ...service, moduleIds: unique(service.moduleIds.map((id) => ({ id }))).map((x) => x.id) }),
      });
    }
    case "service.delete": {
      if (!state.services.some((s) => s.id === op.id)) throw new OpError("服务不存在");
      const gone = new Set(state.endpoints.filter((e) => e.serviceId === op.id).map((e) => e.id));
      const traffic = Object.fromEntries(Object.entries(state.traffic).filter(([id]) => !gone.has(id)));
      return next({ services: without(state.services, op.id), endpoints: state.endpoints.filter((e) => e.serviceId !== op.id), traffic });
    }
    case "service.link": {
      const service = state.services.find((s) => s.id === op.serviceId);
      if (!service) throw new OpError("服务不存在");
      if (!findModule(op.moduleId)) throw new OpError("模块不存在");
      const linked = service.moduleIds.includes(op.moduleId);
      if (linked === op.linked) return state;
      if (op.linked) {
        return next({ services: state.services.map((s) => (s.id === service.id ? { ...s, moduleIds: [...s.moduleIds, op.moduleId] } : s)) });
      }
      return next({
        services: state.services.map((s) => (s.id === service.id ? { ...s, moduleIds: s.moduleIds.filter((id) => id !== op.moduleId) } : s)),
        endpoints: state.endpoints.map((e) => (e.serviceId === service.id ? { ...e, moduleIds: e.moduleIds.filter((id) => id !== op.moduleId) } : e)),
      });
    }
    case "endpoint.save": {
      const endpoint = op.endpoint;
      need(endpoint.path, "接口路径不能为空");
      if (!state.services.some((s) => s.id === endpoint.serviceId)) throw new OpError("接口所属的服务不存在");
      const moduleIds = unique(endpoint.moduleIds.map((id) => ({ id }))).map((x) => x.id);
      // 勾选了模块就视为关联了该服务，保持「接口引用 ⊆ 服务关联」。
      const services = state.services.map((s) =>
        s.id === endpoint.serviceId
          ? { ...s, moduleIds: unique([...s.moduleIds, ...moduleIds].map((id) => ({ id }))).map((x) => x.id) }
          : s,
      );
      return next({ endpoints: replaceIn(state.endpoints, { ...endpoint, moduleIds }), services });
    }
    case "endpoint.delete": {
      if (!state.endpoints.some((e) => e.id === op.id)) throw new OpError("接口不存在");
      const traffic = { ...state.traffic };
      delete traffic[op.id];
      return next({ endpoints: without(state.endpoints, op.id), traffic });
    }
    case "endpoint.link": {
      const endpoint = state.endpoints.find((e) => e.id === op.endpointId);
      if (!endpoint) throw new OpError("接口不存在");
      if (!findModule(op.moduleId)) throw new OpError("模块不存在");
      const has = endpoint.moduleIds.includes(op.moduleId);
      if (has === op.linked) return state;
      const moduleIds = op.linked ? [...endpoint.moduleIds, op.moduleId] : endpoint.moduleIds.filter((id) => id !== op.moduleId);
      return applyOp(state, { type: "endpoint.save", endpoint: { ...endpoint, moduleIds } });
    }
    case "traffic.set": {
      const endpoint = state.endpoints.find((e) => e.id === op.endpointId);
      if (!endpoint) throw new OpError("接口不存在");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(op.date)) throw new OpError("日期格式应为 YYYY-MM-DD");
      const days = { ...(state.traffic[op.endpointId] ?? {}) };
      if (op.count === null) delete days[op.date];
      else {
        if (!Number.isSafeInteger(op.count) || op.count < 0) throw new OpError("请求量应为非负整数");
        days[op.date] = op.sample ? { count: op.count, sample: true } : { count: op.count };
      }
      const traffic = { ...state.traffic };
      if (Object.keys(days).length) traffic[op.endpointId] = days;
      else delete traffic[op.endpointId];
      return next({ traffic });
    }
    case "system.update": {
      const name = need(op.name, "系统名称不能为空");
      return { ...state, system: { ...state.system, name: name.trim(), description: op.description, updatedAt: nowIso() } };
    }
    case "state.replace":
      return op.state;
    default:
      throw new OpError("未知的操作", "unknown-op");
  }
}

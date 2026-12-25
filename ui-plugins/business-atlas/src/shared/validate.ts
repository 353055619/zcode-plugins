import { isCalendarDate } from "./dates.ts";
import { MAX_NAME } from "./model.ts";
import {
  CONNECTION_KINDS,
  HTTP_METHODS,
  type AtlasState,
  type Id,
  type Issue,
} from "./types.ts";

export const SERVICE_CODE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,89}$/;
export const ENDPOINT_PATH = /^\/[^\s]*$/;
export const MAX_PATH = 500;

const isMethod = (value: string): boolean =>
  (HTTP_METHODS as readonly string[]).includes(value);

/**
 * 校验整份状态。返回全部问题；空数组表示可以写入。
 * 假定输入已经过 normalizeState。
 */
export function validateState(state: AtlasState): Issue[] {
  const issues: Issue[] = [];
  const add = (path: string, message: string) => issues.push({ path, message });

  const text = (value: string, path: string, label: string) => {
    const name = value.trim();
    if (!name) add(path, `${label}不能为空`);
    else if (name.length > MAX_NAME) add(path, `${label}不能超过 ${MAX_NAME} 个字符`);
    return name;
  };

  const system = state.system;
  if (!text(system.name, "system.name", "系统名称")) {
    /* 已记录 */
  }
  if (!Number.isSafeInteger(system.revision) || system.revision < 0) {
    add("system.revision", "修订号应为非负整数");
  }

  const dupes = (ids: Id[], path: string, label: string) => {
    const seen = new Set<Id>();
    for (const id of ids) {
      if (!id) add(path, `${label}缺少 ID`);
      else if (seen.has(id)) add(`${path}(${id})`, `${label}ID 重复`);
      seen.add(id);
    }
  };
  const subset = (
    ids: Id[],
    allowed: Set<Id>,
    path: string,
    refLabel: string,
    objLabel: string,
  ) => {
    const seen = new Set<Id>();
    for (const id of ids) {
      if (!allowed.has(id)) add(path, `${objLabel}引用了不存在的${refLabel}「${id}」`);
      else if (seen.has(id)) add(path, `${objLabel}重复引用了同一个${refLabel}`);
      seen.add(id);
    }
  };

  /* 能力 */
  dupes(state.capabilities.map((c) => c.id), "capabilities", "能力");
  state.capabilities.forEach((c, i) => {
    text(c.name, `capabilities[${i}].name`, "能力名称");
    for (const key of ["roles", "rules"] as const) {
      c[key].forEach((v, k) => {
        if (typeof v !== "string") add(`capabilities[${i}].${key}[${k}]`, "应为文本");
      });
    }
  });

  /* 页面 */
  dupes(state.pages.map((p) => p.id), "pages", "页面");
  state.pages.forEach((p, i) => {
    text(p.name, `pages[${i}].name`, "页面名称");
    if (typeof p.route !== "string") add(`pages[${i}].route`, "页面路径应为文本");
  });

  /* 模块 */
  const moduleIds = new Set(state.modules.map((m) => m.id));
  const capabilityIds = new Set(state.capabilities.map((c) => c.id));
  const pageIds = new Set(state.pages.map((p) => p.id));
  dupes(state.modules.map((m) => m.id), "modules", "模块");
  state.modules.forEach((m, i) => {
    const p = `modules[${i}]`;
    text(m.name, `${p}.name`, "模块名称");
    if (m.parentId !== null) {
      if (!moduleIds.has(m.parentId)) add(`${p}.parentId`, `上级模块「${m.parentId}」不存在`);
      else if (m.parentId === m.id) add(`${p}.parentId`, "模块不能把自己设为上级");
    }
    subset(m.capabilityIds, capabilityIds, `${p}.capabilityIds`, "能力", "模块");
    subset(m.pageIds, pageIds, `${p}.pageIds`, "页面", "模块");
    if (typeof m.collapsed !== "boolean") add(`${p}.collapsed`, "应为布尔值");
  });
  /* 循环引用 */
  const parentOf = new Map(state.modules.map((m) => [m.id, m.parentId]));
  for (const m of state.modules) {
    const seen = new Set<Id>([m.id]);
    let cur = m.parentId;
    while (cur !== null && parentOf.has(cur)) {
      if (seen.has(cur)) {
        add(`modules(${m.id}).parentId`, "模块层级出现循环引用");
        break;
      }
      seen.add(cur);
      cur = parentOf.get(cur) ?? null;
    }
  }

  /* 旅程 */
  dupes(state.journeys.map((j) => j.id), "journeys", "旅程");
  state.journeys.forEach((j, i) => {
    const p = `journeys[${i}]`;
    text(j.name, `${p}.name`, "旅程名称");
    dupes(j.roles.map((r) => r.id), `${p}.roles`, "角色");
    dupes(j.phases.map((r) => r.id), `${p}.phases`, "阶段");
    dupes(j.steps.map((s) => s.id), `${p}.steps`, "步骤");
    const roleIds = new Set(j.roles.map((r) => r.id));
    const phaseIds = new Set(j.phases.map((r) => r.id));
    j.roles.forEach((r, k) => text(r.name, `${p}.roles[${k}].name`, "角色名称"));
    j.phases.forEach((r, k) => text(r.name, `${p}.phases[${k}].name`, "阶段名称"));
    j.steps.forEach((s, k) => {
      const q = `${p}.steps[${k}]`;
      text(s.title, `${q}.title`, "步骤名称");
      if (s.moduleId !== null && !moduleIds.has(s.moduleId)) {
        add(`${q}.moduleId`, `步骤绑定的模块「${s.moduleId}」不存在`);
      }
      if (s.roleId !== null && !roleIds.has(s.roleId)) add(`${q}.roleId`, "步骤引用的角色不存在");
      if (s.phaseId !== null && !phaseIds.has(s.phaseId)) add(`${q}.phaseId`, "步骤引用的阶段不存在");
      const expected = s.moduleId ? "system" : s.kind === "offline" ? "offline" : "gap";
      if (s.kind !== expected) add(`${q}.kind`, "步骤类型与模块绑定不一致");
    });
    const stepIds = new Set(j.steps.map((s) => s.id));
    const seen = new Set<string>();
    j.connections.forEach((c, k) => {
      const q = `${p}.connections[${k}]`;
      if (!stepIds.has(c.from)) add(`${q}.from`, "连线的起点步骤不存在");
      if (!stepIds.has(c.to)) add(`${q}.to`, "连线的终点步骤不存在");
      if (c.from === c.to) add(`${q}`, "连线不能从步骤连回自身");
      if (!(CONNECTION_KINDS as readonly string[]).includes(c.kind)) add(`${q}.kind`, "连线类型无效");
      const key = `${c.from}|${c.to}|${c.kind}`;
      if (seen.has(key)) add(`${q}`, "存在相同的重复连线");
      seen.add(key);
    });
  });

  /* 微服务 */
  dupes(state.services.map((s) => s.id), "services", "微服务");
  const codes = new Map<string, Id>();
  state.services.forEach((s, i) => {
    const p = `services[${i}]`;
    text(s.name, `${p}.name`, "服务名称");
    const code = s.code.trim();
    if (!code) add(`${p}.code`, "服务标识不能为空");
    else if (!SERVICE_CODE.test(code)) add(`${p}.code`, "服务标识只能包含字母、数字、点、下划线和连字符");
    else {
      const key = code.toLowerCase();
      const other = codes.get(key);
      if (other !== undefined) add(`${p}.code`, `服务标识「${code}」已存在`);
      codes.set(key, s.id);
    }
    subset(s.moduleIds, moduleIds, `${p}.moduleIds`, "模块", "服务");
  });

  /* 接口 */
  const endpoints = new Map(state.endpoints.map((e) => [e.id, e]));
  dupes(state.endpoints.map((e) => e.id), "endpoints", "接口");
  const pairs = new Set<string>();
  state.endpoints.forEach((e, i) => {
    const p = `endpoints[${i}]`;
    const service = state.services.find((s) => s.id === e.serviceId);
    if (!service) add(`${p}.serviceId`, `接口所属的服务「${e.serviceId}」不存在`);
    if (!isMethod(e.method)) add(`${p}.method`, "请求方法无效");
    const path = e.path.trim();
    if (!path) add(`${p}.path`, "接口路径不能为空");
    else if (!ENDPOINT_PATH.test(path)) add(`${p}.path`, "接口路径必须以 / 开头且不含空格");
    else if (path.length > MAX_PATH) add(`${p}.path`, `接口路径不能超过 ${MAX_PATH} 个字符`);
    if (service && isMethod(e.method) && path) {
      const key = `${service.id}|${e.method}|${path}`;
      if (pairs.has(key)) add(`${p}.path`, `同一服务下已有相同的接口 ${e.method} ${path}`);
      pairs.add(key);
    }
    subset(e.moduleIds, moduleIds, `${p}.moduleIds`, "模块", "接口");
    if (service) {
      for (const id of e.moduleIds) {
        if (moduleIds.has(id) && !service.moduleIds.includes(id)) {
          add(`${p}.moduleIds`, `模块「${id}」未关联服务「${service.name}」，不能勾选该服务的接口`);
        }
      }
    }
  });

  /* 请求量 */
  for (const [id, days] of Object.entries(state.traffic)) {
    const endpoint = endpoints.get(id);
    if (!endpoint) {
      add(`traffic.${id}`, "请求量指向了不存在的接口");
      continue;
    }
    for (const [date, entry] of Object.entries(days)) {
      const p = `traffic.${id}.${date}`;
      if (!isCalendarDate(date)) add(p, "日期格式应为真实存在的 YYYY-MM-DD");
      if (!entry || !Number.isSafeInteger(entry.count) || entry.count < 0) {
        add(p, "请求量应为非负整数");
      } else if (entry.sample !== undefined && typeof entry.sample !== "boolean") {
        add(p, "sample 应为布尔值");
      }
    }
  }

  return issues;
}

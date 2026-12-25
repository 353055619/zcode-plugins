import { isCalendarDate } from "./dates.ts";
import { countOutline, parseHtmlOutline, type OutlineNode } from "./html-outline.ts";
import { newId } from "./ids.ts";
import { createEndpoint, createModule, createPage, createService, normalizeState } from "./model.ts";
import { ENDPOINT_PATH, SERVICE_CODE } from "./validate.ts";
import {
  HTTP_METHODS,
  type AtlasState,
  type DayCount,
  type HttpMethod,
  type Id,
} from "./types.ts";

export const BACKUP_FORMAT = "business-atlas-backup";

export type ImportFormat = "backup" | "prototype-services" | "html-outline";

export interface ImportOptions {
  /** 未匹配到的模块是否新建。 */
  createMissing: boolean;
  /** 新建模块放在哪个模块（通常是业务领域）下。 */
  createUnder: Id | null;
  /** 人工指定的映射：来源里的模块名 → 现有模块 ID。 */
  resolve: Record<string, Id>;
}

export interface ImportPlan {
  format: ImportFormat;
  /** 预览内容的指纹；应用时必须一致，保证「看到的就是写入的」。 */
  token: string;
  preview: Record<string, unknown>;
  apply: (state: AtlasState) => AtlasState;
}

/** 导入内容有问题时抛出，message 直接给用户看。 */
export class ImportError extends Error {
  constructor(message: string) {
    super(message);
  }
}

export const defaultImportOptions = (): ImportOptions => ({ createMissing: false, createUnder: null, resolve: {} });

const fold = (value: string) => value.trim().toLowerCase();
const str = (value: unknown): string => (typeof value === "string" ? value : "");
const isIndex = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

/** 稳定的内容指纹（FNV-1a 变体），只用来比对预览是否变化。 */
export function fingerprint(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ text.charCodeAt(i), 0x77935c1d) ^ a;
  }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}

export function detectFormat(text: string): ImportFormat {
  const trimmed = text.trim();
  if (!trimmed) throw new ImportError("文件是空的");
  if (trimmed[0] !== "<" && !/<(ul|ol|li|h[1-6])\b/i.test(trimmed)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (error) {
      throw new ImportError(`不是有效的 JSON：${(error as Error).message}`);
    }
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const object = parsed as Record<string, unknown>;
      if (object.format === BACKUP_FORMAT && object.state) return "backup";
      if (Array.isArray(object.services)) return "prototype-services";
    }
    throw new ImportError("无法识别的 JSON：需要版图备份、原型导出的 services.json，或 HTML 目录页");
  }
  return "html-outline";
}

/** 来源里的 ID 不与现有对象冲突时沿用，否则生成新的。 */
function idTaker(state: AtlasState) {
  const taken = new Set<Id>([
    ...state.modules.map((x) => x.id),
    ...state.services.map((x) => x.id),
    ...state.endpoints.map((x) => x.id),
    ...state.pages.map((x) => x.id),
    ...state.capabilities.map((x) => x.id),
  ]);
  return (candidate: unknown, prefix: string): Id => {
    const value = str(candidate).trim();
    if (value && !taken.has(value)) {
      taken.add(value);
      return value;
    }
    const id = newId(prefix);
    taken.add(id);
    return id;
  };
}

function validDays(value: unknown): Record<string, DayCount> {
  const out: Record<string, DayCount> = {};
  if (!value || typeof value !== "object") return out;
  for (const [date, entry] of Object.entries(value as Record<string, Partial<DayCount> | null>)) {
    const count = entry?.count;
    if (!isCalendarDate(date) || !Number.isSafeInteger(count) || (count as number) < 0) continue;
    out[date] = entry?.sample ? { count: count as number, sample: true } : { count: count as number };
  }
  return out;
}

const cloneCollections = (state: AtlasState): AtlasState => ({
  ...state,
  modules: state.modules.map((m) => ({ ...m })),
  pages: state.pages.map((p) => ({ ...p })),
  services: state.services.map((s) => ({ ...s, moduleIds: [...s.moduleIds] })),
  endpoints: state.endpoints.map((e) => ({ ...e, moduleIds: [...e.moduleIds] })),
  traffic: Object.fromEntries(Object.entries(state.traffic).map(([id, days]) => [id, { ...days }])),
});

/* ---------- 原型导出的 services.json ---------- */

interface ProtoModule {
  index: number;
  name: string;
  used: boolean;
  status: "matched" | "resolved" | "ambiguous" | "unmatched" | "will-create";
  targetId: Id | null;
  candidates: string[];
}

interface ProtoApi {
  method: HttpMethod;
  path: string;
  existingId: Id | null;
  sourceId: string;
  refIndexes: number[];
  days: Record<string, DayCount>;
}

interface ProtoService {
  name: string;
  code: string;
  existingId: Id | null;
  sourceId: string;
  linkIndexes: number[];
  apis: ProtoApi[];
}

interface ProtoPlan {
  modules: ProtoModule[];
  services: ProtoService[];
  duplicates: string[];
  warnings: string[];
}

/**
 * 原型的 services.json 只有模块名称、服务和访问记录。
 * 按名称匹配模块、按标识匹配服务、按「方法 + 路径」匹配接口；已有的请求量日期一律保留。
 */
function planPrototype(state: AtlasState, text: string, options: ImportOptions): ProtoPlan {
  let file: Record<string, unknown>;
  try {
    file = JSON.parse(text) as Record<string, unknown>;
  } catch (error) {
    throw new ImportError(`不是有效的 JSON：${(error as Error).message}`);
  }
  const duplicates: string[] = [];
  const warnings: string[] = [];
  const names: string[] = Array.isArray(file.modules) ? file.modules.map(str) : [];
  const sources: Record<string, unknown>[] = Array.isArray(file.services) ? (file.services as Record<string, unknown>[]) : [];

  /* 先收集哪些模块序号被引用，再决定每个序号的去向。 */
  const used = new Set<number>();
  for (const service of sources) {
    for (const i of [service.links].flat()) if (isIndex(i)) used.add(i);
    for (const api of [service.apis].flat()) for (const i of [api].flat().flatMap((a) => [(a as Record<string, unknown>)?.refs]).flat()) if (isIndex(i)) used.add(i);
  }
  const modules: ProtoModule[] = names.map((name, index) => {
    const hits = state.modules.filter((m) => fold(m.name) === fold(name));
    const manual = options.resolve[name];
    const row: ProtoModule = { index, name, used: used.has(index), status: "unmatched", targetId: null, candidates: hits.map((h) => h.name) };
    if (manual && state.modules.some((m) => m.id === manual)) {
      row.status = "resolved";
      row.targetId = manual;
    } else if (hits.length === 1) {
      row.status = "matched";
      row.targetId = hits[0].id;
    } else if (hits.length > 1) {
      row.status = "ambiguous";
    } else if (options.createMissing && options.createUnder) {
      row.status = "will-create";
    }
    if (row.used && (row.status === "ambiguous" || row.status === "unmatched")) {
      warnings.push(
        hits.length > 1
          ? `模块「${name}」在版图里有多个同名模块，请指定对应哪一个`
          : `模块「${name}」在版图里没有找到，相关关联不会写入`,
      );
    }
    return row;
  });

  const services: ProtoService[] = [];
  const byCode = new Map<string, ProtoService>();
  const takeId = idTaker(state);
  for (const source of sources) {
    const code = str(source.code).trim();
    const name = str(source.name).trim() || code;
    if (!SERVICE_CODE.test(code)) {
      warnings.push(`服务「${name || "未命名"}」的标识缺失或不合法，已跳过`);
      continue;
    }
    const key = fold(code);
    let group = byCode.get(key);
    if (!group) {
      const existing = state.services.find((s) => fold(s.code) === key);
      group = { name, code, existingId: existing?.id ?? null, sourceId: takeId(source.id, "svc"), linkIndexes: [], apis: [] };
      byCode.set(key, group);
      services.push(group);
    } else {
      duplicates.push(`服务「${code}」在文件里出现了多次，已合并为一个服务`);
    }
    for (const i of [source.links].flat()) if (isIndex(i)) group.linkIndexes.push(i);
    for (const api of (Array.isArray(source.apis) ? source.apis : []) as Record<string, unknown>[]) {
      const path = str(api.path).trim();
      const method = (str(api.method).toUpperCase() || "GET") as HttpMethod;
      if (!(HTTP_METHODS as readonly string[]).includes(method)) {
        warnings.push(`接口「${method} ${path}」的请求方法无效，已跳过`);
        continue;
      }
      if (!ENDPOINT_PATH.test(path)) {
        warnings.push(`接口路径「${path}」不合法（需以 / 开头且不含空格），已跳过`);
        continue;
      }
      const existingEndpoint = group.existingId
        ? state.endpoints.find((e) => e.serviceId === group!.existingId && e.method === method && e.path === path)
        : undefined;
      const duplicate = group.apis.find((a) => a.method === method && a.path === path);
      if (duplicate) {
        // 同一接口重复出现：合并引用，请求量只取第一次出现的。
        for (const i of [api.refs].flat()) if (isIndex(i) && !duplicate.refIndexes.includes(i)) duplicate.refIndexes.push(i);
        duplicates.push(`接口「${method} ${path}」在服务「${code}」里重复，已合并`);
        continue;
      }
      group.apis.push({
        method,
        path,
        existingId: existingEndpoint?.id ?? null,
        sourceId: takeId(api.id, "ep"),
        refIndexes: [api.refs].flat().filter(isIndex),
        days: validDays(api.days),
      });
    }
  }
  return { modules, services, duplicates, warnings };
}

const APPLY_NOTE = "只新增缺失的服务、接口和请求量日期；已有的名称、说明和请求量记录不会被覆盖。";

function applyPrototype(state: AtlasState, plan: ProtoPlan, options: ImportOptions): AtlasState {
  const next = cloneCollections(state);
  const created = new Map<number, Id>();
  for (const row of plan.modules) {
    if (row.status !== "will-create" || !row.used) continue;
    const module = createModule({ name: row.name.trim() || "未命名模块", parentId: options.createUnder });
    next.modules.push(module);
    created.set(row.index, module.id);
  }
  const target = (index: number): Id | null => {
    const row = plan.modules[index];
    if (!row) return null;
    return row.targetId ?? created.get(row.index) ?? null;
  };
  for (const group of plan.services) {
    const service =
      next.services.find((s) => s.id === group.existingId) ??
      (() => {
        const createdService = createService({ id: group.sourceId, name: group.name, code: group.code });
        next.services.push(createdService);
        return createdService;
      })();
    const linked = [...group.linkIndexes.map(target)];
    for (const api of group.apis) {
      const ids = api.refIndexes.map(target).filter((x): x is Id => x !== null);
      linked.push(...ids);
      const endpoint =
        next.endpoints.find((e) => e.id === api.existingId) ??
        (() => {
          const createdEndpoint = createEndpoint({ id: api.sourceId, serviceId: service.id, method: api.method, path: api.path });
          next.endpoints.push(createdEndpoint);
          return createdEndpoint;
        })();
      for (const id of ids) if (!endpoint.moduleIds.includes(id)) endpoint.moduleIds.push(id);
      const days = { ...(next.traffic[endpoint.id] ?? {}) };
      for (const [date, entry] of Object.entries(api.days)) if (!days[date]) days[date] = entry;
      if (Object.keys(days).length) next.traffic[endpoint.id] = days;
    }
    for (const id of linked) if (id && !service.moduleIds.includes(id)) service.moduleIds.push(id);
  }
  return next;
}

function previewPrototype(state: AtlasState, plan: ProtoPlan, options: ImportOptions): Record<string, unknown> {
  const moduleName = (id: Id | null) => (id ? state.modules.find((m) => m.id === id)?.name ?? id : "");
  const used = plan.modules.filter((r) => r.used);
  const apis = plan.services.flatMap((s) => s.apis);
  return {
    format: "prototype-services",
    note: APPLY_NOTE,
    source: { modules: plan.modules.length, services: plan.services.length, endpoints: apis.length },
    summary: {
      newModules: used.filter((r) => r.status === "will-create").length,
      matchedModules: used.filter((r) => r.status === "matched" || r.status === "resolved").length,
      unresolvedModules: used.filter((r) => r.status === "ambiguous" || r.status === "unmatched").length,
      newServices: plan.services.filter((s) => !s.existingId).length,
      existingServices: plan.services.filter((s) => s.existingId).length,
      newEndpoints: apis.filter((a) => !a.existingId).length,
      existingEndpoints: apis.filter((a) => a.existingId).length,
      addedDays: apis.reduce((n, a) => n + Object.keys(a.days).filter((d) => !a.existingId || !state.traffic[a.existingId!]?.[d]).length, 0),
      keptDays: apis.reduce((n, a) => n + (a.existingId ? Object.keys(a.days).filter((d) => state.traffic[a.existingId!]?.[d]).length : 0), 0),
    },
    modules: plan.modules.map((r) => ({
      index: r.index,
      name: r.name,
      used: r.used,
      status: r.status,
      target: r.status === "will-create" ? `新建于「${moduleName(options.createUnder)}」` : moduleName(r.targetId),
      candidates: r.candidates,
    })),
    services: plan.services.map((s) => ({
      name: s.name,
      code: s.code,
      action: s.existingId ? "existing" : "new",
      endpoints: s.apis.map((a) => ({
        method: a.method,
        path: a.path,
        action: a.existingId ? "existing" : "new",
        modules: a.refIndexes.flatMap((i) => {
          const row = plan.modules[i];
          return row && (row.targetId || row.status === "will-create") ? [row.name] : [];
        }),
        days: Object.keys(a.days).length,
        daysToAdd: Object.keys(a.days).filter((d) => !a.existingId || !state.traffic[a.existingId!]?.[d]).length,
      })),
    })),
    duplicates: plan.duplicates,
    warnings: plan.warnings,
    options: { createMissing: options.createMissing, createUnder: options.createUnder },
  };
}

/* ---------- HTML 目录大纲 ---------- */

interface HtmlRow {
  depth: number;
  name: string;
  href: string;
  /** 已有模块的 ID；null 表示新建。 */
  existingId: Id | null;
  /** 上级：已有的模块 ID，或本次新建的上一行。 */
  parentId: Id | null;
  parentRow: HtmlRow | null;
  action: "new" | "existing" | "skipped";
  page: "new" | "existing" | "none";
}

/**
 * 按层级和名称匹配已有模块；匹配不到的按选项新建。链接记为页面。
 * 已有模块只补充缺失的页面关联，不改动名称、说明等内容。
 */
function planHtml(state: AtlasState, text: string, options: ImportOptions) {
  const outline = parseHtmlOutline(text);
  const warnings = [...outline.warnings];
  const rows: HtmlRow[] = [];
  const walk = (nodes: OutlineNode[], parentId: Id | null, depth: number, parentRow: HtmlRow | null) => {
    for (const node of nodes) {
      const hits = state.modules.filter((m) => m.parentId === parentId && fold(m.name) === fold(node.name));
      const manual = options.resolve[node.name];
      const hit =
        manual && state.modules.some((m) => m.id === manual)
          ? state.modules.find((m) => m.id === manual) ?? null
          : hits.length === 1
            ? hits[0]
            : null;
      if (hits.length > 1 && !manual) warnings.push(`「${node.name}」在同一层级有多个同名模块，请指定对应哪一个`);
      if (!hit && !options.createMissing) {
        rows.push({ depth, name: node.name, href: node.href, existingId: null, parentId, parentRow, action: "skipped", page: "none" });
        if (node.children.length) warnings.push(`「${node.name}」未匹配且未选择新建，它的 ${node.children.length} 个下级一并跳过`);
        continue;
      }
      const row: HtmlRow = {
        depth,
        name: node.name,
        href: node.href,
        existingId: hit?.id ?? null,
        parentId,
        parentRow,
        action: hit ? "existing" : "new",
        page: !node.href || (hit && hit.pageIds.some((id) => state.pages.find((p) => p.id === id)?.route === node.href))
          ? "none"
          : state.pages.some((p) => p.route === node.href)
            ? "existing"
            : "new",
      };
      rows.push(row);
      if (node.children.length) walk(node.children, hit?.id ?? null, depth + 1, row);
    }
  };
  walk(outline.roots, options.createUnder, 0, null);
  return { outline, rows, warnings };
}

function applyHtml(state: AtlasState, plan: ReturnType<typeof planHtml>): AtlasState {
  const next = cloneCollections(state);
  const fresh = new Map<HtmlRow, Id>();
  for (const row of plan.rows) {
    if (row.action === "skipped") continue;
    let module = next.modules.find((m) => m.id === row.existingId);
    if (!module) {
      module = createModule({ name: row.name, parentId: row.parentRow ? (fresh.get(row.parentRow) ?? null) : row.parentId });
      next.modules.push(module);
    }
    fresh.set(row, module.id);
    if (row.page === "none") continue;
    let page = next.pages.find((p) => p.route === row.href);
    if (!page) {
      page = createPage({ name: row.name, route: row.href, note: "由 HTML 功能版图导入" });
      next.pages.push(page);
    }
    if (!module.pageIds.includes(page.id)) module.pageIds.push(page.id);
  }
  return next;
}

/* ---------- 备份 ---------- */

function planBackup(state: AtlasState, text: string) {
  let parsed: { state?: unknown; revision?: unknown; exportedAt?: unknown; format?: unknown };
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new ImportError(`不是有效的 JSON：${(error as Error).message}`);
  }
  if (!parsed || typeof parsed !== "object" || parsed.format !== BACKUP_FORMAT || !parsed.state) {
    throw new ImportError("这不是业务能力版图的备份文件");
  }
  const incoming = normalizeState(parsed.state);
  const diff = <T,>(before: T[], after: T[], key: (x: T) => string = (x) => (x as { name: string }).name) => {
    const b = new Set(before.map(key));
    const a = new Set(after.map(key));
    return { added: after.map(key).filter((k) => !b.has(k)), removed: before.map(key).filter((k) => !a.has(k)) };
  };
  const preview = {
    format: "backup",
    warning: "导入备份会整份替换当前版图（模块、旅程、服务和请求量）。替换前会自动留备份，可以从变更记录恢复。",
    source: { name: incoming.system.name, revision: incoming.system.revision, exportedAt: str(parsed.exportedAt) },
    current: { name: state.system.name, revision: state.system.revision },
    summary: {
      modules: [state.modules.length, incoming.modules.length],
      journeys: [state.journeys.length, incoming.journeys.length],
      services: [state.services.length, incoming.services.length],
      endpoints: [state.endpoints.length, incoming.endpoints.length],
      capabilities: [state.capabilities.length, incoming.capabilities.length],
      pages: [state.pages.length, incoming.pages.length],
    },
    changes: {
      modules: diff(state.modules, incoming.modules),
      journeys: diff(state.journeys, incoming.journeys),
      services: diff(state.services, incoming.services),
      endpoints: diff(state.endpoints, incoming.endpoints, (e) => `${e.method} ${e.path}`),
    },
  };
  return { incoming, preview };
}

/* ---------- 入口 ---------- */

/**
 * 生成导入计划：先给用户看预览，确认后再用同一个计划写入。
 * token 绑定了来源内容、选项和预览结果，任何一项变化都需要重新确认（凭据也随内容变）。
 */
export function buildImportPlan(state: AtlasState, text: string, options: Partial<ImportOptions> = {}): ImportPlan {
  const format = detectFormat(text);
  const opts: ImportOptions = {
    createMissing: options.createMissing ?? false,
    createUnder: options.createUnder && state.modules.some((m) => m.id === options.createUnder) ? options.createUnder : null,
    resolve: options.resolve ?? {},
  };
  if (format === "backup") {
    const { incoming, preview } = planBackup(state, text);
    return { format, token: fingerprint(JSON.stringify({ preview, source: fingerprint(text) })), preview, apply: () => incoming };
  }
  if (format === "prototype-services") {
    const plan = planPrototype(state, text, opts);
    const preview = previewPrototype(state, plan, opts);
    return {
      format,
      token: fingerprint(JSON.stringify({ opts, preview, source: fingerprint(text) })),
      preview,
      apply: (current) => applyPrototype(current, planPrototype(current, text, opts), opts),
    };
  }
  const plan = planHtml(state, text, opts);
  const preview = {
    format: "html-outline",
    note: "HTML 只提供目录名称和链接：按层级新建模块，并把链接记为页面；已有模块只补充缺失的页面关联。",
    source: { title: plan.outline.title || "(未命名 HTML)", nodes: countOutline(plan.outline.roots) },
    summary: {
      newModules: plan.rows.filter((r) => r.action === "new").length,
      existingModules: plan.rows.filter((r) => r.action === "existing").length,
      skipped: plan.rows.filter((r) => r.action === "skipped").length,
      newPages: plan.rows.filter((r) => r.page === "new").length,
      existingPages: plan.rows.filter((r) => r.page === "existing").length,
    },
    rows: plan.rows.map(({ depth, name, action, href, page, existingId }) => ({
      depth,
      name,
      action,
      href,
      page,
      target: existingId ? state.modules.find((m) => m.id === existingId)?.name ?? "" : "",
    })),
    warnings: plan.warnings,
    options: { createMissing: opts.createMissing, createUnder: opts.createUnder },
  };
  return {
    format,
    token: fingerprint(JSON.stringify({ opts, preview, source: fingerprint(text) })),
    preview,
    apply: (current) => applyHtml(current, planHtml(current, text, opts)),
  };
}

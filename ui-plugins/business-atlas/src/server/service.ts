import { nowIso, today } from "../shared/dates.ts";
import { buildImportPlan, detectFormat, ImportError, type ImportOptions } from "../shared/importer.ts";
import { blankState } from "../shared/model.ts";
import { applyOp, OpError } from "../shared/ops.ts";
import { SAMPLE_NAME, sampleState } from "../shared/sample.ts";
import { CONNECTION_KINDS, HTTP_METHODS, STEP_KINDS, type AtlasState } from "../shared/types.ts";
import { z } from "zod";
import { BACKUP_FORMAT, StoreError, SystemStore } from "./store.ts";
import { StorageError, type Storage } from "./storage.ts";

/** 工具层的业务错误：code 供界面选择恢复动作，message 直接展示。 */
export class Failure extends Error {
  code: string;
  detail: Record<string, unknown>;
  constructor(code: string, message: string, detail: Record<string, unknown> = {}) {
    super(message);
    this.code = code;
    this.detail = detail;
  }
}

export type Payload =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: { code: string; message: string; detail?: Record<string, unknown> } };

export interface RecentEntry {
  directory: string;
  name: string;
  at: string;
}

interface Prefs {
  recent: RecentEntry[];
  last: string | null;
}

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  schema: z.ZodType;
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; openWorldHint: boolean };
}

const id = z.string().min(1).max(80);
const text = (max: number) => z.string().max(max);
const name = text(120);
const docLink = z.object({ id, title: text(200), url: text(2000) });
const list = <T extends z.ZodType>(item: T, max: number) => z.array(item).max(max);

const capabilityShape = z.object({
  id,
  name,
  description: text(4000),
  roles: list(text(120), 50),
  rules: list(text(1000), 100),
  docs: list(docLink, 50),
});
const pageShape = z.object({ id, name, route: text(1000), note: text(2000) });
const moduleShape = z.object({
  id,
  name,
  parentId: id.nullable(),
  capabilityIds: list(id, 50),
  description: text(4000),
  pageIds: list(id, 50),
  docs: list(docLink, 50),
  icon: text(40),
  collapsed: z.boolean(),
});
const roleShape = z.object({ id, name: text(60), icon: text(40) });
const phaseShape = z.object({ id, name: text(60) });
const stepShape = z.object({
  id,
  moduleId: id.nullable(),
  roleId: id.nullable(),
  phaseId: id.nullable(),
  title: name,
  action: text(2000),
  note: text(4000),
  kind: z.enum(STEP_KINDS),
  optional: z.boolean(),
});
const connectionShape = z.object({ id, from: id, to: id, kind: z.enum(CONNECTION_KINDS), label: text(60) });
const journeyShape = z.object({
  id,
  name,
  goal: text(4000),
  roles: list(roleShape, 20),
  phases: list(phaseShape, 30),
  steps: list(stepShape, 200),
  connections: list(connectionShape, 200),
});
const serviceShape = z.object({ id, name, code: text(90), repo: text(1000), moduleIds: list(id, 500) });
const endpointShape = z.object({
  id,
  serviceId: id,
  method: z.enum(HTTP_METHODS),
  path: text(500),
  description: text(2000),
  doc: text(1000),
  moduleIds: list(id, 500),
});
const revision = z.number().int().min(0);

/** 页面可提交的全部操作。整份替换只由服务端内部使用，不开放。 */
const opSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("module.create"), module: moduleShape }),
  z.object({ type: z.literal("module.update"), id, patch: moduleShape.partial() }),
  z.object({ type: z.literal("module.move"), id, parentId: id.nullable(), index: z.number().int().min(0) }),
  z.object({ type: z.literal("module.delete"), id }),
  z.object({ type: z.literal("capability.save"), capability: capabilityShape }),
  z.object({ type: z.literal("capability.delete"), id }),
  z.object({ type: z.literal("page.save"), page: pageShape }),
  z.object({ type: z.literal("page.delete"), id }),
  z.object({ type: z.literal("journey.save"), journey: journeyShape }),
  z.object({ type: z.literal("journey.delete"), id }),
  z.object({ type: z.literal("journey.move"), id, index: z.number().int().min(0) }),
  z.object({ type: z.literal("service.save"), service: serviceShape }),
  z.object({ type: z.literal("service.delete"), id }),
  z.object({ type: z.literal("service.link"), serviceId: id, moduleId: id, linked: z.boolean() }),
  z.object({ type: z.literal("endpoint.save"), endpoint: endpointShape }),
  z.object({ type: z.literal("endpoint.delete"), id }),
  z.object({ type: z.literal("endpoint.link"), endpointId: id, moduleId: id, linked: z.boolean() }),
  z.object({
    type: z.literal("traffic.set"),
    endpointId: id,
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    count: z.number().int().min(0).nullable(),
    sample: z.boolean().optional(),
  }),
  z.object({ type: z.literal("system.update"), name, description: text(4000) }),
]);

const importOptions = z.object({
  createMissing: z.boolean().optional(),
  createUnder: id.nullable().optional(),
  resolve: z.record(z.string(), id).optional(),
});

const hidden = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const readOnly = { ...hidden, readOnlyHint: true };

export const TOOLS: ToolDef[] = [
  {
    name: "system_status",
    title: "查看当前系统",
    description: "当前打开的版图系统、最近打开的目录和今天的日期。",
    schema: z.object({}),
    annotations: readOnly,
  },
  {
    name: "system_browse",
    title: "浏览目录",
    description: "列出某个目录下的子目录，用来选择版图数据目录。",
    schema: z.object({ path: text(4000).optional() }),
    annotations: readOnly,
  },
  {
    name: "system_create",
    title: "新建系统",
    description: "在一个新的空目录里创建版图系统；可以选择写入内置的「高校人才」示例。",
    schema: z.object({ directory: text(4000), name: name.optional(), description: text(4000).optional(), sample: z.boolean().optional() }),
    annotations: hidden,
  },
  {
    name: "system_open",
    title: "打开系统",
    description: "打开已有目录里的版图系统。",
    schema: z.object({ directory: text(4000) }),
    annotations: hidden,
  },
  {
    name: "system_load",
    title: "重新读取",
    description: "从磁盘重新读取当前系统。",
    schema: z.object({}),
    annotations: readOnly,
  },
  {
    name: "system_close",
    title: "关闭系统",
    description: "关闭当前系统（数据仍保留在目录里）。",
    schema: z.object({}),
    annotations: hidden,
  },
  {
    name: "commit",
    title: "保存修改",
    description: "应用一个操作并写入磁盘。修订号与磁盘不一致时拒绝。",
    schema: z.object({ baseRevision: revision, op: opSchema, summary: text(200) }),
    annotations: hidden,
  },
  {
    name: "import_preview",
    title: "预览导入",
    description: "解析导入文件并给出差异预览，不写入。",
    schema: z.object({ name: name, text: z.string().max(20 * 1024 * 1024), options: importOptions.optional() }),
    annotations: readOnly,
  },
  {
    name: "import_apply",
    title: "应用导入",
    description: "按已确认的预览写入。预览指纹不一致时拒绝。",
    schema: z.object({
      baseRevision: revision,
      name: name,
      text: z.string().max(20 * 1024 * 1024),
      token: text(64),
      options: importOptions.optional(),
    }),
    annotations: hidden,
  },
  {
    name: "export_backup",
    title: "导出备份",
    description: "把当前系统完整导出为 JSON 备份文件。",
    schema: z.object({}),
    annotations: hidden,
  },
  {
    name: "history_list",
    title: "变更记录",
    description: "最近的变更记录和可用备份。",
    schema: z.object({}),
    annotations: readOnly,
  },
  {
    name: "history_restore",
    title: "恢复备份",
    description: "恢复到某份备份；恢复本身也会留下记录。",
    schema: z.object({ baseRevision: revision, backup: text(120) }),
    annotations: hidden,
  },
  {
    name: "rescue",
    title: "修复损坏的数据",
    description: "文件损坏或校验失败时，用备份重建。",
    schema: z.object({ directory: text(4000).optional(), backup: text(120).optional() }),
    annotations: hidden,
  },
];

const IMPORT_SUMMARY: Record<string, string> = {
  backup: "从备份文件整份导入",
  "prototype-services": "导入原型的 services.json",
  "html-outline": "从 HTML 功能版图导入",
};

const RECENT_MAX = 8;

export interface ServiceOptions {
  home: string;
  /** 把用户输入的路径变成规范路径（Node 下展开 ~ 并转成绝对路径）。 */
  resolvePath?: (path: string) => string;
  /** 新建系统时建议的目录位置。 */
  suggest?: (name: string) => string;
}

/**
 * 版图工作台的全部能力。MCP 服务端和浏览器预览共用这一层，
 * 区别只在传入的 Storage：真实文件系统或内存。
 */
export class AtlasService {
  private storage: Storage;
  private prefsPath: string;
  private options: ServiceOptions;
  private store: SystemStore | null = null;
  private prefs: Prefs = { recent: [], last: null };
  private loaded: Promise<void> | null = null;

  constructor(storage: Storage, prefsPath: string, options: ServiceOptions) {
    this.storage = storage;
    this.prefsPath = prefsPath;
    this.options = options;
  }

  /** 启动时恢复上次的目录；失败不影响使用。 */
  async init(): Promise<void> {
    await this.loadPrefs();
    const last = this.prefs.last;
    if (!last) return;
    try {
      await this.open({ directory: last });
    } catch {
      this.store = null;
    }
  }

  get current(): SystemStore | null {
    return this.store;
  }

  async call(name: string, args: unknown): Promise<Payload> {
    const tool = TOOLS.find((t) => t.name === name);
    if (!tool) return { ok: false, error: { code: "unknown_tool", message: `未知的操作：${name}` } };
    const parsed = tool.schema.safeParse(args ?? {});
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const where = issue?.path.join(".") || "参数";
      return { ok: false, error: { code: "invalid_argument", message: `参数不合法（${where}）：${issue?.message ?? ""}` } };
    }
    try {
      return { ok: true, data: (await this.dispatch(name, parsed.data as Record<string, unknown>)) as Record<string, unknown> };
    } catch (error) {
      if (error instanceof Failure) return { ok: false, error: { code: error.code, message: error.message, detail: error.detail } };
      if (error instanceof StoreError) return { ok: false, error: { code: error.code, message: error.message, detail: error.detail } };
      if (error instanceof OpError || error instanceof ImportError) {
        return { ok: false, error: { code: "invalid", message: error.message } };
      }
      if (error instanceof StorageError) {
        return { ok: false, error: { code: "io", message: `读写文件失败：${error.message}` } };
      }
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, error: { code: "internal", message: `操作没有完成：${message}` } };
    }
  }

  private async dispatch(name: string, args: Record<string, unknown>): Promise<unknown> {
    switch (name) {
      case "system_status":
        return this.status();
      case "system_browse":
        return this.browse(args.path as string | undefined);
      case "system_create":
        return this.create(args as unknown as { directory: string; name?: string; description?: string; sample?: boolean });
      case "system_open":
        return this.open(args as unknown as { directory: string });
      case "system_load":
        return this.load();
      case "system_close":
        this.store = null;
        this.prefs.last = null;
        await this.savePrefs();
        return {};
      case "commit":
        return this.commit(args as unknown as { baseRevision: number; summary: string; op: unknown });
      case "import_preview":
        return this.importPreview(args as unknown as { name: string; text: string; options?: ImportOptions });
      case "import_apply":
        return this.importApply(args as unknown as { baseRevision: number; name: string; text: string; token: string; options?: ImportOptions });
      case "export_backup":
        return this.export();
      case "history_list":
        return this.history();
      case "history_restore":
        return this.restore(args as unknown as { baseRevision: number; backup: string });
      case "rescue":
        return this.rescue(args as unknown as { directory?: string; backup?: string });
      default:
        throw new Failure("unknown_tool", `未知的操作：${name}`);
    }
  }

  private path(input: string): string {
    const value = (this.options.resolvePath ?? ((p: string) => p))(input.trim());
    if (value.includes("\0")) throw new Failure("invalid_path", "路径里不能包含空字符");
    return value;
  }

  private require(): SystemStore {
    if (!this.store) throw new Failure("no_system", "还没有打开版图系统，请先新建或打开一个目录");
    return this.store;
  }

  private async info(store: SystemStore): Promise<Record<string, unknown>> {
    try {
      const { state } = await store.peek();
      return { name: state.system.name, revision: state.system.revision, updatedAt: state.system.updatedAt };
    } catch (error) {
      return {
        name: "无法读取",
        revision: -1,
        error: { code: (error as StoreError).code ?? "unknown", message: (error as Error).message },
      };
    }
  }

  private async status(): Promise<Record<string, unknown>> {
    const store = this.store;
    return {
      current: store ? { directory: store.dir, ...(await this.info(store)) } : null,
      recent: this.prefs.recent,
      home: this.options.home,
      today: today(),
      sample: SAMPLE_NAME,
      suggest: (this.options.suggest ?? ((name: string) => `${this.options.home}/${name}`))(SAMPLE_NAME),
    };
  }

  private async browse(input?: string): Promise<Record<string, unknown>> {
    const target = this.path(input ?? this.options.home);
    const parent = target.includes("/") ? target.slice(0, target.lastIndexOf("/")) || "/" : this.options.home;
    try {
      const entries = (await this.storage.list(target))
        .filter((e) => e.directory && !e.name.startsWith("."))
        .sort((a, b) => a.name.localeCompare(b.name, "zh-CN"))
        .slice(0, 500);
      const base = target.replace(/\/$/, "");
    const out: Record<string, unknown>[] = [];
    for (const entry of entries) {
      const path = `${base}/${entry.name}`;
      out.push({ name: entry.name, path, isSystem: await this.storage.exists(`${path}/system.json`) });
    }
      return { path: target, exists: true, parent, entries: out };
    } catch (error) {
      if (error instanceof StorageError && error.code === "not_found") {
        return { path: target, exists: false, parent, entries: [] };
      }
      throw error;
    }
  }

  private async remember(store: SystemStore): Promise<void> {
    const name = (await this.info(store)).name;
    this.prefs.recent = [
      { directory: store.dir, name: String(name), at: nowIso() },
      ...this.prefs.recent.filter((r) => r.directory !== store.dir),
    ].slice(0, RECENT_MAX);
    this.prefs.last = store.dir;
    await this.savePrefs();
  }

  private async create(args: { directory: string; name?: string; description?: string; sample?: boolean }): Promise<Record<string, unknown>> {
    const directory = this.path(args.directory);
    const state: AtlasState = args.sample ? sampleState() : blankState((args.name ?? "").trim() || "未命名系统", args.description ?? "");
    if (args.sample && args.name?.trim()) state.system.name = args.name.trim();
    const store = new SystemStore(this.storage, directory);
    const loaded = await store.create(state);
    this.store = store;
    await this.remember(store);
    return { ...loaded, directory, sample: Boolean(args.sample) };
  }

  private async open(args: { directory: string }): Promise<Record<string, unknown>> {
    const directory = this.path(args.directory);
    const store = this.store?.dir === directory ? this.store : new SystemStore(this.storage, directory);
    try {
      const loaded = await store.load();
      this.store = store;
      await this.remember(store);
      return { ...loaded, directory };
    } catch (error) {
      if (error instanceof StoreError) {
        const recoverable = error.code === "corrupted" || error.code === "invalid_state";
        const backups = recoverable ? await store.listBackups().catch(() => [] as string[]) : [];
        throw new Failure(error.code, error.message, { ...error.detail, directory, recoverable, backups });
      }
      throw error;
    }
  }

  private async load(): Promise<Record<string, unknown>> {
    const store = this.require();
    const loaded = await store.load();
    return { ...loaded, directory: store.dir };
  }

  private async commit(args: { baseRevision: number; summary: string; op: unknown }): Promise<Record<string, unknown>> {
    const store = this.require();
    const op = args.op as Parameters<typeof applyOp>[1];
    if (op && typeof op === "object" && (op as { type: string }).type === "traffic.set") {
      const traffic = op as { date: string; count: number | null };
      if (traffic.count !== null && traffic.date > today()) throw new Failure("invalid", "不能记录未来日期的请求量");
    }
    const result = await store.commit({
      baseRevision: args.baseRevision,
      summary: args.summary,
      op: String((op as { type?: string })?.type ?? "edit"),
      mutate: (current) => applyOp(current, op),
    });
    return { state: result.state, change: result.change, directory: store.dir };
  }

  private async importPreview(args: { name: string; text: string; options?: Partial<ImportOptions> }): Promise<Record<string, unknown>> {
    const store = this.require();
    const { state } = await store.peek();
    const plan = buildImportPlan(state, args.text, args.options);
    return { token: plan.token, format: plan.format, preview: plan.preview, revision: state.system.revision };
  }

  private async importApply(args: {
    baseRevision: number;
    name: string; text: string; token: string; options?: Partial<ImportOptions>;
  }): Promise<Record<string, unknown>> {
    const store = this.require();
    const plan = buildImportPlan((await store.peek()).state, args.text, args.options);
    if (plan.token !== args.token) {
      throw new Failure("preview_changed", "预览之后内容发生了变化，请重新预览并确认", { token: plan.token });
    }
    const format = detectFormat(args.text);
    const result = await store.commit({
      baseRevision: args.baseRevision,
      summary: `${IMPORT_SUMMARY[format] ?? "导入"}：${args.name}`,
      op: `import.${format}`,
      mutate: (current) => plan.apply(current),
    });
    return { state: result.state, change: result.change, directory: store.dir };
  }

  private async export(): Promise<Record<string, unknown>> {
    const store = this.require();
    const file = await store.exportBackup();
    return { ...file, format: BACKUP_FORMAT };
  }

  private async history(): Promise<Record<string, unknown>> {
    const store = this.require();
    const [changes, backups, { state }] = await Promise.all([store.listChanges(), store.listBackups(), store.peek()]);
    return { changes, backups, revision: state.system.revision };
  }

  private async restore(args: { baseRevision: number; backup: string }): Promise<Record<string, unknown>> {
    const store = this.require();
    const result = await store.restore(args);
    return { state: result.state, change: result.change, directory: store.dir };
  }

  private async rescue(args: { directory?: string; backup?: string }): Promise<Record<string, unknown>> {
    const store = args.directory ? new SystemStore(this.storage, this.path(args.directory)) : this.require();
    const loaded = await store.rescue(args.backup);
    this.store = store;
    await this.remember(store);
    return { ...loaded, directory: store.dir };
  }

  private async loadPrefs(): Promise<void> {
    if (this.loaded) return this.loaded;
    this.loaded = (async () => {
      try {
        const parsed = JSON.parse(await this.storage.read(this.prefsPath)) as Partial<Prefs>;
        this.prefs = {
          recent: Array.isArray(parsed.recent) ? parsed.recent.filter((r) => r && typeof r.directory === "string") : [],
          last: typeof parsed.last === "string" ? parsed.last : null,
        };
      } catch {
        this.prefs = { recent: [], last: null };
      }
    })();
    return this.loaded;
  }

  private async savePrefs(): Promise<void> {
    try {
      await this.storage.write(this.prefsPath, JSON.stringify(this.prefs, null, 2) + "\n");
    } catch {
      // 偏好写不进去只影响「下次自动打开」，不影响数据本身。
    }
  }
}


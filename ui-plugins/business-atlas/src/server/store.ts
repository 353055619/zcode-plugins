import { nowIso } from "../shared/dates.ts";
import { newId } from "../shared/ids.ts";
import { BACKUP_FORMAT } from "../shared/importer.ts";

export { BACKUP_FORMAT };
import { normalizeState, sanitizeState } from "../shared/model.ts";
import type { AtlasState, CollectionKey } from "../shared/types.ts";
import { validateState } from "../shared/validate.ts";
import { StorageError, type Storage } from "./storage.ts";

/** 面向用户的存储错误；code 供界面决定给出什么恢复动作。 */
export class StoreError extends Error {
  code: string;
  detail: Record<string, unknown>;
  constructor(code: string, message: string, detail: Record<string, unknown> = {}) {
    super(message);
    this.code = code;
    this.detail = detail;
  }
}

/** 每类业务对象一个文件；关系随对象保存。 */
export const FILES: Record<CollectionKey | "system" | "traffic", string> = {
  system: "system.json",
  capabilities: "capabilities.json",
  modules: "modules.json",
  pages: "pages.json",
  journeys: "journeys.json",
  services: "services.json",
  endpoints: "endpoints.json",
  traffic: "traffic.json",
};
const DATA_KEYS = ["capabilities", "modules", "pages", "journeys", "services", "endpoints"] as const;

const CHANGELOG = "changes.jsonl";
const JOURNAL = ".atlas-journal.json";
const LOCK = ".atlas-lock";
const BACKUPS = "backups";
const EXPORTS = "exports";
const KEEP_BACKUPS = 60;
const STALE_LOCK_MS = 15_000;
const WAIT_LOCK_MS = 3_000;
const BACKUP_NAME = /^\d{6}-\d{8}-\d{6}\.json$/;

export interface ChangeRecord {
  id: string;
  revision: number;
  time: string;
  summary: string;
  op: string;
}

export interface Loaded {
  state: AtlasState;
  /** 读取或恢复时的提示。 */
  notes: string[];
}

export interface CommitInput {
  baseRevision: number;
  summary: string;
  op: string;
  mutate: (current: AtlasState) => AtlasState;
}

export interface CommitResult {
  state: AtlasState;
  change: ChangeRecord;
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

const stamp = (now = new Date()) =>
  `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

export const backupFile = (revision: number, now = new Date()) => `${pad(revision, 6)}-${stamp(now)}.json`;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function serialize(state: AtlasState): Record<string, string> {
  const out: Record<string, string> = {};
  out[FILES.system] = JSON.stringify(state.system, null, 2) + "\n";
  for (const key of DATA_KEYS) {
    out[FILES[key]] = JSON.stringify({ kind: key, schemaVersion: 1, items: state[key] }, null, 2) + "\n";
  }
  out[FILES.traffic] = JSON.stringify({ kind: "traffic", schemaVersion: 1, items: state.traffic }, null, 2) + "\n";
  return out;
}

/** 从各文件文本组装状态；某份文件损坏时指出是哪一份。 */
export function parseFiles(texts: Partial<Record<string, string>>): AtlasState {
  const root: Record<string, unknown> = {};
  for (const [key, file] of Object.entries(FILES)) {
    const text = texts[file];
    if (text === undefined) {
      if (key === "system") throw new StoreError("corrupted", "缺少 system.json，这不是业务能力版图的数据目录");
      root[key] = key === "traffic" ? {} : [];
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      throw new StoreError("corrupted", `${file} 不是有效的 JSON`, { file, reason: (error as Error).message });
    }
    if (key === "system") {
      root.system = parsed;
      continue;
    }
    const holder = parsed as { items?: unknown } | null;
    if (!holder || typeof holder !== "object") throw new StoreError("corrupted", `${file} 的内容结构不正确`, { file });
    const bad = key === "traffic" ? holder.items === null || typeof holder.items !== "object" : !Array.isArray(holder.items);
    if (bad) throw new StoreError("corrupted", `${file} 的内容结构不正确`, { file });
    root[key] = holder.items;
  }
  try {
    return normalizeState(root);
  } catch (error) {
    throw new StoreError("corrupted", (error as Error).message, {});
  }
}

/**
 * 一个系统目录的读写。所有写入都经过「备份 → 临时文件 → 事务日志 → 改名 → 记录变更」，
 * 中途中断时下次打开会自动补完，不会留下写了一半的文件。
 */
export class SystemStore {
  private queue: Promise<unknown> = Promise.resolve();

  readonly storage: Storage;
  readonly dir: string;

  constructor(storage: Storage, dir: string) {
    this.storage = storage;
    this.dir = dir;
  }

  private path(...parts: string[]): string {
    return [this.dir.replace(/\/$/, ""), ...parts].join("/");
  }

  async isSystem(): Promise<boolean> {
    return this.storage.exists(this.path(FILES.system));
  }

  /** 创建新系统。目录已存在且非空时拒绝，避免覆盖无关内容。 */
  async create(initial: AtlasState): Promise<Loaded> {
    if (await this.isSystem()) throw new StoreError("already_exists", "这个目录已经是一个版图系统，请直接打开它");
    if (await this.storage.exists(this.dir)) {
      if (!(await this.storage.isDirectory(this.dir))) {
        throw new StoreError("not_a_directory", "这个路径是一个文件，不是目录");
      }
      const entries = await this.storage.list(this.dir);
      if (entries.some((e) => e.name !== ".DS_Store")) {
        throw new StoreError("directory_not_empty", "目录不是空的。为避免覆盖已有文件，请换一个空目录");
      }
    }
    const state: AtlasState = { ...normalizeState(initial), system: { ...initial.system, revision: 0 } };
    const issues = validateState(state);
    if (issues.length) throw new StoreError("invalid_state", "初始数据校验未通过", { issues });
    await this.storage.write(this.path(BACKUPS, ".keep"), "");
    await this.writeState(state, { summary: "创建系统", op: "system.create" });
    return { state, notes: [] };
  }

  private async readText(path: string): Promise<string | null> {
    try {
      return await this.storage.read(path);
    } catch (error) {
      if (error instanceof StorageError && error.code === "not_found") return null;
      throw error;
    }
  }

  /** 读取并整理当前状态，不做修复日志以外的事。 */
  private async readState(): Promise<Loaded> {
    const texts: Partial<Record<string, string>> = {};
    for (const file of Object.values(FILES)) {
      const text = await this.readText(this.path(file));
      if (text !== null) texts[file] = text;
    }
    const clean = sanitizeState(parseFiles(texts));
    const issues = validateState(clean.state);
    if (issues.length) throw new StoreError("invalid_state", "数据校验未通过", { issues });
    return clean;
  }

  /** 打开已有系统：补完未完成的保存、校验、返回状态。 */
  async load(): Promise<Loaded> {
    if (!(await this.isSystem())) throw new StoreError("not_a_system", "这个目录不是版图系统（缺少 system.json）");
    const notes = await this.exclusive(() => this.recover());
    const loaded = await this.readState();
    return { state: loaded.state, notes: [...notes, ...loaded.notes] };
  }

  /** 只在内存里整理，不碰磁盘。 */
  async peek(): Promise<Loaded> {
    return this.readState();
  }

  private async exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = async () => {
      await this.acquire();
      try {
        return await task();
      } finally {
        await this.storage.remove(this.path(LOCK));
      }
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }

  /** 跨进程互斥：独占创建锁文件；持有者崩溃后锁会过期。 */
  private async acquire(): Promise<void> {
    const lock = this.path(LOCK);
    const limit = Date.now() + WAIT_LOCK_MS;
    for (;;) {
      if (await this.storage.lock(lock)) return;
      const age = await this.storage.age(lock);
      if (age !== null && age > STALE_LOCK_MS) {
        await this.storage.remove(lock);
        continue;
      }
      if (Date.now() >= limit) throw new StoreError("busy", "另一个窗口正在保存这份版图，请稍后再试");
      await sleep(40);
    }
  }

  /** 补完上次中断的保存；返回给用户的说明。 */
  async recover(): Promise<string[]> {
    const notes: string[] = [];
    const journalPath = this.path(JOURNAL);
    const text = await this.readText(journalPath);
    if (text !== null) {
      let journal: { tx: string; revision: number; files: string[]; temps: Record<string, string>; change: ChangeRecord } | undefined;
      try {
        journal = JSON.parse(text);
      } catch {
        // 日志本身没写完整：还没到提交点，这次的临时文件会被清理掉
      }
      if (journal && Array.isArray(journal.files)) {
        for (const file of journal.files) {
          const tmp = journal.temps?.[file];
          if (tmp && (await this.storage.exists(tmp))) await this.storage.commitTemp(tmp, this.path(file));
        }
        await this.appendChange(journal.change);
        notes.push(`已自动补完一次未完成的保存（修订 ${journal.revision}）`);
      }
      await this.storage.remove(journalPath);
    }
    await this.cleanTemps();
    return notes;
  }

  private async cleanTemps(): Promise<void> {
    for (const dir of [this.dir, this.path(BACKUPS)]) {
      if (!(await this.storage.isDirectory(dir))) continue;
      for (const entry of await this.storage.list(dir)) {
        if (!entry.directory && /\.tmp-/.test(entry.name)) await this.storage.remove(`${dir}/${entry.name}`);
      }
    }
  }

  private async writeState(state: AtlasState, change: Omit<ChangeRecord, "id" | "time" | "revision">): Promise<ChangeRecord> {
    const files = serialize(state);
    const changed: string[] = [];
    for (const [file, text] of Object.entries(files)) {
      if ((await this.readText(this.path(file))) !== text) changed.push(file);
    }
    const record: ChangeRecord = { id: newId("chg"), revision: state.system.revision, time: nowIso(), ...change };
    if (changed.length) {
      const temps: Record<string, string> = {};
      for (const file of changed) temps[file] = await this.storage.writeTemp(this.path(file), files[file]);
      // 事务日志是提交点：它落盘之后，这次保存在下次打开时一定会被补完。
      await this.storage.write(this.path(JOURNAL), JSON.stringify({ tx: record.id, revision: record.revision, files: changed, temps, change: record }));
      for (const file of changed) await this.storage.commitTemp(temps[file], this.path(file));
    }
    await this.storage.write(this.path(BACKUPS, backupFile(record.revision)), JSON.stringify({ format: BACKUP_FORMAT, revision: record.revision, time: record.time, state }));
    if (changed.length) await this.appendChange(record);
    await this.storage.remove(this.path(JOURNAL));
    await this.pruneBackups();
    return record;
  }

  /** 追加一条变更记录；按 id 去重，重复调用是安全的。 */
  private async appendChange(record: ChangeRecord): Promise<void> {
    const path = this.path(CHANGELOG);
    const text = await this.readText(path);
    const lines = (text ?? "").split("\n").filter(Boolean);
    if (lines.some((line) => safeParse(line)?.id === record.id)) return;
    await this.storage.write(path, (text ? text.replace(/\n$/, "") + "\n" : "") + JSON.stringify(record) + "\n");
  }

  private async pruneBackups(): Promise<void> {
    const dir = this.path(BACKUPS);
    const names = (await this.storage.list(dir)).map((e) => e.name).filter((name) => BACKUP_NAME.test(name)).sort();
    for (const name of names.slice(1, Math.max(1, names.length - KEEP_BACKUPS + 1))) {
      await this.storage.remove(`${dir}/${name}`);
    }
  }

  /** 保存一次修改。修订号与磁盘不一致时拒绝，避免并发覆盖。 */
  async commit({ baseRevision, summary, op, mutate }: CommitInput): Promise<CommitResult> {
    return this.exclusive(async () => {
      await this.recover();
      const current = (await this.readState()).state;
      if (current.system.revision !== baseRevision) {
        throw new StoreError("revision_conflict", "这份版图已经在别处更新过，你看到的是旧内容", {
          expected: current.system.revision,
          found: baseRevision,
        });
      }
      const clean = sanitizeState(normalizeState(mutate(current)));
      const issues = validateState(clean.state);
      if (issues.length) throw new StoreError("invalid_state", "修改后的数据校验未通过，已放弃保存", { issues });
      const state: AtlasState = {
        ...clean.state,
        system: { ...clean.state.system, revision: current.system.revision + 1, updatedAt: nowIso() },
      };
      const change = await this.writeState(state, { summary, op });
      return { state, change };
    });
  }

  async listChanges(limit = 100): Promise<ChangeRecord[]> {
    const text = await this.readText(this.path(CHANGELOG));
    const records = (text ?? "").split("\n").filter(Boolean).flatMap((line) => {
      const parsed = safeParse(line);
      return parsed && typeof parsed.id === "string" ? [parsed as unknown as ChangeRecord] : [];
    });
    return records.slice(-limit).reverse();
  }

  /** 备份文件名列表，新的在后。 */
  async listBackups(): Promise<string[]> {
    const dir = this.path(BACKUPS);
    if (!(await this.storage.isDirectory(dir))) return [];
    return (await this.storage.list(dir)).map((e) => e.name).filter((name) => BACKUP_NAME.test(name)).sort();
  }

  private async readBackup(name: string): Promise<AtlasState> {
    if (!BACKUP_NAME.test(name)) throw new StoreError("invalid", "备份文件名无效");
    const text = await this.readText(this.path(BACKUPS, name));
    if (text === null) throw new StoreError("not_found", "找不到这份备份");
    try {
      const parsed = JSON.parse(text) as { state?: unknown };
      return normalizeState(parsed.state);
    } catch (error) {
      throw new StoreError("corrupted", `备份 ${name} 已损坏`, { reason: (error as Error).message });
    }
  }

  /** 恢复到某份备份。恢复本身也是一次保存，所以可以再次撤销。 */
  async restore({ baseRevision, backup }: { baseRevision: number; backup: string }): Promise<CommitResult> {
    const snapshot = await this.readBackup(backup);
    return this.commit({
      baseRevision,
      summary: `恢复到修订 ${Number(backup.slice(0, 6))} 的备份`,
      op: "system.restore",
      mutate: () => snapshot,
    });
  }

  /**
   * 文件损坏时的救援入口：跳过损坏的文件，直接用备份重建。
   * 没有备份时只能重建为空系统，并把损坏的文件挪到一边供人工检查。
   */
  async rescue(backup?: string): Promise<Loaded> {
    return this.exclusive(async () => {
      const notes = await this.recover();
      const names = await this.listBackups();
      const pick = backup ?? names[names.length - 1];
      let state: AtlasState;
      let summary: string;
      if (pick) {
        state = await this.readBackup(pick);
        summary = `数据损坏后从备份 ${pick} 恢复`;
        notes.push(`已从备份 ${pick} 恢复`);
      } else {
        const quarantined = await this.quarantine();
        state = normalizeState({ system: { name: "恢复后的系统", description: "" }, capabilities: [], modules: [], pages: [], journeys: [], services: [], endpoints: [], traffic: {} });
        summary = "数据损坏且没有备份，已重建为空系统";
        notes.push(`没有可用备份，已重建为空系统；损坏的文件改名为 .broken 后缀：${quarantined.join("、") || "无"}`);
      }
      const clean = sanitizeState(state);
      const issues = validateState(clean.state);
      if (issues.length) throw new StoreError("invalid_state", "备份内容校验未通过", { issues });
      const revision = Math.max(await this.diskRevision(), clean.state.system.revision) + 1;
      const next: AtlasState = { ...clean.state, system: { ...clean.state.system, revision, updatedAt: nowIso() } };
      await this.writeState(next, { summary, op: "system.rescue" });
      return { state: next, notes };
    });
  }

  /** 尽力读出当前修订号；system.json 损坏时按 0 处理。 */
  private async diskRevision(): Promise<number> {
    const text = await this.readText(this.path(FILES.system));
    const revision = text ? safeParse(text)?.revision : undefined;
    return typeof revision === "number" && Number.isInteger(revision) && revision >= 0 ? revision : 0;
  }

  private async quarantine(): Promise<string[]> {
    const moved: string[] = [];
    for (const file of Object.values(FILES)) {
      const text = await this.readText(this.path(file));
      if (text === null) continue;
      try {
        JSON.parse(text);
      } catch {
        await this.storage.write(this.path(`${file}.broken-${stamp()}`), text);
        moved.push(file);
      }
    }
    return moved;
  }

  /** 导出完整备份到系统目录的 exports/ 下，返回文件路径。 */
  async exportBackup(): Promise<{ path: string; name: string }> {
    const { state } = await this.readState();
    const name = `atlas-${stamp()}.json`;
    const path = this.path(EXPORTS, name);
    await this.storage.write(path, JSON.stringify({ format: BACKUP_FORMAT, version: 1, exportedAt: nowIso(), revision: state.system.revision, state }, null, 2) + "\n");
    return { path, name };
  }
}

function safeParse(text: string): (Record<string, unknown> & { id?: string }) | null {
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

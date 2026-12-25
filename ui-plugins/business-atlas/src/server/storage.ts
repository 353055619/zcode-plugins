import { newId } from "../shared/ids.ts";

/** 存储层错误，code 用来区分「不存在」和其他失败。 */
export class StorageError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface EntryInfo {
  name: string;
  directory: boolean;
}

/**
 * 目录读写的最小抽象。Node 实现落在真实文件系统，内存实现供浏览器预览和测试使用。
 * 路径统一用 / 连接。
 */
export interface Storage {
  /** 文本内容；不存在时抛出 code 为 not_found 的 StorageError。 */
  read(path: string): Promise<string>;
  /** 原子替换写入（先写临时文件再改名），自动创建上级目录。 */
  write(path: string, data: string): Promise<void>;
  /** 写入同目录下的临时文件，返回临时文件路径。 */
  writeTemp(path: string, data: string): Promise<string>;
  /** 把临时文件改名为目标文件。 */
  commitTemp(tmp: string, path: string): Promise<void>;
  list(path: string): Promise<EntryInfo[]>;
  exists(path: string): Promise<boolean>;
  isDirectory(path: string): Promise<boolean>;
  /** 删除文件或空目录；不存在时忽略。 */
  remove(path: string): Promise<void>;
  /** 独占创建；已存在时返回 false。 */
  lock(path: string): Promise<boolean>;
  /** 文件修改至今的毫秒数；不存在时为 null。 */
  age(path: string): Promise<number | null>;
}

const notFound = (path: string): StorageError => new StorageError("not_found", `文件不存在：${path}`);

const parentOf = (path: string) => path.slice(0, path.lastIndexOf("/")) || "/";
const baseOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** 内存实现。数据保存在 Map 里，语义与真实文件系统保持一致。 */
export class MemoryStorage implements Storage {
  files = new Map<string, { data: string; time: number }>();
  /** 设为 true 后下一次 writeTemp 失败，用来测试中断恢复。 */
  failNextTemp: string | null = null;

  async read(path: string): Promise<string> {
    const entry = this.files.get(path);
    if (!entry) throw notFound(path);
    return entry.data;
  }

  async write(path: string, data: string): Promise<void> {
    const tmp = await this.writeTemp(path, data);
    await this.commitTemp(tmp, path);
  }

  async writeTemp(path: string, data: string): Promise<string> {
    if (this.failNextTemp) {
      const target = this.failNextTemp;
      this.failNextTemp = null;
      if (path.includes(target)) throw new StorageError("io", `模拟写入失败：${path}`);
    }
    const tmp = `${parentOf(path)}/${baseOf(path)}.tmp-${newId("")}`;
    this.files.set(tmp, { data, time: Date.now() });
    return tmp;
  }

  async commitTemp(tmp: string, path: string): Promise<void> {
    const entry = this.files.get(tmp);
    if (!entry) throw notFound(tmp);
    this.files.delete(tmp);
    this.files.set(path, { data: entry.data, time: Date.now() });
  }

  async list(path: string): Promise<EntryInfo[]> {
    const prefix = path === "/" ? "/" : path.replace(/\/$/, "") + "/";
    if (![...this.files.keys()].some((key) => key.startsWith(prefix))) {
      throw new StorageError("not_found", `目录不存在：${path}`);
    }
    const names = new Map<string, boolean>();
    for (const key of this.files.keys()) {
      if (!key.startsWith(prefix)) continue;
      const rest = key.slice(prefix.length);
      if (!rest) continue;
      const name = rest.split("/")[0];
      names.set(name, names.get(name) || rest.includes("/"));
    }
    return [...names].map(([name, directory]) => ({ name, directory }));
  }

  async exists(path: string): Promise<boolean> {
    if (this.files.has(path)) return true;
    const prefix = path.replace(/\/$/, "") + "/";
    return [...this.files.keys()].some((key) => key.startsWith(prefix));
  }

  async isDirectory(path: string): Promise<boolean> {
    if (this.files.has(path)) return false;
    const prefix = path.replace(/\/$/, "") + "/";
    return [...this.files.keys()].some((key) => key.startsWith(prefix));
  }

  async remove(path: string): Promise<void> {
    this.files.delete(path);
  }

  async lock(path: string): Promise<boolean> {
    if (this.files.has(path)) return false;
    this.files.set(path, { data: "", time: Date.now() });
    return true;
  }

  async age(path: string): Promise<number | null> {
    const entry = this.files.get(path);
    return entry ? Date.now() - entry.time : null;
  }
}

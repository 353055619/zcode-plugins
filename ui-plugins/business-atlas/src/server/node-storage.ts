import { randomUUID } from "node:crypto";
import { mkdir, open, readdir, readFile, realpath, rename, rm, stat, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { StorageError, type EntryInfo, type Storage } from "./storage.ts";

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code;

const mapError = (path: string, error: unknown): never => {
  const code = codeOf(error);
  if (code === "ENOENT") throw new StorageError("not_found", `文件不存在：${path}`);
  if (code === "ENOTDIR") throw new StorageError("not_found", `不是目录：${path}`);
  if (code === "EEXIST" || code === "ENOTEMPTY") throw new StorageError("io", `目标已被占用（${code}）：${path}`);
  if (code === "EACCES" || code === "EPERM" || code === "EROFS") throw new StorageError("io", `没有写入权限（${code}）：${path}`);
  throw new StorageError("io", `文件操作失败：${path}（${(error as Error).message}）`);
};

/**
 * 真实文件系统实现。写入一律先落临时文件（独占创建、刷盘）再改名，
 * 所以任何时刻磁盘上的文件要么是旧内容、要么是新内容。
 */
export class NodeStorage implements Storage {
  /** 规范化绝对路径：已存在的部分解析符号链接，尚不存在的部分原样保留。 */
  async resolveDirectory(input: string): Promise<string> {
    const target = input.replace(/\/+$/, "") || "/";
    if (!target.startsWith("/")) throw new StorageError("io", `需要绝对路径：${input}`);
    const missing: string[] = [];
    let current = target;
    for (;;) {
      try {
        const real = await realpath(current);
        return [real, ...missing].join("/").replace(/\/{2,}/g, "/") || "/";
      } catch (error) {
        if (codeOf(error) !== "ENOENT" || current === "/") return mapError(current, error);
        missing.unshift(current.slice(current.lastIndexOf("/") + 1));
        current = current.slice(0, current.lastIndexOf("/")) || "/";
      }
    }
  }

  async read(path: string): Promise<string> {
    try {
      return await readFile(path, "utf8");
    } catch (error) {
      return mapError(path, error);
    }
  }

  async write(path: string, data: string): Promise<void> {
    const tmp = await this.writeTemp(path, data);
    await this.commitTemp(tmp, path);
  }

  async writeTemp(path: string, data: string): Promise<string> {
    const tmp = `${dirname(path)}/.${path.slice(path.lastIndexOf("/") + 1)}.tmp-${randomUUID()}`;
    try {
      await mkdir(dirname(path), { recursive: true });
      const handle = await open(tmp, "wx", 0o600);
      try {
        await handle.writeFile(data, "utf8");
        await handle.sync();
      } finally {
        await handle.close();
      }
      return tmp;
    } catch (error) {
      await unlink(tmp).catch(() => undefined);
      return mapError(path, error);
    }
  }

  async commitTemp(tmp: string, path: string): Promise<void> {
    try {
      await rename(tmp, path);
    } catch (error) {
      return mapError(path, error);
    }
  }

  async list(path: string): Promise<EntryInfo[]> {
    try {
      const out: EntryInfo[] = [];
      for (const entry of await readdir(path, { withFileTypes: true })) {
        out.push({ name: entry.name, directory: entry.isDirectory() });
      }
      return out;
    } catch (error) {
      return mapError(path, error);
    }
  }

  async exists(path: string): Promise<boolean> {
    try {
      await stat(path);
      return true;
    } catch (error) {
      if (codeOf(error) === "ENOENT") return false;
      return mapError(path, error);
    }
  }

  async isDirectory(path: string): Promise<boolean> {
    try {
      return (await stat(path)).isDirectory();
    } catch (error) {
      if (codeOf(error) === "ENOENT") return false;
      return mapError(path, error);
    }
  }

  async remove(path: string): Promise<void> {
    try {
      await unlink(path);
    } catch (error) {
      if (codeOf(error) !== "ENOENT") mapError(path, error);
    }
  }

  async lock(path: string): Promise<boolean> {
    try {
      const handle = await open(path, "wx", 0o600);
      await handle.close();
      return true;
    } catch (error) {
      if (codeOf(error) === "EEXIST") return false;
      return mapError(path, error);
    }
  }

  async age(path: string): Promise<number | null> {
    try {
      return Math.max(0, Date.now() - (await stat(path)).mtimeMs);
    } catch (error) {
      if (codeOf(error) === "ENOENT") return null;
      return mapError(path, error);
    }
  }

  /** 递归删除目录。只供测试清理临时数据使用。 */
  async removeTree(path: string): Promise<void> {
    await rm(path, { recursive: true, force: true });
  }
}

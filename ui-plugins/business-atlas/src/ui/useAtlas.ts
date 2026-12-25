import { useCallback, useEffect, useRef, useState } from "react";
import { localDay } from "../shared/dates.ts";
import { applyOp, type Op } from "../shared/ops.ts";
import type { AtlasState } from "../shared/types.ts";
import { ClientError, type Client, type Status } from "./client.ts";

export interface Notice {
  id: number;
  code: string;
  message: string;
  detail?: Record<string, unknown>;
  /** 恢复动作的文字说明。 */
  hint?: string;
}

export interface Loaded {
  state?: AtlasState;
  notes?: string[];
  directory?: string;
}

export interface AtlasStore {
  status: Status | null;
  state: AtlasState | null;
  directory: string | null;
  /** 首次状态查询是否已返回。 */
  ready: boolean;
  busy: number;
  notes: string[];
  error: Notice | null;
  today: string;
  refreshStatus(): Promise<void>;
  load(): Promise<void>;
  open(directory: string): Promise<boolean>;
  create(args: { directory: string; name?: string; description?: string; sample?: boolean }): Promise<boolean>;
  close(): Promise<void>;
  /** 乐观更新本地状态，再排队交给服务端；失败时回滚到服务端的真实状态。 */
  commit(op: Op, summary: string): Promise<boolean>;
  /** 其他会改动数据的调用（导入、恢复）：返回后用服务端的状态覆盖本地。 */
  mutate<T extends object = Record<string, unknown>>(name: string, args: Record<string, unknown>): Promise<T | null>;
  call<T extends object = Record<string, unknown>>(name: string, args?: Record<string, unknown>): Promise<T | null>;
  adopt(data: Loaded): void;
  dismiss(): void;
  dismissNotes(): void;
}

const RELOAD_CODES = new Set(["revision_conflict", "invalid_state", "transport", "io", "internal"]);

/** 面板的数据中心：持有当前系统、修订号、错误提示，并把写操作排成队列。 */
export function useAtlas(client: Client): AtlasStore {
  const [status, setStatus] = useState<Status | null>(null);
  const [state, setState] = useState<AtlasState | null>(null);
  const [directory, setDirectory] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(0);
  const [notes, setNotes] = useState<string[]>([]);
  const [error, setError] = useState<Notice | null>(null);
  const revision = useRef(-1);
  /** 最近一次确认或乐观更新后的状态；连续提交时后一个操作要基于前一个的结果。 */
  const latest = useRef<AtlasState | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  latest.current = state;

  const fail = useCallback((caught: unknown): Notice => {
    const notice: Notice =
      caught instanceof ClientError
        ? { id: Date.now() + Math.random(), code: caught.code, message: caught.message, detail: caught.detail }
        : { id: Date.now() + Math.random(), code: "internal", message: caught instanceof Error ? caught.message : String(caught) };
    if (notice.code === "revision_conflict") notice.hint = "已重新载入最新内容，请对照后再改一次";
    if (notice.code === "no_system") notice.hint = "点左上角的系统名称，新建或打开一个目录";
    setError(notice);
    return notice;
  }, []);

  const adopt = useCallback((data: Loaded) => {
    if (data.state) {
      latest.current = data.state;
      setState(data.state);
      revision.current = data.state.system.revision;
    }
    if (data.directory !== undefined) setDirectory(data.directory);
    if (data.notes?.length) setNotes(data.notes);
  }, []);

  const load = useCallback(async () => {
    try {
      adopt((await client.call("system_load")) as unknown as Loaded);
    } catch (caught) {
      fail(caught);
    }
  }, [client, adopt, fail]);

  const call = useCallback(
    async <T extends object>(name: string, args: Record<string, unknown> = {}) => {
      setBusy((n) => n + 1);
      try {
        return (await client.call<T>(name, args)) as T;
      } catch (caught) {
        fail(caught);
        return null;
      } finally {
        setBusy((n) => n - 1);
      }
    },
    [client, fail],
  );

  const refreshStatus = useCallback(async () => {
    const next = await call<Status>("system_status", {});
    if (!next) {
      setReady(true);
      return;
    }
    setStatus(next);
    if (next.current && next.current.revision >= 0) await load();
    else {
      setState(null);
      setDirectory(null);
    }
    setReady(true);
  }, [call, load]);

  useEffect(() => {
    void refreshStatus();
    // 只在挂载时读取一次；之后的刷新都由用户操作触发。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const commit = useCallback(
    async (op: Op, summary: string): Promise<boolean> => {
      const base = latest.current;
      if (!base) {
        fail(new ClientError("no_system", "还没有打开版图系统"));
        return false;
      }
      try {
        const next = applyOp(base, op);
        latest.current = next;
        setState(next);
      } catch (caught) {
        fail(caught);
        return false;
      }
      const task = queue.current.then(async () => {
        try {
          const result = await client.call("commit", { baseRevision: revision.current, op, summary });
          adopt(result as unknown as Loaded);
          return true;
        } catch (caught) {
          fail(caught);
          // 本地是乐观更新的；服务端没接受就以磁盘上的内容为准，撤回刚才的改动。
          // 读不回来（比如连接断了）时先留着本地内容，等下次成功读取再对齐。
          if (caught instanceof ClientError && (RELOAD_CODES.has(caught.code) || caught.code !== "transport")) await load();
          return false;
        }
      });
      queue.current = task;
      return task;
    },
    [client, adopt, fail, load],
  );

  const mutate = useCallback(
    async <T extends object>(name: string, args: Record<string, unknown>) => {
      await queue.current;
      const result = await call<T>(name, args);
      if (result) adopt(result as unknown as Loaded);
      return result;
    },
    [call, adopt],
  );

  const open = useCallback(
    async (dir: string) => {
      const result = await call<Loaded>("system_open", { directory: dir });
      if (!result) return false;
      adopt(result);
      setStatus((prev) => (prev ? { ...prev, current: { directory: result.directory ?? dir, name: result.state?.system.name ?? "", revision: result.state?.system.revision ?? 0 } } : prev));
      return true;
    },
    [call, adopt],
  );

  const create = useCallback(
    async (args: { directory: string; name?: string; description?: string; sample?: boolean }) => {
      const result = await call<Loaded>("system_create", { ...args });
      if (!result) return false;
      adopt(result);
      setStatus((prev) => (prev ? { ...prev, current: { directory: result.directory ?? args.directory, name: result.state?.system.name ?? "", revision: result.state?.system.revision ?? 0 } } : prev));
      return true;
    },
    [call, adopt],
  );

  const close = useCallback(async () => {
    await call("system_close", {});
    setState(null);
    setDirectory(null);
    setStatus((prev) => (prev ? { ...prev, current: null } : prev));
  }, [call]);

  return {
    status,
    state,
    directory,
    ready,
    busy,
    notes,
    error,
    today: status?.today ?? localDay(),
    refreshStatus,
    load,
    open,
    create,
    close,
    commit,
    mutate,
    call,
    adopt,
    dismiss: () => setError(null),
    dismissNotes: () => setNotes([]),
  };
}

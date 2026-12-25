import { ChevronRight, Download, FolderOpen, History, Layers, Plus, Upload, X } from "lucide-react";
import { useEffect, useState } from "react";
import { SAMPLE_NAME } from "../shared/sample.ts";
import type { AtlasState } from "../shared/types.ts";
import { ErrorText, Field, Modal } from "./Modal.tsx";
import type { AtlasStore } from "./useAtlas.ts";

interface Entry {
  name: string;
  path: string;
  isSystem: boolean;
}

/**
 * 新建或打开系统。首次使用时占满整个面板，之后从系统菜单里以对话框形式打开。
 * 目录由用户自己选择，默认建议放在「文稿」下而不是项目仓库里。
 */
export function SystemDialog({ store, firstRun, onClose, onOpened }: { store: AtlasStore; firstRun?: boolean; onClose: () => void; onOpened: () => void }) {
  const status = store.status;
  const home = status?.home ?? "~";
  const [directory, setDirectory] = useState(() => (status?.current?.directory ? status.current.directory.replace(home, "~") : (status?.suggest ?? "~/Documents/业务能力版图/" + SAMPLE_NAME).replace(home, "~")));
  const [name, setName] = useState("");
  const [sample, setSample] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [browse, setBrowse] = useState<{ path: string; parent: string; entries: Entry[] } | null>(null);

  // 状态还没到时先取一次，拿到建议目录后再填入默认值。
  const [touched, setTouched] = useState(Boolean(status?.current));
  useEffect(() => {
    if (!status) void store.refreshStatus();
  }, [status, store]);
  useEffect(() => {
    if (!touched && status?.suggest) setDirectory(status.suggest.replace(home, "~"));
  }, [status, touched, home]);

  const display = (path: string) => path.replace(home, "~");
  const load = async (path: string) => {
    const result = await store.call<{ path: string; parent: string; entries: Entry[] }>("system_browse", { path });
    if (result) setBrowse({ path: display(result.path), parent: display(result.parent), entries: result.entries.map((e) => ({ ...e, path: display(e.path) })) });
  };

  const run = async (task: () => Promise<boolean>) => {
    setError("");
    setBusy(true);
    try {
      if (await task()) onOpened();
    } finally {
      setBusy(false);
    }
  };
  const create = () => {
    if (!directory.trim()) return setError("请先填写数据目录");
    if (!sample && !name.trim()) return setError("请给新系统起个名字");
    void run(() => store.create({ directory: directory.trim(), name: name.trim() || undefined, sample }));
  };
  const open = async (): Promise<boolean> => {
    if (!directory.trim()) {
      setError("请先填写数据目录");
      return false;
    }
    return store.open(directory.trim());
  };
  const toggleBrowse = async () => {
    if (browse) return setBrowse(null);
    try {
      await load(directory.trim() || home);
    } catch (caught) {
      setError((caught as Error).message);
    }
  };

  const body = (
    <>
      <p className="intro">
        每个系统的版图保存在一个独立的本地目录里（版本化的 JSON 文件）。建议放在「文稿」这类日常位置，不要放进代码仓库。
      </p>
      <Field
        label="数据目录"
        hint="支持 ~ 开头的路径。新建时目录必须是不存在的或空的；打开时选择包含 system.json 的目录。"
      >
        <div className="row">
          <input
            value={directory}
            onChange={(e) => {
              setTouched(true);
              setDirectory(e.target.value);
            }}
            spellCheck={false}
            placeholder="~/Documents/业务能力版图/系统名"
          />
          <button type="button" className="outlined" onClick={toggleBrowse}>
            <FolderOpen size={16} /> {browse ? "收起" : "浏览"}
          </button>
        </div>
      </Field>
      {browse && (
        <div className="browser">
          <div className="browser-bar">
            <button className="link" onClick={() => void load(browse.parent)}>
              ← 上级
            </button>
            <span className="mono">{browse.path}</span>
          </div>
          {!browse.entries.length && <p className="muted">这个目录下没有子目录</p>}
          {browse.entries.map((entry) => (
            <button
              key={entry.path}
              className="browser-row"
              onClick={() => {
                setDirectory(entry.path);
                void load(entry.path);
              }}
              onDoubleClick={() => {
                setDirectory(entry.path);
                setBrowse(null);
              }}
            >
              <FolderOpen size={16} />
              <span>{entry.name}</span>
              {entry.isSystem && <em>版图系统</em>}
              <ChevronRight size={15} />
            </button>
          ))}
          <div className="browser-bar">
            <button type="button" className="outlined" onClick={() => setBrowse(null)}>
              使用当前目录
            </button>
          </div>
        </div>
      )}
      {status?.recent.length ? (
        <div className="recent">
          <small>最近打开</small>
          {status.recent.map((entry) => (
            <button
              key={entry.directory}
              className="browser-row"
              onClick={() => {
                setDirectory(entry.directory);
                setBrowse(null);
              }}
            >
              <Layers size={16} />
              <span>{entry.name}</span>
              <small className="mono">{display(entry.directory)}</small>
            </button>
          ))}
        </div>
      ) : null}
      <div className="two">
        <Field label="系统名称（新建空白系统时使用）">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：订单中心" maxLength={120} />
        </Field>
        <div className="field">
          <span>写入内容</span>
          <div className="choices">
            <label className="choice">
              <input type="radio" checked={sample} onChange={() => setSample(true)} />
              <span>
                内置示例「{SAMPLE_NAME}」
                <small>4 个业务领域、12 个功能模块、3 条旅程、7 个微服务，请求量为示例值</small>
              </span>
            </label>
            <label className="choice">
              <input type="radio" checked={!sample} onChange={() => setSample(false)} />
              <span>
                空白系统
                <small>从零开始录入自己的系统</small>
              </span>
            </label>
          </div>
        </div>
      </div>
      <ErrorText>{error}</ErrorText>
      {store.error?.code === "corrupted" || store.error?.code === "invalid_state" ? (
        <div className="impact">
          <b>这个目录的数据有问题</b>
          <p>可以在「变更记录」里从备份恢复，或让插件尝试自动修复。</p>
          <button
            className="outlined"
            onClick={() => {
              setBusy(true);
              void store.mutate("rescue", { directory: directory.trim() }).finally(() => setBusy(false));
            }}
          >
            尝试从备份修复
          </button>
        </div>
      ) : null}
      <footer>
        <button className="outlined" onClick={() => void run(open)}>
          <FolderOpen size={16} /> 打开已有目录
        </button>
        <button className="primary" disabled={busy} onClick={create}>
          <Plus size={16} /> {sample ? `新建并载入${SAMPLE_NAME}示例` : "新建空白系统"}
        </button>
      </footer>
      {firstRun && <p className="muted tiny">只做本地保存：全部内容由这个插件读写，存放在你选择的目录里，不会上传。</p>}
    </>
  );

  if (firstRun) {
    return (
      <div className="first-run-card">
        <div className="brand">
          <Layers />
          <div>
            <h1>业务能力版图工作台</h1>
            <p>系统能做什么、在哪里实现、哪个角色会经过哪些步骤——以及改一个接口会影响谁。</p>
          </div>
        </div>
        {body}
      </div>
    );
  }
  return (
    <Modal title="新建或打开系统" close={onClose}>
      {body}
    </Modal>
  );
}

/** 左上角系统菜单：数据目录相关的全部入口。 */
export function SystemMenu({
  store,
  anchor,
  close,
  onOpen,
  onImport,
  onHistory,
}: {
  store: AtlasStore;
  anchor: HTMLElement | null;
  close: () => void;
  onOpen: () => void;
  onImport: () => void;
  onHistory: () => void;
}) {
  const state: AtlasState | null = store.state;
  const [message, setMessage] = useState("");
  const [confirmClose, setConfirmClose] = useState(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);
  const left = anchor ? anchor.offsetLeft : 12;
  const top = anchor ? anchor.offsetTop + anchor.offsetHeight + 4 : 56;
  const run = (task: () => Promise<unknown>, text: string | ((result: Record<string, unknown>) => string)) => {
    void (async () => {
      const result = await task();
      if (result) setMessage(typeof text === "function" ? text(result as Record<string, unknown>) : text);
    })();
  };
  const item = (icon: React.ReactNode, label: string, task: () => void, extra?: { disabled?: boolean; danger?: boolean; title?: string }) => (
    <button className={"menu-item" + (extra?.danger ? " danger" : "")} disabled={extra?.disabled} title={extra?.title} onClick={task}>
      {icon}
      <span>{label}</span>
    </button>
  );
  return (
    <>
      <div className="menu-backdrop" onClick={close} />
      <div className="menu system-menu" style={{ left, top }} role="menu">
        <div className="menu-head">
          <b>{state?.system.name ?? "未打开系统"}</b>
          <small className="mono">{store.directory ?? ""}</small>
          <small>{state ? `修订 ${state.system.revision} · ${state.modules.length} 个模块 · ${state.journeys.length} 条旅程` : "新建或打开一个目录开始"}</small>
        </div>
        {item(<Plus size={16} />, "新建空白系统 / 载入示例…", () => (close(), onOpen()))}
        {item(<FolderOpen size={16} />, "打开已有目录…", () => (close(), onOpen()), { title: "切换到另一个数据目录" })}
        <hr />
        {item(<Upload size={16} />, "导入…", () => (close(), onImport()), { disabled: !state, title: "原型 services.json、HTML 功能版图或备份" })}
        {item(<Download size={16} />, "导出备份", () => run(() => store.call("export_backup", {}), (result) => `备份已导出到 ${String(result.path ?? "")}`), {
          disabled: !state,
        })}
        {item(<History size={16} />, "变更记录与恢复…", () => (close(), onHistory()), { disabled: !state })}
        <hr />
        {item(<X size={16} />, confirmClose ? "再点一次确认关闭" : "关闭系统", () => {
          if (confirmClose) void store.close().then(close);
          else setConfirmClose(true);
        }, { danger: true, disabled: !state })}
        {message && <small className="menu-message">{message}</small>}
      </div>
    </>
  );
}

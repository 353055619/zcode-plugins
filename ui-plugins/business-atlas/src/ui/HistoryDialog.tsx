import { RotateCcw, Wrench } from "lucide-react";
import { useState } from "react";
import { ErrorText, Modal } from "./Modal.tsx";
import type { AtlasStore } from "./useAtlas.ts";

interface Change {
  id: string;
  revision: number;
  time: string;
  summary: string;
  op: string;
}

interface History {
  changes: Change[];
  backups: string[];
  revision: number;
}

const when = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString("zh-CN", { hour12: false });
};

/** 变更记录与恢复：每次保存都有一份完整快照，恢复本身也会留痕。 */
export function HistoryDialog({ store, close }: { store: AtlasStore; close: () => void }) {
  const [history, setHistory] = useState<History | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const state = store.state;
  const load = async () => {
    setHistory((await store.call<History>("history_list", {})) ?? null);
  };
  if (!state) return null;
  if (!history && !busy) void load();

  const restore = async (backup: string) => {
    setBusy(true);
    const result = await store.mutate("history_restore", { baseRevision: state.system.revision, backup });
    setBusy(false);
    setConfirm(null);
    setHistory(null);
    if (result?.change) setMessage(`已恢复到修订 ${String((result.change as { revision: number }).revision)} 的备份（现在是修订 ${state.system.revision + 1}）`);
  };
  const rescue = async () => {
    setBusy(true);
    await store.mutate("rescue", {});
    setBusy(false);
    setHistory(null);
    setMessage("已尝试用最近的备份修复");
  };

  return (
    <Modal title="变更记录与恢复" close={close} className="editor">
      {message && <div className="notice inline">{message}</div>}
      <p className="intro">每次保存都会自动留一份完整快照（保留最近 60 份）。恢复到某份快照本身也是一次保存，所以恢复之后还能再改回来。</p>
      <div className="history">
        {history && !history.changes.length && <p className="muted">还没有变更记录。</p>}
        {history?.changes.map((change) => {
          const backup = history.backups.find((name) => Number(name.slice(0, 6)) === change.revision);
          return (
            <div className="history-row" key={change.id}>
              <span className="rev">修订 {change.revision}</span>
              <span className="time">{when(change.time)}</span>
              <span className="summary grow">{change.summary}</span>
              {backup &&
                (confirm === backup ? (
                  <span className="row">
                    <button className="link" onClick={() => setConfirm(null)}>
                      取消
                    </button>
                    <button className="danger" disabled={busy} onClick={() => void restore(backup)}>
                      确认恢复
                    </button>
                  </span>
                ) : (
                  <button className="link" disabled={change.revision === history.revision} title={change.revision === history.revision ? "这就是当前版本" : "恢复到这一次保存之后的状态"} onClick={() => setConfirm(backup)}>
                    <RotateCcw size={14} /> 恢复
                  </button>
                ))}
            </div>
          );
        })}
        {history && !history.backups.length && <p className="muted">还没有可用备份；最初创建时的状态也会在第一次保存后留档。</p>}
      </div>
      <details className="advanced">
        <summary>
          <Wrench size={14} /> 数据损坏时修复
        </summary>
        <p className="muted">如果打开目录时提示文件损坏或校验失败，可以跳过损坏的文件，直接用最近的备份重建。修复会生成一条新的变更记录。</p>
        <button className="outlined" disabled={busy || !state} onClick={() => void rescue()}>
          用最近的备份修复
        </button>
      </details>
      <ErrorText>{store.error?.message}</ErrorText>
      <footer>
        <span className="spacer" />
        <button className="primary" onClick={close}>
          关闭
        </button>
      </footer>
    </Modal>
  );
}

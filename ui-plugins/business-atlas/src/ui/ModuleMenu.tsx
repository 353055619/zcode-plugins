import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ancestors, children, deleteImpact } from "../shared/selectors.ts";
import type { Id, Module } from "../shared/types.ts";
import type { AtlasStore } from "./useAtlas.ts";

interface Props {
  store: AtlasStore;
  id: Id;
  /** 视口坐标，菜单出现在这个点附近。 */
  anchor: { x: number; y: number };
  close: () => void;
  onEdit: (id: Id) => void;
  onAdd: (parentId: Id) => void;
}

/** 方块旁边的管理入口：编辑、加下级、折叠、排序、移动到别的上级、删除。 */
export function ModuleMenu({ store, id, anchor, close, onEdit, onAdd }: Props) {
  const state = store.state;
  const module: Module | undefined = state?.modules.find((m) => m.id === id);
  const [confirm, setConfirm] = useState(false);
  const [move, setMove] = useState(false);
  const [target, setTarget] = useState<Id | "root">("root");
  const [error, setError] = useState("");
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);
  // 展开影响说明或移动选项时菜单变宽；位置按实际高度收进窗口内
  const expanded = confirm || move;
  const width = expanded ? 440 : 272;
  const left = Math.max(8, Math.min(anchor.x - width, window.innerWidth - width - 8));
  const [top, setTop] = useState(8);
  const menu = useRef<HTMLDivElement>(null);
  const impact = state ? deleteImpact(state, { kind: "module", id }) : [];
  useLayoutEffect(() => {
    const el = menu.current;
    if (!el) return;
    setTop(Math.max(8, Math.min(anchor.y + 6, window.innerHeight - el.offsetHeight - 8)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded, impact.length, anchor.y, window.innerHeight]);
  if (!state || !module) return null;

  const siblings = children(state.modules, module.parentId);
  const index = siblings.findIndex((m) => m.id === id);
  const kids = children(state.modules, id);
  // 不能移到自己或自己的下级下面，否则会形成循环。
  const isBelow = (candidate: Module) => ancestors(state.modules, candidate.id).some((m) => m.id === id);
  const item = (label: string, task: () => void, options?: { disabled?: boolean; danger?: boolean }) => (
    <button
      className={"menu-item" + (options?.danger ? " danger" : "")}
      disabled={options?.disabled}
      onClick={() => {
        setError("");
        task();
      }}
    >
      {label}
    </button>
  );

  return (
    <>
      <div className="menu-backdrop" onClick={close} />
      <div className="menu module-menu" ref={menu} style={{ left, top, width }} role="menu">
        <div className="menu-head">
          <b>{module.name}</b>
          <small>{module.parentId ? "功能模块" : "业务领域"}</small>
        </div>
        {item("编辑…", () => (close(), onEdit(id)))}
        {item("添加下级功能", () => (close(), onAdd(id)))}
        {kids.length > 0 &&
          item(
            module.collapsed ? `展开（${kids.length} 个直接下级）` : "折叠下级",
            () =>
              store
                .commit({ type: "module.update", id, patch: { collapsed: !module.collapsed } }, module.collapsed ? `展开「${module.name}」` : `折叠「${module.name}」`)
                .then(close),
          )}
        {index > 0 &&
          item("上移一位", () => store.commit({ type: "module.move", id, parentId: module.parentId, index: index - 1 }, `上移「${module.name}」`).then(close))}
        {index >= 0 &&
          index < siblings.length - 1 &&
          item("下移一位", () => store.commit({ type: "module.move", id, parentId: module.parentId, index: index + 1 }, `下移「${module.name}」`).then(close))}
        {item("移动到…", () => setMove(!move))}
        {move && (
          <div className="menu-sub">
            <select value={target} onChange={(e) => setTarget(e.target.value as Id | "root")}>
              <option value="root">顶层（作为业务领域）</option>
              {state.modules
                .filter((m) => m.id !== id && !isBelow(m))
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.parentId ? `${ancestors(state.modules, m.id).map((x) => x.name).join(" / ")} / ` : ""}
                    {m.name}
                  </option>
                ))}
            </select>
            <button
              className="outlined"
              onClick={() =>
                store
                  .commit({ type: "module.move", id, parentId: target === "root" ? null : target, index: Number.MAX_SAFE_INTEGER }, `移动「${module.name}」`)
                  .then((ok) => ok && close())
              }
            >
              移动
            </button>
          </div>
        )}
        <hr />
        {!confirm ? (
          item("删除…", () => setConfirm(true), { danger: true })
        ) : (
          <div className="menu-sub">
            <b>删除「{module.name}」？</b>
            {impact.length ? (
              <ul className="impact-list">
                {impact.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : (
              <p>没有其他对象受影响。</p>
            )}
            <div className="row">
              <button className="outlined" onClick={() => setConfirm(false)}>
                取消
              </button>
              <button className="danger" onClick={() => store.commit({ type: "module.delete", id }, `删除「${module.name}」`).then((ok) => ok && close())}>
                确认删除
              </button>
            </div>
          </div>
        )}
        {error && <small className="error">{error}</small>}
      </div>
    </>
  );
}

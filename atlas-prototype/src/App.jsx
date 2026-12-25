import React, { useState, useRef, useEffect } from "react";
import {
  Activity,
  ChevronDown,
  Search,
  RefreshCw,
  Plus,
  GripVertical,
  Ellipsis,
  PanelsTopLeft,
  ChevronRight,
  FileText,
  CodeXml,
  X,
  ArrowDown,
  Download,
  Pencil,
} from "lucide-react";
import MapView from "./Map";
import { initial, item, icons, chain } from "./data";

function Modal({ title, close, children }) {
  const ref = useRef();
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <article>
        <div className="row">
          <h2>{title}</h2>
          <button aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </article>
    </dialog>
  );
}
export function App() {
  const [db, setDb] = useState(initial),
    [selected, setSelected] = useState("course/publish"),
    [open, setOpen] = useState(["root", "course", "course/publish"]);
  const [panel, setPanel] = useState(false),
    [modal, setModal] = useState(null),
    [query, setQuery] = useState(""),
    [focus, setFocus] = useState(0);
  const [updated, setUpdated] = useState(false);
  const n = db[selected],
    Icon = icons[n.icon],
    all = Object.values(db),
    kids = all.filter((c) => c.parent === selected);
  const close = () => setModal(null);
  function go(id, toggle = false) {
    const parents = [];
    for (let p = db[id].parent; p; p = db[p].parent) parents.push(p);
    const expanded =
      toggle && open.includes(id)
        ? open.filter((x) => x !== id)
        : [...open, id];
    setOpen([...new Set([...expanded, ...parents])]);
    setSelected(id);
    setPanel(true);
    setQuery("");
    close();
    if (!toggle) setFocus((f) => f + 1);
  }
  const edit = (target) => setModal({ type: "node", target });
  const add = () => edit(null);
  function save(e) {
    e.preventDefault();
    const { name, value } = Object.fromEntries(new FormData(e.target));
    const label = name.trim(),
      v = value.trim();
    if (!label) return;
    if (modal.type === "node") {
      const target = modal.target || item(crypto.randomUUID(), selected, label);
      setDb({ ...db, [target.id]: { ...target, name: label, desc: v } });
      if (!modal.target) {
        setOpen([...open, selected]);
        setFocus((f) => f + 1);
      }
    } else {
      if (!v) return;
      const key = modal.type,
        rows = [...n[key]];
      rows[modal.index ?? rows.length] = [label, v];
      setDb({ ...db, [selected]: { ...n, [key]: rows } });
    }
    close();
  }
  function removeLink() {
    const { type, index } = modal;
    setDb({
      ...db,
      [selected]: { ...n, [type]: n[type].filter((_, i) => i !== index) },
    });
    close();
  }
  const drag = useRef();
  function sort(id) {
    if (!kids.some((k) => k.id === drag.current)) return;
    const list = [...kids];
    list.splice(
      kids.findIndex((k) => k.id === id),
      0,
      ...list.splice(
        kids.findIndex((k) => k.id === drag.current),
        1,
      ),
    );
    const result = {};
    for (const row of all) {
      const r = row.parent === selected ? list.shift() : row;
      result[r.id] = r;
    }
    setDb(result);
  }
  function links(key, title, Symbol) {
    return (
      <section>
        <div className="row">
          <h3>
            {title}
            {key === "pages" && <small>{n.pages.length}</small>}
          </h3>
          <button
            title={"添加" + title}
            onClick={() => setModal({ type: key })}
          >
            <Plus size={19} />
          </button>
        </div>
        {n[key].map(([name], index) => (
          <button
            className="line"
            key={index}
            onClick={() => setModal({ type: key, index })}
          >
            <Symbol />
            <span>{name}</span>
            <ChevronRight size={18} />
          </button>
        ))}
      </section>
    );
  }
  const matches = all.filter((row) =>
    [
      row.name,
      row.desc,
      ...row.pages.flat(),
      ...row.docs.flat(),
      ...chain(row).flat(),
    ]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  function popup() {
    if (!modal) return null;
    const { type, target, index } = modal;
    const dialog = (title, body) => (
      <Modal title={title} close={close}>
        {body}
      </Modal>
    );
    if (type === "chain") {
      const steps = chain(n);
      return dialog(
        "实现链路",
        <>
          <p>{n.name} · 示例数据</p>
          {steps.length ? (
            steps.map(([key, v], i) => (
              <React.Fragment key={key}>
                {i > 0 && <ArrowDown className="arrow" />}
                <div className="step">
                  {key}
                  <b>{v}</b>
                </div>
              </React.Fragment>
            ))
          ) : (
            <p>此节点暂无实现记录。可选择「课程发布」查看示例。</p>
          )}
        </>,
      );
    }
    if (type === "project")
      return dialog(
        "当前系统",
        <>
          <p>
            {db.root.name} · {all.length - 1} 个功能节点
          </p>
          <p>本次编辑仅保留在当前页面，刷新会恢复示例。</p>
          <a
            className="primary"
            href={
              "data:application/json;charset=utf-8," +
              encodeURIComponent(JSON.stringify(db, null, 2))
            }
            download={db.root.name + ".json"}
          >
            <Download />
            导出版图 JSON
          </a>
        </>,
      );
    if (type === "update")
      return dialog(
        "更新版图",
        updated ? (
          <p>已应用示例更新，暂无待确认项。</p>
        ) : (
          <>
            <p>模拟增量更新 · 1 项待确认</p>
            <div className="step">
              新增关联页面<b>{db["course/publish"].name} → 审核进度</b>
            </div>
            <p>示例来源为教师端菜单。确认后保留现有子功能及页面。</p>
            <button
              className="primary"
              onClick={() => {
                const row = db["course/publish"];
                setDb({
                  ...db,
                  [row.id]: {
                    ...row,
                    pages: [...row.pages, ["审核进度", "/course/progress"]],
                  },
                });
                setUpdated(true);
                go(row.id);
              }}
            >
              确认更新
            </button>
          </>
        ),
      );
    const node = type === "node",
      page = type === "pages",
      existing = node ? target : index !== undefined;
    const [label, v] = node
      ? [target?.name, target?.desc]
      : n[type][index] || [];
    return dialog(
      node
        ? target
          ? "编辑功能"
          : "添加子功能"
        : (existing ? "编辑" : "添加") + (page ? "关联页面" : "关联资料"),
      <form onSubmit={save}>
        <p>
          {node && target ? "当前功能" : "所属功能"} · {target?.name || n.name}
        </p>
        <label>
          名称
          <input
            name="name"
            required
            pattern={".*\\S.*"}
            defaultValue={label}
            placeholder={
              node ? "例如，撤回发布申请" : page ? "页面名称" : "资料名称"
            }
            autoFocus
          />
        </label>
        <label>
          {node ? "业务说明" : page ? "页面地址或操作路径" : "链接或资料内容"}
          <textarea
            name="value"
            required={!node}
            defaultValue={v}
            placeholder={
              node
                ? "选填"
                : page
                  ? "例如，课程编辑 → 发布确认"
                  : "输入网址或文字"
            }
          />
        </label>
        {/^https?:\/\//i.test(v) && (
          <a href={v} target="_blank" rel="noreferrer">
            打开链接
          </a>
        )}
        <footer>
          {!node && existing && (
            <button type="button" className="remove" onClick={removeLink}>
              解除关联
            </button>
          )}
          <button type="button" onClick={close}>
            取消
          </button>
          <button className="primary">保存</button>
        </footer>
      </form>,
    );
  }
  return (
    <>
      <header>
        <strong>
          <Activity size={30} />
          ZCode
        </strong>
        <b>业务能力版图</b>
        <button
          className="project"
          onClick={() => setModal({ type: "project" })}
        >
          <span>{db.root.name}</span>
          <ChevronDown size={18} />
        </button>
        <div className="search">
          <Search />
          <input
            placeholder="功能、接口、文档"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuery("");
              if (e.key === "Enter" && query.trim() && matches.length)
                go(matches[0].id);
            }}
          />
          {query.trim() && (
            <div className="results">
              {matches.map((m) => (
                <button key={m.id} onClick={() => go(m.id)}>
                  {m.name}
                  <em>{db[m.parent]?.name}</em>
                </button>
              ))}
              {!matches.length && <p>未找到相关功能</p>}
            </div>
          )}
        </div>
        <button
          className="outline"
          onClick={() => setModal({ type: "update" })}
        >
          <RefreshCw size={19} />
          更新版图
        </button>
      </header>
      <div className="workspace" onClick={() => setQuery("")}>
        <MapView
          {...{ db, selected, open, add, focus }}
          select={(id) => go(id, true)}
        />
        {!panel && (
          <button className="mobile show" onClick={() => setPanel(true)}>
            功能详情
          </button>
        )}
        <aside className={panel ? "visible" : ""}>
          <div className="scroll">
            <div className="row">
              <h1>
                <Icon />
                {n.name}
              </h1>
              <button title="编辑功能" onClick={() => edit(n)}>
                <Pencil size={17} />
              </button>
              <button className="mobile" onClick={() => setPanel(false)}>
                <X />
              </button>
            </div>
            {n.desc && <p>{n.desc}</p>}
            <section>
              <div className="row">
                <h3>子功能</h3>
                <button className="outline" onClick={add}>
                  <Plus size={18} />
                  添加子功能
                </button>
              </div>
              {kids.map((c) => {
                const Child = icons[c.icon];
                return (
                  <div
                    key={c.id}
                    className="line"
                    draggable
                    onDragStart={() => (drag.current = c.id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => sort(c.id)}
                  >
                    <GripVertical className="grip" size={19} />
                    <button onClick={() => go(c.id)}>
                      <Child />
                      <span>{c.name}</span>
                    </button>
                    <button title="编辑子功能" onClick={() => edit(c)}>
                      <Ellipsis />
                    </button>
                  </div>
                );
              })}
            </section>
            {links("pages", "关联页面", PanelsTopLeft)}
            {links("docs", "关联资料", FileText)}
          </div>
          <div className="bottom">
            <button
              className="primary"
              onClick={() => setModal({ type: "chain" })}
            >
              <CodeXml />
              查看实现链路
            </button>
          </div>
        </aside>
      </div>
      {popup()}
    </>
  );
}

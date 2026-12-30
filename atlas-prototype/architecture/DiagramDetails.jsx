import React, { useEffect, useState } from "react";
import {
  CircleAlert,
  Download,
  Layers,
  Link2,
  PenLine,
  Plus,
  Redo2,
  RotateCcw,
  Search,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { KIND_LIST, endName, kindOf } from "./diagram.js";
import { entity, isZoneRef, relationsOf, viewsOf } from "./graph.js";

// 找实体的输入框 + 列表：往视图里加已有节点、给节点连关系，都用它
// eager：没输入时也先列几个候选（工具栏里用）；否则输入了才列
// 候选名字后面带类型（重名时好分辨）；unplaced：不在本视图里的实体再标出来
function EntityPicker({ graph, doc, exclude, onPick, placeholder, eager = false, unplaced = false }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const list = graph.nodes
    .filter((n) => !(exclude ?? []).includes(n.id))
    .filter((n) => !q || n.name.toLowerCase().includes(q) || (n.detail ?? "").toLowerCase().includes(q) || n.id.includes(q))
    .slice(0, q ? 12 : eager ? 8 : 0);
  return (
    <div className="picker">
      <Search size={14} />
      <input aria-label={placeholder} placeholder={placeholder} value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="chips">
        {list.map((n) => (
          <button key={n.id} onClick={() => onPick(n.id)} title={n.detail || n.id}>
            {n.name}
            <small>
              {" · " + kindOf(n.kind)[0]}
              {unplaced && doc && !doc.layout.nodes[n.id] && " · 未画出"}
            </small>
          </button>
        ))}
        {!list.length && (q || eager) && <small>{q ? "无匹配" : "无可选"}</small>}
      </div>
    </div>
  );
}

// 架构图视图顶部的工具条：加节点、连线、撤销重做、导出和恢复原图
export function DiagramToolbar({
  state,
  history,
  linkMode,
  graph,
  doc,
  onLink,
  onAdd,
  onPlace,
  onUndo,
  onRedo,
  onExport,
  onReset,
  onScenario,
}) {
  const [picking, setPicking] = useState(false);
  const placed = Object.keys(doc?.layout.nodes ?? {});
  // 展开着找实体的那一行时，Esc 只收起它，不触发看板的取消选中
  useEffect(() => {
    if (!picking) return;
    const close = (e) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      setPicking(false);
    };
    window.addEventListener("keydown", close, true);
    return () => window.removeEventListener("keydown", close, true);
  }, [picking]);
  return (
    <div className={"context diagramToolbar" + (picking ? " picking" : "")}>
      {onScenario && (
        <button onClick={onScenario} title="回到这张旅程对应的场景视图">
          <Layers />
          场景视图
        </button>
      )}
      <button onClick={onAdd} title="加一个新节点（也可以双击空白处）">
        <Plus />
        新建
      </button>
      <button
        className={picking ? "current" : ""}
        aria-pressed={picking}
        onClick={() => setPicking(!picking)}
        title="把网里已有的实体（可以来自别的视图）放到这张图上"
      >
        <Search />
        添加已有
      </button>
      <button
        className={linkMode ? "current" : ""}
        aria-pressed={linkMode}
        onClick={onLink}
        title="先点起点，再点终点；Esc 退出"
      >
        <Link2 />
        连线
        {linkMode && "中"}
      </button>
      <button onClick={onUndo} disabled={!history.canUndo} title="撤销" aria-label="撤销">
        <Undo2 />
      </button>
      <button onClick={onRedo} disabled={!history.canRedo} title="重做" aria-label="重做">
        <Redo2 />
      </button>
      <span className="sep" />
      <button
        onClick={onExport}
        disabled={!state.saved}
        title="下载整张网和所有视图布局，交回时用 convert.mjs --apply-bundle 写回文件"
      >
        <Download />
        导出
      </button>
      <button
        onClick={onReset}
        disabled={!state.saved}
        title="丢掉本浏览器里的所有修改，回到文件里的版本"
      >
        <RotateCcw />
        恢复原图
      </button>
      <span className="count">
        {state.error ||
          (linkMode
            ? "点起点，再点终点 · Esc 退出"
            : state.stale
              ? "文件已更新 · 恢复原图可载入"
              : state.saved
                ? "有本地修改"
                : "改动只存本浏览器")}
      </span>
      {picking && graph && (
        <div className="pickerRow">
          <EntityPicker
            graph={graph}
            exclude={placed}
            eager
            placeholder="搜索实体…"
            onPick={(id) => {
              onPlace(id);
              setPicking(false);
            }}
          />
        </div>
      )}
    </div>
  );
}

function Props({ props, onProp }) {
  const [name, setName] = useState(""),
    [value, setValue] = useState("");
  return (
    <div className="props">
      <b>属性</b>
      {Object.entries(props).map(([k, v]) => (
        <p key={k}>
          <span>{k}</span>
          <input
            aria-label={"属性 " + k}
            value={v}
            onChange={(e) => onProp(k, e.target.value)}
          />
          <button aria-label={"删除属性 " + k} onClick={() => onProp(k, "")}>
            <X size={13} />
          </button>
        </p>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onProp(name.trim(), value);
          setName("");
          setValue("");
        }}
      >
        <input
          aria-label="属性名"
          placeholder="属性名"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          aria-label="属性值"
          placeholder="值"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button type="submit" disabled={!name.trim()} title="添加属性" aria-label="添加属性">
          <Plus size={13} />
        </button>
      </form>
    </div>
  );
}

// 选中实体后的侧栏：改名、类型、所在分区、属性，它在哪些视图里出现，以及网里和它相连的所有关系
export function DiagramDetails({
  doc,
  catalog,
  nodeId,
  onNode,
  onProp,
  onUnplace,
  onDelete,
  onZone,
  onJump,
  onEdge,
  onDraw,
  onConnect,
  links,
}) {
  const node = entity(doc.graph, nodeId);
  const [confirm, setConfirm] = useState(false);
  if (!node) return null;
  const viewTitle = (id) => catalog?.find((d) => d.id === id)?.title ?? id;
  // 分组顺序：可画到本图的在前，未画出的在后，其余按视图顺序
  const viewOrder = (id) => (id === "" ? -2 : id === "-" ? 1e9 : (catalog?.findIndex((d) => d.id === id) ?? 1e9 - 1));
  const relations = relationsOf(doc.graph, nodeId);
  const here = relations.filter((e) => doc.layout.edges[e.id]),
    elsewhere = relations.filter((e) => !doc.layout.edges[e.id]);
  const name = (ref) => endName(doc.graph, doc, ref);
  // 别的视图里的关系：点一下跳过去；对方也在本视图里的，点一下直接画过来。
  // 按在哪儿分组，省得每条都写一遍
  const others = (edges) => {
    const where = (e) => {
      const other = e.from === nodeId ? e.to : e.from;
      if (!isZoneRef(other) && doc.layout.nodes[other]) return "";
      return e.views?.[0] ?? "-";
    };
    const groups = new Map();
    for (const e of edges) groups.set(where(e), [...(groups.get(where(e)) ?? []), e]);
    const label = new Map([
      ["", "可画到本图"],
      ["-", "未画出"],
    ]);
    return (
      <div className="chips">
        {[...groups]
          .sort(([a], [b]) => viewOrder(a) - viewOrder(b))
          .map(([view, list]) => (
            <React.Fragment key={view}>
              <small className="group">{(label.get(view) ?? viewTitle(view)) + " " + list.length}</small>
              {list.map((e) => {
                const other = e.from === nodeId ? e.to : e.from;
                const drawable = view === "";
                return (
                  <span key={e.id} className="elsewhere">
                    <button
                      title={drawable ? "画到本视图" : view === "-" ? "不画在任何视图里的关系" : "到 " + viewTitle(view) + " 看"}
                      onClick={() => (drawable ? onDraw(e.id) : view === "-" ? onEdge(e.id) : onJump(view, other))}
                    >
                      {e.from === nodeId ? "→ " : "← "}
                      {name(other)}
                      {e.label && " · " + e.label}
                    </button>
                    <button className="icon" aria-label="编辑这条关系" title="改标签或删除" onClick={() => onEdge(e.id)}>
                      <PenLine size={12} />
                    </button>
                  </span>
                );
              })}
            </React.Fragment>
          ))}
        {!edges.length && <small>无</small>}
      </div>
    );
  };
  const chips = (edges, other) => (
    <div className="chips">
      {edges.map((e) => (
        <button
          key={e.id}
          className={e.unresolved ? "unresolved" : ""}
          title={e.label || (e.unresolved ? e.note : "") || "点一下跳到对方"}
          onClick={() => (e.unresolved ? onEdge(e.id) : onJump(doc.id, other(e)))}
        >
          {e.unresolved ? "待确认" : name(other(e))}
          {e.label && " · " + e.label}
        </button>
      ))}
      {!edges.length && <small>无</small>}
    </div>
  );
  const related = new Set(relations.flatMap((e) => [e.from, e.to]));
  const zones = Object.entries(doc.layout.zones);
  const placedHere = !!doc.layout.nodes[nodeId];
  return (
    <section className="diagramDetails">
      {links?.map((l) => (
        <button key={l.label} className="jump" onClick={l.onClick}>
          {l.label}
        </button>
      ))}
      <input
        className="name"
        aria-label="节点名称"
        value={node.name}
        onChange={(e) => onNode({ name: e.target.value })}
      />
      <label>
        说明
        <input value={node.detail ?? ""} onChange={(e) => onNode({ detail: e.target.value })} />
      </label>
      <div className="pair">
        <label>
          类型
          <select value={node.kind} onChange={(e) => onNode({ kind: e.target.value })}>
            {KIND_LIST.map((k) => (
              <option key={k} value={k}>
                {kindOf(k)[0]}
              </option>
            ))}
            {!KIND_LIST.includes(node.kind) && <option value={node.kind}>{kindOf(node.kind)[0]}</option>}
          </select>
        </label>
        <label>
          分区
          <select
            value={doc.layout.nodes[nodeId]?.zone ?? ""}
            disabled={!placedHere}
            onChange={(e) => onZone(e.target.value || null)}
          >
            <option value="">无</option>
            {zones.map(([id, z]) => (
              <option key={id} value={id}>
                {z.name || id}
              </option>
            ))}
          </select>
        </label>
      </div>
      <b>出现在</b>
      <div className="chips">
        {viewsOf(node).map((v) => (
          <button key={v} className={v === doc.id ? "current" : ""} onClick={() => onJump(v, nodeId)} title={v === doc.id ? "当前视图" : "到 " + viewTitle(v)}>
            {viewTitle(v)}
            {node.lanes?.includes(v) && !node.views?.includes(v) && <small>（泳道）</small>}
          </button>
        ))}
        {!viewsOf(node).length && <small>还没有放进任何视图</small>}
      </div>
      <Props props={node.props ?? {}} onProp={(k, v) => onProp(nodeId, k, v)} />
      <b>上游 {here.filter((e) => e.to === nodeId).length}</b>
      {chips(
        here.filter((e) => e.to === nodeId),
        (e) => e.from,
      )}
      <b>下游 {here.filter((e) => e.from === nodeId).length}</b>
      {chips(
        here.filter((e) => e.from === nodeId),
        (e) => e.to,
      )}
      <b>其他关系 {elsewhere.length}</b>
      {others(elsewhere)}
      <b>连接到…</b>
      <EntityPicker
        graph={doc.graph}
        doc={doc}
        unplaced
        exclude={[nodeId, ...related]}
        placeholder="搜索实体…"
        onPick={(id) => onConnect(id)}
      />
      <div className="row">
        <button className="danger" disabled={!placedHere} onClick={() => onUnplace(nodeId)} title="实体还在网里，只是不再画在这张图上">
          <Trash2 />
          移出本图
        </button>
        <button className="danger" onClick={() => setConfirm(!confirm)}>
          <Trash2 />
          删除实体
        </button>
      </div>
      {confirm && (
        <p className="warn">
          会从 {viewsOf(node).length} 个视图里删掉「{node.name}」和它的 {relations.length} 条关系，撤销可以恢复。
          <button onClick={() => onDelete(nodeId)}>确认</button>
          <button onClick={() => setConfirm(false)}>取消</button>
        </p>
      )}
    </section>
  );
}
// 选中关系后的侧栏：标签、虚线、双向；待确认的连线在这里接上实体
export function EdgeDetails({ doc, edgeId, onEdge, onRemove, onUndraw, onResolve }) {
  const e = doc.graph.edges.find((x) => x.id === edgeId);
  const [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  if (!e) return null;
  const candidates = [
    ...doc.graph.nodes.filter((n) => doc.layout.nodes[n.id]).map((n) => [n.id, n.name]),
    ...Object.entries(doc.layout.zones).map(([id, z]) => ["zone:" + doc.id + ":" + id, z.name + "（分区）"]),
  ];
  const drawn = !!doc.layout.edges[edgeId];
  return (
    <section className="diagramDetails">
      <h2>{e.unresolved ? "待确认连线" : "关系"}</h2>
      {e.unresolved ? (
        <>
          <p className="warn">
            <CircleAlert size={16} />
            {e.note}
          </p>
          <div className="pair">
            <label>
              起点
              <select value={from} onChange={(e2) => setFrom(e2.target.value)}>
                <option value="">选择节点</option>
                {candidates.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              终点
              <select value={to} onChange={(e2) => setTo(e2.target.value)}>
                <option value="">选择节点</option>
                {candidates.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button disabled={!from || !to || from === to} onClick={() => onResolve(edgeId, from, to)}>
            接上
          </button>
        </>
      ) : (
        <p className="path">
          {endName(doc.graph, doc, e.from)}
          <Arrow />
          {endName(doc.graph, doc, e.to)}
        </p>
      )}
      <label>
        标签
        <input aria-label="连线标签" value={e.label ?? ""} onChange={(e2) => onEdge(edgeId, { label: e2.target.value })} />
      </label>
      <div className="flags">
        <label className="inline">
          <input type="checkbox" checked={!!e.dashed} onChange={(e2) => onEdge(edgeId, { dashed: e2.target.checked })} />
          虚线
        </label>
        <label className="inline">
          <input
            type="checkbox"
            checked={!!e.bidirectional}
            onChange={(e2) => onEdge(edgeId, { bidirectional: e2.target.checked })}
          />
          双向
        </label>
      </div>
      <div className="row">
        {drawn && (
          <button onClick={() => onUndraw(edgeId)} title="关系保留在网里，只是不再画在这张图上">
            <X />
            移出本图
          </button>
        )}
        <button className="danger" onClick={() => onRemove(edgeId)}>
          <Trash2 />
          删除关系
        </button>
      </div>
    </section>
  );
}
function Arrow() {
  return <span className="arrow">→</span>;
}

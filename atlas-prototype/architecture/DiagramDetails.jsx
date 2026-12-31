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
import {
  KIND_GROUPS,
  KIND_LIST,
  endName,
  kindOf,
  laneEdgeOf,
  twinsOf,
  zoneLabel,
} from "./diagram.js";
import { entity, relationsEitherWay, relationsOf, viewsOf } from "./graph.js";

// 找实体的输入框 + 列表：往视图里加已有节点、给节点连关系，都用它
// eager：没输入时也先列几个候选（工具栏里用）；否则输入了才列
// 候选名字后面带类型（重名时好分辨）；unplaced：不在本视图里的实体再标出来
function EntityPicker({
  graph,
  doc,
  exclude,
  onPick,
  placeholder,
  eager = false,
  unplaced = false,
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const list = graph.nodes
    .filter((n) => !(exclude ?? []).includes(n.id))
    .filter(
      (n) =>
        !q ||
        n.name.toLowerCase().includes(q) ||
        (n.detail ?? "").toLowerCase().includes(q) ||
        n.id.includes(q),
    )
    .slice(0, q ? 12 : eager ? 8 : 0);
  return (
    <div className="picker">
      <Search size={14} />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="chips">
        {list.map((n) => (
          <button
            key={n.id}
            onClick={() => onPick(n.id)}
            title={n.detail || n.id}
          >
            {n.name}
            <small>
              {" · " + kindOf(n.kind)[0]}
              {unplaced && doc && !doc.layout.nodes[n.id] && " · 未画出"}
            </small>
          </button>
        ))}
        {!list.length && (q || eager) && (
          <small>{q ? "无匹配" : "无可选"}</small>
        )}
      </div>
    </div>
  );
}

// 连线时两头之间已经有关系了（反方向的也算，点反了顺序能认出来）：先给复用（没画出来的画到本图，画出来的选中），真要平行关系再另建一条
export function ConnectOffer({
  doc,
  catalog,
  from,
  to,
  onDraw,
  onPick,
  onCreate,
  onClose,
}) {
  const existing = relationsEitherWay(doc.graph, from, to);
  if (!existing.length) return null;
  const name = (id) => endName(doc.graph, doc, id);
  const title = (id) => catalog?.find((d) => d.id === id)?.title ?? id;
  // 对方在本图里有卡片（或就是本图的分区）才画得出来
  const inView = (id) =>
    !!doc.layout.nodes[id] ||
    Object.values(doc.layout.zones).some((z) => z.entity === id);
  const canDraw = inView(from) && inView(to);
  const forward = existing.filter((e) => e.from === from).length,
    backward = existing.length - forward;
  return (
    <div className="connectOffer" role="status" aria-label="已有关系">
      <b>
        {forward > 0 &&
          name(from) + " → " + name(to) + "：已经有 " + forward + " 条关系"}
        {forward > 0 && backward > 0 && "；"}
        {backward > 0 &&
          name(to) +
            " → " +
            name(from) +
            "（方向相反）：已经有 " +
            backward +
            " 条关系"}
      </b>
      <div className="chips">
        {existing.map((e) => (
          <span key={e.id} className="chip">
            {e.label || "（无标签）"}
            {e.from !== from && <small> · 反向</small>}
            <small>
              {" "}
              ·{" "}
              {doc.layout.edges[e.id]
                ? "本图"
                : (e.views ?? []).map(title).join("、") || "未画出"}
            </small>
            {doc.layout.edges[e.id] ? (
              <button onClick={() => onPick(e.id)}>选中</button>
            ) : (
              <button
                onClick={() => onDraw(e.id)}
                disabled={!canDraw}
                title={
                  canDraw
                    ? "同一条关系，在这张图里也画出来"
                    : "两头不都在本图里，画不出来"
                }
              >
                画到本图
              </button>
            )}
          </span>
        ))}
      </div>
      <div className="row">
        <button onClick={() => onCreate(from, to)}>另建一条新的关系</button>
        <button onClick={onClose}>取消</button>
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
  onRestore,
  onReloadLatest,
  onExportLocal,
  onExportDraft,
  onRestoreKept,
  onLoadArchive,
  onScenario,
}) {
  const [picking, setPicking] = useState(false);
  // 已经在这张图里的：有卡片的，和作为分区（泳道、代码仓）出现的——后者不能再放进来
  const placed = [
    ...Object.keys(doc?.layout.nodes ?? {}),
    ...Object.values(doc?.layout.zones ?? {})
      .map((z) => z.entity)
      .filter(Boolean),
  ];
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
      <button
        onClick={onUndo}
        disabled={!history.canUndo}
        title="撤销"
        aria-label="撤销"
      >
        <Undo2 />
      </button>
      <button
        onClick={onRedo}
        disabled={!history.canRedo}
        title="重做"
        aria-label="重做"
      >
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
        disabled={!state.saved && !state.incompatible}
        title="丢掉本浏览器里的所有修改，回到文件里的版本（会先存一份）"
      >
        <RotateCcw />
        恢复原图
      </button>
      {onRestore && state.backup && !state.saved && (
        <button
          onClick={onRestore}
          title="把上一次「恢复原图」时清掉的本机修改存回来"
        >
          <Undo2 />
          取回本机修改
        </button>
      )}
      {/* 保存出了问题，先把路摆出来：导出这一页的改动，或者换成最新的；本机存档对不上时能原样导出 */}
      {onExportDraft && (state.conflict || state.saveError) && (
        <button
          className="notice"
          onClick={onExportDraft}
          title="把本页内存里的改动（网 + 这张图的布局）下载成整包 JSON"
        >
          <Download />
          导出本页改动
        </button>
      )}
      {onReloadLatest && state.conflict && (
        <button
          className="notice"
          onClick={onReloadLatest}
          title="丢掉本页没保存的改动，载入别的标签页存下的最新版本"
        >
          载入最新版本
        </button>
      )}
      {(state.incompatible || state.kept) && (
        <>
          <button
            className="notice"
            onClick={onExportLocal}
            title="把本机存档和保留的旧存档原样下载成 JSON（不做任何加工）"
          >
            <Download />
            导出本机存档
          </button>
          {state.incompatible && onLoadArchive && state.archivable && (
            <button
              className="notice"
              onClick={onLoadArchive}
              title="按旧存档打开：你的改动都回来，但文件新转换出来的内容（旧存档里没有的实体、关系）暂时看不到；随时可以「恢复原图」回到文件版本"
            >
              按旧存档打开
            </button>
          )}
          {state.kept && onRestoreKept && (
            <button
              className="notice"
              onClick={onRestoreKept}
              title="把之前对不上、被完整保留下来的旧存档取回来，按它打开"
            >
              <Undo2 />
              取回旧存档
            </button>
          )}
        </>
      )}
      <span className="count">
        {state.error ||
          state.saveError ||
          state.conflict ||
          state.draft ||
          (linkMode
            ? "点起点，再点终点 · Esc 退出"
            : state.incompatible
              ? "本机存档和当前数据对不上（可能是旧版本存的），已载入文件版本；旧存档原样留着，可以导出或按它打开"
              : state.kept
                ? "之前对不上的旧存档已完整保留，没有丢：可以导出，也可以取回"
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

// 名称输入框：清空只是输入框里的草稿，不落到网里（名称空了的网整张不合格，别处加的属性也会跟着存不进去）；
// 失焦时还空着就回到原来的名称
function NameInput({ value, onCommit }) {
  const [draft, setDraft] = useState(null);
  useEffect(() => setDraft(null), [value]);
  return (
    <input
      className="name"
      aria-label="节点名称"
      value={draft ?? value}
      onChange={(e) => {
        const v = e.target.value;
        if (v.trim()) {
          setDraft(null);
          onCommit({ name: v });
        } else setDraft(v);
      }}
      onBlur={() => setDraft(null)}
    />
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
        <button
          type="submit"
          disabled={!name.trim()}
          title="添加属性"
          aria-label="添加属性"
        >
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
  onConnect,
  onReuse,
  onPlace,
  links,
}) {
  const node = entity(doc.graph, nodeId);
  const [confirm, setConfirm] = useState(false),
    // 别处的关系很多时先只列几条，姓名、属性和下面的操作不被挤到看不见
    [allOthers, setAllOthers] = useState(false);
  if (!node) return null;
  const twins = twinsOf(doc.graph, nodeId);
  const viewTitle = (id) => catalog?.find((d) => d.id === id)?.title ?? id;
  // 分组顺序：可画到本图的在前，未画出的在后，其余按视图顺序
  const viewOrder = (id) =>
    id === ""
      ? -2
      : id === "-"
        ? 1e9
        : (catalog?.findIndex((d) => d.id === id) ?? 1e9 - 1);
  const relations = relationsOf(doc.graph, nodeId);
  const here = relations.filter((e) => doc.layout.edges[e.id]),
    elsewhere = relations.filter((e) => !doc.layout.edges[e.id]);
  const name = (ref) => endName(doc.graph, doc, ref);
  // 别的视图里的关系：点一下跳过去（对方在本视图里就选中它）；没画出来的点一下进关系详情，里面有依据和两头的跳转（部署位置是分区，也从那儿跳）。
  // 按在哪儿分组，省得每条都写一遍
  const others = (edges) => {
    // 这条关系在哪儿看得到：对方在本图里就是本图；画在别的图里就是那张图；没画出来的归「未画出」
    const where = (e) => {
      const other = e.from === nodeId ? e.to : e.from;
      if (doc.layout.nodes[other]) return "";
      return e.views?.[0] ?? "-";
    };
    // 没画出来的关系，对方住在哪张图（卡片或分区），写进提示，让人知道顺着它该去哪儿
    const home = (e) => {
      const other = e.from === nodeId ? e.to : e.from;
      const n = doc.graph.nodes.find((x) => x.id === other);
      const view = n?.views?.[0] ?? n?.lanes?.[0];
      return view ? viewTitle(view) : "";
    };
    const groups = new Map();
    for (const e of edges)
      groups.set(where(e), [...(groups.get(where(e)) ?? []), e]);
    const label = new Map([
      ["", "本图未画"],
      ["-", "未画出"],
    ]);
    return (
      <div className="chips">
        {[...groups]
          .sort(([a], [b]) => viewOrder(a) - viewOrder(b))
          .map(([view, list]) => (
            <React.Fragment key={view}>
              <small className="group">
                {(label.get(view) ?? viewTitle(view)) + " " + list.length}
              </small>
              {list.map((e) => {
                const other = e.from === nodeId ? e.to : e.from;
                return (
                  <span key={e.id} className="elsewhere">
                    <button
                      title={
                        view === ""
                          ? "在这张图里，点一下选中它"
                          : view === "-"
                            ? "不画在任何视图里的关系" +
                              (home(e) && "；对方在「" + home(e) + "」")
                            : "到 " + viewTitle(view) + " 看"
                      }
                      onClick={() =>
                        view === "-" ? onEdge(e.id) : onJump(view, other)
                      }
                    >
                      {e.from === nodeId ? "→ " : "← "}
                      {name(other)}
                      {e.label && " · " + e.label}
                    </button>
                    <button
                      className="icon"
                      aria-label="编辑这条关系"
                      title="改标签或删除"
                      onClick={() => onEdge(e.id)}
                    >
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
          onClick={() =>
            e.unresolved ? onEdge(e.id) : onJump(doc.id, other(e))
          }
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
  // 在这张图里只作为分区出现（泳道、代码仓）：不能再放成卡片
  const zoneHere = Object.values(doc.layout.zones).some(
    (z) => z.entity === nodeId,
  );
  return (
    <section className="diagramDetails">
      {links?.map((l) => (
        <button key={l.label} className="jump" onClick={l.onClick}>
          {l.label}
        </button>
      ))}
      <NameInput value={node.name} onCommit={onNode} />
      {/* 哪张图里都没放的实体（移出了最后一张图）：在这里放回来，关系都还在 */}
      {!placedHere && !zoneHere && onPlace && (
        <button
          className="notice"
          onClick={() => onPlace(nodeId)}
          title="把这张卡片放到当前这张图的中间"
        >
          <Plus />
          放到本图
        </button>
      )}
      {/* 同名不等于同一个：业务上允许同名不同实体，不按名字归并，只提示可以改用已有的 */}
      {twins.length > 0 && (
        <p className="hint">
          网里已有同名的实体：
          {twins
            .map(
              (t) =>
                "「" +
                t.name +
                "」· " +
                kindOf(t.kind)[0] +
                " · " +
                (viewsOf(t)
                  .map((v) => catalog?.find((d) => d.id === v)?.title ?? v)
                  .join("、") || "未画出"),
            )
            .join("；")}
          {node.origin === "edit" && twins.length === 1 && onReuse && (
            <button
              onClick={() => onReuse(nodeId, twins[0].id)}
              title={
                "删掉新建的这个，换成已有的「" +
                twins[0].name +
                "」，摆在同一个位置"
              }
            >
              改用已有的
            </button>
          )}
        </p>
      )}
      <label>
        说明
        <input
          value={node.detail ?? ""}
          onChange={(e) => onNode({ detail: e.target.value })}
        />
      </label>
      <div className="pair">
        <label>
          类型
          <select
            value={node.kind}
            onChange={(e) => onNode({ kind: e.target.value })}
          >
            {KIND_GROUPS.map(([group, kinds]) => (
              <optgroup key={group} label={group}>
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {kindOf(k)[0]}
                  </option>
                ))}
              </optgroup>
            ))}
            {!KIND_LIST.includes(node.kind) && (
              <option value={node.kind}>{kindOf(node.kind)[0]}</option>
            )}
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
            {zones.map(([id]) => (
              <option key={id} value={id}>
                {zoneLabel(doc, id) || id}
              </option>
            ))}
          </select>
        </label>
      </div>
      <b>出现在</b>
      <div className="chips">
        {viewsOf(node).map((v) => (
          <button
            key={v}
            className={v === doc.id ? "current" : ""}
            onClick={() => onJump(v, nodeId)}
            title={v === doc.id ? "当前视图" : "到 " + viewTitle(v)}
          >
            {viewTitle(v)}
            {/* 只作为分区出现的：旅程图里是泳道，开发图里是代码仓 */}
            {node.lanes?.includes(v) && !node.views?.includes(v) && (
              <small>
                {catalog?.find((d) => d.id === v)?.view === "journey"
                  ? "（泳道）"
                  : "（分区）"}
              </small>
            )}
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
      {others(
        allOthers || elsewhere.length <= 8 ? elsewhere : elsewhere.slice(0, 8),
      )}
      {elsewhere.length > 8 && !allOthers && (
        <button className="more" onClick={() => setAllOthers(true)}>
          显示其余 {elsewhere.length - 8} 条
        </button>
      )}
      <b>连接到…</b>
      {/* 已经有关系的实体也能选：选了先给复用已有关系，真要平行关系再另建 */}
      <EntityPicker
        graph={doc.graph}
        doc={doc}
        unplaced
        exclude={[nodeId]}
        placeholder="搜索实体…"
        onPick={(id) => onConnect(id)}
      />
      {/* 操作行吸在侧栏底部：关系再多也不用滚到底才找得到 */}
      <div className="row actions">
        <button
          className="danger"
          disabled={!placedHere}
          onClick={() => onUnplace(nodeId)}
          title="实体还在网里，只是不再画在这张图上"
        >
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
          会从 {viewsOf(node).length} 个视图里删掉「{node.name}」和它的{" "}
          {relations.length} 条关系，撤销可以恢复。
          <button onClick={() => onDelete(nodeId)}>确认</button>
          <button onClick={() => setConfirm(false)}>取消</button>
        </p>
      )}
    </section>
  );
}
// 选中关系后的侧栏：标签、虚线、双向；待确认的连线在这里接上实体
export function EdgeDetails({
  doc,
  edgeId,
  onEdge,
  onRemove,
  onUndraw,
  onResolve,
  onDraw,
  catalog = [],
  onJump,
}) {
  const e = doc.graph.edges.find((x) => x.id === edgeId);
  const [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  if (!e) return null;
  const candidates = [
    ...doc.graph.nodes
      .filter((n) => doc.layout.nodes[n.id])
      .map((n) => [n.id, n.name]),
    ...doc.graph.nodes
      .filter(
        (n) =>
          !doc.layout.nodes[n.id] &&
          Object.values(doc.layout.zones).some((z) => z.entity === n.id),
      )
      .map((n) => [n.id, n.name + "（分区）"]),
  ];
  const drawn = !!doc.layout.edges[edgeId];
  // 成员关系（视图:实体:exec）由那张图里的卡片摆放决定。按 id 的来源认，不看现在在哪张图里打开它：
  // 从别的图、搜索、链接进来也不能删；手工连的、恰好也叫「执行」的关系（id 不是这个样子）照常能删
  const laneView = laneEdgeOf(e.id);
  const byLane = laneView === doc.id;
  const laneTitle = catalog.find((d) => d.id === laneView)?.title ?? laneView;
  // 两端都在这张图里（卡片，或绑定了实体的分区）的没画出来的关系，可以画到本图
  const here = (ref) =>
    !!ref &&
    (doc.layout.nodes[ref] ||
      Object.values(doc.layout.zones).some((z) => z.entity === ref));
  const drawable = !drawn && !e.unresolved && here(e.from) && here(e.to);
  // 关系的两个端点各是一个按钮：在本图里就选中它，不在就跳到它出现的第一个视图（没画在本图上的关系也能沿着端点走）
  const end = (ref) => {
    if (!ref || !entity(doc.graph, ref)) return null;
    const target = here(ref)
      ? doc.id
      : (viewsOf(entity(doc.graph, ref))[0] ?? doc.id);
    return {
      id: ref,
      here: here(ref),
      target,
      title: catalog.find((d) => d.id === target)?.title ?? target,
    };
  };
  const ends = [end(e.from), end(e.to)];
  const End = ({ at }) =>
    at ? (
      <button
        className="end"
        title={at.here ? "在本图选中" : "到「" + at.title + "」看"}
        onClick={() => onJump && onJump(at.target, at.id)}
      >
        {endName(doc.graph, doc, at.id)}
        {!at.here && <small>{at.title}</small>}
      </button>
    ) : (
      <span className="end">未连接</span>
    );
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
          <button
            disabled={!from || !to || from === to}
            onClick={() => onResolve(edgeId, from, to)}
          >
            接上
          </button>
        </>
      ) : (
        <p className="path">
          <End at={ends[0]} />
          <Arrow />
          <End at={ends[1]} />
        </p>
      )}
      <label>
        标签
        <input
          aria-label="连线标签"
          value={e.label ?? ""}
          onChange={(e2) => onEdge(edgeId, { label: e2.target.value })}
        />
      </label>
      {e.basis && <small className="basis">依据：{e.basis}</small>}
      <div className="flags">
        <label className="inline">
          <input
            type="checkbox"
            checked={!!(doc.layout.edges[edgeId]?.dashed ?? e.dashed)}
            onChange={(e2) => onEdge(edgeId, { dashed: e2.target.checked })}
          />
          虚线
        </label>
        <label className="inline">
          <input
            type="checkbox"
            checked={!!e.bidirectional}
            onChange={(e2) =>
              onEdge(edgeId, { bidirectional: e2.target.checked })
            }
          />
          双向
        </label>
      </div>
      <div className="row">
        {drawable && (
          <button onClick={() => onDraw(edgeId)} title="把这条关系画到这张图上">
            <PenLine size={14} />
            画到本图
          </button>
        )}
        {drawn && (
          <button
            onClick={() => onUndraw(edgeId)}
            title="关系保留在网里，只是不再画在这张图上"
          >
            <X />
            移出本图
          </button>
        )}
        {byLane ? (
          <small className="basis">
            这条关系由卡片所在的分区决定；要换执行方，把「
            {endName(doc.graph, doc, e.to)}」挪到别的泳道。
          </small>
        ) : laneView ? (
          <small className="basis">
            这条关系由「{laneTitle}」里的摆放决定（「
            {endName(doc.graph, doc, e.to)}
            」在那张图的分区里）；要换执行方，到那张图把卡片挪到别的分区。
            {onJump && (
              <button onClick={() => onJump(laneView, e.to)}>
                到「{laneTitle}」去
              </button>
            )}
          </small>
        ) : (
          <button className="danger" onClick={() => onRemove(edgeId)}>
            <Trash2 />
            删除关系
          </button>
        )}
      </div>
    </section>
  );
}
function Arrow() {
  return <span className="arrow">→</span>;
}

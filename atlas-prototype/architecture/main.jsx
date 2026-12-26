import React, { useState, useEffect, useMemo, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Layers,
  ChevronRight,
  Search,
  Play,
  Pause,
  Focus,
  Minus,
  Plus,
  Scan,
  ArrowRight,
  X,
  Target,
  RotateCcw,
  MousePointer2,
  Link2,
  ChevronDown,
  ChevronLeft,
  Check,
  GitBranch,
} from "lucide-react";
import { nodes, areas, traceRows, records, byPrefix } from "./model";
import { Board } from "./Board";
import { layout, all } from "./layout";
import "./style.css";
import "./enterprise.css";
import {
  applyEnv,
  profile,
  serviceIds,
  edges,
  versions,
  relatedServices,
  explain,
} from "./model";
import { Environment, Comparison, Context, Connections } from "./Enterprise";
const sequence = [
  [0, 0],
  [0, 1],
  [1, 3],
  [3, 2],
  [2, 1],
  [3, 0],
  [4, 0],
];
const presets = ["b8", "mq", "auth"];
function App() {
  const [[area, tab], view] = useState([1, 3]),
    [focus, set] = useState([]),
    [compact, trim] = useState(false),
    [zoom, setZoom] = useState(1),
    [home, reset] = useState(0),
    [demo, play] = useState(-1),
    [query, find] = useState(""),
    [hover, preview] = useState(null),
    [hide, collapse] = useState(false),
    [trace, inspect] = useState(false);
  const search = useRef();
  const [env, updateEnv] = useState("SIT"),
    [compare, show] = useState(false),
    [kind, filter] = useState("all");
  const dep = area === 1 && tab === 3;
  function switchTo(v) {
    if (v === env) return;
    applyEnv(v);
    updateEnv(v);
    play(-1);
    fit();
    filter("all");
  }
  function chooseDep(id) {
    change(1, 3);
    set([id]);
    inspect("deps");
    collapse(false);
    pick(null);
    trim(false);
  }
  const compareNow = () => {
    play(-1);
    show(true);
  };

  const [routeIndex, pick] = useState(null);
  const [name, Icon, color, tabs] = areas[area];
  const scope = useMemo(
    () => (focus.length ? traceRows(focus) : all),
    [focus, env],
  );
  const route = routeIndex ?? Math.floor(records[scope[0]].i / 4);
  const data = useMemo(
    () => layout(area, tab, scope, compact && focus.length, route, kind, focus),
    [area, tab, scope, compact, route, env, kind, focus],
  );
  const anchor = nodes[focus[0]],
    filtered = data.cards.filter((c) => c.hit);
  const matches = Object.values(nodes).filter((n) =>
    (
      n.name +
      " " +
      n.sub +
      " " +
      (n.id.startsWith("svc") ? versions(+n.id.slice(3), env).host : "")
    )
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  function fit() {
    reset((x) => x + 1);
    setZoom(1);
  }
  function change(a, t = 0) {
    play(-1);
    view([a, t]);
    filter("all");
    fit();
    inspect(a === 1 && t === 3 ? "deps" : false);
  }
  function lock(id, multi = false) {
    pick(null);
    play(-1);
    find("");
    fit();
    collapse(false);
    inspect(dep || nodes[id].kind ? "deps" : false);
    const ids = multi
      ? focus.includes(id)
        ? focus.filter((x) => x !== id)
        : [...focus, id]
      : focus.length === 1 && focus[0] === id
        ? []
        : [id];
    set(ids);
    if (
      nodes[id].kind &&
      nodes[id].kind !== "svc" &&
      kind !== "all" &&
      nodes[id].kind !== kind
    )
      filter("all");
    if (!ids.length) trim(false);
  }
  function clear() {
    filter("all");
    pick(null);
    set([]);
    play(-1);
    trim(false);
    fit();
    inspect(false);
  }
  function navigate(n) {
    pick(null);
    find("");
    if (n.kind) {
      chooseDep(n.id);
      return;
    }
    change(n.area, n.tab);
    set([n.id]);
    collapse(false);
    trim(false);
  }
  useEffect(() => {
    const handler = (e) => {
      if (compare) return;
      if (e.key === "Escape") {
        if (query) {
          find("");
          search.current.blur();
        } else if (demo >= 0) play(-1);
        else if (trace) inspect(false);
        else clear();
      }
      if (e.key === "/" && document.activeElement !== search.current) {
        e.preventDefault();
        search.current.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });
  useEffect(() => {
    if (demo < 0) return;
    view(sequence[demo]);
    fit();
    const timer = setTimeout(
      () => play(demo === sequence.length - 1 ? -1 : demo + 1),
      3000,
    );
    return () => clearTimeout(timer);
  }, [demo]);
  function start() {
    pick(null);
    if (demo >= 0) {
      play(-1);
      return;
    }
    filter("all");
    if (!anchor) set(["b8"]);
    trim(false);
    collapse(false);
    inspect(false);
    play(0);
  }
  const groups = [
    ["b", "业务模块", 0, 0],
    ["svc", "服务", 1, 0],
    ["tbl", "数据表", 2, 1],
    ["pod", "实例组", 3, 0],
  ];
  const hits = groups.map(([pre]) => byPrefix(pre, scope));
  const services = relatedServices(focus, scope);
  hits[1] = [...services];
  hits[3] = [...services].map((n) => "pod" + n.slice(3));
  const rev = area + ":" + tab;
  const list = filtered;
  return (
    <div
      className={
        "app enterprise " +
        (dep ? "dep " : "") +
        (anchor && !hide ? "focused" : "")
      }
      style={{ "--theme": color }}
    >
      <header>
        <div className="brand">
          <i>
            <Layers />
          </i>
          未来学习工坊
        </div>
        <div className="crumb">
          架构全景 <ChevronRight size={15} />
          <strong>{tabs[tab]}</strong>
        </div>
        <Environment {...{ env, switchTo, compare: compareNow }} />
        <div className="search">
          <Search size={18} />
          <input
            ref={search}
            placeholder="搜索服务、组件、域名…"
            value={query}
            onChange={(e) => find(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && matches.length && query.trim())
                navigate(matches[0]);
            }}
          />
          {query ? (
            <button onClick={() => find("")}>
              <X size={16} />
            </button>
          ) : (
            <kbd>/</kbd>
          )}
          {query.trim() && (
            <div className="results">
              {matches.slice(0, 18).map((n) => (
                <button key={n.id} onClick={() => navigate(n)}>
                  <n.icon size={17} />
                  <span>
                    {n.name}
                    <small>{n.sub}</small>
                  </span>
                  <em>{areas[n.area][3][n.tab]}</em>
                </button>
              ))}
              {!matches.length && <p>没有匹配的架构对象</p>}
            </div>
          )}
        </div>
        <button className="demo" onClick={start}>
          {demo >= 0 ? (
            <>
              <Pause />
              暂停演示 {demo + 1}/7
            </>
          ) : (
            <>
              <Play />
              演示切换
            </>
          )}
        </button>
      </header>
      <main onPointerDown={() => find("")}>
        <div className="work">
          <div className="context">
            {anchor ? (
              <>
                <Target size={18} />
                聚焦
                <span className="tag">
                  {anchor.name}
                  {focus.length > 1 ? " +" + (focus.length - 1) : ""}
                </span>
                <button
                  className={"switch " + (compact ? "on" : "")}
                  role="switch"
                  aria-checked={compact}
                  onClick={() => {
                    trim(!compact);
                    fit();
                  }}
                >
                  <i />
                  只看关联
                </button>
                <button onClick={clear} className="clear">
                  <X size={15} />
                  清除
                </button>
                {hide && (
                  <button onClick={() => collapse(false)}>
                    展开详情
                    <ChevronLeft size={16} />
                  </button>
                )}
              </>
            ) : (
              <>
                <Focus size={19} />
                聚焦分析
                <span className="sep" />
                {presets.map((id) => (
                  <button key={id} className="preset" onClick={() => lock(id)}>
                    {nodes[id].name}
                    <ArrowRight size={14} />
                  </button>
                ))}
              </>
            )}
            <span className="count">
              {anchor ? filtered.length + " 个关联对象" : "全局视角 · 示例"}
            </span>
          </div>
          <Context
            {...{
              env,
              area,
              tab,
              kind,
              filter: (k) => {
                filter(k);
                fit();
              },
              compare: compareNow,
              scope,
              focus,
              change,
            }}
          />
          <nav>
            {areas.map(([title, G, ink], a) => (
              <button
                key={a}
                style={{ "--ink": ink }}
                aria-pressed={a === area}
                onClick={() => change(a, a === 1 ? 3 : 0)}
                title={title + (a === 4 ? "追溯" : "架构")}
              >
                <G />
                {title}
              </button>
            ))}
          </nav>
          <Board
            {...{
              data,
              scopeColor: color,
              focus,
              toggle: lock,
              rev,
              zoom,
              setZoom,
              highlight: hover,
              home,
              route,
              selectRoute: (i) => {
                play(-1);
                pick(i);
                fit();
              },
              scope,
            }}
          />
          <div className="bottom">
            <div className="zoom">
              <button
                title="缩小"
                onClick={() => setZoom(Math.max(0.5, zoom - 0.15))}
              >
                <Minus />
              </button>
              <button onClick={fit}>{Math.round(zoom * 100)}%</button>
              <button
                title="放大"
                onClick={() => setZoom(Math.min(2.6, zoom + 0.15))}
              >
                <Plus />
              </button>
              <button title="适应画布" onClick={fit}>
                <Scan />
              </button>
            </div>
            <div className="tabs">
              {(area === 1 ? [3, 0, 1, 2] : tabs.map((_, i) => i)).map((i) => (
                <button
                  key={tabs[i]}
                  className={i === tab ? "selected" : ""}
                  onClick={() => change(area, i)}
                >
                  {tabs[i]}
                </button>
              ))}
            </div>
            <small className="tip">
              {demo >= 0 ? "正在演示 · " + tabs[tab] : "示例数据 · Shift 多选"}
            </small>
          </div>
        </div>
        {anchor && !hide && (
          <aside>
            <div className="asideTitle">
              <Focus size={18} />
              聚焦分析
              <button title="收起详情" onClick={() => collapse(true)}>
                <ChevronRight />
              </button>
            </div>
            <div className="scroll" key={focus.join() + rev}>
              <h2>{anchor.name}</h2>
              <small>
                {areas[anchor.area][3][anchor.tab]} · {anchor.sub}
              </small>
              {focus.length > 1 && (
                <div className="tags">
                  {focus.map((f) => (
                    <button key={f} onClick={() => lock(f, true)}>
                      {nodes[f].name}
                      <X size={13} />
                    </button>
                  ))}
                </div>
              )}
              <div className="stats">
                {groups.map(([pre, label, a, t], k) => (
                  <button key={pre} onClick={() => change(a, t)}>
                    <b>{hits[k].length}</b>
                    {label}
                  </button>
                ))}
              </div>
              <div className="toggle">
                <button
                  className={!trace ? "active" : ""}
                  onClick={() => inspect(false)}
                >
                  当前视图
                </button>
                <button
                  className={trace === true ? "active" : ""}
                  onClick={() => inspect(true)}
                >
                  依据
                </button>
                <button
                  className={trace === "deps" ? "active" : ""}
                  onClick={() => inspect("deps")}
                >
                  依赖
                </button>
              </div>
              {trace === "deps" ? (
                <Connections
                  {...{
                    env,
                    anchor,
                    scope,
                    choose: chooseDep,
                    compare: compareNow,
                  }}
                />
              ) : !trace ? (
                <>
                  {!list.length && (
                    <p>该范围没有关联对象。可切换旅程或清除依赖筛选。</p>
                  )}
                  {list.map((c) => {
                    const n = nodes[c.id];
                    return (
                      <button
                        key={c.id}
                        className="entry"
                        title="以此对象重新聚焦"
                        onMouseEnter={() => preview(c.id)}
                        onMouseLeave={() => preview(null)}
                        onClick={() => {
                          preview(null);
                          navigate(n);
                        }}
                      >
                        <n.icon />
                        <span>
                          {n.name}
                          <small>{n.sub}</small>
                        </span>
                        {focus.includes(n.id) ? <Check /> : <Target />}
                      </button>
                    );
                  })}
                  {false && <small>其余对象可在画布中查看</small>}
                </>
              ) : (
                scope.map((i) => {
                  const r = records[i];
                  return (
                    <div className="evidence" key={i}>
                      <b>{nodes["b" + r.i].name}</b>
                      <code>{nodes[r.api].sub}</code>
                      {focus
                        .filter((id) => nodes[id].kind)
                        .flatMap((id) => explain("svc" + r.s, id))
                        .filter((path) => path.length > 1)
                        .map((path) => (
                          <p className="path" key={path.join()}>
                            {path.map((n) => nodes[n].name).join(" → ")}
                          </p>
                        ))}
                      <p>
                        {nodes["svc" + r.s].name} · {r.usage}
                        {nodes["tbl" + r.e].name}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
            <button
              className="trace"
              onClick={() => (area === 4 ? change(0) : change(4))}
            >
              <GitBranch size={17} />
              {area === 4 ? "返回业务版图" : "查看跨层追溯"}
              <ArrowRight size={17} />
            </button>
          </aside>
        )}
      </main>
      {compare && (
        <Comparison
          {...{
            env,
            switchTo,
            initial:
              focus
                .map((id) =>
                  id.replace(/^(pod|dns|repo|store|db)(\d+)$/, "svc$2"),
                )
                .find((id) => serviceIds.includes(id)) ||
              (anchor
                ? edges.find((e) => e.b === anchor.id)?.a ||
                  "svc" + records[scope[0]].s
                : "svc1"),
            close: () => show(false),
          }}
        />
      )}
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);

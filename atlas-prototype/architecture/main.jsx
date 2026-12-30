import { Registry } from "./Registry.jsx";
import { RouteBar } from "./RouteView";
import { catalog, resolveRequest } from "./routing";
import { profile, modules, repos } from "./model";
import "./routing.css";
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
  ChevronLeft,
  Waypoints,
} from "lucide-react";
import { mounts, nodes, areas, traceRows, records } from "./model";
import { Board } from "./Board";
import { layout, all } from "./layout";
import "./style.css";
import "./enterprise.css";
import { applyEnv, serviceIds, edges, workload } from "./model";
import { Placement, Environment, Comparison, Context } from "./Enterprise";
const sequence = [
  [0, 0],
  [0, 1],
  [1, 3],
  [1, 4],
  [3, 2],
  [2, 1],
  [3, 0],
  [4, 0],
];
const presets = ["b8", "mq", "auth"];
import { useTags, TagEditor } from "./Tags";
import {
  AREA,
  addNode,
  connectNodes,
  deleteEntity,
  diagramLayout,
  download,
  drawEdge,
  exportBundle,
  key,
  loadCatalog,
  localId,
  moveNode,
  pickEdge,
  placeNode,
  removeEdge,
  removeNode,
  resolveEdge,
  setProp,
  setZone,
  uid,
  undrawEdge,
  updateEdge,
  updateNode,
  useDiagram,
} from "./diagram.js";
import { DiagramToolbar, DiagramDetails, EdgeDetails } from "./DiagramDetails.jsx";
import "./diagram.css";
const params = new URLSearchParams(window.location.search);
const initialView = params.get("view");
const initialDiagram = params.get("id");
const routePreview = initialView === "trace";
// 图稿列表还没读到时，第 6 个入口先占位
const PLACEHOLDER = ["架构图", Waypoints, "#8a40cf", []];
const EMPTY = { cards: [], labels: [], links: [], map: new Map(), H: 550 };
// 架构图的标签页按 index.json 里的分组排，其他视图照旧
function tabGroups(area, tabs, diagrams) {
  const groups = new Map();
  for (const i of area === 1 ? [2, 3, 4, 0, 1] : tabs.map((_, k) => k)) {
    const name = area === AREA ? diagrams[i]?.group ?? "架构图" : "";
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(i);
  }
  return [...groups];
}
function App() {
  const tagState = useTags(),
    { tags } = tagState;
  const [[area, tab], view] = useState(
    initialView === "developer"
      ? [1, 2]
      : initialView === "diagram"
        ? [AREA, 0]
        : [
            3,
            routePreview || initialView === "routes" || initialView === "apis"
              ? 2
              : 0,
          ],
  ),
    [focus, set] = useState([]),
    [zoom, setZoom] = useState(1),
    [home, reset] = useState(0),
    [demo, play] = useState(-1),
    [query, find] = useState(""),
    [hide, collapse] = useState(false);
  const search = useRef();
  const [env, updateEnv] = useState("SIT"),
    [compare, show] = useState(false),
    [kind, filter] = useState("all");
  const registry = area === 3 && tab === 2 && !routePreview;
  const routing = area === 3 && tab === 2 && routePreview;
  // 架构图：public/diagrams/index.json 里的图稿列表，加上当前这张的编辑状态
  const [diagrams, setDiagrams] = useState([]);
  const diagram = useDiagram();
  const current = area === AREA ? diagram.get() : null;
  const [linkMode, link] = useState(false),
    [pending, awaitNode] = useState(null),
    [edge, pickEdgeState] = useState(null),
    [addRequest, requestAdd] = useState(0);
  useEffect(() => {
    loadCatalog().then(setDiagrams).catch(() => {});
  }, []);
  useEffect(() => {
    if (!diagrams.length || areas.length > AREA) return;
    areas.push(["架构图", Waypoints, "#8a40cf", diagrams.map((d) => d.title)]);
  }, [diagrams]);
  // 地址栏 ?id= 指定的那张图只在首次加载时定位一次，之后点标签页照常切换
  const initialApplied = useRef(false);
  useEffect(() => {
    if (area !== AREA) return;
    if (!initialApplied.current && initialView === "diagram" && initialDiagram && diagrams.length) {
      initialApplied.current = true;
      const i = diagrams.findIndex((d) => d.id === initialDiagram);
      if (i >= 0 && i !== tab) {
        view([AREA, i]);
        return;
      }
    }
    if (diagrams[tab]) diagram.open(diagrams[tab], tab);
  }, [area, tab, diagrams]);
  // 切到的视图里既没有这个实体的卡片、它也不是泳道时取消选中，否则整张图变暗却看不到选中了什么
  const opened = area === AREA ? current?.doc?.id : null;
  useEffect(() => {
    if (!opened || !focus.length) return;
    const { layout } = current.doc;
    const here = (id) => {
      const gid = localId(id);
      return layout.nodes[gid] || Object.values(layout.zones).some((z) => z.entity === gid);
    };
    if (!focus.some(here)) set([]);
  }, [opened]);
  const [request, setRequest] = useState(() => ({
    value: routePreview
      ? catalog("SIT")[0].apis.find((a) => a.id === "proof").url
      : "",
    method: "AUTO",
  }));
  const routes = useMemo(() => catalog(env), [env]);
  const match = useMemo(
    () =>
      routing
        ? resolveRequest(request.value, request.method, env, routes)
        : null,
    [request, env, routing, routes],
  );
  function updateRequest(value, method) {
    play(-1);
    setRequest({ value, method });
    set([]);
    pick(null);
    collapse(false);
    fit();
  }
  const dep = area === 1 && tab === 3;
  function switchTo(v) {
    if (v === env) return;
    if (request.value) {
      const oldHost = profile(env).gateway;
      const nextHost = profile(v).gateway;
      const addr = request.value.trim();
      if (
        [oldHost, "http://" + oldHost, "https://" + oldHost].some((host) =>
          addr.startsWith(host + "/"),
        )
      )
        setRequest({ ...request, value: addr.replace(oldHost, nextHost) });
    }
    applyEnv(v);
    updateEnv(v);
    play(-1);
    fit();
    filter("all");
  }
  function chooseDep(id) {
    change(1, 3);
    set([id]);
    collapse(false);
    pick(null);
  }
  const compareNow = () => {
    play(-1);
    show(true);
  };

  const [routeIndex, pick] = useState(null);
  const [name, Icon, color, tabs] = areas[area] ?? PLACEHOLDER;
  const scope = useMemo(
    () => (focus.length ? traceRows(focus) : all),
    [focus, env],
  );
  const route =
    area === AREA ? 0 : routeIndex ?? Math.floor(records[scope[0]].i / 4);
  const data = useMemo(
    () =>
      area === AREA
        ? current?.doc
          ? diagramLayout(current.doc, focus, { edge })
          : EMPTY
        : registry
          ? { cards: [] }
          : layout(area, tab, scope, false, route, kind, focus, match),
    [area, tab, scope, route, env, kind, focus, match, current, edge],
  );
  const anchor = nodes[focus[0]],
    filtered = useMemo(() => data.cards.filter((c) => c.hit), [data]);
  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return [];
    const seen = new Set();
    const results = Object.values(nodes).filter(
      (n) =>
        (tags[n.id] || []).some((t) =>
          ("#" + t).toLowerCase().includes(term),
        ) ||
        (
          (n.id.startsWith("page")
            ? mounts[+n.id.slice(4)].paths.join(" ") + " "
            : "") +
          (repos.get(n.id)?.url ?? "") +
          " " +
          n.name +
          " " +
          n.sub +
          " " +
          (/^(svc|unit)\d+$/.test(n.id)
            ? [workload(n.id, env).host, workload(n.id, env).contextRoot].join(
                " ",
              )
            : "")
        )
          .toLowerCase()
          .includes(term),
    );
    const unique = results.filter((n) => {
      if (!n.id.startsWith("stack:") || term.startsWith("#")) return true;
      const key = modules.get(n.id.slice(6)).stack;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (area === 1 && tab === 2)
      unique.sort(
        (a, b) => Number(data.map.has(b.id)) - Number(data.map.has(a.id)),
      );
    return unique;
  }, [query, env, tags, area, tab, data]);
  function fit() {
    reset((x) => x + 1);
    setZoom(1);
  }
  function change(a, t = 0) {
    if (request.value && (a !== 3 || t !== 2)) {
      if (!focus.length && match?.ok) set([match.apis[0].id]);
      setRequest({ value: "", method: "AUTO" });
    }
    play(-1);
    if (a === 3 && t === 2 && !routePreview) set([]);
    if ((a !== AREA || t !== tab) && (linkMode || pending || edge)) {
      link(false);
      awaitNode(null);
      pickEdgeState(null);
    }
    view([a, t]);
    filter("all");
    fit();
  }
  function lock(id, multi = false) {
    // 架构图的连线模式：先点起点，再点终点；连完清空，避免顺手连错
    if (area === AREA && linkMode && nodes[id]?.graph) {
      if (pending && pending !== id) {
        const a = localId(pending),
          b = localId(id);
        diagram.edit((d) => connectNodes(d, uid("e"), a, b));
        awaitNode(null);
      } else awaitNode(id);
      set([id]);
      pickEdgeState(null);
      collapse(false);
      return;
    }
    if (area === AREA) pickEdgeState(null);
    if (routing) {
      const api = routes.flatMap((r) => r.apis).find((a) => a.id === id);
      if (api && !data.map.get(id)?.summary)
        setRequest({ value: api.url, method: api.method });
      else if (!match || !data.map.get(id)?.hit || data.map.get(id)?.summary)
        setRequest({ value: "", method: "AUTO" });
    }
    pick(null);
    play(-1);
    find("");
    fit();
    collapse(false);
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
  }
  function clear() {
    setRequest({ value: "", method: "AUTO" });
    filter("all");
    pick(null);
    set([]);
    if (area === AREA) {
      awaitNode(null);
      pickEdgeState(null);
    }
    play(-1);
    fit();
  }
  function navigate(n) {
    pick(null);
    find("");
    if (area === AREA) pickEdgeState(null);
    if (rev === "1:2" && data.map.has(n.id)) {
      set([n.id]);
      collapse(false);
      fit();
      return;
    }
    if (n.kind) {
      chooseDep(n.id);
      return;
    }
    change(n.area, n.tab);
    set([n.id]);
    collapse(false);
  }
  useEffect(() => {
    const handler = (e) => {
      if (compare || document.querySelector(".regModal[open]")) return;
      if (e.key === "Escape") {
        if (query) {
          find("");
          search.current.blur();
        } else if (demo >= 0) play(-1);
        else {
          if (linkMode) link(false);
          clear();
        }
      }
      if (
        area === AREA &&
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "z" &&
        e.target.tagName !== "INPUT"
      ) {
        e.preventDefault();
        if (e.shiftKey) diagram.redo();
        else diagram.undo();
      }
      if (
        e.key === "/" &&
        document.activeElement !== search.current &&
        e.target.tagName !== "INPUT"
      ) {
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
    setRequest({ value: "", method: "AUTO" });
    pick(null);
    if (demo >= 0) {
      play(-1);
      return;
    }
    filter("all");
    if (!anchor) set(["b8"]);
    collapse(false);
    play(0);
  }
  const rev = area + ":" + tab;
  const [limit, more] = useState(50);
  useEffect(() => more(50), [data, query]);

  const deployment = rev === "3:0" || rev === "1:2";
  const detailsVisible = anchor && !hide && !registry;
  return (
    <div
      className={
        "app enterprise " +
        (dep ? "dep " : "") +
        (detailsVisible ? "focused" : "")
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
          <strong>{routing ? "示例路由" : tabs[tab]}</strong>
        </div>
        <Environment {...{ env, switchTo, compare: compareNow }} />
        <div className="search">
          <Search size={18} />
          <input
            ref={search}
            placeholder="搜索名称、域名、#标签…"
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
              {matches.slice(0, limit).map((n) => (
                <button key={n.id} onClick={() => navigate(n)}>
                  <n.icon size={17} />
                  <span>
                    {n.name}
                    <small>{n.sub}</small>
                    {tags[n.id]?.length > 0 && (
                      <strong>{tags[n.id].join(" · ")}</strong>
                    )}
                  </span>
                  <em>{areas[n.area][3][n.tab]}</em>
                </button>
              ))}
              {matches.length > limit && (
                <button onClick={() => more(limit + 50)}>显示更多匹配项</button>
              )}
              {!matches.length && <p>没有匹配的架构对象</p>}
            </div>
          )}
        </div>
        <button className="demo" onClick={start}>
          {demo >= 0 ? (
            <>
              <Pause />
              暂停演示 {demo + 1}/{sequence.length}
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
          {routing && (
            <RouteBar
              {...{
                ...request,
                match,
                routes,
                env,
                switchTo,
                update: updateRequest,
              }}
            />
          )}
          {area === AREA ? (
            <DiagramToolbar
              {...{
                state: current,
                history: diagram.history(),
                linkMode,
                onLink: () => {
                  link(!linkMode);
                  awaitNode(null);
                },
                graph: current?.doc?.graph,
                doc: current?.doc,
                onAdd: () => requestAdd((n) => n + 1),
                // 已有的实体放到画布中央，然后选中它
                onPlace: (id) => {
                  link(false);
                  awaitNode(null);
                  diagram.edit((d) => placeNode(d, id, d.size.width / 2, d.size.height / 2));
                  lock(key(id));
                },
                onUndo: diagram.undo,
                onRedo: diagram.redo,
                onExport: () => current.doc && exportBundle(current.doc).then(download),
                onReset: () => {
                  if (window.confirm("丢掉本浏览器里对网和所有视图的修改，回到文件里的版本？")) diagram.reset();
                },
                onScenario:
                  current.file?.view === "journey"
                    ? () =>
                        change(
                          AREA,
                          diagrams.findIndex((d) => d.view === "scenario"),
                        )
                    : null,
              }}
            />
          ) : !deployment && !routing && !registry ? (
            <div className="context">
              {anchor ? (
                <>
                  <Target size={18} />
                  聚焦
                  <span className="tag">
                    {anchor.name}
                    {focus.length > 1 ? " +" + (focus.length - 1) : ""}
                  </span>
                  <button onClick={clear} className="clear">
                    <X size={15} />
                    清除
                  </button>
                </>
              ) : (
                <>
                  <Focus size={19} />
                  聚焦分析
                  <span className="sep" />
                  {presets.map((id) => (
                    <button
                      key={id}
                      className="preset"
                      onClick={() => lock(id)}
                    >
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
          ) : null}
          {!routing && !registry && rev !== "1:2" && area !== AREA && (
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
          )}
          <nav>
            {areas.map(([title, G, ink], a) => (
              <button
                key={a}
                style={{ "--ink": ink }}
                aria-pressed={a === area}
                onClick={() => change(a, a === 1 ? 2 : 0)}
                title={title + (a === 4 ? "追溯" : "架构")}
              >
                <G />
                {title}
              </button>
            ))}
          </nav>
          {registry ? (
            <Registry
              key={env}
              env={env}
              routes={routes}
              pause={() => play(-1)}
            />
          ) : (
            <Board
              {...{
                data,
                tags,
                scopeColor: color,
                focus,
                toggle: lock,
                clear:
                  area === AREA
                    ? () => (focus.length || edge || pending) && clear()
                    : clear,
                rev,
                zoom,
                setZoom,
                home,
                route,
                selectRoute: (i) => {
                  play(-1);
                  pick(i);
                  fit();
                },
                scope,
                onPick: area === AREA && current?.doc ? (x, y) => pickEdge(current.doc, x, y) : null,
                onPickEdge: (id) => {
                  pickEdgeState(id);
                  set([]);
                  awaitNode(null);
                },
                onBlank: area === AREA && current?.doc ? (x, y) => {
                  if (linkMode) {
                    awaitNode(null);
                    return;
                  }
                  const id = uid("n");
                  diagram.edit((d) => addNode(d, id, x, y));
                  lock(key(id));
                } : null,
                onDrag: area === AREA && current?.doc ? (k, dx, dy) => diagram.touch((d) => moveNode(d, localId(k), dx, dy)) : null,
                onDragStart: diagram.begin,
                onDragEnd: diagram.commit,
                addRequest: area === AREA ? addRequest : 0,
                linkMode: area === AREA && linkMode,
                pending,
              }}
            />
          )}
          <div className="bottom">
            {!registry && (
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
            )}
            <div className="tabs">
              {tabGroups(area, tabs, diagrams).flatMap(([group, ids]) => [
                ...(group
                  ? [
                      <span key={"group:" + group} className="groupLabel">
                        {group}
                      </span>,
                    ]
                  : []),
                ...ids.map((i) => (
                  <button
                    key={tabs[i]}
                    className={i === tab ? "selected" : ""}
                    onClick={() => change(area, i)}
                  >
                    {routePreview && area === 3 && i === 2
                      ? "示例路由"
                      : tabs[i]}
                  </button>
                )),
              ])}
            </div>
            {!registry && (
              <small className="tip">
                {demo >= 0
                  ? "正在演示 · " + tabs[tab]
                  : area === AREA
                    ? "双击加节点"
                    : "示例数据 · Shift 多选"}
              </small>
            )}
          </div>
        </div>
        {(anchor || (area === AREA && edge && current?.doc)) && !registry && (
          <aside className={hide ? "collapsed" : ""} aria-label="节点属性">
            <button
              className="panelHandle"
              aria-expanded={!hide}
              title={hide ? "展开详情" : "收起详情"}
              aria-label={hide ? "展开详情" : "收起详情"}
              onClick={() => collapse(!hide)}
            >
              {hide ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
            </button>
            {!hide && (
              <div className="scroll" key={focus.join() + rev + (edge ?? "")}>
                {area === AREA && edge && current.doc ? (
                  <EdgeDetails
                    {...{
                      doc: current.doc,
                      edgeId: edge,
                      onEdge: (id, patch) => diagram.edit((d) => updateEdge(d, id, patch)),
                      onRemove: (id) => {
                        diagram.edit((d) => removeEdge(d, id));
                        pickEdgeState(null);
                      },
                      onUndraw: (id) => {
                        diagram.edit((d) => undrawEdge(d, id));
                        pickEdgeState(null);
                      },
                      onResolve: (id, a, b) => diagram.edit((d) => resolveEdge(d, id, a, b)),
                    }}
                  />
                ) : (
                  <>
                    <TagEditor key={anchor.id} id={anchor.id} {...tagState} />
                    {area === AREA && current.doc ? (
                      <DiagramDetails
                        {...{
                          doc: current.doc,
                          catalog: diagrams,
                          nodeId: localId(anchor.id),
                          onNode: (patch) => diagram.edit((d) => updateNode(d, localId(anchor.id), patch)),
                          onProp: (id, k, v) => diagram.edit((d) => setProp(d, id, k, v)),
                          onZone: (zone) => diagram.edit((d) => setZone(d, localId(anchor.id), zone)),
                          onUnplace: (id) => {
                            diagram.edit((d) => removeNode(d, id));
                            set([]);
                          },
                          onDelete: (id) => {
                            diagram.edit((d) => deleteEntity(d, id));
                            set([]);
                          },
                          // 跳到某个视图并选中实体；就是当前视图时只选中
                          onJump: (viewId, nodeId) => {
                            const i = diagrams.findIndex((d) => d.id === viewId);
                            if (i >= 0 && i !== tab) change(AREA, i);
                            set([key(nodeId)]);
                            collapse(false);
                          },
                          onDraw: (id) => diagram.edit((d) => drawEdge(d, id)),
                          // 对方在本视图里就同时画出连线，否则只记录关系
                          onConnect: (target) =>
                            diagram.edit((d) =>
                              connectNodes(d, uid("e"), localId(anchor.id), target, {
                                draw: !!d.layout.nodes[target],
                              }),
                            ),
                          onEdge: (id) => {
                            pickEdgeState(id);
                            set([]);
                          },
                          // 场景视图里的节点能跳到对应的旅程图
                          links: (() => {
                            const m =
                              current.file?.view === "scenario" &&
                              localId(anchor.id).match(/^S(\d)(?!\d)/);
                            const j = m
                              ? diagrams.findIndex((d) => d.scenario === "S" + m[1])
                              : -1;
                            return j < 0
                              ? undefined
                              : [
                                  {
                                    label: "打开旅程图 S" + m[1] + " →",
                                    onClick: () => change(AREA, j),
                                  },
                                ];
                          })(),
                        }}
                      />
                    ) : (
                      <>
                        <h2>{anchor.name}</h2>
                        <small>
                          {anchor.id.startsWith("db")
                            ? "数据库"
                            : areas[anchor.area][3][anchor.tab]}{" "}
                          · {anchor.sub}
                        </small>
                        <Placement
                          {...{
                            anchor,
                            env,
                            change,
                            area,
                            tab,
                            lock,
                            compare: compareNow,
                            choose: chooseDep,
                          }}
                        />
                      </>
                    )}
                  </>
                )}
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
              </div>
            )}
          </aside>
        )}
      </main>
      {compare && (
        <Comparison
          {...{
            env,
            switchTo,
            initial:
              match?.route?.id ||
              focus
                .map((id) => id.replace(/^(pod|dns|store|db)(\d+)$/, "svc$2"))
                .find(
                  (id) => serviceIds.includes(id) || id.startsWith("unit"),
                ) ||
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

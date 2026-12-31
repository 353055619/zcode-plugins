import { Registry } from "./Registry.jsx";
import { RouteBar } from "./RouteView";
import { catalog, resolveRequest } from "./routing";
import { profile, modules, repos } from "./model";
import "./routing.css";
import React, {
  useState,
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
} from "react";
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
  journeysOf,
  key,
  loadCatalog,
  localId,
  moveNode,
  pickEdge,
  placeNode,
  removeEdge,
  removeNode,
  resolveEdge,
  reuseEntity,
  scenarioAnchor,
  setProp,
  setZone,
  uid,
  undrawEdge,
  updateEdge,
  updateNode,
  useDiagram,
} from "./diagram.js";
import {
  ConnectOffer,
  DiagramToolbar,
  DiagramDetails,
  EdgeDetails,
} from "./DiagramDetails.jsx";
import { relationsEitherWay } from "./graph.js";
import "./diagram.css";
const params = new URLSearchParams(window.location.search);
const initialView = params.get("view");
const initialDiagram = params.get("id");
const routePreview = initialView === "trace";
// 没写 view、或 view=diagram：进入架构图（ICT 学院的 4+1 视图和旅程图），主界面和搜索只呈现这张网。
// 原来的演示视图（业务版图、应用、数据、技术、场景）只能通过显式链接进入，进去后一切照旧
const graphMode = !initialView || initialView === "diagram";
// 地址栏：?view=diagram&id=<视图>&node=<实体> 或 &edge=<关系>。切换视图、选中节点 / 关系都写进去，刷新、前进、后退能回到原处
const diagramUrl = (viewId, nodeId, edgeId) => {
  const q = new URLSearchParams({ view: "diagram", id: viewId });
  if (nodeId) q.set("node", nodeId);
  if (edgeId) q.set("edge", edgeId);
  return location.pathname + "?" + q.toString();
};
const here = () => location.pathname + location.search;
// 图稿列表还没读到时，第 6 个入口先占位
const PLACEHOLDER = ["架构图", Waypoints, "#8a40cf", []];
const EMPTY = { cards: [], labels: [], links: [], map: new Map(), H: 550 };
// 架构图的标签页按 index.json 里的分组排，其他视图照旧
function tabGroups(area, tabs, diagrams) {
  const groups = new Map();
  for (const i of area === 1 ? [2, 3, 4, 0, 1] : tabs.map((_, k) => k)) {
    const name = area === AREA ? (diagrams[i]?.group ?? "架构图") : "";
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(i);
  }
  return [...groups];
}
function App() {
  const tagState = useTags(),
    { tags } = tagState;
  const [[area, tab], view] = useState(
      graphMode
        ? [AREA, 0]
        : initialView === "developer"
          ? [1, 2]
          : [
              3,
              routePreview || initialView === "routes" || initialView === "apis"
                ? 2
                : 0,
            ],
    ),
    [focus, set] = useState([]),
    [zoom, setZoom] = useState(1),
    [percent, setPercent] = useState(100), // 画布当前的真实比例（100% = 图稿原大）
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
    [offer, setOffer] = useState(null), // 连线时两头已有关系：先给复用（{ from, to, draw }）
    [edge, pickEdgeState] = useState(null),
    [addRequest, requestAdd] = useState(0);
  useEffect(() => {
    loadCatalog()
      .then(setDiagrams)
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!diagrams.length || areas.length > AREA) return;
    areas.push(["架构图", Waypoints, "#8a40cf", diagrams.map((d) => d.title)]);
  }, [diagrams]);
  // 地址栏 ?id= 指定的那张图、?node= / ?edge= 指定的选中项只在首次加载时定位一次，之后点标签页照常切换
  const initialApplied = useRef(false);
  // 首次按地址栏定位、前进 / 后退时，只按地址栏定位，不往地址栏写
  const restoring = useRef(false);
  const pendingSelect = useRef(null);
  useEffect(() => {
    if (area !== AREA) return;
    if (!initialApplied.current && diagrams.length) {
      const i = initialDiagram
        ? diagrams.findIndex((d) => d.id === initialDiagram)
        : -1;
      if (i >= 0 && i !== tab) {
        view([AREA, i]);
        return;
      }
      initialApplied.current = true;
      if (graphMode)
        // 等这张图打开、实体登记进搜索表以后再选中（选中前地址栏不写）
        pendingSelect.current = {
          node: params.get("node"),
          edge: params.get("edge"),
        };
    }
    if (diagrams[tab]) diagram.open(diagrams[tab], tab);
  }, [area, tab, diagrams]);
  // 当前位置对应的地址；和地址栏不一样就写进去（push：进一步；replace：只是对齐）
  const syncUrl = (push) => {
    const url = diagramUrl(
      diagrams[tab].id,
      !edge && focus.length === 1 ? localId(focus[0]) : null,
      edge,
    );
    if (url === here()) return;
    history[push ? "pushState" : "replaceState"]({}, "", url);
  };
  useEffect(() => {
    if (
      !graphMode ||
      area !== AREA ||
      !diagrams[tab] ||
      !initialApplied.current ||
      pendingSelect.current
    )
      return;
    if (restoring.current) {
      restoring.current = false;
      return;
    }
    syncUrl(true);
  }, [graphMode, area, tab, diagrams, focus, edge]);
  // 前进 / 后退：按地址栏重新定位视图和选中项
  useEffect(() => {
    if (!graphMode) return;
    const onPop = () => {
      const p = new URLSearchParams(location.search);
      if (p.get("view") !== "diagram") {
        location.reload();
        return;
      }
      const i = diagrams.findIndex((d) => d.id === p.get("id"));
      if (i < 0) return;
      restoring.current = true;
      link(false);
      awaitNode(null);
      const e = p.get("edge"),
        n = p.get("node");
      if (i !== tab) view([AREA, i]);
      pickEdgeState(e || null);
      set(e ? [] : n ? [key(n)] : []);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [graphMode, diagrams, tab]);
  const opened = area === AREA ? current?.doc?.id : null;
  // 切到的视图里既没有这个实体的卡片、它也不是泳道时取消选中，否则整张图变暗却看不到选中了什么。
  // 只在打开的视图变了时查：选中变化时当前 doc 可能还是上一张（下一张还在加载）
  useEffect(() => {
    if (!opened) return;
    const { layout } = current.doc;
    // 哪张图里都没放的实体不算"不在这张图里"：它就是要在这张图里被放回来的
    const here = (id) => {
      const gid = localId(id);
      return (
        !(nodes[id]?.views ?? []).length ||
        layout.nodes[gid] ||
        Object.values(layout.zones).some((z) => z.entity === gid)
      );
    };
    // 首次打开：按地址栏选中节点 / 关系（不在这张图里的不选）
    if (pendingSelect.current) {
      const { node, edge: eid } = pendingSelect.current;
      pendingSelect.current = null;
      if (eid && current.doc.graph.edges.some((e) => e.id === eid))
        pickEdgeState(eid);
      else if (node && here(key(node))) set([key(node)]);
      else if (graphMode) syncUrl(false); // 地址栏指的不在这张图里：地址栏也对齐成没选中
      return;
    }
    if (!focus.length) {
      // 地址栏指的实体不在这张图里：地址栏也对齐成没选中
      if (graphMode) syncUrl(false);
      return;
    }
    if (!focus.some(here)) set([]);
  }, [opened]);
  // 地址栏指的关系不在这张图里：当没写
  useEffect(() => {
    if (opened && edge && !current.doc.graph.edges.some((e) => e.id === edge))
      pickEdgeState(null);
  }, [opened, edge]);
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
    area === AREA ? 0 : (routeIndex ?? Math.floor(records[scope[0]].i / 4));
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
    // 只看架构图时只搜这张网里的实体，不混进演示数据
    const pool = graphMode
      ? Object.values(nodes).filter((n) => n.graph)
      : Object.values(nodes);
    const results = pool.filter(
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
          (graphMode ? n.graph + " " : "") +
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
  }, [query, env, tags, area, tab, data, graphMode]);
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
    if ((a !== AREA || t !== tab) && (linkMode || pending || edge || offer)) {
      link(false);
      awaitNode(null);
      pickEdgeState(null);
      setOffer(null);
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
        // 两头已经有关系了：先给复用，别顺手画出一条重复的
        if (relationsEitherWay(current?.doc.graph, a, b).length)
          setOffer({ from: a, to: b, draw: true });
        else diagram.edit((d) => connectNodes(d, uid("e"), a, b));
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
    // 哪张图里都没放的实体（移出了最后一张图）：不切图，就在当前这张图里选中它，侧栏里能放回来
    if (graphMode && n.graph && !(n.views ?? []).length) {
      set([n.id]);
      collapse(false);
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
  // 底栏放十个标签页：旅程先用全名，放不下就用 S1…S5 短名（全名在顶栏和悬停提示里），再放不下连分组名也省掉，最后才换下拉，当前这张图始终看得见
  const bottomRef = useRef(null);
  const [pack, setPack] = useState("short");
  useLayoutEffect(() => {
    const box = bottomRef.current;
    if (!graphMode || !box) return;
    const measure = () => {
      const tabs = box.querySelector(".tabs");
      if (!tabs) return;
      // 下拉本身不算：按"标签页显示出来时"有多少地方来量
      const others = [...box.children].filter(
        (el) =>
          el !== tabs &&
          !el.classList.contains("tabSelect") &&
          getComputedStyle(el).display !== "none",
      );
      const available =
        box.clientWidth -
        others.reduce((sum, el) => sum + el.offsetWidth, 0) -
        10 * others.length;
      // 量标签页内容的宽度（标签页盒子在放得下时会被拉长，不能用它自己的 scrollWidth）；短名的宽度量藏起来的那一行
      const natural =
        tabs.querySelector(".tabRow.show")?.scrollWidth ?? tabs.scrollWidth;
      const row = tabs.querySelector(".tabRow.measure");
      const short = row?.scrollWidth ?? natural;
      // 连分组名（"4+1 视图" "用户旅程"）都不写的宽度
      const bare =
        short -
        [...(row?.querySelectorAll(".groupLabel") ?? [])].reduce(
          (sum, el) => sum + el.offsetWidth + 14,
          0,
        );
      setPack(
        natural <= available - 8
          ? "full"
          : short <= available - 8
            ? "short"
            : bare <= available - 8
              ? "bare"
              : "select",
      );
    };
    // 底栏、标签页自身的大小变了都重量；样式和字体是异步生效的，加载后再量几次
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    if (box.querySelector(".tabs"))
      observer.observe(box.querySelector(".tabs"));
    window.addEventListener("resize", measure);
    measure();
    const timers = [60, 250, 800, 2000].map((ms) => setTimeout(measure, ms));
    document.fonts?.ready.then(measure).catch(() => {});
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      timers.forEach(clearTimeout);
    };
  }, [graphMode, area, tab, diagrams]);

  // 键盘：+ / = 放大，- 缩小，0 整张图；[ ] 上一张 / 下一张图。输入框里打字时不响应
  useEffect(() => {
    if (!graphMode) return;
    const onKey = (e) => {
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) ||
        e.target.isContentEditable
      )
        return;
      const i = tab;
      if (e.key === "+" || e.key === "=") setZoom((z) => Math.min(3, z + 0.15));
      else if (e.key === "-" || e.key === "_")
        setZoom((z) => Math.max(1, z - 0.15));
      else if (e.key === "0") fit();
      else if (e.key === "]" && area === AREA && i < diagrams.length - 1)
        change(AREA, i + 1);
      else if (e.key === "[" && area === AREA && i > 0) change(AREA, i - 1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [graphMode, area, tab, diagrams.length]);
  // 浏览器标签页上写清当前这张图：视图名 · 分组 · 项目
  useEffect(() => {
    document.title = graphMode
      ? diagrams[tab]
        ? diagrams[tab].title +
          " · " +
          (diagrams[tab].group ?? "架构图") +
          " · ICT 学院"
        : "ICT 学院 · 4A 架构"
      : "未来学习工坊 · 4A 架构全景";
  }, [graphMode, tab, diagrams]);
  const deployment = rev === "3:0" || rev === "1:2";
  const detailsVisible = anchor && !hide && !registry;
  return (
    <div
      className={
        "app enterprise " +
        (graphMode ? "graph " : "") +
        (graphMode && pack === "select" ? "compact " : "") +
        (graphMode && pack === "short" ? "shortTabs " : "") +
        (graphMode && pack === "bare" ? "shortTabs bareTabs " : "") +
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
          {graphMode ? "ICT 学院" : "未来学习工坊"}
        </div>
        <div className="crumb">
          {graphMode ? (
            <>
              <span className="group">{diagrams[tab]?.group ?? "架构图"}</span>
              <ChevronRight size={15} />
            </>
          ) : (
            <>
              架构全景 <ChevronRight size={15} />
            </>
          )}
          <strong>{routing ? "示例路由" : tabs[tab]}</strong>
        </div>
        {!graphMode && (
          <Environment {...{ env, switchTo, compare: compareNow }} />
        )}
        <div className="search">
          <Search size={18} />
          <input
            ref={search}
            placeholder={
              graphMode ? "搜索实体、#标签…" : "搜索名称、域名、#标签…"
            }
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
                  <em>
                    {graphMode && !(n.views ?? []).length
                      ? "未画出"
                      : areas[n.area][3][n.tab]}
                  </em>
                </button>
              ))}
              {matches.length > limit && (
                <button onClick={() => more(limit + 50)}>显示更多匹配项</button>
              )}
              {!matches.length && <p>没有匹配的架构对象</p>}
            </div>
          )}
        </div>
        {!graphMode && (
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
        )}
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
                  diagram.edit((d) =>
                    placeNode(d, id, d.size.width / 2, d.size.height / 2),
                  );
                  lock(key(id));
                },
                onUndo: diagram.undo,
                onRedo: diagram.redo,
                onExport: () =>
                  current.doc &&
                  exportBundle(
                    current.doc,
                    diagram.flush,
                    current.baseRevision,
                    current.file?.layoutRevision ?? null,
                  ).then(download),
                onReset: () => {
                  if (
                    window.confirm(
                      "丢掉本浏览器里对网和所有视图的修改，回到文件里的版本？\n（会先存一份，之后可以用「取回本机修改」找回来）",
                    )
                  )
                    diagram.reset();
                },
                // 取回「恢复原图」清掉的修改 / 取回被保留下来的旧存档（传 id）
                onRestore: () => diagram.restore(),
                onRestoreKept: () => diagram.restore(current.kept),
                onLoadArchive: diagram.loadArchive,
                onReloadLatest: diagram.reloadLatest,
                onExportLocal: diagram.exportLocal,
                onExportDraft: diagram.exportDraft,
                // 旅程图 → 场景视图：选中和这张旅程的步骤连得最多的那张卡（通常是场景索引卡），不按 id 的样子找
                onScenario:
                  current.file?.view === "journey"
                    ? () => {
                        const i = diagrams.findIndex(
                          (d) => d.view === "scenario",
                        );
                        const anchorId = scenarioAnchor(
                          current.doc.graph,
                          diagrams,
                          current.doc.id,
                        );
                        change(AREA, i);
                        if (anchorId) set([key(anchorId)]);
                      }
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
          {!graphMode && (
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
          )}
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
                onScale: setPercent,
                home,
                route,
                selectRoute: (i) => {
                  play(-1);
                  pick(i);
                  fit();
                },
                scope,
                onPick:
                  area === AREA && current?.doc
                    ? (x, y) => pickEdge(current.doc, x, y)
                    : null,
                onPickEdge: (id) => {
                  pickEdgeState(id);
                  set([]);
                  awaitNode(null);
                },
                onBlank:
                  area === AREA && current?.doc
                    ? (x, y) => {
                        if (linkMode) {
                          awaitNode(null);
                          return;
                        }
                        const id = uid("n");
                        diagram.edit((d) => addNode(d, id, x, y));
                        lock(key(id));
                      }
                    : null,
                onDrag:
                  area === AREA && current?.doc
                    ? (k, dx, dy) =>
                        diagram.touch((d) => moveNode(d, localId(k), dx, dy))
                    : null,
                onDragStart: diagram.begin,
                onDragEnd: diagram.commit,
                addRequest: area === AREA ? addRequest : 0,
                linkMode: area === AREA && linkMode,
                pending,
              }}
            />
          )}
          <div className="bottom" ref={bottomRef}>
            {!registry && (
              <div className="zoom">
                <button
                  title="缩小"
                  onClick={() => setZoom(Math.max(1, zoom - 0.15))}
                >
                  <Minus />
                </button>
                {/* 真实比例：100% = 图稿原大；点一下回到整张图 */}
                <button
                  title="整张图（快捷键 0）"
                  aria-label={"缩放 " + percent + "%，点一下回到整张图"}
                  onClick={fit}
                >
                  {percent}%
                </button>
                <button
                  title="放大"
                  onClick={() => setZoom(Math.min(3, zoom + 0.15))}
                >
                  <Plus />
                </button>
                <button
                  title="适应画布：整张图都在画布里（快捷键 0）"
                  aria-label="适应画布"
                  onClick={fit}
                >
                  <Scan />
                </button>
                {zoom > 1.001 && (
                  <button className="back" title="返回全图" onClick={fit}>
                    返回全图
                  </button>
                )}
              </div>
            )}
            <div className="tabs">
              {/* 两行一样的内容：第一行按档位显示全名或短名，第二行藏起来只用来量短名的宽度 */}
              {["show", "measure"].map((mode) => (
                <div
                  key={mode}
                  className={"tabRow " + mode}
                  aria-hidden={mode === "measure" || undefined}
                >
                  {tabGroups(area, tabs, diagrams).flatMap(([group, ids]) => [
                    ...(group
                      ? [
                          <span key={"group:" + group} className="groupLabel">
                            {group}
                          </span>,
                        ]
                      : []),
                    ...ids.map((i) => {
                      const name =
                        routePreview && area === 3 && i === 2
                          ? "示例路由"
                          : tabs[i];
                      // 用户旅程的短名就是 S1…S5（标题的第一个词）
                      const code =
                        diagrams[i]?.view === "journey"
                          ? name.split(" ")[0]
                          : null;
                      return (
                        <button
                          key={tabs[i]}
                          className={i === tab ? "selected" : ""}
                          tabIndex={mode === "measure" ? -1 : 0}
                          aria-label={code ? name : undefined}
                          title={code ? name : undefined}
                          onClick={() => change(area, i)}
                        >
                          {code ? (
                            <>
                              <span className="full">{name}</span>
                              <span className="code">{code}</span>
                            </>
                          ) : (
                            name
                          )}
                        </button>
                      );
                    }),
                  ])}
                </div>
              ))}
            </div>
            {/* 窄屏（手机）上标签页放不下：用下拉切图，内容一样 */}
            {graphMode && (
              <select
                className="tabSelect"
                aria-label="切换图"
                value={diagrams[tab]?.id ?? ""}
                onChange={(e) =>
                  change(
                    AREA,
                    diagrams.findIndex((d) => d.id === e.target.value),
                  )
                }
              >
                {tabGroups(area, tabs, diagrams).map(([group, ids]) =>
                  group ? (
                    <optgroup key={group} label={group}>
                      {ids.map((i) => (
                        <option key={tabs[i]} value={diagrams[i].id}>
                          {tabs[i]}
                        </option>
                      ))}
                    </optgroup>
                  ) : (
                    ids.map((i) => (
                      <option key={tabs[i]} value={diagrams[i].id}>
                        {tabs[i]}
                      </option>
                    ))
                  ),
                )}
              </select>
            )}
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
              <>
                {area === AREA &&
                  offer &&
                  !edge &&
                  current?.doc &&
                  anchor &&
                  [offer.from, offer.to].includes(localId(anchor.id)) && (
                    <ConnectOffer
                      {...{
                        doc: current.doc,
                        catalog: diagrams,
                        from: offer.from,
                        to: offer.to,
                        onDraw: (id) => {
                          diagram.edit((d) => drawEdge(d, id));
                          setOffer(null);
                        },
                        onPick: (id) => {
                          pickEdgeState(id);
                          setOffer(null);
                        },
                        onCreate: (a, b) => {
                          diagram.edit((d) =>
                            connectNodes(d, uid("e"), a, b, {
                              draw: offer.draw,
                            }),
                          );
                          setOffer(null);
                        },
                        onClose: () => setOffer(null),
                      }}
                    />
                  )}
                <div className="scroll" key={focus.join() + rev + (edge ?? "")}>
                  {area === AREA && edge && current.doc ? (
                    <EdgeDetails
                      {...{
                        doc: current.doc,
                        edgeId: edge,
                        catalog: diagrams,
                        onJump: (viewId, nodeId) => {
                          const i = diagrams.findIndex((d) => d.id === viewId);
                          if (i >= 0 && i !== tab) change(AREA, i);
                          pickEdgeState(null);
                          set([key(nodeId)]);
                          collapse(false);
                        },
                        onEdge: (id, patch) =>
                          diagram.edit((d) => updateEdge(d, id, patch)),
                        onRemove: (id) => {
                          diagram.edit((d) => removeEdge(d, id));
                          pickEdgeState(null);
                        },
                        onUndraw: (id) => {
                          diagram.edit((d) => undrawEdge(d, id));
                          pickEdgeState(null);
                        },
                        onResolve: (id, a, b) =>
                          diagram.edit((d) => resolveEdge(d, id, a, b)),
                        onDraw: (id) => diagram.edit((d) => drawEdge(d, id)),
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
                            onNode: (patch) =>
                              diagram.edit((d) =>
                                updateNode(d, localId(anchor.id), patch),
                              ),
                            onProp: (id, k, v) =>
                              diagram.edit((d) => setProp(d, id, k, v)),
                            onZone: (zone) =>
                              diagram.edit((d) =>
                                setZone(d, localId(anchor.id), zone),
                              ),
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
                              const i = diagrams.findIndex(
                                (d) => d.id === viewId,
                              );
                              if (i >= 0 && i !== tab) change(AREA, i);
                              set([key(nodeId)]);
                              collapse(false);
                            },
                            // 对方在本视图里就同时画出连线，否则只记录关系
                            onConnect: (target) => {
                              const from = localId(anchor.id);
                              // 已经有关系了：先给复用，真要平行关系再另建
                              if (
                                relationsEitherWay(
                                  current.doc.graph,
                                  from,
                                  target,
                                ).length
                              )
                                setOffer({
                                  from,
                                  to: target,
                                  draw: !!current.doc.layout.nodes[target],
                                });
                              else
                                diagram.edit((d) =>
                                  connectNodes(d, uid("e"), from, target, {
                                    draw: !!d.layout.nodes[target],
                                  }),
                                );
                            },
                            // 新建的实体和已有的重名：换成已有的那个，摆在同一个位置
                            onReuse: (id, target) => {
                              diagram.edit((d) => reuseEntity(d, id, target));
                              set([key(target)]);
                            },
                            // 哪张图里都没放的实体：放到当前这张图
                            onPlace: (id) => {
                              diagram.edit((d) =>
                                placeNode(
                                  d,
                                  id,
                                  d.size.width / 2,
                                  d.size.height / 2,
                                ),
                              );
                              set([key(id)]);
                              collapse(false);
                            },
                            onEdge: (id) => {
                              pickEdgeState(id);
                              set([]);
                            },
                            // 场景视图里的节点能跳到对应的旅程图：沿它连着的关系找（不按 id 的样子猜）；
                            // 同一个实体在旅程里也有卡片时，跳过去就选中它
                            links:
                              current.file?.view === "scenario"
                                ? journeysOf(
                                    current.doc.graph,
                                    diagrams,
                                    localId(anchor.id),
                                  ).map((j) => {
                                    const i = diagrams.findIndex(
                                      (d) => d.id === j.id,
                                    );
                                    const same = !!current.doc.graph.nodes
                                      .find((n) => n.id === localId(anchor.id))
                                      ?.views?.includes(j.id);
                                    return {
                                      label:
                                        "打开旅程图 " +
                                        (j.scenario ?? j.title) +
                                        " →",
                                      onClick: () => {
                                        change(AREA, i);
                                        if (same) set([anchor.id]);
                                      },
                                    };
                                  })
                                : undefined,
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
              </>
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

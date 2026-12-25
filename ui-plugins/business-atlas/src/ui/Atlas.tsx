import { ArrowLeft, ChevronDown, Ellipsis, Layers, Pause, Pencil, Play, Plus, RotateCcw, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { journeyGraph, search, type SearchResults } from "../shared/selectors.ts";
import type { AtlasState, Id } from "../shared/types.ts";
import { duration, SPEEDS } from "./anim.ts";
import { IDENTITY_VIEW, type View } from "./layout.ts";
import { ModulePanel } from "./ModulePanel.tsx";
import { Stage } from "./Stage.tsx";
import type { AtlasStore } from "./useAtlas.ts";
import { widgetStateOf, type HostExtras } from "./client.ts";
import { Details } from "./Details.tsx";
import { ModuleEditor } from "./ModuleEditor.tsx";
import { ModuleMenu } from "./ModuleMenu.tsx";
import { JourneyEditor } from "./JourneyEditor.tsx";
import { SystemDialog, SystemMenu } from "./SystemDialog.tsx";
import { ImportDialog } from "./ImportDialog.tsx";
import { HistoryDialog } from "./HistoryDialog.tsx";

type Dialog =
  | { type: "details"; id: Id; tab: "info" | "tech"; endpointId?: Id }
  | { type: "module"; id: Id | null; parentId: Id | null }
  | { type: "journey"; id: Id | null }
  | { type: "system" }
  | { type: "import" }
  | { type: "history" };

interface Saved {
  selected?: Id | null;
  journey?: Id | null;
  step?: number;
  date?: string;
  view?: View;
}

const NARROW = 920;
const firstModule = (state: AtlasState): Id | null =>
  (state.modules.find((m) => m.parentId !== null) ?? state.modules[0])?.id ?? null;

/**
 * 业务能力版图工作台的根组件：一行工具栏 + 舞台 + 各种对话框。
 * 演示动画的进度 p 是唯一的时间状态，舞台根据它计算每个方块的位置。
 */
export function Atlas({ store, extras }: { store: AtlasStore; extras: HostExtras }) {
  const state = store.state;
  const today = store.today;
  const shell = useRef<HTMLDivElement>(null);

  const [selected, setSelectedRaw] = useState<Id | null | undefined>(undefined);
  const [journeyId, setJourneyId] = useState<Id | null>(null);
  const [step, setStep] = useState(0);
  const [p, setP] = useState(0);
  const [running, setRunning] = useState(false);
  const [direction, setDirection] = useState(1);
  const [speed, setSpeed] = useState(1);
  const [filter, setFilter] = useState("");
  const [highlight, setHighlight] = useState(false);
  const [view, setView] = useState<View>(IDENTITY_VIEW);
  const [date, setDate] = useState(today);
  const [narrow, setNarrow] = useState(false);
  const [menu, setMenu] = useState<{ id: Id; x: number; y: number } | null>(null);
  const [sysMenu, setSysMenu] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [reduced, setReduced] = useState(false);
  const sysButton = useRef<HTMLButtonElement>(null);

  const position = useRef(0);
  const speedRef = useRef(1);
  speedRef.current = speed;

  const journeys = useMemo(() => state?.journeys ?? [], [state]);
  const journey = useMemo(() => journeys.find((j) => j.id === journeyId) ?? journeys[0] ?? null, [journeys, journeyId]);
  const graph = useMemo(() => (journey ? journeyGraph(journey) : null), [journey]);
  const selectedModule = state && selected ? state.modules.find((m) => m.id === selected) : undefined;
  const playing = p > 0 || running;

  /* 首次加载：恢复上次的视图状态，否则选一个默认模块 */
  const restored = useRef(false);
  useEffect(() => {
    if (!state || restored.current) return;
    restored.current = true;
    const saved = widgetStateOf(extras.context()) as Saved | null;
    const module =
      saved?.selected && state.modules.some((m) => m.id === saved.selected) ? saved.selected : firstModule(state);
    setSelectedRaw(module);
    if (saved?.journey && state.journeys.some((j) => j.id === saved.journey)) setJourneyId(saved.journey);
    if (typeof saved?.step === "number") setStep(saved.step);
    if (saved?.date && /^\d{4}-\d{2}-\d{2}$/.test(saved.date)) setDate(saved.date);
    if (saved?.view && typeof saved.view.k === "number") setView(saved.view);
  }, [state, extras]);

  /* 数据变化后清理失效的选择 */
  useEffect(() => {
    if (!state) return;
    if (selected && !state.modules.some((m) => m.id === selected)) setSelectedRaw(null);
    if (journeyId && !state.journeys.some((j) => j.id === journeyId)) setJourneyId(null);
    if (journey && step >= journey.steps.length) setStep(0);
  }, [state, selected, journeyId, journey, step]);

  /* 窄窗口判断；窄窗口一打开不先弹面板，等点了方块再出 */
  const narrowSeen = useRef(false);
  useEffect(() => {
    if (!shell.current) return;
    const obs = new ResizeObserver(([entry]) => {
      const value = entry.contentRect.width < NARROW;
      setNarrow(value);
      if (!narrowSeen.current) {
        narrowSeen.current = true;
        if (value) setSelectedRaw(null);
      }
    });
    obs.observe(shell.current);
    return () => obs.disconnect();
  }, [state]);

  /* 减少动态效果偏好 */
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  /* 视图状态只是临时的呈现状态：宿主支持时存在会话里，方便面板重开后回到原样 */
  const selectedKey = selected ?? null;
  useEffect(() => {
    if (!extras.supportsViewState()) return;
    const saved: Saved = { selected: selectedKey, journey: journeyId, step, date, view };
    const timer = window.setTimeout(() => extras.saveViewState(saved as unknown as Record<string, unknown>).catch(() => undefined), 600);
    return () => window.clearTimeout(timer);
  }, [extras, selectedKey, journeyId, step, date, view]);

  /* 播放引擎：进度按真实经过的时间算；画面刷新用 requestAnimationFrame，
     并用定时器兜底，面板切到后台再回来时动画不会停在半路。 */
  const clock = useRef<{ frame: number; timer: number } | null>(null);
  const update = (value: number) => {
    position.current = value;
    setP(value);
  };
  const stop = () => {
    if (clock.current) {
      cancelAnimationFrame(clock.current.frame);
      window.clearTimeout(clock.current.timer);
      clock.current = null;
    }
    setRunning(false);
  };
  useEffect(() => stop, []);
  const play = (sign = 1, done?: () => void) => {
    stop();
    if (!journey?.steps.length) return;
    setDirection(sign);
    setFilter("");
    setHighlight(false);
    setMenu(null);
    setSysMenu(false);
    setDialog(null);
    if (reduced) {
      update(sign === 1 ? 1 : 0);
      done?.();
      return;
    }
    setRunning(true);
    const from = position.current;
    const total = duration(journey.steps.length, sign < 0) / speedRef.current;
    // play 只在点击和定时器回调里执行，不在渲染过程中读时间
    // eslint-disable-next-line react-hooks/purity
    const started = performance.now();
    const entry = { frame: 0, timer: 0 };
    clock.current = entry;
    const cancel = () => {
      cancelAnimationFrame(entry.frame);
      window.clearTimeout(entry.timer);
    };
    const tick = () => {
      if (clock.current !== entry) return;
      cancel();
      const value = Math.max(0, Math.min(1, from + (sign * (performance.now() - started)) / total));
      update(value);
      if (value === (sign === 1 ? 1 : 0)) {
        clock.current = null;
        setRunning(false);
        done?.();
        return;
      }
      entry.frame = requestAnimationFrame(tick);
      entry.timer = window.setTimeout(tick, 90);
    };
    tick();
  };
  /** 选中一条旅程并定位到第 k 步；已在泳道里时只切换步骤。 */
  const choose = (id: Id, k = 0) => {
    setDialog(null);
    setMenu(null);
    if (id === journey?.id && position.current === 1) {
      setStep(k);
      return;
    }
    const start = () => {
      setJourneyId(id);
      setStep(k);
      play(1);
    };
    if (position.current > 0) play(-1, start);
    else start();
  };
  const replay = () => {
    stop();
    update(0);
    play(1);
  };
  const back = () => {
    if (position.current > 0 || running) play(-1);
    else setHighlight(false);
  };
  const toggle = () => {
    if (running) stop();
    else if (position.current === 1) replay();
    else play(position.current === 0 ? 1 : direction);
  };
  const scrub = (value: number) => {
    stop();
    setDirection(1);
    setFilter("");
    setHighlight(false);
    update(value / 1000);
  };

  const setSelected = (id: Id | null) => {
    setSelectedRaw(id);
    setMenu(null);
  };
  const openDetails = (id: Id, tab: "info" | "tech" = "info", endpointId?: Id) => {
    if (playing) {
      play(-1, () => setDialog({ type: "details", id, tab, endpointId }));
      return;
    }
    setDialog({ type: "details", id, tab, endpointId });
  };

  const results = useMemo<SearchResults>(() => (state && filter ? search(state, filter) : { journeys: [], modules: [], endpoints: [] }), [state, filter]);
  const pickSearch = (id: Id) => {
    setFilter("");
    if (playing) back();
    setSelected(id);
  };

  if (!store.ready) return <div className="boot">正在打开版图工作台…</div>;
  if (!state) {
    return (
      <div className="atlas first-run" ref={shell}>
        <SystemDialog store={store} firstRun onClose={() => undefined} onOpened={() => undefined} />
      </div>
    );
  }

  return (
    <div className="atlas" ref={shell}>
      <header>
        <button
          className="identity"
          ref={sysButton}
          aria-haspopup="menu"
          aria-expanded={sysMenu}
          title={`${state.system.name}\n${store.directory ?? ""}`}
          onClick={() => setSysMenu(!sysMenu)}
        >
          <Layers />
          <span>{state.system.name}</span>
          <ChevronDown />
        </button>
        {sysMenu && (
          <SystemMenu
            store={store}
            anchor={sysButton.current}
            close={() => setSysMenu(false)}
            onOpen={() => setDialog({ type: "system" })}
            onImport={() => setDialog({ type: "import" })}
            onHistory={() => setDialog({ type: "history" })}
          />
        )}
        <div className="search">
          <Search size={19} />
          <input
            value={filter}
            placeholder="搜索模块、服务、接口"
            aria-label="搜索"
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setFilter("");
            }}
          />
          {filter && (
            <>
              <button className="icon" aria-label="清除搜索" onClick={() => setFilter("")}>
                <X size={16} />
              </button>
              <div className="results" role="listbox">
                {results.journeys.map((j) => (
                  <button
                    key={"j" + j.id}
                    onClick={() => {
                      setFilter("");
                      choose(j.id);
                    }}
                  >
                    <Play size={15} />
                    <span className="kind">旅程</span>
                    {j.name}
                  </button>
                ))}
                {results.modules.map((m) => (
                  <button key={"m" + m.id} onClick={() => pickSearch(m.id)}>
                    <Layers size={15} />
                    <span className="kind">模块</span>
                    {m.name}
                  </button>
                ))}
                {results.endpoints.map(({ endpoint, modules }) => (
                  <button
                    key={"e" + endpoint.id}
                    onClick={() => {
                      setFilter("");
                      const target = modules[0]?.id;
                      if (target) openDetails(target, "tech", endpoint.id);
                    }}
                  >
                    <Ellipsis size={15} />
                    <span className="kind">接口</span>
                    <span className="mono">
                      {endpoint.method} {endpoint.path}
                    </span>
                    {modules[0] ? ` · ${modules[0].name}${modules.length > 1 ? ` 等 ${modules.length} 个模块` : ""}` : " · 未关联模块"}
                  </button>
                ))}
                {!results.journeys.length && !results.modules.length && !results.endpoints.length && <small>没有匹配的结果</small>}
                <small>按 Esc 退出搜索</small>
              </div>
            </>
          )}
        </div>
        <div className="picker">
          <select aria-label="选择旅程" value={journey?.id ?? ""} disabled={!journeys.length} onChange={(e) => e.target.value && choose(e.target.value)}>
            {!journeys.length && <option value="">还没有旅程</option>}
            {journeys.map((j) => (
              <option key={j.id} value={j.id}>
                {j.name}
              </option>
            ))}
          </select>
          <ChevronDown />
        </div>
        {!playing && (
          <>
            <button className="icon" title="编辑当前旅程" aria-label="编辑当前旅程" disabled={!journey} onClick={() => setDialog({ type: "journey", id: journey?.id ?? null })}>
              <Pencil />
            </button>
            <button className="icon" title="新建旅程" aria-label="新建旅程" onClick={() => setDialog({ type: "journey", id: null })}>
              <Plus />
            </button>
          </>
        )}
        {p === 0 && !running ? (
          <>
            <button className={"preview" + (highlight ? " lit" : "")} onClick={() => setHighlight(!highlight)}>
              {highlight ? "清除高亮" : "高亮模块"}
            </button>
            <button className="primary" disabled={!journey} onClick={() => play()}>
              <Play size={16} />
              演示旅程
            </button>
          </>
        ) : (
          <>
            <div className="tools">
              <button title="从头播放" aria-label="重播" onClick={replay}>
                <RotateCcw />
              </button>
              <button title={running ? "暂停" : "播放"} aria-label={running ? "暂停" : "播放"} onClick={toggle}>
                {running ? <Pause /> : <Play />}
              </button>
              <input aria-label="动画进度" type="range" min={0} max={1000} value={Math.round(p * 1000)} onChange={(e) => scrub(+e.target.value)} />
              <select
                aria-label="播放速度"
                value={speed}
                onChange={(e) => {
                  speedRef.current = +e.target.value;
                  setSpeed(speedRef.current);
                  if (running) play(direction);
                }}
              >
                {SPEEDS.map((v) => (
                  <option key={v} value={v}>
                    {v}×
                  </option>
                ))}
              </select>
            </div>
            <button className="primary" onClick={back}>
              <ArrowLeft />
              返回总览
            </button>
          </>
        )}
      </header>

      {(store.error || store.notes.length > 0) && (
        <div className="notices">
          {store.error && (
            <div className="notice error" role="alert">
              <span>
                {store.error.message}
                {store.error.hint && <small>{store.error.hint}</small>}
              </span>
              <button className="icon" aria-label="关闭提示" onClick={store.dismiss}>
                <X size={16} />
              </button>
            </div>
          )}
          {store.notes.map((note) => (
            <div className="notice" key={note}>
              <span>{note}</span>
            </div>
          ))}
          {store.notes.length > 0 && (
            <button className="icon" aria-label="关闭提示" onClick={store.dismissNotes}>
              <X size={16} />
            </button>
          )}
        </div>
      )}

      <div className="body">
        {state && (
          <Stage
            state={state}
            journey={journey}
            graph={graph}
            step={step}
            p={p}
            running={running}
            selected={selected ?? null}
            filter={filter}
            highlight={highlight}
            narrow={narrow}
            view={view}
            statsDate={date}
            today={today}
            onView={setView}
            onSelect={setSelected}
            onOpen={(id, tab) => openDetails(id, tab ?? "info")}
            onStep={setStep}
            onLocate={choose}
            onAddModule={(parentId) => setDialog({ type: "module", id: null, parentId })}
            onEditModule={(id) => setDialog({ type: "module", id, parentId: null })}
            onManage={(id, anchor) => setMenu({ id, ...anchor })}
            onDate={setDate}
          />
        )}
      </div>

      {narrow && selectedModule && p === 0 && (
        <div
          className="sheet-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) setSelected(null);
          }}
        >
          <div className="sheet">
            <button className="icon sheet-close" aria-label="关闭面板" onClick={() => setSelected(null)}>
              <X />
            </button>
            <ModulePanel
              state={state}
              module={selectedModule}
              journeyId={journey?.id ?? null}
              statsDate={date}
              today={today}
              compact
              onEdit={(id) => setDialog({ type: "module", id, parentId: null })}
              onAdd={(parentId) => setDialog({ type: "module", id: null, parentId })}
              onOpen={(id, tab) => openDetails(id, tab ?? "info")}
              onLocate={choose}
              onSelect={setSelected}
            />
          </div>
        </div>
      )}

      {menu && state && (
        <ModuleMenu
          store={store}
          id={menu.id}
          anchor={menu}
          close={() => setMenu(null)}
          onEdit={(id) => setDialog({ type: "module", id, parentId: null })}
          onAdd={(parentId) => setDialog({ type: "module", id: null, parentId })}
        />
      )}

      {dialog?.type === "details" && state && (
        <Details
          store={store}
          id={dialog.id}
          initialTab={dialog.tab}
          endpointId={dialog.endpointId}
          date={date}
          close={() => setDialog(null)}
          onEdit={(id) => setDialog({ type: "module", id, parentId: null })}
          onOpenModule={(target) => setDialog({ type: "details", id: target, tab: "tech" })}
          onLocate={choose}
          onDate={setDate}
          openLink={(url) => void extras.openLink(url)}
        />
      )}
      {dialog?.type === "module" && (
        <ModuleEditor store={store} id={dialog.id} parentId={dialog.parentId} close={() => setDialog(null)} onDeleted={() => setSelected(null)} onSaved={(id) => setSelectedRaw(id)} />
      )}
      {dialog?.type === "journey" && (
        <JourneyEditor
          store={store}
          id={dialog.id}
          close={() => setDialog(null)}
          onDeleted={() => {
            setJourneyId(null);
            update(0);
          }}
          onSaved={(id) => setJourneyId(id)}
        />
      )}
      {dialog?.type === "system" && <SystemDialog store={store} onClose={() => setDialog(null)} onOpened={() => setDialog(null)} />}
      {dialog?.type === "import" && <ImportDialog store={store} close={() => setDialog(null)} />}
      {dialog?.type === "history" && <HistoryDialog store={store} close={() => setDialog(null)} />}

    </div>
  );
}

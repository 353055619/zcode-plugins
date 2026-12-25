import { Ellipsis, Layers, Link2, MessagesSquare, Plus, Route } from "lucide-react";
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { descendants, moduleMatches, nearestVisible, visibleIds, type Graph } from "../shared/selectors.ts";
import type { AtlasState, Id, Journey, Module } from "../shared/types.ts";
import { timeline } from "./anim.ts";
import { moduleIcon, roleIcon } from "./icons.tsx";
import {
  IDENTITY_VIEW,
  applyView,
  clamp,
  cutPolyline,
  layoutLanes,
  layoutMap,
  mix,
  routeWires,
  stepNumbers,
  type LaneLayout,
  type MapLayout,
  type Point,
  type Rect,
  type View,
  type Wire,
} from "./layout.ts";
import { ModulePanel } from "./ModulePanel.tsx";

export interface StageProps {
  state: AtlasState;
  journey: Journey | null;
  graph: Graph | null;
  /** 泳道里当前选中的步骤。 */
  step: number;
  /** 演示进度 0–1。 */
  p: number;
  running: boolean;
  selected: Id | null;
  /** 搜索词；非空时未命中的方块变淡。 */
  filter: string;
  highlight: boolean;
  /** 窄窗口：版图占满宽度，右侧面板由外层改做浮层。 */
  narrow: boolean;
  view: View;
  statsDate: string;
  today: string;
  onView(view: View): void;
  onSelect(id: Id | null): void;
  onOpen(id: Id, tab?: "info" | "tech"): void;
  onStep(index: number): void;
  onLocate(journeyId: Id, stepIndex: number): void;
  onAddModule(parentId: Id | null): void;
  onEditModule(id: Id): void;
  onManage(id: Id, anchor: { x: number; y: number }): void;
  onDate(date: string): void;
}

interface Card {
  key: string;
  id: Id | null;
  /** 在旅程里的步骤序号；-1 表示不参与当前旅程。 */
  k: number;
  dup: number;
  manual: boolean;
  /** 模块被折叠在上级里，演示时从上级方块里分出来。 */
  hidden: boolean;
}

const COLORS = { main: "#712bee", after: "#149464", back: "#e08a2e", optional: "#b08a4f" };
const MIN_ZOOM = 0.4;
const MAX_ZOOM = 2.4;

/** 按进度画出折线，拐角用圆弧。 */
function trace(ctx: CanvasRenderingContext2D, points: Point[], radius = 10) {
  if (points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length - 1; i++) {
    const p0 = points[i - 1];
    const p1 = points[i];
    const p2 = points[i + 1];
    const d1 = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    const d2 = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const r = Math.min(radius, d1 / 2, d2 / 2);
    if (r < 1) {
      ctx.lineTo(p1.x, p1.y);
      continue;
    }
    ctx.lineTo(p0.x + (p1.x - p0.x) * (1 - r / d1), p0.y + (p1.y - p0.y) * (1 - r / d1));
    ctx.quadraticCurveTo(p1.x, p1.y, p1.x + ((p2.x - p1.x) * r) / d2, p1.y + ((p2.y - p1.y) * r) / d2);
  }
  const last = points[points.length - 1];
  ctx.lineTo(last.x, last.y);
}

function drawWire(ctx: CanvasRenderingContext2D, wire: Wire, progress: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2;
  ctx.globalAlpha = clamp(progress * 4);
  if (wire.edge.kind !== "pass") ctx.setLineDash([6, 5]);
  trace(ctx, cutPolyline(wire.points, progress), wire.bend ? 9 : 10);
  ctx.stroke();
  ctx.setLineDash([]);
  if (progress > 0.85) {
    const end = wire.points[wire.points.length - 1];
    const before = wire.points[wire.points.length - 2];
    if (end && before) {
      ctx.translate(end.x, end.y);
      ctx.rotate(Math.atan2(end.y - before.y, end.x - before.x));
      ctx.beginPath();
      ctx.moveTo(2, 0);
      ctx.lineTo(-7, -4.5);
      ctx.lineTo(-7, 4.5);
      ctx.fill();
    }
  }
  ctx.restore();
}

const NO_MODULE: Module = {
  id: "",
  name: "",
  parentId: null,
  capabilityIds: [],
  description: "",
  pageIds: [],
  docs: [],
  icon: "box",
  collapsed: false,
};

/**
 * 舞台：同一块画布上，功能版图和旅程泳道之间连续过渡。
 * 方块始终是同一批元素，位置在「版图原位」和「泳道格子」之间插值；
 * 复用模块从同一个方块分出多个副本，返回时再合并回去。
 */
export function Stage({
  state,
  journey,
  graph,
  step,
  p,
  running,
  selected,
  filter,
  highlight,
  narrow,
  view,
  statsDate,
  today,
  onView,
  onSelect,
  onOpen,
  onStep,
  onLocate,
  onAddModule,
  onEditModule,
  onManage,
  onDate,
}: StageProps) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [[w, h], setSize] = useState<[number, number]>([960, 620]);
  useLayoutEffect(() => {
    if (!root.current) return;
    const obs = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize([Math.round(width), Math.round(height)]);
    });
    obs.observe(root.current);
    return () => obs.disconnect();
  }, []);

  const playing = p > 0 || running;
  const asideW = narrow ? 0 : Math.round(Math.max(270, Math.min(430, w * 0.305)));
  const mapW = w - asideW;
  const liveMap = useMemo(() => layoutMap(state.modules, { w: mapW, h }), [state.modules, mapW, h]);
  const liveLanes = useMemo(() => (journey ? layoutLanes(journey, { w, h }) : null), [journey, w, h]);
  const idle = useRef({ map: liveMap, lanes: liveLanes, view });
  const frozen = useRef<{ map: MapLayout; lanes: LaneLayout | null; view: View } | null>(null);
  // 演示期间固定布局和视口，返回后恢复成演示前的样子。
  const frame = playing ? (frozen.current ?? idle.current) : { map: liveMap, lanes: liveLanes, view };
  useLayoutEffect(() => {
    if (playing) frozen.current ??= idle.current;
    else {
      frozen.current = null;
      idle.current = { map: liveMap, lanes: liveLanes, view };
    }
  });

  const byId = useMemo(() => new Map(state.modules.map((m) => [m.id, m])), [state.modules]);
  const visible = useMemo(() => visibleIds(state.modules), [state.modules]);
  const steps = journey?.steps ?? [];
  const numbers = useMemo(() => (journey ? stepNumbers(journey) : []), [journey]);
  const tl = useMemo(() => timeline(steps.length, graph?.edges.length ?? 0), [steps.length, graph]);
  const off = tl.off(p);
  const on = tl.on(p);
  const glow = highlight ? 1 : tl.glow(p);
  const mapZoom = frame.map.k * frame.view.k;

  const mapRect = (id: Id): Rect | null => {
    const rect = frame.map.tiles[id];
    return rect ? applyView(rect, frame.view) : null;
  };
  /** 演示的起点：模块在版图上的位置；被折叠时取最近可见上级的位置。 */
  const startRect = (id: Id): Rect | null => {
    const own = mapRect(id);
    if (own) return own;
    const near = nearestVisible(state.modules, visible, id);
    return near ? mapRect(near.id) : null;
  };
  const fallback: Rect = { x: mapW / 2, y: h / 2, w: 200, h: 100 };
  const capNames = (m: Module) => m.capabilityIds.flatMap((id) => state.capabilities.filter((c) => c.id === id).map((c) => c.name));

  const uses = new Map<Id, number[]>();
  steps.forEach((s, k) => {
    if (s.moduleId) uses.set(s.moduleId, [...(uses.get(s.moduleId) ?? []), k]);
  });
  const refsOf = (id: Id) => (uses.get(id) ?? []).flatMap((k) => (steps[k].optional ? [] : [numbers[k]]));

  const cards: Card[] = [];
  for (const id of Object.keys(frame.map.tiles)) {
    const ks = uses.get(id);
    if (ks?.length) ks.forEach((k, i) => cards.push({ key: `${id}-${i}`, id, k, dup: i, manual: false, hidden: false }));
    else cards.push({ key: id, id, k: -1, dup: 0, manual: false, hidden: false });
  }
  for (const [id, ks] of uses) {
    if (frame.map.tiles[id]) continue;
    ks.forEach((k, i) => cards.push({ key: `hidden-${id}-${i}`, id, k, dup: i, manual: false, hidden: true }));
  }
  steps.forEach((s, k) => {
    if (!s.moduleId) cards.push({ key: `manual-${k}`, id: null, k, dup: 0, manual: true, hidden: false });
  });

  /* 画布：版图上的顺序虚线，以及泳道里的连线 */
  const wires = graph && frame.lanes ? routeWires(graph, frame.lanes.slots, frame.lanes) : [];
  useLayoutEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const temp = tl.temp(p);
    if (temp > 0) {
      const pts = steps.flatMap((s) => {
        if (s.optional || !s.moduleId) return [];
        const rect = startRect(s.moduleId);
        return rect ? [{ x: rect.x, y: rect.y }] : [];
      });
      if (pts.length > 1) {
        ctx.save();
        ctx.globalAlpha = temp * 0.65;
        ctx.lineWidth = 2;
        ctx.strokeStyle = COLORS.main;
        ctx.setLineDash([5, 5]);
        trace(ctx, pts, 0);
        ctx.stroke();
        ctx.restore();
      }
    }
    if (!graph) return;
    wires.forEach((wire, i) => {
      const progress = tl.wire(p, i);
      if (progress <= 0) return;
      const after = graph.decision !== null && wire.edge.from >= graph.decision;
      const color =
        wire.edge.kind === "return" ? COLORS.back : wire.edge.kind === "optional" ? COLORS.optional : after ? COLORS.after : COLORS.main;
      drawWire(ctx, wire, progress, color);
    });
  });

  /* 缩放和平移：只在版图模式下生效。内容超出窗口（放大后，或缩到下限仍放不下）时可以拖动 */
  const overflow = frame.map.size.w * frame.view.k > mapW + 1 || frame.map.size.h * frame.view.k > h - 42 + 1;
  const pannable = !playing && (overflow || view.k > 1.001);
  const pannableRef = useRef(pannable);
  pannableRef.current = pannable;
  const viewRef = useRef(view);
  viewRef.current = view;
  const clampView = (next: View): View => {
    const k = clamp(next.k, MIN_ZOOM, MAX_ZOOM);
    const cw = frame.map.size.w * k;
    const ch = frame.map.size.h * k;
    return {
      k,
      x: clamp(next.x, Math.min(0, mapW - cw), 0),
      y: clamp(next.y, Math.min(0, h - 42 - ch), 0),
    };
  };
  const zoomAt = (factor: number, cx: number, cy: number) => {
    const cur = viewRef.current;
    const k = clamp(cur.k * factor, MIN_ZOOM, MAX_ZOOM);
    if (k === cur.k) return;
    onView(clampView({ k, x: cx - (cx - cur.x) * (k / cur.k), y: cy - (cy - cur.y) * (k / cur.k) }));
  };
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (playing) return;
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const rect = el.getBoundingClientRect();
        zoomAt(Math.exp(-event.deltaY * 0.002), event.clientX - rect.left, event.clientY - rect.top);
      } else if (pannableRef.current) {
        event.preventDefault();
        const cur = viewRef.current;
        onView(clampView({ ...cur, x: cur.x - event.deltaX, y: cur.y - event.deltaY }));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, mapW, h, pannable]);
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const onPointerDown = (event: React.PointerEvent) => {
    if (playing || !pannableRef.current) return;
    if ((event.target as HTMLElement).closest("button, aside, a, input")) return;
    drag.current = { x: event.clientX, y: event.clientY, vx: view.x, vy: view.y };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: React.PointerEvent) => {
    if (!drag.current) return;
    onView(
      clampView({ ...viewRef.current, x: drag.current.vx + event.clientX - drag.current.x, y: drag.current.vy + event.clientY - drag.current.y }),
    );
  };
  const endDrag = () => {
    drag.current = null;
  };

  const selectedModule = selected ? byId.get(selected) : undefined;
  const domainCount = state.modules.filter((m) => m.parentId === null).length;
  const L = frame.lanes;
  const current = steps[step] ?? steps[0];
  const naturalW = L ? L.matrix.w / L.k : 0;
  const naturalH = L ? L.matrix.h / L.k : 0;
  const legend = highlight
    ? "圆点数字表示旅程步骤，重复出现的模块会标出多个步骤"
    : `${domainCount} 个业务领域 · ${state.modules.length - domainCount} 个功能模块${
        overflow ? " · 内容较多，可拖动或用滚轮平移查看" : mapZoom < 0.99 ? " · 内容较多已自动缩小，可用右上角按钮或 ⌘/Ctrl＋滚轮放大" : ""
      }`;

  return (
    <div
      className={"stage" + (pannable ? " pannable" : "")}
      ref={root}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <div className="overview" style={{ opacity: 1 - off, pointerEvents: p === 0 ? "auto" : "none" }} inert={p > 0}>
        <div className="legend" style={{ width: mapW }}>
          <span>{legend}</span>
          <label className="legend-date">
            请求量日期
            <input type="date" value={statsDate} max={today} onChange={(e) => e.target.value && onDate(e.target.value)} />
          </label>
          <div className="zoom" role="group" aria-label="缩放">
            <button className="icon" title="缩小" aria-label="缩小" onClick={() => zoomAt(1 / 1.2, mapW / 2, h / 2)}>
              −
            </button>
            <button className="zoom-value" title="恢复适合窗口" onClick={() => onView(IDENTITY_VIEW)}>
              {Math.round(view.k * 100)}%
            </button>
            <button className="icon" title="放大" aria-label="放大" onClick={() => zoomAt(1.2, mapW / 2, h / 2)}>
              +
            </button>
          </div>
        </div>
        {!state.modules.length && (
          <div className="empty" style={{ width: mapW }}>
            <Layers size={30} />
            <h2>从第一个业务领域开始</h2>
            <p>按官网的功能入口建顶层，再逐层拆分功能模块。也可以载入内置的「高校人才」示例看看效果。</p>
            <button className="primary" onClick={() => onAddModule(null)}>
              <Plus size={16} /> 添加业务领域
            </button>
          </div>
        )}
        <div
          className="map-layer"
          style={{ width: mapW, transform: `translate(${frame.view.x}px, ${frame.view.y}px) scale(${frame.view.k})` }}
        >
          {frame.map.bands.map((band, i) => {
            const top = byId.get(band.id);
            if (!top) return null;
            const Icon = moduleIcon(top.icon);
            const count = descendants(state.modules, top.id).length;
            return (
              <div
                className={"domain d" + (i % 4) + (selected === top.id ? " picked" : "")}
                key={band.id}
                style={{ left: band.x, top: band.y, width: band.w, height: band.h }}
              >
                <button
                  className="domain-label"
                  style={{ width: band.labelW }}
                  onClick={() => onSelect(top.id)}
                  onDoubleClick={() => onEditModule(top.id)}
                  title={count ? `${count} 个下级功能` : "业务领域"}
                >
                  <i>
                    <Icon />
                  </i>
                  <span>
                    {top.name}
                    <small>{count ? `${count} 个功能` : "暂无下级"}</small>
                  </span>
                </button>
              </div>
            );
          })}
        </div>
        {!narrow && selectedModule && (
          <aside key={selectedModule.id} style={{ width: asideW }}>
            <ModulePanel
              state={state}
              module={selectedModule}
              journeyId={journey?.id ?? null}
              statsDate={statsDate}
              today={today}
              compact={false}
              onEdit={onEditModule}
              onAdd={onAddModule}
              onOpen={onOpen}
              onLocate={onLocate}
              onSelect={onSelect}
            />
          </aside>
        )}
      </div>

      <div className="lanes" style={{ opacity: on, pointerEvents: p === 1 ? "auto" : "none" }} inert={p !== 1}>
        {L && journey && (
          <div className="matrix-wrap" style={{ left: L.ox, width: naturalW, height: naturalH, transform: `scale(${L.k})` }}>
            <div
              className="matrix"
              style={{
                gridTemplateColumns: `${L.laneName}px repeat(${L.cols}, ${L.colW}px)`,
                gridTemplateRows: `${L.headerH}px ${L.rowH.map((r) => `${r}px`).join(" ")}`,
              }}
            >
              <b>角色 / 阶段</b>
              {journey.phases.map((phase) => (
                <b key={phase.id}>{phase.name}</b>
              ))}
              {L.extraCol && <b className="extra">未安排阶段</b>}
              {journey.roles.map((role) => {
                const Icon = roleIcon(role.icon);
                return (
                  <React.Fragment key={role.id}>
                    <div className="role">
                      <i>
                        <Icon />
                      </i>
                      {role.name}
                    </div>
                    {journey.phases.map((phase) => (
                      <div key={phase.id} />
                    ))}
                    {L.extraCol && <div />}
                  </React.Fragment>
                );
              })}
              {L.extraRow && (
                <>
                  <div className="role extra">未安排角色</div>
                  {Array.from({ length: L.cols }, (_, i) => (
                    <div key={i} />
                  ))}
                </>
              )}
            </div>
          </div>
        )}
        {current && (
          <div className="info">
            <div>
              <h2>{current.title}</h2>
              <small>
                {current.roleId ? journey?.roles.find((r) => r.id === current.roleId)?.name : "未安排角色"}
                {" · "}
                {!current.moduleId
                  ? current.kind === "offline"
                    ? "线下步骤"
                    : "能力缺口"
                  : current.optional
                    ? "可选步骤"
                    : `第 ${numbers[step] ?? step + 1} 步`}
              </small>
            </div>
            <div>
              <b>
                <Route />
                用户动作
              </b>
              <p className="wrap">{current.action}</p>
              {current.note && <p className="muted">{current.note}</p>}
            </div>
            <div>
              <b>
                <Layers />
                业务能力
              </b>
              <p className="wrap">
                {current.moduleId ? capNames(byId.get(current.moduleId) ?? NO_MODULE).join("、") || "未填写业务能力" : "暂无系统支撑"}
              </p>
            </div>
            <button className="outlined" onClick={() => current.moduleId && onOpen(current.moduleId)}>
              <Link2 size={16} />
              {current.moduleId ? "模块详情" : "无关联模块"}
            </button>
          </div>
        )}
      </div>

      <canvas ref={canvas} />

      {wires.map((wire, i) =>
        wire.edge.label && wire.label && on > 0 ? (
          <span
            key={wire.edge.id}
            className={"wire-label " + wire.edge.kind}
            style={{ left: wire.label.x, top: wire.label.y, opacity: tl.wire(p, i) > 0.9 ? on : 0 }}
          >
            {wire.edge.label}
          </span>
        ) : null,
      )}

      {cards.map((card) => {
        // 还没淡入的线下步骤、能力缺口不占位置
        if (card.manual && tl.clone(p) === 0) return null;
        const cid = card.id;
        const m = cid ? byId.get(cid) : undefined;
        const Icon = cid ? moduleIcon(m?.icon) : MessagesSquare;
        const inJourney = card.k >= 0;
        const slot = inJourney && L ? L.slots[card.k] : null;
        const a: Rect = !cid ? fallback : (startRect(cid) ?? fallback);
        const b = slot ?? a;
        const t = slot ? (card.manual ? 1 : tl.tile(p, card.k)) : 0;
        const clone = card.dup > 0 || card.hidden;
        // 没有模块的步骤（线下步骤、能力缺口）直接在泳道格子里淡入
        const fade = card.manual || clone ? tl.clone(p) : inJourney ? 1 : 1 - off;
        const marked = p === 1 ? card.k === step : p === 0 && cid === selected;
        const hit = !filter || !cid || !m || moduleMatches(state, m, filter.toLowerCase());
        const moved = t > 0.5;
        const stepInfo = inJourney ? steps[card.k] : undefined;
        const title = moved && stepInfo ? stepInfo.title : (m?.name ?? "");
        const sub = moved
          ? card.manual && stepInfo
            ? stepInfo.kind === "offline"
              ? "线下步骤"
              : "能力缺口"
            : (m?.name ?? "")
          : card.manual
            ? ""
            : (m ? capNames(m).join("、") : "");
        const zoom = mix(mapZoom, L?.k ?? 1, t);
        let badge: string | null = null;
        let badgeClass = "";
        if (!card.manual && cid && inJourney && (moved || highlight || p > 0)) {
          badge = moved && t > 0.15 ? (numbers[card.k] ? String(numbers[card.k]) : "") : refsOf(cid).join("·");
        } else if (p === 0 && cid && frame.map.hidden[cid]) {
          badge = `+${frame.map.hidden[cid]}`;
          badgeClass = " more";
        }
        const rect = { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), w: mix(a.w, b.w, t), h: mix(a.h, b.h, t) };
        const name = m?.name ?? "";
        return (
          <div
            key={card.key}
            className="tile-wrap"
            style={{
              transform: `translate3d(${rect.x}px, ${rect.y}px, 0) translate(-50%, -50%)`,
              width: rect.w,
              height: rect.h,
              opacity: fade * (p === 0 && !hit ? 0.22 : 1),
              pointerEvents: fade === 0 ? "none" : undefined,
              zIndex: clone && t === 0 ? 0 : marked ? 6 : inJourney ? 4 : 2,
            }}
            aria-hidden={fade === 0}
          >
            <button
              className={
                "tile " +
                (card.manual ? "manual " : marked ? "chosen " : inJourney && glow > 0.1 ? "lit " : "") +
                (moved ? "moved" : "")
              }
              style={{ fontSize: mix(15 * zoom, 13 * (L?.k ?? 1), t) }}
              title={moved && stepInfo ? `${stepInfo.title} · ${name}` : sub ? `${name} · ${sub}` : name}
              disabled={fade < 0.9 || (p > 0 && p < 1)}
              onClick={() => {
                if (p === 1) {
                  if (inJourney) onStep(card.k);
                } else if (cid) {
                  if (narrow || selected === cid) onOpen(cid);
                  else onSelect(cid);
                }
              }}
            >
              <span className="inside">
                <strong>
                  <Icon />
                  {title}
                </strong>
                {sub && <small>{sub}</small>}
              </span>
              {badge && (
                <sup className={badgeClass} aria-hidden={!glow}>
                  {badge}
                </sup>
              )}
            </button>
            {p === 0 && cid && !clone && (
              <button
                className="tile-manage"
                title="管理"
                aria-label={`管理 ${name}`}
                onClick={(event) => {
                  const box = event.currentTarget.getBoundingClientRect();
                  const host = root.current?.getBoundingClientRect();
                  onManage(cid, { x: box.right - (host?.left ?? 0), y: box.bottom - (host?.top ?? 0) });
                }}
              >
                <Ellipsis size={15} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

import { RouteTrace, RoutePulse } from "./RouteView";
import React, {
  useRef,
  useState,
  useMemo,
  useLayoutEffect,
  useEffect,
} from "react";
import { indexRows, visibleRange } from "./windowing";
import { nodes, lanes, flows, records } from "./model";
import { anchorPoint } from "./diagram.js";
import { Minus, Plus, Scan, CornerUpLeft } from "lucide-react";
const shared = (a, b) =>
  nodes[a].rows.filter((x) => nodes[b].rows.includes(x)).length;
function near(c, others) {
  let best = null,
    rank = -Infinity;
  for (const o of others) {
    const n = shared(c.id, o.id);
    if (!n) continue;
    const score =
      (c.id === o.id ? 10000 : 0) +
      (100 * n) / Math.sqrt(nodes[c.id].rows.length * nodes[o.id].rows.length) -
      Math.hypot(c.x - o.x, c.y - o.y) / 80;
    if (score > rank) {
      rank = score;
      best = o;
    }
  }
  return best;
}
const motion = {
  duration: 890,
  easing: "cubic-bezier(.24,.72,.22,1)",
  fill: "backwards",
};
// 架构图的连线：按原图的端点和中间点画折线，带箭头，支持虚线和双向。
// 待确认的连线用红线画出原始折线，等人在侧栏里接上节点。
function drawDiagram(ctx, l, data, hover, narrowed, theme, scale = 1) {
  // 缩得再小，屏幕上的线也不比 1.25px 细、箭头不比 7px 小；小比例时颜色不打折
  const screen = (w) => Math.max(w, 1.25 / scale);
  const pts = l.points?.length >= 2 ? l.points.slice() : [];
  // 接在生命线上的消息：中间点就是原来的两个端点，只画它们之间的横线
  if (!pts.length && l.stem && l.via?.length >= 2)
    pts.push(...l.via.map(({ x, y }) => ({ x, y })));
  if (!pts.length) {
    const a = data.map.get(l.a),
      b = data.map.get(l.b);
    if (!a || !b || !l.from || !l.to) return;
    pts.push(
      anchorPoint(
        { x: a.x - a.w / 2, y: a.y - a.h / 2, w: a.w, h: a.h },
        l.from,
      ),
      ...(l.via ?? []).map(({ x, y }) => ({ x, y })),
      anchorPoint({ x: b.x - b.w / 2, y: b.y - b.h / 2, w: b.w, h: b.h }, l.to),
    );
  }
  const touched = !!hover && (l.a === hover || l.b === hover);
  const alive = touched || l.selected;
  let stroke, width;
  if (l.unresolved) {
    stroke = "#c2323f";
    width = 1.6;
  } else if (alive) {
    stroke = l.stroke || theme;
    width = 3;
  } else if (hover || narrowed) {
    stroke = "#e2e2eb";
    width = 1.1;
  } else {
    stroke = l.stroke ? l.stroke + (scale < 0.7 ? "e6" : "cc") : theme + "99";
    width = screen(l.width || 1.9);
  }
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.lineWidth = width;
  ctx.strokeStyle = stroke;
  ctx.setLineDash(l.unresolved || l.dashed ? [6, 4] : []);
  ctx.stroke();
  ctx.setLineDash([]);
  const head = (p, q) => {
    const angle = Math.atan2(p.y - q.y, p.x - q.x),
      size = Math.max(9, 7 / scale);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(
      p.x - size * Math.cos(angle - 0.42),
      p.y - size * Math.sin(angle - 0.42),
    );
    ctx.lineTo(
      p.x - size * Math.cos(angle + 0.42),
      p.y - size * Math.sin(angle + 0.42),
    );
    ctx.closePath();
    ctx.fillStyle = stroke;
    ctx.fill();
  };
  const last = pts.length - 1;
  const longEnough = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) > 1;
  if (l.arrow !== false && last && longEnough(pts[last], pts[last - 1]))
    head(pts[last], pts[last - 1]);
  if (l.bidirectional && last && longEnough(pts[0], pts[1]))
    head(pts[0], pts[1]);
}
export function Board({
  data,
  scopeColor,
  tags,
  focus,
  toggle,
  clear,
  rev,
  zoom,
  setZoom,
  onScale,
  view,
  highlight,
  home,
  route,
  selectRoute,
  scope,
  onPick,
  onPickEdge,
  onBlank,
  onDrag,
  onDragStart,
  onDragEnd,
  addRequest,
  linkMode,
  pending,
}) {
  const box = useRef(),
    plane = useRef(),
    prev = useRef(),
    surface = useRef(),
    drag = useRef(),
    grab = useRef(),
    suppress = useRef(false);
  const [[w, h], setSize] = useState([1100, 620]),
    [offset, move] = useState([0, 0]);
  const routing = rev === "3:2";
  const network = rev === "1:3" || rev === "1:4" || rev.startsWith("5:");
  const [over, point] = useState(null);
  const journey = rev === "0:1";
  const large =
    data.cards.length > 100 ||
    data.H > 2400 ||
    (rev === "1:4" && data.H > 1050);
  const width = data.W || 1040;
  // 图稿转来的图：适应画布就是整张图（含页脚、说明）都在画布里，四周留 10px；字和线另外有屏幕上的最小可读尺寸兜底
  const pad = data.diagram ? 20 : 10;
  const fitScale = large
    ? Math.max(0.64, Math.min(1, w / (width + 10)))
    : Math.min(w / (width + pad), h / (data.H + pad), 1.32);
  const floor = data.diagram ? 1 : 0.5;
  const scale = fitScale * zoom;
  // 图稿转来的图拖不离屏：缩放后比画布大就贴边，比画布小就居中
  const room = (span, box) =>
    Math.max(0, (box - span) / 2) - Math.min(0, box - span);
  const settle = (o, sc) =>
    data.diagram
      ? [
          Math.max(Math.min(o[0], room(width * sc, w)), -room(width * sc, w)),
          Math.max(Math.min(o[1], room(data.H * sc, h)), -room(data.H * sc, h)),
        ]
      : o;
  const target = data.map.get(focus[0]);
  const base = large
    ? Math.min(
        0,
        Math.max(h - data.H * scale, h / 2 - (target?.y || 0) * scale),
      )
    : // 图稿转来的图比画布还高时贴着上边（先看到标题和头几条泳道），不居中裁掉两头
      Math.max(0, (h - data.H * scale) / 2);
  const [ox, oy] = settle(offset, scale);
  const left = (w - width * scale) / 2 + ox,
    top = large
      ? Math.min(0, Math.max(Math.min(0, h - data.H * scale), base + oy))
      : base + oy;
  // 比画布还宽时贴着左边（先看到图的起点），不居中裁掉两头
  const origin = Math.max(0, left - ox) + ox;
  const [start, end] = large
    ? visibleRange(top, h, scale, data.H)
    : [0, data.H + 20];
  const slice = useMemo(
    () => (large ? [indexRows(data.cards), indexRows(data.labels)] : null),
    [data, large],
  );
  const cards = useMemo(
    () => (large ? slice[0](start - 60, end + 60) : data.cards),
    [data, slice, start, end],
  );
  const labels = large ? slice[1](start - 40, end + 40) : data.labels;
  const [tip, showTip] = useState(null);
  const timer = useRef();
  function dismiss() {
    clearTimeout(timer.current);
    showTip(null);
  }
  function describe(el, id) {
    dismiss();
    const r = el.getBoundingClientRect();
    const pos = {
      left: Math.max(6, Math.min(r.left, window.innerWidth - 360)),
      ...(r.bottom < window.innerHeight * 0.64
        ? { top: r.bottom + 6 }
        : { bottom: window.innerHeight - r.top + 6 }),
    };
    timer.current = setTimeout(() => showTip({ id, pos }), 320);
  }
  useLayoutEffect(() => {
    dismiss();
    point(null);
    return () => clearTimeout(timer.current);
  }, [data, zoom, offset, tags]);
  const channels = useMemo(() => {
    const mid = data.cards.filter((c) => c.x === 520);
    return mid.flatMap((c, i) => [
      i ? (mid[i - 1].y + c.y) / 2 : c.y - c.h / 2 - 8,
      ...(i === mid.length - 1 ? [c.y + c.h / 2 + 8] : []),
    ]);
  }, [data]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([e]) =>
      setSize([e.contentRect.width, e.contentRect.height]),
    );
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(
    () => move((o) => (grab.current || o[0] || o[1] ? o : [0, 0])),
    [data.diagram ? rev : data, home],
  );
  useLayoutEffect(() => {
    const canvas = surface.current,
      ctx = canvas.getContext("2d");
    const ratio = large ? 1 : 2;
    canvas.width = Math.ceil(width * ratio);
    canvas.height = (end - start) * ratio;
    ctx.scale(ratio, ratio);
    ctx.translate(0, -start);
    for (const l of data.links) {
      if (l.diagram) {
        drawDiagram(
          ctx,
          l,
          data,
          highlight || over,
          focus.length > 0,
          scopeColor,
          scale,
        );
        continue;
      }
      const a = data.map.get(l.a),
        b = data.map.get(l.b);
      const x = a.x + a.w / 2,
        X = b.x - b.w / 2,
        y = a.y,
        Y = b.y;
      if (large && (Math.max(y, Y) + 100 < start || Math.min(y, Y) - 100 > end))
        continue;
      const hover = highlight || over;
      const emphasized = network && hover && (l.a === hover || l.b === hover);
      const light =
        network && hover
          ? !emphasized
          : !l.live && (focus.length || data.searching);
      ctx.beginPath();
      ctx.lineWidth = light ? 1.1 : emphasized ? 3 : l.returning ? 1.6 : 1.9;
      ctx.strokeStyle = light
        ? "#e2e2eb"
        : l.color
          ? l.color + (emphasized || focus.length ? "ee" : "93")
          : l.returning
            ? "#d48529"
            : focus.length
              ? scopeColor
              : scopeColor + "99";
      ctx.setLineDash(
        l.returning || ["事件", "发布", "订阅", "SDK"].includes(l.mode)
          ? [6, 4]
          : [],
      );
      if (l.skip) {
        const center = (y + Y) / 2;
        let lo = 0,
          hi = channels.length;
        while (lo < hi) {
          const m = (lo + hi) >>> 1;
          if (channels[m] < center) lo = m + 1;
          else hi = m;
        }
        const channel =
          lo > 0 &&
          (lo === channels.length ||
            center - channels[lo - 1] < channels[lo] - center)
            ? channels[lo - 1]
            : (channels[lo] ?? center);
        ctx.moveTo(x, y);
        ctx.bezierCurveTo(x + 70, y, X - 420, channel, 388, channel);
        ctx.lineTo(652, channel);
        ctx.bezierCurveTo(X - 35, channel, X - 70, Y, X, Y);
      } else if (l.returning && journey) {
        ctx.moveTo(a.x, y + 44);
        ctx.lineTo(a.x, y + 92);
        ctx.lineTo(b.x, y + 92);
        ctx.lineTo(b.x, Y + 44);
      } else if (l.returning) {
        ctx.moveTo(a.x, y + 45);
        ctx.bezierCurveTo(a.x, y + 87, b.x, y + 87, b.x, y + 45);
      } else if (a.x === b.x) {
        ctx.moveTo(a.x, y + a.h / 2);
        ctx.lineTo(b.x, Y - b.h / 2);
      } else {
        ctx.moveTo(x, y);
        ctx.bezierCurveTo(x + (X - x) * 0.52, y, X - (X - x) * 0.52, Y, X, Y);
      }
      ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      if (l.returning && journey) {
        ctx.moveTo(b.x, Y + 44);
        ctx.lineTo(b.x - 5, Y + 53);
        ctx.lineTo(b.x + 5, Y + 53);
      } else if (a.x === b.x) {
        ctx.moveTo(b.x, Y - b.h / 2);
        ctx.lineTo(b.x - 4, Y - b.h / 2 - 8);
        ctx.lineTo(b.x + 4, Y - b.h / 2 - 8);
      } else if (l.returning) {
        ctx.moveTo(b.x, y + 45);
        ctx.lineTo(b.x - 4, y + 53);
        ctx.lineTo(b.x + 4, y + 53);
      } else {
        ctx.moveTo(X, Y);
        ctx.lineTo(X - 7, Y - 4);
        ctx.lineTo(X - 7, Y + 4);
      }
      ctx.fill();
    }
    // 时序图里从节点垂下的生命线
    for (const s of data.stems ?? []) {
      const c = data.map.get(s.a);
      if (!c) continue;
      const p = anchorPoint(
        { x: c.x - c.w / 2, y: c.y - c.h / 2, w: c.w, h: c.h },
        s,
      );
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(
        p.x +
          (s.side === "left" ? -s.length : s.side === "right" ? s.length : 0),
        p.y +
          (s.side === "top" ? -s.length : s.side === "bottom" ? s.length : 0),
      );
      ctx.lineWidth = Math.max(1.2, 1 / scale);
      ctx.strokeStyle = "#9aaebf";
      ctx.setLineDash(s.dashed ? [4, 4] : []);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }, [data, focus, scopeColor, highlight, over, start, end, channels, scale]);
  useLayoutEffect(() => {
    if (
      large ||
      data.diagram ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      prev.current = null;
      return;
    }
    const current = Array.from(plane.current.querySelectorAll(".node"));
    const old = prev.current;
    const origin = plane.current.getBoundingClientRect();
    const rects = current.map((el, i) => {
      const card = data.cards[i];
      return {
        ...card,
        el,
        rect: {
          left: origin.left + (card.x - card.w / 2) * scale,
          top: origin.top + (card.y - card.h / 2) * scale,
          width: card.w * scale,
          height: card.h * scale,
        },
      };
    });
    prev.current = { data, rects, rev };
    if (!old || ((old.data === data || routing) && rev === old.rev)) return;
    const ghosts = [];
    const transition = old.rev !== rev;
    const options = transition ? motion : { ...motion, duration: 440 };
    const anims = [];
    for (const c of rects) {
      const a = near(c, old.rects);
      const dx = a
        ? a.rect.left + a.rect.width / 2 - c.rect.left - c.rect.width / 2
        : 0;
      const dy = a
        ? a.rect.top + a.rect.height / 2 - c.rect.top - c.rect.height / 2
        : 22;
      const same = a?.id === c.id;
      const from =
        "translate(" +
        dx / scale +
        "px," +
        dy / scale +
        "px) scale(" +
        (a ? Math.min(1.25, a.rect.width / c.rect.width) : 0.65) +
        ")";
      anims.push(
        c.el.animate(
          [
            { transform: from, opacity: same ? 1 : 0 },
            { offset: 0.24, opacity: same ? 1 : 0.55 },
            { transform: "none", opacity: c.hit ? 1 : 0.34 },
          ],
          { ...options, delay: transition ? c.x * 0.14 : 0 },
        ),
      );
    }
    for (const a of old.rects) {
      if (data.map.has(a.id)) continue;
      const b = near(a, rects),
        el = a.el.cloneNode(true);
      el.setAttribute("aria-hidden", "true");
      el.disabled = true;
      const r = a.rect;
      Object.assign(el.style, {
        position: "fixed",
        left: r.left + "px",
        top: r.top + "px",
        width: a.w + "px",
        height: a.h + "px",
        pointerEvents: "none",
        transformOrigin: "top left",
        zIndex: 8,
      });
      document.body.append(el);
      ghosts.push(el);
      const dx = b ? b.rect.left - r.left : 0,
        dy = b ? b.rect.top - r.top : -16;
      anims.push(
        el.animate(
          [
            {
              transform: "scale(" + r.width / a.w + ")",
              opacity: a.hit ? 1 : 0.3,
            },
            {
              transform:
                "translate(" +
                dx +
                "px," +
                dy +
                "px) scale(" +
                (b ? b.rect.width / a.w : 0.4) +
                ")",
              opacity: 0,
            },
          ],
          { ...options, fill: "forwards", duration: options.duration * 0.82 },
        ),
      );
    }
    for (const el of plane.current.querySelectorAll(".fade"))
      anims.push(
        el.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: 340,
          delay: transition ? 550 : 50,
          fill: "backwards",
        }),
      );
    const timeout = setTimeout(() => ghosts.forEach((el) => el.remove()), 1200);
    return () => {
      clearTimeout(timeout);
      ghosts.forEach((el) => el.remove());
      anims.forEach((a) => a.cancel());
    };
  }, [data, rev, w, h, zoom, offset]);
  function magnify(n, event) {
    const next = Math.min(2.6, Math.max(floor, n));
    if (
      (rev === "3:0" || rev === "1:2" || routing) &&
      !large &&
      next !== zoom
    ) {
      const bounds = box.current.getBoundingClientRect();
      const x = event.clientX - bounds.left - w / 2;
      const y = event.clientY - bounds.top - h / 2;
      move([
        x - ((x - offset[0]) * next) / zoom,
        y - ((y - offset[1]) * next) / zoom,
      ]);
    } else if (data.diagram && next !== zoom) {
      // 鼠标（或两指中点）下面那一点在图稿里的位置不动
      const f = frame.current;
      const bounds = box.current.getBoundingClientRect();
      if (event)
        anchor(
          (event.clientX - bounds.left - f.left) / f.scale,
          (event.clientY - bounds.top - f.top) / f.scale,
          fitScale * next,
        );
      else move(settle(offset, fitScale * next));
    }
    setZoom(next);
  }
  // 把图稿里的某一点放到画布正中，并按给定的比例算偏移
  function anchor(px, py, sc) {
    move(
      settle(
        [
          w / 2 - px * sc - Math.max(0, (w - width * sc) / 2),
          h / 2 - py * sc - Math.max(0, (h - data.H * sc) / 2),
        ],
        sc,
      ),
    );
  }
  // 双击 / 双指轻点一张卡片或一个分区：放大到看得清、居中；再点「返回全图」回来
  function zoomTo(r) {
    if (!data.diagram) return;
    const sc = Math.max(
      fitScale,
      Math.min((w - 80) / (r.w + 120), (h - 80) / (r.h + 120), 1.4),
    );
    move(
      settle(
        [
          w / 2 - (r.x + r.w / 2) * sc - Math.max(0, (w - width * sc) / 2),
          h / 2 - (r.y + r.h / 2) * sc - Math.max(0, (h - data.H * sc) / 2),
        ],
        sc,
      ),
    );
    setZoom(sc / fitScale);
  }
  // 双指捏合：两指距离的比例就是缩放，两指中点下面那一点不动
  const pointers = useRef(new Map()),
    pinch = useRef(null),
    tap = useRef(null),
    touched = useRef(0),
    pendingTap = useRef(null),
    zoomedByTap = useRef(false);
  // 触屏上选中晚 280ms：连点两下是在放大，不是选中（侧栏一打开就盖住卡片，第二下就点不到了）；鼠标照常
  const tapSelect = (e, select) => {
    const touch =
      e.nativeEvent?.pointerType === "touch" ||
      performance.now() - touched.current < 400;
    if (!touch) return select();
    if (zoomedByTap.current) {
      zoomedByTap.current = false;
      return;
    }
    clearTimeout(pendingTap.current);
    pendingTap.current = setTimeout(select, 280);
  };
  const rectOf = (el) => ({
    x: el.offsetLeft,
    y: el.offsetTop,
    w: el.offsetWidth,
    h: el.offsetHeight,
  });
  useEffect(() => onScale?.(Math.round(scale * 100)), [scale, onScale]);
  // 架构图：把屏幕坐标换回图稿坐标
  const frame = useRef({});
  frame.current = { left: origin, top, scale, w, h, fitScale };
  // 屏幕上的最小可读字号换算成图稿单位：标题 11.5px、说明 9.5px、连线标签 10px、分区标题 10.5px、说明文字 10px；
  // 缩到 0.3 以下（手机上的全图）就不硬撑（给 0），靠放大看。样式里用 max(原字号, 这个值)
  const least = (px) => (scale >= 0.3 ? px / scale : 0);
  // 字放多大也不撑出卡片 / 说明框：按字数估宽度（中文 1em、其他 0.56em），框宽 ÷ 最长一行
  const em = (t) =>
    [...String(t ?? "")].reduce(
      (sum, ch) => sum + (ch.charCodeAt(0) > 255 ? 1 : 0.56),
      0,
    ) || 1;
  const fitIn = (box, text) =>
    (box - 2) /
    Math.max(
      ...String(text ?? "")
        .split("\n")
        .map(em),
    );
  const minText = {
    "--t-b": least(11.5) + "px",
    "--t-small": least(9.5) + "px",
    "--t-label": least(10) + "px",
    "--t-zone": least(10.5) + "px",
    "--t-note": least(10) + "px",
  };
  const toDiagram = (e) => {
    const r = plane.current.getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  };
  useEffect(() => {
    if (!addRequest || !onBlank) return;
    const f = frame.current;
    onBlank((f.w / 2 - f.left) / f.scale, (f.h / 2 - f.top) / f.scale);
  }, [addRequest]);
  function startGrab(e, id) {
    if (e.button !== 0) return;
    grab.current = {
      id,
      x: e.clientX,
      y: e.clientY,
      x0: e.clientX,
      y0: e.clientY,
      moved: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* 指针已经抬起（合成事件）：忽略 */
    }
  }
  function dragNode(e) {
    const g = grab.current;
    if (!g || pinch.current || !e.currentTarget.hasPointerCapture(e.pointerId))
      return;
    if (!g.moved && Math.hypot(e.clientX - g.x0, e.clientY - g.y0) < 3) return;
    if (!g.moved) {
      g.moved = true;
      onDragStart?.();
    }
    onDrag(g.id, (e.clientX - g.x) / scale, (e.clientY - g.y) / scale);
    g.x = e.clientX;
    g.y = e.clientY;
  }
  function endGrab() {
    if (grab.current?.moved) {
      // 拖完紧接着的点击不算选中
      suppress.current = true;
      onDragEnd?.();
    }
    grab.current = null;
  }
  return (
    <div
      className={
        routing
          ? "board routingBoard"
          : rev === "3:0" || rev === "1:2"
            ? "board deploymentBoard"
            : "board"
      }
      ref={box}
      onPointerDown={(e) => {
        if (e.pointerType === "touch") {
          pointers.current.set(e.pointerId, e);
          if (pointers.current.size === 2) {
            // 第二根手指落下：进入捏合，正在拖的画布停下来
            const [a, b] = [...pointers.current.values()];
            pinch.current = {
              dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
              zoom,
            };
            drag.current = null;
            grab.current = null;
          }
        }
        if (e.target.closest("button")) return;
        if (onPick) {
          const p = toDiagram(e),
            hit = onPick(p.x, p.y);
          if (hit) {
            onPickEdge?.(hit);
            return;
          }
        }
        drag.current = [
          e.clientX - offset[0],
          e.clientY - (top - base),
          e.clientX,
          e.clientY,
        ];
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* 指针已经抬起（合成事件）：忽略 */
        }
      }}
      onPointerMove={(e) => {
        if (pointers.current.has(e.pointerId))
          pointers.current.set(e.pointerId, e);
        const pin = pinch.current;
        if (pin && pointers.current.size >= 2) {
          const [a, b] = [...pointers.current.values()];
          const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
          if (pin.dist > 0)
            magnify((pin.zoom * dist) / pin.dist, {
              clientX: (a.clientX + b.clientX) / 2,
              clientY: (a.clientY + b.clientY) / 2,
            });
          return;
        }
        const d = drag.current;
        if (!d) return;
        if (Math.hypot(e.clientX - d[2], e.clientY - d[3]) > 4) d.moved = true;
        if (d.moved) move(settle([e.clientX - d[0], e.clientY - d[1]], scale));
      }}
      onPointerUp={(e) => {
        const wasPinch = !!pinch.current;
        if (e.pointerType === "touch") pointers.current.delete(e.pointerId);
        if (pointers.current.size < 2) pinch.current = null;
        if (wasPinch) {
          drag.current = null;
          return;
        }
        // 触屏：同一处 320ms 内连点两下 = 双击（卡片、分区放大到它，空白处放大看这一点）
        if (e.pointerType === "touch") {
          touched.current = performance.now();
          if (data.diagram) {
            const now = { t: performance.now(), x: e.clientX, y: e.clientY };
            const last = tap.current;
            tap.current = now;
            if (
              last &&
              now.t - last.t < 320 &&
              Math.hypot(now.x - last.x, now.y - last.y) < 28
            ) {
              tap.current = null;
              // 第一下的选中还没发出去：收回来，这次是放大
              clearTimeout(pendingTap.current);
              zoomedByTap.current = true;
              const el = e.target.closest(".node, .zone");
              if (el && !e.target.closest(".label")) return zoomTo(rectOf(el));
              return magnify(zoom * 1.6, e);
            }
          }
        }
        if (
          e.button === 0 &&
          drag.current &&
          !drag.current.moved &&
          (focus.length || data.match || data.diagram)
        )
          clear();
      }}
      onPointerCancel={(e) => {
        pointers.current.delete(e.pointerId);
        if (pointers.current.size < 2) pinch.current = null;
      }}
      onDoubleClick={(e) => {
        // 触屏的双击上面按指针事件处理过了（放大），这里不再当成加节点
        if (
          !onBlank ||
          e.target.closest("button, .label") ||
          performance.now() - touched.current < 500
        )
          return;
        const p = toDiagram(e);
        onBlank(p.x, p.y);
      }}
      onLostPointerCapture={() => (drag.current = null)}
      onWheel={(e) => {
        if (e.ctrlKey) return;
        if (large && !e.metaKey && !e.altKey) {
          move([
            offset[0] - e.deltaX,
            Math.max(
              Math.min(0, h - data.H * scale),
              Math.min(0, top - e.deltaY),
            ) - base,
          ]);
          return;
        }
        magnify(zoom * Math.exp(-e.deltaY * 0.0015), e);
      }}
    >
      <div
        className={
          "plane " +
          (routing ? "routePlane " : data.W ? "denseDeploy " : "") +
          (scale < 0.82 ? "tight " : "") +
          (journey ? "swim" : "")
        }
        ref={plane}
        style={{
          width,
          height: data.H,
          transform:
            "translate(" + origin + "px," + top + "px) scale(" + scale + ")",
          "--s": scale,
          ...minText,
        }}
      >
        {journey && (
          <>
            <div className="routes fade">
              {flows.map(([name, ids], i) => (
                <button
                  key={i}
                  className={i === route ? "routeOn" : ""}
                  onClick={() => selectRoute(i)}
                >
                  {name.split("与")[0]}
                  {focus.length > 0 &&
                    scope.some((r) => ids.includes(records[r].i)) && <i />}
                </button>
              ))}
            </div>
            <div className="bands fade" />
          </>
        )}
        {data.regions?.map((r, i) => (
          <div
            key={r.className + i}
            className={"fade zone " + r.className}
            style={{
              left: r.x,
              top: r.y,
              width: r.w,
              height: r.h,
              ...(r.stroke
                ? {
                    "--zone-stroke": r.stroke,
                    "--zone-fill": r.fill ?? "transparent",
                  }
                : {}),
            }}
          >
            {r.label ? (
              // 绑定了实体的分区（泳道、代码仓）：标题能点，点了就选中这个实体
              r.focus ? (
                <button
                  className="zoneLabel"
                  aria-label={"选中 " + r.text}
                  title={"选中「" + r.text + "」"}
                  style={{
                    left: r.label.x - r.x,
                    top: r.label.y - r.y,
                    ...(r.label.size
                      ? {
                          fontSize: Math.min(
                            Math.max(
                              r.label.size,
                              parseFloat(minText["--t-zone"]),
                            ),
                            fitIn(r.label.w, r.text),
                          ),
                        }
                      : {}),
                  }}
                  onClick={(e) =>
                    tapSelect(e, () => toggle(r.focus, e.shiftKey))
                  }
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    zoomTo({ x: r.x, y: r.y, w: r.w, h: r.h });
                  }}
                >
                  {r.text}
                </button>
              ) : (
                <span
                  className="zoneLabel"
                  style={{
                    left: r.label.x - r.x,
                    top: r.label.y - r.y,
                    ...(r.label.size
                      ? {
                          fontSize: Math.min(
                            Math.max(
                              r.label.size,
                              parseFloat(minText["--t-zone"]),
                            ),
                            fitIn(r.label.w, r.text),
                          ),
                        }
                      : {}),
                  }}
                >
                  {r.text}
                </span>
              )
            ) : r.focus ? (
              // 没有单独标题框的泳道（生成出来的旅程图）：左上角的标题文字能点
              <button
                className="zoneTitle"
                aria-label={"选中 " + r.text}
                title={"选中「" + r.text + "」"}
                onClick={(e) => tapSelect(e, () => toggle(r.focus, e.shiftKey))}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  zoomTo({ x: r.x, y: r.y, w: r.w, h: r.h });
                }}
              >
                {r.text}
              </button>
            ) : r.action ? (
              <button
                aria-label={"聚焦 " + r.text}
                onClick={(e) => toggle(r.action, e.shiftKey)}
              >
                {r.text}
              </button>
            ) : (
              r.text
            )}
          </div>
        ))}
        <canvas
          ref={surface}
          className="fade"
          style={{ width, top: start, height: end - start }}
        />
        {routing && (
          <>
            <RoutePulse
              key={data.match?.path + ":" + data.match?.method}
              data={data}
            />
            <RouteTrace data={data} />
          </>
        )}
        {labels.map((l) => {
          const Icon = l.wide ? lanes[l.domain][1] : null;
          return (
            <div
              key={l.id ?? l.text}
              className={
                "fade label " +
                (l.note
                  ? l.edge
                    ? "edgeLabel "
                    : "note "
                  : l.wide
                    ? "wide "
                    : l.role
                      ? "role "
                      : "")
              }
              style={{
                left: l.x,
                top: l.y,
                color: l.note
                  ? l.color
                  : l.wide
                    ? lanes[l.domain][2]
                    : undefined,
                ...(l.note
                  ? {
                      width: l.w,
                      fontSize: Math.min(
                        Math.max(l.size, parseFloat(minText["--t-note"])),
                        fitIn(l.w, l.text),
                      ),
                      textAlign: l.align,
                    }
                  : {}),
              }}
              onClick={
                l.edge
                  ? (e) => {
                      e.stopPropagation();
                      onPickEdge?.(l.edge);
                    }
                  : undefined
              }
            >
              {Icon && <Icon size={20} />}
              {l.text}
              {l.num && <small>{l.num}</small>}
            </div>
          );
        })}
        {cards.map((c) => {
          const n = nodes[c.id],
            Card = c.fields ? "div" : "button",
            I = n.icon,
            assigned = tags[n.id] || [],
            long =
              n.name.replace(/[^\x00-\x7f]/g, "xx").length * 9 >
              c.w - (c.small ? 16 : c.compact ? 62 : 86),
            anchor = focus.includes(c.id),
            color = c.color || scopeColor,
            draggable = !c.fields && !!onDrag;
          return (
            <Card
              role={c.fields ? "group" : undefined}
              key={c.id}
              className={
                "node " +
                (data.regions ? "topo " : "") +
                (routing && c.hit && data.searching ? "litRoute " : "") +
                (routing && c.color === "#008575" ? "routeEnd " : "") +
                (c.address ? "address " : "") +
                (c.slim ? "slim " : "") +
                (c.h < 56 ? "short " : "") +
                (long ? "long " : "") +
                (assigned.length ? "tagged " : "") +
                (anchor ? "anchor " : "") +
                ((focus.length || data.searching) && c.hit ? "related " : "") +
                (c.compact ? "compact " : "") +
                (c.small ? "small " : "") +
                (c.journey ? "journey " : "") +
                (draggable ? "diagramNode " : "") +
                (c.dashed ? "dashed " : "") +
                (pending === c.id ? "pending " : "") +
                (draggable && linkMode ? "linkable " : "") +
                (highlight === c.id ? "peek" : "")
              }
              onDoubleClick={
                draggable && data.diagram
                  ? (e) => {
                      e.stopPropagation();
                      zoomTo({
                        x: c.x - c.w / 2,
                        y: c.y - c.h / 2,
                        w: c.w,
                        h: c.h,
                      });
                    }
                  : undefined
              }
              onPointerDown={draggable ? (e) => startGrab(e, c.id) : undefined}
              onPointerMove={draggable ? dragNode : undefined}
              onPointerUp={draggable ? endGrab : undefined}
              onPointerCancel={draggable ? endGrab : undefined}
              onMouseEnter={(e) => {
                if (c.fields) return;
                if (network) point(c.id);
                describe(e.currentTarget, c.id);
              }}
              onFocus={(e) => {
                if (e.currentTarget.matches(":focus-visible"))
                  describe(e.currentTarget, c.id);
              }}
              onBlur={dismiss}
              onMouseLeave={() => {
                point(null);
                dismiss();
              }}
              aria-pressed={c.fields ? undefined : anchor}
              style={{
                "--ink": color,
                "--fit-b":
                  fitIn(c.w - (c.fields ? 4 : 48), c.title || n.name) + "px",
                // 说明一行放得下才放大；放不下就按能放下的大小来，不省略
                "--fit-small":
                  fitIn(
                    c.w - (c.fields ? 4 : 48),
                    c.caption || c.journey || n.sub || "",
                  ) + "px",
                left: c.x - c.w / 2,
                top: c.y - c.h / 2,
                width: c.w,
                height: c.h,
                opacity: c.hit ? 1 : 0.34,
                ...(c.fill ? { "--fill": c.fill } : {}),
              }}
              aria-label={c.title || n.name}
              aria-description={[n.sub, ...assigned].join(" · ")}
              onClick={
                c.fields
                  ? undefined
                  : (e) => {
                      // 刚拖完的那次点击只落位置，不选中
                      if (suppress.current) {
                        suppress.current = false;
                        return;
                      }
                      tapSelect(e, () => toggle(c.id, e.shiftKey));
                    }
              }
            >
              {c.fields ? (
                <span className="stackFields">
                  {c.fields.map((key) => (
                    <button
                      key={key}
                      aria-pressed={focus.includes(key)}
                      onClick={(e) => toggle(key, e.shiftKey)}
                    >
                      {nodes[key].name}
                    </button>
                  ))}
                </span>
              ) : (
                <>
                  <i>
                    <I />
                  </i>
                  <span>
                    <b>{c.title || n.name}</b>
                    <small>
                      {assigned.length > 0 && (
                        <em>
                          {assigned[0]}
                          {assigned.length > 1
                            ? " +" + (assigned.length - 1)
                            : ""}
                        </em>
                      )}
                      {c.caption || c.journey || n.sub}
                    </small>
                  </span>
                </>
              )}
            </Card>
          );
        })}
        {data.links.some((l) => l.returning) && (
          <span className="return fade" style={{ left: 331, top: 490 }}>
            <CornerUpLeft size={13} />
            退回修改
          </span>
        )}
      </div>
      {tip && (
        <div className="nodeTip" role="tooltip" style={tip.pos}>
          <b>{nodes[tip.id].name}</b>
          <small>{nodes[tip.id].sub}</small>
          <strong>{tags[tip.id]?.join(" · ")}</strong>
        </div>
      )}
    </div>
  );
}

import React, { useRef, useState, useLayoutEffect } from "react";
import { nodes, lanes, flows, records } from "./model";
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
export function Board({
  data,
  scopeColor,
  focus,
  toggle,
  rev,
  zoom,
  setZoom,
  view,
  highlight,
  home,
  route,
  selectRoute,
  scope,
}) {
  const box = useRef(),
    plane = useRef(),
    prev = useRef(),
    surface = useRef(),
    drag = useRef();
  const [[w, h], setSize] = useState([1100, 620]),
    [offset, move] = useState([0, 0]);
  const network = rev === "1:3";
  const [over, point] = useState(null);
  const journey = rev === "0:1";
  const scale = Math.min(w / 1050, h / (data.H + 10), 1.32) * zoom;
  const left = (w - 1040 * scale) / 2 + offset[0],
    top = (h - data.H * scale) / 2 + offset[1];
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([e]) =>
      setSize([e.contentRect.width, e.contentRect.height]),
    );
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => move((o) => (o[0] || o[1] ? [0, 0] : o)), [data, home]);
  useLayoutEffect(() => {
    const canvas = surface.current,
      ctx = canvas.getContext("2d");
    canvas.width = 2080;
    canvas.height = (data.H + 20) * 2;
    ctx.scale(2, 2);
    for (const l of data.links) {
      const a = data.map.get(l.a),
        b = data.map.get(l.b);
      const x = a.x + a.w / 2,
        X = b.x - b.w / 2,
        y = a.y,
        Y = b.y;
      const hover = highlight || over;
      const emphasized = network && hover && (l.a === hover || l.b === hover);
      const light = network && hover ? !emphasized : !l.live && focus.length;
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
        const mid = data.cards.filter((c) => c.x === 520);
        const center = (y + Y) / 2;
        const channel = mid.length
          ? mid
              .flatMap((c, i) => [
                i === 0 ? c.y - c.h / 2 - 8 : (mid[i - 1].y + c.y) / 2,
                c === mid.at(-1) ? c.y + c.h / 2 + 8 : 0,
              ])
              .filter((t) => t > 0)
              .sort((a, b) => Math.abs(a - center) - Math.abs(b - center))[0]
          : center;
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
  }, [data, focus, scopeColor, highlight, over]);
  useLayoutEffect(() => {
    const current = Array.from(plane.current.querySelectorAll(".node"));
    const old = prev.current;
    const rects = current.map((el, i) => ({
      ...data.cards[i],
      el,
      rect: el.getBoundingClientRect(),
      clone: el.cloneNode(true),
    }));
    prev.current = { data, rects, rev };
    if (
      !old ||
      (old.data === data && rev === old.rev) ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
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
        el = a.clone;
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
  function magnify(n) {
    setZoom(Math.min(2.6, Math.max(0.5, n)));
  }
  return (
    <div
      className="board"
      ref={box}
      onPointerDown={(e) => {
        if (e.target.closest("button")) return;
        drag.current = [e.clientX - offset[0], e.clientY - offset[1]];
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (drag.current)
          move([e.clientX - drag.current[0], e.clientY - drag.current[1]]);
      }}
      onLostPointerCapture={() => (drag.current = null)}
      onWheel={(e) => {
        if (e.ctrlKey) return;
        magnify(zoom * Math.exp(-e.deltaY * 0.0015));
      }}
    >
      <div
        className={
          "plane " + (scale < 0.82 ? "tight " : "") + (journey ? "swim" : "")
        }
        ref={plane}
        style={{
          width: 1040,
          height: data.H,
          transform:
            "translate(" + left + "px," + top + "px) scale(" + scale + ")",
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
        <canvas
          ref={surface}
          className="fade"
          style={{ width: 1040, height: data.H + 20 }}
        />
        {data.labels.map((l) => {
          const Icon = l.wide ? lanes[l.domain][1] : null;
          return (
            <div
              key={l.text}
              className={
                "fade label " + (l.wide ? "wide" : l.role ? "role" : "")
              }
              style={{
                left: l.x,
                top: l.y,
                color: l.wide ? lanes[l.domain][2] : undefined,
              }}
            >
              {Icon && <Icon size={20} />}
              {l.text}
              {l.num && <small>{l.num}</small>}
            </div>
          );
        })}
        {data.cards.map((c) => {
          const n = nodes[c.id],
            I = n.icon,
            anchor = focus.includes(c.id),
            color = c.color || scopeColor;
          return (
            <button
              key={c.id}
              className={
                "node " +
                (anchor ? "anchor " : "") +
                (focus.length && c.hit ? "related " : "") +
                (c.compact ? "compact " : "") +
                (c.small ? "small " : "") +
                (c.journey ? "journey " : "") +
                (highlight === c.id ? "peek" : "")
              }
              onMouseEnter={() => network && point(c.id)}
              onMouseLeave={() => point(null)}
              aria-pressed={anchor}
              style={{
                "--ink": color,
                left: c.x - c.w / 2,
                top: c.y - c.h / 2,
                width: c.w,
                height: c.h,
                opacity: c.hit ? 1 : 0.34,
              }}
              title={n.name + " · " + n.sub}
              onClick={(e) => toggle(c.id, e.shiftKey)}
            >
              <i>
                <I />
              </i>
              <span>
                <b>{n.name}</b>
                <small>{c.journey || n.sub}</small>
              </span>
            </button>
          );
        })}
        {data.links.some((l) => l.returning) && (
          <span className="return fade" style={{ left: 331, top: 490 }}>
            <CornerUpLeft size={13} />
            退回修改
          </span>
        )}
      </div>
    </div>
  );
}

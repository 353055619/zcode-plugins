import { Summary } from "./Services.jsx";
import React, { useLayoutEffect, useRef, useState } from "react";
import { groups, modules, journeys } from "./journeys";
import {
  ChevronRight,
  ArrowRight,
  UserRound,
  GraduationCap,
  Contact,
  Monitor,
  Layers,
  Link2,
  Route,
} from "lucide-react";
const clamp = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const mix = (a, b, t) => a + (b - a) * t;
const colors = ["#7537ed", "#3565d6", "#138265", "#a45924"];
function wire(ctx, a, b, progress, color, dash = false, bend = false) {
  if (progress <= 0) return;
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const side = Math.sign(dx),
    down = Math.sign(dy);
  let x = a.x,
    y = a.y,
    X = b.x,
    Y = b.y;
  const path = new Path2D();
  if (bend) {
    y += a.h / 2 + 20;
    Y += b.h / 2;
    path.moveTo(x, y - 20);
    path.lineTo(x, y - 8);
    path.quadraticCurveTo(x, y, x - 8, y);
    path.lineTo(X + 10, y);
    path.quadraticCurveTo(X, y, X, y - 10);
    path.lineTo(X, Y);
  } else if (!dy) {
    x += (side * a.w) / 2;
    X -= (side * b.w) / 2;
    path.moveTo(x, y);
    path.lineTo(X, Y);
  } else if (!dx) {
    y += (down * a.h) / 2;
    Y -= (down * b.h) / 2;
    path.moveTo(x, y);
    path.lineTo(X, Y);
  } else {
    x += (side * a.w) / 2;
    Y -= (down * b.h) / 2;
    path.moveTo(x, y);
    path.lineTo(X - side * 10, y);
    path.quadraticCurveTo(X, y, X, y + down * 10);
    path.lineTo(X, Y);
  }
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2;
  ctx.globalAlpha = clamp(progress * 4);
  const length = Math.abs(X - x) + Math.abs(Y - y);
  if (dash) ctx.setLineDash([6, 5]);
  else ctx.setLineDash([length * progress, length + 1]);
  ctx.stroke(path);
  if (progress > 0.85) {
    ctx.translate(X, Y);
    ctx.rotate(dy ? (down * Math.PI) / 2 : side < 0 ? Math.PI : 0);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-8, -4);
    ctx.lineTo(-8, 4);
    ctx.fill();
  }
  ctx.restore();
}
export function Stage({
  journey,
  db,
  matchesFilter,
  p,
  selected,
  setSelected,
  step,
  setStep,
  choose,
  detail,
  filter,
  highlight,
}) {
  const ref = useRef(),
    canvas = useRef();
  const [[w, h], size] = useState([1260, 650]);
  useLayoutEffect(() => {
    const obs = new ResizeObserver(([{ contentRect: r }]) =>
      size([r.width, r.height]),
    );
    obs.observe(ref.current);
    return () => obs.disconnect();
  }, []);
  const j = journeys[journey],
    steps = j.gap ? [...j.steps, j.gap] : j.steps;
  const left = w * 0.676,
    label = left * 0.226,
    row = (h - 42) / 4,
    col = (left - label) / 3;
  const laneName = Math.max(112, w * 0.125),
    cw = (w - laneName) / 5,
    rh = (h - 168) / 3;
  const off = smooth((p - 0.04) / 0.22),
    on = smooth((p - 0.67) / 0.19),
    glow = highlight ? 1 : smooth(p / 0.14);
  const grid = (i) => ({
    x: label + col * ((i % 3) + 0.5),
    y: 42 + row * (Math.floor(i / 3) + 0.5),
    w: col - 14,
    h: Math.min(126, row * 0.78),
  });
  const dest = ([, r, c]) => ({
    x: laneName + cw * (c + 0.5),
    y: 47 + rh * (r + 0.5),
    w: Math.min(190, cw - 34),
    h: Math.min(82, rh * 0.65),
  });
  const boxes = steps.map(dest);
  useLayoutEffect(() => {
    const c = canvas.current,
      dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const ctx = c.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const temp = smooth(p / 0.15) * (1 - smooth((p - 0.2) / 0.18));
    if (temp) {
      ctx.globalAlpha = temp * 0.65;
      ctx.lineWidth = 2;
      ctx.strokeStyle = colors[0];
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      j.steps.forEach(([id], i) => {
        const b = grid(id);
        if (i) ctx.lineTo(b.x, b.y);
        else ctx.moveTo(b.x, b.y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    j.steps
      .slice(1)
      .forEach((s, i) =>
        wire(
          ctx,
          j.gap && i === 4 ? boxes[3] : boxes[i],
          boxes[i + 1],
          clamp((p - 0.71 - i * 0.031) / 0.09),
          i >= 3 ? "#149464" : colors[0],
        ),
      );
    if (j.gap) {
      wire(ctx, boxes[1], boxes.at(-1), on, "#ac8757", true);
      wire(ctx, boxes.at(-1), boxes[3], on, "#ac8757", true);
      wire(ctx, boxes[3], boxes[0], on, "#ed8124", true, true);
    }
  });
  const current = steps[step] || steps[0],
    m = modules[selected],
    Icon = m[2];
  const matches = journeys
    .map((route, i) => ({
      route,
      i,
      refs: route.steps.flatMap(([id], k) => (id === selected ? [k + 1] : [])),
    }))
    .filter((r) => r.refs.length);
  const cards = modules.slice(0, 12).flatMap((_, id) => {
    const list = steps.flatMap(([a], k) => (a === id ? [k] : []));
    return list.length ? list.map((k, i) => [id, k, i]) : [[id, -1, 0]];
  });
  if (j.gap) cards.push([12, steps.length - 1, 0]);
  return (
    <div className="stage" ref={ref}>
      <div
        className="overview"
        style={{ opacity: 1 - off, pointerEvents: p === 0 ? "auto" : "none" }}
        inert={p > 0}
      >
        <div className="legend">
          {highlight
            ? "圆点数字表示旅程步骤，重复出现的模块会标出多个步骤"
            : "4 个业务领域 · 12 个功能模块"}
        </div>
        {groups.map(([title, G], i) => (
          <div
            className={"domain d" + i}
            key={title}
            style={{ top: 42 + row * i, height: row, width: left }}
          >
            <i>
              <G />
            </i>
            {title}
          </div>
        ))}
        <aside key={selected}>
          <div className="heading">
            <i>
              <Icon />
            </i>
            <div>
              <h2>{m[0]}</h2>
              <small>{groups[Math.floor(selected / 3)][0]} / 功能模块</small>
            </div>
          </div>
          <h3>业务能力</h3>
          <p>
            {m[1]}
            {selected === 6 ? "、查询送达状态" : ""}
          </p>
          <p className="muted">{m[3]}</p>
          <Summary
            db={db}
            id={selected}
            open={() => detail(selected, true)}
          />{" "}
          <div className="related">
            <h3>
              关联旅程 <em>{matches.length}</em>
            </h3>
            {matches.map(({ route, i, refs }) => (
              <button
                key={i}
                onClick={() => choose(i, refs[0] - 1)}
                className={i === journey ? "picked" : ""}
              >
                <div>
                  {route.name}
                  <small>
                    第 {refs.join("、")} 步 · {route.steps[refs[0] - 1][3]}
                    {refs.length > 1 ? " 等" : ""}
                  </small>
                </div>
                <ChevronRight size={17} />
              </button>
            ))}
            {!matches.length && <p className="muted">当前示例中暂无关联旅程</p>}
          </div>
          <button className="outlined wide" onClick={() => detail(selected)}>
            查看模块详情 <ArrowRight size={17} />
          </button>
        </aside>
      </div>
      <div
        className="lanes"
        style={{ opacity: on, pointerEvents: p === 1 ? "auto" : "none" }}
        inert={p !== 1}
      >
        <div
          className="matrix"
          style={{
            gridTemplateColumns: laneName + "px repeat(5,1fr)",
            gridTemplateRows: "47px repeat(3,1fr)",
          }}
        >
          <b>角色 / 阶段</b>
          {j.phases.map((title) => (
            <b key={title}>{title}</b>
          ))}
          {j.roles.map((name, r) => {
            const R =
              name === "学生"
                ? GraduationCap
                : name === "教师" || name === "授课教师"
                  ? UserRound
                  : name === "平台"
                    ? Monitor
                    : Contact;
            return (
              <React.Fragment key={name}>
                <div className="role">
                  <i>
                    <R />
                  </i>
                  {name}
                </div>
                {j.phases.map((s) => (
                  <div key={s} />
                ))}
              </React.Fragment>
            );
          })}
        </div>
        <div className="info">
          <div>
            <h2>{current[3]}</h2>
            <small>
              {j.roles[current[1]]} ·{" "}
              {current[0] === 12 ? "可选步骤" : "第 " + (step + 1) + " 步"}
            </small>
          </div>
          <div>
            <b>
              <Route />
              用户动作
            </b>
            <p>{current[4]}</p>
          </div>
          <div>
            <b>
              <Layers />
              业务能力
            </b>
            <p>{modules[current[0]][1]}</p>
          </div>
          <button className="outlined" onClick={() => detail(current[0])}>
            <Link2 size={16} />
            {current[0] === 12 ? "查看缺口" : "模块详情"}
          </button>
        </div>
      </div>
      <canvas ref={canvas} />
      {j.gap && (
        <span
          className="return"
          style={{
            left: boxes[1].x,
            top: boxes[3].y + boxes[3].h / 2 + 20,
            opacity: on,
          }}
        >
          退回修改
        </span>
      )}
      {j.gap && (
        <span
          className="return pass"
          style={{ left: boxes[4].x, top: boxes[3].y, opacity: on }}
        >
          通过
        </span>
      )}
      {cards.map(([id, k, duplicate]) => {
        const active = k >= 0,
          manual = id === 12;
        const [title, desc, I] = modules[id],
          a = manual ? boxes[k] : grid(id),
          b = active ? boxes[k] : a;
        const t = active ? smooth((p - 0.19 - k * 0.024) / 0.47) : 0;
        const fade = manual
          ? on
          : duplicate
            ? smooth((p - 0.21) / 0.09)
            : active
              ? 1
              : 1 - off;
        const marked = p === 1 ? k === step : p === 0 && selected === id;
        const hit = !filter || manual || matchesFilter(id, filter);
        const refs = steps.flatMap(([mid], i) => (mid === id ? [i + 1] : []));
        return (
          <button
            key={id + "-" + duplicate}
            title={t > 0.5 ? steps[k][3] + " · " + title : title}
            aria-hidden={fade === 0}
            disabled={fade < 0.9 || (p > 0 && p < 1)}
            className={
              "tile " +
              (manual
                ? "manual "
                : marked
                  ? "chosen "
                  : active && glow > 0.1
                    ? "lit "
                    : "") +
              (t > 0.5 ? "moved" : "")
            }
            style={{
              pointerEvents: fade === 0 ? "none" : undefined,
              transform:
                "translate3d(" +
                mix(a.x, b.x, t) +
                "px," +
                mix(a.y, b.y, t) +
                "px,0) translate(-50%,-50%)",
              width: mix(a.w, b.w, t),
              height: mix(a.h, b.h, t),
              opacity: fade * (p === 0 && !hit ? 0.22 : 1),
              zIndex: duplicate && t === 0 ? 0 : marked ? 6 : active ? 4 : 2,
              boxShadow:
                active && !manual && p > 0 && p < 1
                  ? "0 10px 28px #5932ac30"
                  : undefined,
            }}
            onClick={() =>
              p === 1
                ? setStep(k)
                : selected === id
                  ? detail(id)
                  : setSelected(id)
            }
          >
            <div className="inside">
              <strong>
                <I />
                {t > 0.5 ? steps[k][3] : title}
              </strong>
              <small>{t > 0.5 ? (manual ? "能力缺口" : title) : desc}</small>
            </div>
            {active && !manual && (
              <sup aria-hidden={!glow} style={{ opacity: glow }}>
                {t > 0.15 ? k + 1 : refs.join("·")}
              </sup>
            )}
          </button>
        );
      })}
    </div>
  );
}

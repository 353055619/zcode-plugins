import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  Search,
  Route,
  ChevronDown,
  ArrowLeft,
  Play,
  Pause,
  RotateCcw,
  ArrowRight,
  X,
  Layers,
  Workflow,
  LayoutGrid,
} from "lucide-react";
import { journeys, modules, groups } from "./journeys";
import { Stage } from "./Stage";
import "./atlas.css";
import { Services } from "./Services.jsx";
import { initialCatalog, storageKey, linked } from "./services";

function Details({ id, close, choose, db, save, tech }) {
  const [tab, setTab] = useState(tech);
  const [edit, setEdit] = useState(null);
  const ref = useRef(),
    m = modules[id],
    Icon = m[2];
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog
      className="detail"
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <article>
        <div className="heading">
          <i>
            <Icon />
          </i>
          <h2>{m[0]}</h2>
          <button aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        {id !== 12 && !edit && (
          <div className="subtabs">
            <button className={!tab ? "on" : ""} onClick={() => setTab(false)}>
              业务详情
            </button>
            <button className={tab ? "on" : ""} onClick={() => setTab(true)}>
              微服务与接口
            </button>
          </div>
        )}
        {tab ? (
          <Services {...{ db, id, save, edit, setEdit }} />
        ) : (
          <>
            <h3>{id === 12 ? "待补齐的能力" : "业务能力 · " + m[1]}</h3>
            <p>{m[3]}</p>
            <h3>关联页面</h3>
            <p>{m[4]}</p>
            <h3>旅程中的使用位置</h3>
            {journeys.flatMap((j, i) =>
              (j.gap ? [...j.steps, j.gap] : j.steps).map(
                ([mid, r, , title], k) =>
                  mid !== id ? null : (
                    <button
                      className="linkrow"
                      key={i + "-" + k}
                      onClick={() => choose(i, k)}
                    >
                      <div>
                        {j.name}
                        <small>
                          {j.roles[r]} · {title}
                        </small>
                      </div>
                      <ArrowRight size={17} />
                    </button>
                  ),
              ),
            )}
            {!journeys.some((j) =>
              [...j.steps, j.gap].some((s) => s?.[0] === id),
            ) && <p>当前示例中暂无关联旅程</p>}
          </>
        )}{" "}
      </article>
    </dialog>
  );
}
export function Atlas() {
  const [journey, setJourney] = useState(0),
    [selected, setSelected] = useState(6),
    [step, setStep] = useState(1),
    [p, setP] = useState(0),
    [running, run] = useState(false),
    [direction, dir] = useState(1),
    [filter, search] = useState(""),
    [modal, show] = useState(null),
    [db, setDb] = useState(() => {
      try {
        return JSON.parse(localStorage.getItem(storageKey)) ?? initialCatalog();
      } catch {
        return initialCatalog();
      }
    }),
    [highlight, light] = useState(false),
    [speed, rate] = useState(1);
  const detail = (id, tech = false) => show(id === null ? null : { id, tech });
  function save(next) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setDb(next);
      return true;
    } catch {
      return false;
    }
  }
  function matches(i, filter) {
    const key = filter.toLowerCase();
    return [
      ...modules[i].slice(0, 2),
      ...modules[i].slice(3),
      ...linked(db, i).flatMap((s) => [
        s.name,
        s.code,
        ...s.apis
          .filter((a) => a.refs.includes(i))
          .map((a) => a.method + " " + a.path),
      ]),
    ].some((label) => label.toLowerCase().includes(key));
  }
  const frame = useRef(),
    position = useRef(0),
    speedRef = useRef(1);
  const update = (v) => {
    position.current = v;
    setP(v);
  };
  const stop = () => {
    cancelAnimationFrame(frame.current);
    run(false);
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  function play(sign = 1, done) {
    stop();
    dir(sign);
    run(true);
    search("");
    light(false);
    let prev;
    function tick(now) {
      const dt = prev ? Math.min(now - prev, 64) : 0;
      prev = now;
      const v = Math.max(
        0,
        Math.min(
          1,
          position.current +
            (sign * dt * speedRef.current) / (sign === 1 ? 3300 : 2400),
        ),
      );
      update(v);
      if (v === (sign === 1 ? 1 : 0)) {
        run(false);
        done?.();
      } else frame.current = requestAnimationFrame(tick);
    }
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      update(sign === 1 ? 1 : 0);
      run(false);
      done?.();
    } else frame.current = requestAnimationFrame(tick);
  }
  function choose(i, k = 0) {
    detail(null);
    if (i === journey && p === 1) {
      setStep(k);
      return;
    }
    const start = () => {
      setJourney(i);
      setStep(k);
      play();
    };
    if (position.current > 0) play(-1, start);
    else start();
  }
  function replay() {
    stop();
    update(0);
    play();
  }

  const back = () => {
    if (p || running) play(-1);
    else light(false);
  };
  return (
    <div className="atlas">
      <header>
        <b className="identity">
          <Layers />
          高校人才
        </b>
        <div className="search">
          <Search size={19} />
          <input
            value={filter}
            placeholder="搜索模块、服务、接口"
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") search("");
            }}
          />
          {filter && (
            <>
              <button onClick={() => search("")}>
                <X size={16} />
              </button>
              <div className="results">
                {journeys.map(
                  (r, i) =>
                    r.name.includes(filter) && (
                      <button
                        key={i}
                        onClick={() => {
                          search("");
                          choose(i);
                        }}
                      >
                        <Route />
                        {r.name}
                      </button>
                    ),
                )}
                {modules.slice(0, 12).map(
                  ([name, cap, I, ...rest], i) =>
                    matches(i, filter) && (
                      <button
                        key={"m" + i}
                        onClick={() => {
                          search("");
                          setSelected(i);
                          if (p > 0) back();
                        }}
                      >
                        <I />
                        {name} · {cap}
                      </button>
                    ),
                )}
                <small>按 Esc 退出搜索</small>
              </div>
            </>
          )}
        </div>
        <div className="picker">
          <select
            aria-label="选择旅程"
            value={journey}
            onChange={(e) => choose(+e.target.value)}
          >
            {journeys.map((r, i) => (
              <option key={i} value={i}>
                {r.name}
              </option>
            ))}
          </select>
          <ChevronDown />
        </div>
        {p === 0 && !running ? (
          <>
            <button
              className={"preview " + (highlight ? "lit" : "")}
              onClick={() => light(!highlight)}
            >
              {highlight ? "清除高亮" : "高亮模块"}
            </button>
            <button className="primary" onClick={() => play()}>
              <Play size={16} />
              演示旅程
            </button>
          </>
        ) : (
          <>
            {" "}
            <div className="tools">
              <button title="从头播放" aria-label="重播" onClick={replay}>
                <RotateCcw />
              </button>
              <button
                title={running ? "暂停" : "播放"}
                aria-label={running ? "暂停" : "播放"}
                onClick={() =>
                  running
                    ? stop()
                    : p === 1
                      ? replay()
                      : play(p === 0 ? 1 : direction)
                }
              >
                {running ? <Pause /> : <Play />}
              </button>
              <input
                aria-label="动画进度"
                type="range"
                min="0"
                max="1000"
                value={Math.round(p * 1000)}
                onChange={(e) => {
                  stop();
                  update(+e.target.value / 1000);
                  dir(1);
                  search("");
                  light(false);
                }}
              />
              <select
                value={speed}
                aria-label="播放速度"
                onChange={(e) => {
                  rate(+e.target.value);
                  speedRef.current = +e.target.value;
                }}
              >
                {[0.5, 1, 1.5, 2].map((v) => (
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
      <div className="body">
        <Stage
          {...{
            journey,
            db,
            matchesFilter: matches,
            selected,
            setSelected,
            step,
            setStep,
            p,
            choose,
            detail,
            filter,
            highlight,
          }}
        />
      </div>
      {modal !== null && (
        <Details
          db={db}
          save={save}
          {...modal}
          close={() => detail(null)}
          choose={choose}
        />
      )}
    </div>
  );
}

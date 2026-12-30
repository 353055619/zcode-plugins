import React from "react";
import { Route, X, CheckCircle2, CircleAlert, ArrowRight } from "lucide-react";
import { nodes } from "./model";
export function RouteBar({
  value,
  method,
  routes,
  match,
  update,
  switchTo,
  env,
}) {
  const sample =
    routes[0].apis.find((a) => a.id === "proof") || routes[0].apis[0];
  return (
    <div className="routeBar">
      <div className="routeInputs">
        <div className="urlField">
          <Route size={18} />
          <select
            aria-label="请求方法"
            value={method}
            onChange={(e) => update(value, e.target.value)}
          >
            {["AUTO", "GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
              <option key={m} value={m}>
                {m === "AUTO" ? "自动" : m}
              </option>
            ))}
          </select>
          <input
            spellCheck={false}
            autoComplete="off"
            aria-label="请求 URL"
            placeholder={"输入 URL 或 API 路径，例如 " + sample.url}
            value={value}
            onChange={(e) => {
              const text = e.target.value;
              const cmd = text.match(/^(GET|POST|PATCH|PUT|DELETE)\s+(.+)/i);
              update(cmd ? cmd[2] : text, cmd ? cmd[1].toUpperCase() : method);
            }}
          />
          {value && (
            <button title="清空 URL" onClick={() => update("", "AUTO")}>
              <X size={17} />
            </button>
          )}
        </div>
        <select
          className="sampleMenu"
          value=""
          aria-label="示例请求"
          onChange={(e) => {
            const a = routes
              .flatMap((r) => r.apis)
              .find((a) => a.id === e.target.value);
            if (a)
              update(
                a.url,
                routes.flatMap((r) => r.apis).filter((b) => b.url === a.url)
                  .length > 1
                  ? a.method
                  : "AUTO",
              );
          }}
        >
          <option value="" disabled>
            示例请求
          </option>
          {routes.map((r) => (
            <optgroup key={r.id} label={nodes[r.id].name}>
              {r.apis.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.method} {a.path} · {nodes[a.id].name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
      <div
        className={
          "routeStatus " + (match ? (match.ok ? "success" : "notice") : "")
        }
        role="status"
      >
        {match ? (
          <>
            {match.ok ? <CheckCircle2 size={15} /> : <CircleAlert size={15} />}
            <b>
              {match.ok ? "已匹配" : match.apis.length ? "待确认" : "未匹配"}
            </b>
            {match.message}
            {match.other && (
              <button onClick={() => switchTo(match.other)}>
                切到 {match.other} <ArrowRight size={13} />
              </button>
            )}
          </>
        ) : (
          <>
            输入地址自动匹配，或
            <button onClick={() => update(sample.url, "AUTO")}>
              试用 {sample.method} {sample.path} <ArrowRight size={14} />
            </button>
          </>
        )}
        <span>{env} · 本地模拟</span>
      </div>
    </div>
  );
}
export function RouteTrace({ data }) {
  const { match, center } = data;
  if (!match?.route) return null;
  const { route: r, forward, target, auth } = match;
  return (
    <section
      className="routeTrace"
      onPointerDown={(e) => e.stopPropagation()}
      style={{ top: center + 84 }}
    >
      <div>
        <strong>路由规则与重写</strong>
        <span>{auth}</span>
      </div>
      <dl>
        {[
          [nodes.proxy.name, match.root + "/**"],
          [nodes[r.gateway].name, forward],
          [nodes[r.id].name, target],
        ].map(([label, value]) => (
          <React.Fragment key={label}>
            <dt>{label}</dt>
            <dd title={value}>{value}</dd>
          </React.Fragment>
        ))}
      </dl>
      <footer>
        {r.service.canary
          ? "灰度流量 " + r.service.canary.percent + "%"
          : "灰度发布 · " + r.service.rollout}
        <span>
          {r.service.ready} / {r.service.replicas} 实例就绪
        </span>
      </footer>
    </section>
  );
}
export function RoutePulse({ data }) {
  if (!data.match) return null;
  return (
    <svg
      className="routePulse"
      width={data.W}
      height={data.H}
      aria-hidden="true"
    >
      {data.links
        .filter((l) => l.live)
        .map((l, i) => {
          const a = data.map.get(l.a),
            b = data.map.get(l.b),
            x = a.x + a.w / 2,
            X = b.x - b.w / 2;
          const d =
            "M" +
            x +
            " " +
            a.y +
            " C" +
            (x + (X - x) * 0.52) +
            " " +
            a.y +
            " " +
            (X - (X - x) * 0.52) +
            " " +
            b.y +
            " " +
            X +
            " " +
            b.y;
          return (
            <g key={l.a + l.b}>
              <path d={d} stroke="#3072dd" strokeWidth={3} fill="none" />
              <circle
                opacity="0"
                r="5.5"
                fill="#205dd4"
                stroke="white"
                strokeWidth="1.6"
              >
                <animateMotion
                  dur="2.8s"
                  begin={i * 0.34 + "s"}
                  path={d}
                  keyTimes="0;0.15;1"
                  keyPoints="0;1;1"
                  calcMode="linear"
                  repeatCount="indefinite"
                />
                <animate
                  attributeName="opacity"
                  values="0;1;1;0;0"
                  keyTimes="0;.02;.12;.16;1"
                  begin={i * 0.34 + "s"}
                  dur="2.8s"
                  repeatCount="indefinite"
                />
              </circle>
            </g>
          );
        })}
    </svg>
  );
}

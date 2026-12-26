import React, { useState, useRef, useEffect } from "react";
import {
  profile,
  envs,
  versions,
  edges,
  graphFor,
  nodes,
  serviceIds,
  deps,
  codes,
  types,
  records,
} from "./model";
import {
  ArrowRight,
  GitCompare,
  Globe,
  Server,
  X,
  ChevronRight,
  Network,
  GitFork,
  ChevronDown,
} from "lucide-react";
export function Environment({ env, switchTo, compare }) {
  return (
    <div className="environments">
      {envs.map((v) => (
        <button
          key={v}
          aria-pressed={v === env}
          onClick={() => switchTo(v)}
          title={profile(v).gateway}
        >
          {v}
        </button>
      ))}
      <button onClick={compare} title="对比环境" aria-label="对比环境">
        <GitCompare />
        <span>对比</span>
      </button>
    </div>
  );
}
export function Comparison({ env, switchTo, initial, close }) {
  const [service, select] = useState(initial ?? "svc1"),
    ref = useRef();
  useEffect(() => {
    ref.current.showModal();
  }, []);
  const id = +service.slice(3);
  const related = envs.map((v) => graphFor(v).filter((e) => e[0] === service));
  const rows = [
    ["学生端", (v) => profile(v).portal],
    ["管理端", (v) => profile(v).admin],
    ["网关", (v) => profile(v).gateway],
    ["集群", (v) => profile(v).cluster],
    ["命名空间", (v) => profile(v).ns],
    ["路由前缀", (v) => versions(id, v).route],
    ["服务地址", (v) => versions(id, v).host],
    ["镜像版本", (v) => versions(id, v).image],
    ["副本数", (v) => versions(id, v).replicas],
    ...[...new Set(related.flat().map((e) => e[1]))].map((key) => [
      nodes[key].name,
      (v, i) => {
        const edge = related[i].find((e) => e[1] === key);
        return !edge
          ? "未关联"
          : edge[2] +
              " · " +
              (deps[key]?.[3 + i] ?? versions(+key.slice(3), v).image);
      },
    ]),
  ];
  return (
    <dialog
      ref={ref}
      className="compare"
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <section>
        <div className="cap">
          <GitCompare />
          环境对比
          <select
            aria-label="对比微服务"
            value={service}
            onChange={(e) => select(e.target.value)}
          >
            {serviceIds.map((id) => (
              <option value={id} key={id}>
                {nodes[id].name}
              </option>
            ))}
          </select>
          <button title="关闭" onClick={close}>
            <X />
          </button>
        </div>
        <p>示例配置 · 下方列出该服务的直接依赖。点击环境名称切换画布。</p>
        <table>
          <thead>
            <tr>
              <th>配置项</th>
              {envs.map((v) => (
                <th key={v}>
                  <button
                    className={v === env ? "live" : ""}
                    onClick={() => {
                      switchTo(v);
                      close();
                    }}
                  >
                    {v}
                    <ArrowRight />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([title, get], j) => {
              const values = envs.map(get);
              return (
                <tr key={title} className={j === 9 ? "cut" : ""}>
                  <th>{title}</th>
                  {values.map((val, i) => (
                    <td
                      key={i}
                      className={
                        (envs[i] === env ? "active " : "") +
                        (val === "未关联" ? "absent" : "")
                      }
                    >
                      {val}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </dialog>
  );
}
export function Context({
  env,
  area,
  tab,
  kind,
  filter,
  compare,
  scope,
  focus,
  change,
}) {
  const p = profile(env);
  const isDep = area === 1 && tab === 3;
  return (
    <div className="infobar">
      {isDep ? (
        <>
          {["all", "mw", "sdk", "ext"].map((k) => (
            <button
              key={k}
              style={{ "--dot": types[k]?.[1] }}
              className={kind === k ? "current" : ""}
              onClick={() => filter(k)}
            >
              {k !== "all" && <i />}
              {types[k]?.[0] || "全部依赖"}
            </button>
          ))}
          <span className="hint">虚线 · 消息或 SDK</span>
        </>
      ) : (
        <button onClick={() => change(1, 3)}>
          <Network />
          服务依赖
        </button>
      )}
      <button
        className="endpoint"
        onClick={compare}
        title={"查看环境对比 · " + p.cluster + " / " + p.ns}
      >
        <Globe />
        {area === 3 && !tab ? p.cluster + " / " + p.ns : p.gateway}
        <ChevronDown />
      </button>
    </div>
  );
}
export function Connections({ anchor, env, compare, choose, scope }) {
  const id = anchor.id;
  const service = serviceIds.includes(id) ? id : null;
  const incoming = edges.filter((e) => e.b === id);
  const outgoing = edges.filter((e) => e.a === id);
  const ver = service && versions(+id.slice(3), env);
  const groups = anchor.kind
    ? [
        ["下游依赖", outgoing, "b"],
        ["上游使用方", incoming, "a"],
      ]
    : [];
  const dict = deps[id];
  const relevant = [...new Set(scope.map((i) => "svc" + records[i].s))];
  return (
    <div className="connection">
      {ver && (
        <>
          <button className="config" onClick={compare}>
            <b>
              {env} · {ver.image} · {ver.replicas} 副本
            </b>
            <code>
              {profile(env).gateway}
              {ver.route}
            </code>
            <code>{ver.host}</code>
            <em>对比三个环境 →</em>
          </button>
        </>
      )}
      {dict && (
        <div className="config">
          <b>
            {types[dict[0]][0]} · {dict[2]}
          </b>
          <code>
            {env} · {dict[3 + profile(env).k]}
          </code>
        </div>
      )}
      {groups.map(
        ([label, items, prop]) =>
          items.length > 0 && (
            <div key={label}>
              <h4>
                {label} · {items.length}
              </h4>
              {items.map((e) => {
                const n = nodes[e[prop]];
                return (
                  <button
                    className="edge"
                    key={n.id}
                    onClick={() => choose(n.id)}
                  >
                    <i style={{ background: types[n.kind][1] }} />
                    {n.name}
                    <em>{e.mode}</em>
                    <ChevronRight />
                  </button>
                );
              })}
            </div>
          ),
      )}
      {!anchor.kind && (
        <>
          <h4>接口所属服务</h4>
          {relevant.map((key) => (
            <button key={key} className="edge" onClick={() => choose(key)}>
              {nodes[key].name}
              <ChevronRight />
            </button>
          ))}
        </>
      )}
    </div>
  );
}

import { DeveloperDetails } from "./DeveloperDetails";
import { Workload } from "./Workload";
import React, { useState, useRef, useEffect } from "react";
import {
  mounts,
  lanes,
  units,
  zones,
  layers,
  unitFor,
  database,
  profile,
  envs,
  versions,
  workload,
  graphFor,
  nodes,
  serviceIds,
  deps,
  types,
  records,
} from "./model";
import {
  ArrowRight,
  Eye,
  EyeOff,
  Copy,
  Check,
  GitCompare,
  Globe,
  Server,
  X,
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
function ResizeHandles({ dialog }) {
  const drag = useRef(null);
  function start(e, side) {
    if (e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      side,
      rect: dialog.current.getBoundingClientRect(),
      x: e.clientX,
      y: e.clientY,
    };
  }
  function resize(e) {
    const d = drag.current;
    if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const { side, rect } = d;
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y;
    const minW = Math.min(500, innerWidth - 24),
      minH = Math.min(270, innerHeight - 24);
    const left = side.includes("w")
      ? Math.max(12, Math.min(rect.right - minW, rect.left + dx))
      : rect.left;
    const top = side.includes("n")
      ? Math.max(12, Math.min(rect.bottom - minH, rect.top + dy))
      : rect.top;
    const right = side.includes("e")
      ? Math.min(innerWidth - 12, Math.max(left + minW, rect.right + dx))
      : rect.right;
    const bottom = side.includes("s")
      ? Math.min(innerHeight - 12, Math.max(top + minH, rect.bottom + dy))
      : rect.bottom;
    const style = dialog.current.style;
    style.setProperty("--x", left + "px");
    style.setProperty("--y", top + "px");
    style.setProperty("--w", right - left + "px");
    style.setProperty("--h", bottom - top + "px");
  }
  return ["n", "s", "e", "w", "nw", "ne", "sw", "se"].map((side) => (
    <span
      key={side}
      aria-hidden="true"
      className={"resizeGrip " + side}
      title="拖动调整大小，双击恢复默认尺寸"
      onPointerDown={(e) => start(e, side)}
      onPointerMove={resize}
      onLostPointerCapture={() => (drag.current = null)}
      onDoubleClick={() => dialog.current.removeAttribute("style")}
    />
  ));
}
export function Comparison({ env, switchTo, initial, close }) {
  const [service, select] = useState(initial ?? "svc1"),
    ref = useRef();
  useEffect(() => {
    ref.current.showModal();
  }, []);
  const gateway = service.startsWith("unit");
  const id = +service.slice(3);
  const run = (v) => workload(service, v);
  const related = envs.map((v) => graphFor(v).filter((e) => e[0] === service));
  const rows = [
    ["学生端", (v) => profile(v).portal],
    ["管理端", (v) => profile(v).admin],
    ["网关", (v) => profile(v).gateway],
    ["集群", (v) => profile(v).cluster],
    ["命名空间", (v) => profile(v).ns],
    ["上下文根", (v) => run(v).contextRoot],
    ["路由前缀", (v) => run(v).route],
    ["服务地址", (v) => run(v).host + ":" + run(v).port],
    ...(gateway ? [] : [["数据库地址", (v) => database(id, v).address]]),
    ["稳定版", (v) => run(v).image],
    ["就绪 / 部署实例", (v) => run(v).ready + " / " + run(v).replicas],
    ["灰度发布", (v) => run(v).rollout],
    ["灰度版本", (v) => run(v).canary?.tag ?? "—"],
    ["每实例上限", (v) => run(v).cpu + " vCPU · " + run(v).memoryMiB + " MiB"],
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
      aria-label="环境对比"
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
            {[...serviceIds, ...units.map((_, i) => "unit" + i)].map((id) => (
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
        <div className="compareBody">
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
        </div>
      </section>
      <ResizeHandles dialog={ref} />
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
  if (area === 3 && tab === 0) return null;
  const p = profile(env);
  const isDep = area === 1 && tab === 3;
  return (
    <div className="infobar">
      {area === 1 && tab === 4 ? (
        <>
          <button onClick={() => change(3, 0)}>
            部署拓扑 <ArrowRight />
          </button>
          {!focus.length ? (
            <select
              aria-label="选择业务域"
              value={kind}
              onChange={(e) => filter(e.target.value)}
            >
              <option value="all">跨门户示例 · 6 页</option>
              {lanes.map(([title], i) => (
                <option key={i} value={"domain" + i}>
                  {title}
                </option>
              ))}
            </select>
          ) : (
            <span className="hint">已聚焦关联页面</span>
          )}
        </>
      ) : isDep ? (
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
      {area === 1 && tab === 4 ? (
        <span className="endpoint mappingHint">逻辑挂载 · 示例路径</span>
      ) : (
        <button
          className="endpoint"
          onClick={compare}
          title={"查看环境对比 · " + p.cluster + " / " + p.ns}
        >
          <Globe />
          {p.gateway}
          <ChevronDown />
        </button>
      )}
    </div>
  );
}
function DatabaseInfo({ s, env, change, area, tab }) {
  const db = database(s, env);
  const [visible, reveal] = useState(false),
    [copied, confirm] = useState("");
  const hide = useRef();
  useEffect(() => {
    const conceal = () => reveal(false);
    window.addEventListener("blur", conceal);
    return () => {
      window.removeEventListener("blur", conceal);
      clearTimeout(hide.current);
    };
  }, []);
  function toggle() {
    clearTimeout(hide.current);
    reveal(!visible);
    if (!visible) hide.current = setTimeout(() => reveal(false), 15000);
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(db.url);
      confirm("已复制");
    } catch {
      confirm("请手动复制下方连接串");
    }
  }
  return (
    <section className="dbInfo">
      <div className="dbHead">
        <b>{db.engine}</b>
        <span>{env} · 模拟</span>
      </div>
      <dl>
        <dt>资源区域</dt>
        <dd>{layers.persistence}</dd>
        <dt>关联服务</dt>
        <dd>{nodes["svc" + s].name}</dd>
        <dt>连接地址</dt>
        <dd>{db.address}</dd>
        <dt>数据库名</dt>
        <dd>{db.name}</dd>
        <dt>
          JDBC 连接串
          <button onClick={copy} aria-label="复制 JDBC 连接串">
            {copied === "已复制" ? <Check size={14} /> : <Copy size={14} />}
            {copied || "复制"}
          </button>
        </dt>
        <dd className="jdbc">{db.url}</dd>
        <dt>应用账号 / 用户名</dt>
        <dd>{db.user}</dd>
        <dt>密码</dt>
        <dd className="secret">
          <span>{visible ? db.password : "••••••••••"}</span>
          <button
            aria-label={visible ? "隐藏示例密码" : "显示示例密码"}
            onClick={toggle}
          >
            {visible ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </dd>
      </dl>
      <small>仅供演示，无法连接真实数据库。密码显示 15 秒后自动隐藏。</small>
      {(area !== 3 || tab !== 0) && (
        <button onClick={() => change(3, 0)}>查看部署拓扑 →</button>
      )}
    </section>
  );
}
export function Placement({
  anchor,
  env,
  change,
  area,
  tab,
  lock,
  compare,
  choose,
}) {
  const id = anchor.id;
  if (
    area === 1 &&
    tab === 2 &&
    (id.startsWith("git:") ||
      id.startsWith("stack:") ||
      anchor.targets ||
      /^(svc|web|unit)\d+$/.test(id))
  )
    return <DeveloperDetails {...{ id, lock, change }} />;
  if (deps[id]) {
    const [type, , description, ...settings] = deps[id];
    return (
      <section className="placement">
        <b>{types[type][0]}</b>
        <p>{description}</p>
        <b>{env} · 当前配置</b>
        <code>{settings[profile(env).k]}</code>
      </section>
    );
  }
  const page = id.match(/^(?:page|b)(\d+)$/);
  const service = id.match(/^(?:pod|db|svc|store)(\d+)$/);
  const u = id.startsWith("unit")
    ? +id.slice(4)
    : service
      ? unitFor(+service[1])
      : -1;
  if (/^(svc|pod|unit)\d+$/.test(id))
    return <Workload {...{ id, env, change, compare, area, tab, choose }} />;
  if (/^db\d+$/.test(id))
    return (
      <DatabaseInfo
        key={id + env + area + tab}
        s={+id.slice(2)}
        {...{ env, change, area, tab }}
      />
    );
  if (page) {
    const i = +page[1],
      m = mounts[i];
    return (
      <section className="placement">
        <b>业务归属</b>
        <p>
          {nodes[m.domain].name} / {nodes["b" + i].name}
        </p>
        <b>应用归属</b>
        <p>
          {nodes[m.owner].name} · {nodes[m.owner].sub.split(" · ")[0]}
        </p>
        <b>挂载位置 · {m.sites.length}</b>
        {m.paths.map((path, j) => (
          <p key={path}>
            {nodes[m.sites[j]].name}
            <code>{path}</code>
          </p>
        ))}
        <button
          onClick={() =>
            area === 1 && tab === 4 ? change(3, 0) : change(1, 4)
          }
        >
          {area === 1 && tab === 4 ? "查看部署拓扑" : "查看页面挂载"} →
        </button>
      </section>
    );
  }
  if (u >= 0) {
    const unit = units[u];
    return (
      <section className="placement">
        <b>
          APP ID · {unit.id} / {zones[unit.zone]}
        </b>
        <p>
          {unit.name} · {env} · {unit.services.length} 个微服务
        </p>
        {service && <code>{versions(+service[1], env).host}</code>}
        {area === 3 && !tab ? (
          <button onClick={() => change(1, 3)}>查看服务依赖 →</button>
        ) : (
          <button onClick={() => change(3, 0)}>查看部署拓扑 →</button>
        )}
      </section>
    );
  }
  if (id.startsWith("site") || id.startsWith("owner"))
    return (
      <section className="placement">
        <b>关联页面</b>
        {mounts
          .filter((m) => m.sites.includes(id) || m.owner === id)
          .map((m) => (
            <button key={m.page} onClick={() => lock(m.page)}>
              {nodes[m.page].name} →
            </button>
          ))}
      </section>
    );
  return null;
}

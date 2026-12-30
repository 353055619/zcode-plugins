import React from "react";
import { Container, GitCompare, ChevronRight } from "lucide-react";
import { workload, profile, units, zones, unitFor } from "./model";

export function Workload({ id, env, change, compare, area, tab, choose }) {
  const gateway = id.startsWith("unit");
  const index = +id.match(/\d+$/)[0];
  const unit = units[gateway ? index : unitFor(index)];
  const v = workload(id, env);
  const gray = v.canary,
    stable = v.replicas - (gray?.replicas ?? 0);
  const state =
    v.replicas === 0
      ? "已停用"
      : v.ready === v.replicas
        ? "全部就绪"
        : v.ready === 0
          ? "全部未就绪"
          : "部分未就绪";
  const deployed = area === 3 && tab === 0;
  return (
    <section className="workload">
      <div className="workTitle">
        <Container size={17} />
        Docker <span>{env} · 模拟</span>
      </div>
      <div className="workPlacement">
        APP ID · {unit.id}　{zones[unit.zone]}
        {gateway && (
          <div>
            {unit.name} · {unit.services.length} 个微服务
          </div>
        )}
      </div>
      <div className="workFacts">
        <div>
          上下文根<strong>{v.contextRoot}</strong>
        </div>
        <div>
          容器端口<strong>{v.port}</strong>
        </div>
        <div>
          就绪 / 部署
          <strong className={v.ready === v.replicas ? "ok" : "warn"}>
            {v.ready} / {v.replicas}
          </strong>
        </div>
        <div>
          灰度发布
          <strong className={gray ? "activeRoll" : ""}>
            {gray
              ? "灰度中 · " + gray.percent + "%"
              : v.canarySupported
                ? "支持 · 未启用"
                : "不支持"}
          </strong>
        </div>
      </div>
      <div className="release">
        <p>
          <span>稳定版</span>
          <code>{v.image}</code>
          <b>{stable} 实例</b>
        </p>
        {gray && (
          <>
            <p>
              <span>灰度版</span>
              <code>{gray.tag}</code>
              <b>{gray.replicas} 实例</b>
            </p>
            <div
              className="traffic"
              aria-label={"灰度流量 " + gray.percent + "%"}
            >
              <div style={{ width: gray.percent + "%" }} />
            </div>
            <div className="split">
              稳定流量 {100 - gray.percent}%
              <span>灰度流量 {gray.percent}%</span>
            </div>
          </>
        )}
      </div>
      <details>
        <summary>部署实例 · {state}</summary>
        <div className="instanceList">
          {Array.from({ length: v.replicas }, (_, i) => (
            <div key={i}>
              <b>
                {v.code}-{String(i + 1).padStart(2, "0")}
              </b>
              <small>
                {i < stable ? v.image : gray.tag} ·{" "}
                {i < stable ? "稳定版" : "灰度版"}
              </small>
              <span className={i < v.ready ? "ok" : "warn"}>
                {i < v.ready ? "就绪" : "未就绪"}
              </span>
            </div>
          ))}
          {!v.replicas && <small>当前环境未部署实例</small>}
        </div>
      </details>
      <details>
        <summary>镜像与资源限制</summary>
        <dl>
          <dt>稳定版镜像</dt>
          <dd>
            {v.repository}:{v.image}
          </dd>
          {gray && (
            <>
              <dt>灰度版镜像</dt>
              <dd>
                {v.repository}:{gray.tag}
              </dd>
            </>
          )}
          <dt>每实例上限</dt>
          <dd>
            {v.cpu} vCPU · {v.memoryMiB} MiB
          </dd>
          <dt>集群 / 命名空间</dt>
          <dd>
            {v.cluster} / {v.ns}
          </dd>
        </dl>
      </details>
      <details>
        <summary>访问路径与健康检查</summary>
        <dl>
          <dt>网关路由</dt>
          <dd>
            {profile(env).gateway}
            {v.route}
          </dd>
          <dt>内部服务地址</dt>
          <dd>
            http://{v.host}:{v.port}
            {v.contextRoot}
          </dd>
          <dt>健康检查</dt>
          <dd>GET {v.health}</dd>
        </dl>
      </details>
      <div className="workActions">
        <button onClick={compare}>
          <GitCompare size={14} />
          环境对比
        </button>
        {deployed ? (
          <button
            onClick={() => (gateway ? change(1, 3) : choose("svc" + index))}
          >
            服务依赖
            <ChevronRight size={14} />
          </button>
        ) : (
          <button onClick={() => change(3, 0)}>
            部署拓扑
            <ChevronRight size={14} />
          </button>
        )}
      </div>
    </section>
  );
}

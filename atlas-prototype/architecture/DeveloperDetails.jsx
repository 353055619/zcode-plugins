import React from "react";
import { nodes, modules, repos, stackFields } from "./model.js";
import { members } from "./developer.js";
export function DeveloperDetails({ id, lock, change }) {
  const m = modules.get(id),
    repo = repos.get(m?.repo ?? id);
  const stack =
    m?.profile ??
    (id.startsWith("stack:") ? modules.get(id.slice(6)).profile : null);
  const ids = members(id);
  const component = nodes[id].targets;
  const repoCount = new Set(ids.map((k) => modules.get(k).repo)).size;
  return (
    <section className="placement devInfo">
      {repo && (
        <>
          <b>代码仓库</b>
          {m && <button onClick={() => lock(repo.id)}>{repo.name} →</button>}
          <code>{repo.url}</code>
          <p>分支 · {repo.branch}</p>
          {m && (
            <>
              <b>模块目录</b>
              <code>{m.path}</code>
            </>
          )}
        </>
      )}
      {stack && (
        <>
          <b>技术栈</b>
          <dl>
            {stackFields(stack).map((v, i) => (
              <div key={i}>
                <dt>{["开发语言", "运行时", "框架", "构建工具"][i]}</dt>
                <dd>
                  {m ? (
                    <button
                      className="devField"
                      onClick={() => lock(m.components[i])}
                    >
                      {v}
                    </button>
                  ) : (
                    v
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {m ? (
        <>
          {!id.startsWith("web") && (
            <button onClick={() => change(3, 0)}>查看部署拓扑 →</button>
          )}
          <button onClick={() => lock("stack:" + id)}>查看相同技术栈 →</button>
        </>
      ) : (
        <>
          <b>
            {component
              ? `直接使用 · ${ids.length} 个${ids.every((k) => k.startsWith("web")) ? "前端应用" : "服务"} · ${repoCount} 个仓库`
              : (repo ? "仓内模块" : "使用此技术栈的模块") + " · " + ids.length}
          </b>
          {ids.map((k) => (
            <button key={k} onClick={() => lock(k)}>
              {nodes[k].name} →
              <code>
                {repo
                  ? modules.get(k).path
                  : repos.get(modules.get(k).repo).name}
              </code>
            </button>
          ))}
        </>
      )}
      <small>仓库与技术栈均为示例配置</small>
    </section>
  );
}

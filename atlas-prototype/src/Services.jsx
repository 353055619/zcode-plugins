import React, { useState } from "react";
import {
  Plus,
  Server,
  Link2Off,
  Pencil,
  ChevronRight,
  Download,
  ArrowLeft,
  Link2,
} from "lucide-react";
import { modules } from "./journeys";
import { linked, endpoints, stats, localDay } from "./services";
import "./services.css";

export function Summary({ db, id, open }) {
  const list = endpoints(db, id),
    s = stats(list, localDay());
  return (
    <button className="metrics" onClick={open}>
      <span>
        微服务<b>{linked(db, id).length}</b>
      </span>
      <span>
        关联接口<b>{list.length}</b>
      </span>
      <span>
        今日请求{s.sample ? " · 示例" : ""}
        <b>{s.total}</b>
      </span>
      <ChevronRight size={17} />
    </button>
  );
}
const names = (refs) => refs.map((i) => modules[i][0]).join("、");
export function Services({ db, id, save, edit, setEdit }) {
  const [date, day] = useState(localDay()),
    [error, warn] = useState("");
  const services = linked(db, id),
    apis = endpoints(db, id),
    s = stats(apis, date);
  const other = db.filter((s) => !s.links.includes(id));
  const start = (v) => {
    warn("");
    setEdit(v);
  };
  const commit = (next) => {
    if (!save(next)) {
      warn("浏览器无法写入本地存储，请检查可用空间和权限。");
      return;
    }
    start(null);
  };
  const change = (service) =>
    commit(db.map((x) => (x.id === service.id ? service : x)));
  const changeApi = (service, api) =>
    change({
      ...service,
      apis: service.apis.map((x) => (x.id === api.id ? api : x)),
    });
  const service = edit?.service,
    api = edit?.api;
  function submit(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    if (edit.type === "unlink") {
      change({
        ...service,
        links: service.links.filter((i) => i !== id),
        apis: service.apis.map((a) => ({
          ...a,
          refs: a.refs.filter((i) => i !== id),
        })),
      });
    } else if (edit.type === "service") {
      const name = data.name.trim(),
        code = data.code.trim();
      if (!name || !code) return warn("请填写服务名称和标识。");
      if (
        db.some(
          (s) =>
            s.id !== service?.id && s.code.toLowerCase() === code.toLowerCase(),
        )
      )
        return warn("该服务标识已存在，请直接关联已有服务。");
      if (service) change({ ...service, name, code });
      else
        commit([
          ...db,
          { name, code, id: crypto.randomUUID(), links: [id], apis: [] },
        ]);
    } else {
      const path = data.path.trim(),
        method = data.method;
      if (!/^\/[^\s]*$/.test(path))
        return warn("接口路径必须以 / 开头且不含空格。");
      if (
        service.apis.some(
          (a) => a.id !== api?.id && a.path === path && a.method === method,
        )
      )
        return warn("该接口已存在，请在服务下关联或编辑它。");
      const days = { ...api?.days };
      if (data.count !== "") {
        const count = Number(data.count);
        if (!Number.isSafeInteger(count) || count < 0)
          return warn("请求量需要填写非负整数。");
        if (
          days[date]?.count !== count ||
          (days[date]?.sample && data.confirmed)
        )
          days[date] = { count, sample: false };
      } else if (days[date]) delete days[date];
      const next = { method, path, days };
      if (api) changeApi(service, { ...api, ...next });
      else
        change({
          ...service,
          apis: [
            ...service.apis,
            { ...next, id: crypto.randomUUID(), refs: [id] },
          ],
        });
    }
  }
  if (edit)
    return (
      <div className="services">
        <button className="back" onClick={() => start(null)}>
          <ArrowLeft size={16} />
          返回微服务
        </button>
        {edit.type === "link" ? (
          <>
            <h3>关联已有微服务</h3>
            <p>选择服务后，勾选当前模块使用的接口。</p>
            {other.map((s) => (
              <button
                className="catalogRow"
                key={s.id}
                onClick={() => change({ ...s, links: [...s.links, id] })}
              >
                <Server size={19} />
                <span>
                  {s.name}
                  <small>
                    {s.code} · {s.apis.length} 个接口
                  </small>
                </span>
                <Plus size={18} />
              </button>
            ))}
            {!other.length && <p>所有服务均已关联。</p>}
            <button
              className="outlined"
              onClick={() => start({ type: "service" })}
            >
              <Plus size={16} />
              新建微服务
            </button>
          </>
        ) : (
          <form onSubmit={submit}>
            {edit.type === "unlink" ? (
              <>
                <h3>解除与「{service.name}」的关联？</h3>
                <p>
                  此模块将同时解除该服务下的接口关联。服务记录、历史请求量及其他模块的关联将保留。
                </p>
              </>
            ) : edit.type === "service" ? (
              <>
                <h3>{service ? "编辑" : "新建并关联"}微服务</h3>
                <label>
                  服务名称
                  <input
                    required
                    maxLength={45}
                    defaultValue={service?.name}
                    name="name"
                    placeholder="例如，消息服务"
                  />
                </label>
                <label>
                  服务标识
                  <input
                    required
                    maxLength={90}
                    name="code"
                    defaultValue={service?.code}
                    placeholder="message-service"
                    pattern="[a-zA-Z0-9._-]+"
                  />
                </label>
                {service && <p>服务信息会同步更新到{names(service.links)}。</p>}
              </>
            ) : (
              <>
                <h3>
                  {api ? "编辑" : "新增"}接口 · {service.name}
                </h3>
                <div className="fields">
                  <label>
                    请求方法
                    <select name="method" defaultValue={api?.method}>
                      {[
                        "GET",
                        "POST",
                        "PUT",
                        "PATCH",
                        "DELETE",
                        "HEAD",
                        "OPTIONS",
                      ].map((m) => (
                        <option key={m}>{m}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    接口路径
                    <input
                      name="path"
                      required
                      defaultValue={api?.path}
                      placeholder="/messages/send"
                    />
                  </label>
                </div>
                <div className="fields">
                  <label>
                    统计日期
                    <input
                      type="date"
                      required
                      value={date}
                      onChange={(e) => day(e.target.value)}
                      max={localDay()}
                    />
                  </label>
                  <label>
                    当日请求量（次）
                    <input
                      key={date}
                      type="number"
                      name="count"
                      min="0"
                      step="1"
                      placeholder="未记录"
                      defaultValue={api?.days[date]?.count ?? ""}
                    />
                  </label>
                </div>
                {api?.days[date]?.sample && (
                  <label className="check">
                    <input name="confirmed" type="checkbox" />
                    将当前示例值确认为手工记录
                  </label>
                )}
                <p>
                  仅更新所选日期，留空清除当天记录。请求量为接口全天总计，修改后所有关联模块同步更新。
                </p>
                {api && <p>关联模块 · {names(api.refs)}</p>}
              </>
            )}
            <footer>
              <button type="button" onClick={() => start(null)}>
                取消
              </button>
              <button className="primary">
                {edit.type === "unlink" ? "确认解除" : "保存"}
              </button>
            </footer>
          </form>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    );
  return (
    <div className="services">
      <div className="bar">
        <input
          aria-label="统计日期"
          type="date"
          value={date}
          max={localDay()}
          onChange={(e) => {
            if (e.target.value && e.target.value <= localDay())
              day(e.target.value);
          }}
        />
        <a
          href={
            "data:application/json;charset=utf-8," +
            encodeURIComponent(
              JSON.stringify(
                {
                  modules: modules.slice(0, 12).map((m) => m[0]),
                  services: db,
                },
                null,
                2,
              ),
            )
          }
          download="services.json"
          title="导出所有服务和访问记录"
        >
          <Download size={16} /> 导出
        </a>
        <button className="outlined" onClick={() => start({ type: "link" })}>
          <Link2 size={16} />
          关联微服务
        </button>
      </div>
      <div className="totals">
        <span>
          微服务 <b>{services.length}</b>
        </span>
        <span>
          关联接口 <b>{apis.length}</b>
        </span>
        <span>
          当日请求量 <b>{s.total}</b>
        </span>
      </div>
      <p>
        {s.sample ? "含示例数据 · " : ""}已记录 {s.covered}/{apis.length}{" "}
        个接口。共享接口按全部调用方统计，跨模块汇总需去重。
      </p>
      {error && <p role="alert">{error}</p>}
      {!services.length && <p>还没有微服务，请先关联或新建服务。</p>}
      {services.map((s) => (
        <section key={s.id}>
          <div className="bar">
            <Server size={18} />
            <b>{s.name}</b>
            <button
              title="编辑微服务"
              onClick={() => start({ type: "service", service: s })}
            >
              <Pencil size={15} />
            </button>
            <button
              className="push"
              onClick={() => start({ type: "api", service: s })}
            >
              <Plus size={16} />
              新增接口
            </button>
            <button
              title="解除服务关联"
              onClick={() => start({ type: "unlink", service: s })}
            >
              <Link2Off size={16} />
            </button>
          </div>
          <small>
            {s.code} · {names(s.links)}
          </small>
          {s.apis.length > 0 ? (
            <>
              <div className="api caption">
                <span>关联</span>
                <span>方法 / 路径</span>
                <span>请求量（次）</span>
              </div>
              {s.apis.map((a) => (
                <div className="api" key={a.id}>
                  <input
                    aria-label={"关联 " + a.method + " " + a.path}
                    type="checkbox"
                    checked={a.refs.includes(id)}
                    onChange={(e) =>
                      changeApi(s, {
                        ...a,
                        refs: e.target.checked
                          ? [...a.refs, id]
                          : a.refs.filter((i) => i !== id),
                      })
                    }
                  />
                  <button
                    onClick={() => start({ type: "api", service: s, api: a })}
                  >
                    <em>{a.method}</em>
                    <code>{a.path}</code>
                  </button>
                  <span>
                    {a.days[date]?.count.toLocaleString("en-US") ?? "—"}
                  </span>
                  <button
                    title="编辑接口和访问量"
                    aria-label={"编辑 " + a.method + " " + a.path}
                    onClick={() => start({ type: "api", service: s, api: a })}
                  >
                    <Pencil size={15} />
                  </button>
                </div>
              ))}
            </>
          ) : (
            <p>暂无接口，点击「新增接口」开始记录。</p>
          )}
        </section>
      ))}
      <p>变更保存在当前浏览器中。勾选接口即关联，取消勾选保留历史数据。</p>
    </div>
  );
}

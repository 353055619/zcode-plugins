import { ArrowLeft, ChevronRight, Link2, Link2Off, Pencil, Plus, Server } from "lucide-react";
import { useState } from "react";
import { formatCount } from "../shared/dates.ts";
import { createEndpoint, createService } from "../shared/model.ts";
import type { Op } from "../shared/ops.ts";
import { endpointImpact, type Impact } from "../shared/selectors.ts";
import { ENDPOINT_PATH } from "../shared/validate.ts";
import type { AtlasState, Endpoint, HttpMethod, Id, Service } from "../shared/types.ts";
import { dateLabel, statsLabel } from "./Metrics.tsx";
import type { AtlasStore } from "./useAtlas.ts";

const METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

type Edit =
  | { type: "link" }
  | { type: "unlink"; service: Service }
  | { type: "service"; service: Service | null }
  | { type: "api"; service: Service; api: Endpoint | null };

interface Props {
  store: AtlasStore;
  /** 参与统计的模块范围；领域层面会传入全部下级。 */
  scope: Id[];
  /** 当前用来编辑勾选状态的模块；为空表示只读（领域层面）。 */
  editId: Id | null;
  date: string;
  today: string;
  /** 打开后直接查看这个接口的影响范围。 */
  focus?: Id;
  onDate(date: string): void;
  onLocate(journeyId: Id, stepIndex: number): void;
  onOpenModule(id: Id): void;
}

const record = (state: AtlasState, endpoint: Endpoint, date: string) => state.traffic[endpoint.id]?.[date];
const names = (state: AtlasState, ids: Id[]) => ids.flatMap((id) => state.modules.filter((m) => m.id === id).map((m) => m.name)).join("、");

/** 请求量单元格：区分 0、未记录和示例值。 */
function Count({ state, endpoint, date }: { state: AtlasState; endpoint: Endpoint; date: string }) {
  const entry = record(state, endpoint, date);
  if (!entry) return <span className="count none">未记录</span>;
  return (
    <span className="count" title={entry.sample ? "示例值，不是手工记录" : "手工记录"}>
      {formatCount(entry.count)}
      {entry.sample && <em>示例</em>}
    </span>
  );
}

/**
 * 微服务与接口：关联服务、勾选本模块实际使用的接口、维护接口和每日请求量，并从接口反查业务影响。
 * 请求量是接口的全天总计，包含所有调用方；改一次，所有关联模块同步。
 */
export function Services({ store, scope, editId, date, today, focus, onDate, onLocate, onOpenModule }: Props) {
  const state = store.state;
  const [edit, setEdit] = useState<Edit | null>(null);
  const [impact, setImpact] = useState<Id | null>(focus ?? null);
  const [error, setError] = useState("");
  if (!state) return null;
  const readOnly = editId === null;

  const linked = state.services.filter((s) => s.moduleIds.some((id) => scope.includes(id)));
  const endpoints = state.endpoints.filter((e) => e.moduleIds.some((id) => scope.includes(id)) && linked.some((s) => s.id === e.serviceId));
  const recorded = endpoints.filter((e) => record(state, e, date));
  const total = recorded.reduce((sum, e) => sum + (record(state, e, date)?.count ?? 0), 0);
  const sample = recorded.some((e) => record(state, e, date)?.sample);
  const others = state.services.filter((s) => !s.moduleIds.includes(editId ?? ""));
  const current: Impact | null = impact ? endpointImpact(state, impact) : null;

  const change = async (op: Op, summary: string): Promise<boolean> => {
    setError("");
    const ok = await store.commit(op, summary);
    if (ok) setEdit(null);
    return ok;
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!edit || edit.type === "link") return;
    const data = Object.fromEntries(new FormData(event.currentTarget));
    const text = (key: string) => String(data[key] ?? "").trim();

    if (edit.type === "unlink") {
      const service = edit.service;
      await change({ type: "service.link", serviceId: service.id, moduleId: editId ?? "", linked: false }, `解除「${service.name}」的关联`);
      return;
    }
    if (edit.type === "service") {
      const name = text("name");
      const code = text("code");
      if (!name || !code) return setError("请填写服务名称和标识。");
      await change(
        {
          type: "service.save",
          service: createService({
            id: edit.service?.id,
            name,
            code,
            repo: text("repo"),
            moduleIds: edit.service?.moduleIds ?? (editId ? [editId] : []),
          }),
        },
        edit.service ? `修改服务「${name}」` : `新建并关联服务「${name}」`,
      );
      return;
    }

    /* 接口 */
    const service = edit.service;
    const api = edit.api;
    const method = text("method") as HttpMethod;
    const path = text("path");
    if (!ENDPOINT_PATH.test(path)) return setError("接口路径必须以 / 开头且不含空格。");
    const duplicate = state.endpoints.find((e) => e.serviceId === service.id && e.id !== api?.id && e.method === method && e.path === path);
    if (duplicate) return setError(`该服务下已有相同的接口 ${method} ${path}，请直接勾选或编辑它。`);
    const countText = text("count");
    if (countText && !/^\d+$/.test(countText)) return setError("请求量需要填写非负整数。");
    if (countText && date > today) return setError("不能记录未来日期的请求量。");
    const next: Endpoint = api
      ? { ...api, method, path, description: text("description"), doc: text("doc") }
      : createEndpoint({ serviceId: service.id, method, path, description: text("description"), doc: text("doc"), moduleIds: editId ? [editId] : [] });
    if (!(await change({ type: "endpoint.save", endpoint: next }, api ? `修改接口 ${method} ${path}` : `新增接口 ${method} ${path}`))) return;

    // 请求量：只动所选日期。示例值原样重填且未勾选「确认」时保持示例，其余一律记为手工记录。
    const before = api ? record(state, api, date) : undefined;
    if (countText) {
      const count = Number(countText);
      const keepSample = Boolean(before?.sample) && before?.count === count && !data.confirmed;
      if (!keepSample) await change({ type: "traffic.set", endpointId: next.id, date, count }, `记录 ${method} ${path} 在 ${date} 的请求量`);
    } else if (before) {
      await change({ type: "traffic.set", endpointId: next.id, date, count: null }, `清除 ${method} ${path} 在 ${date} 的请求量`);
    }
  };

  if (current) {
    const service = state.services.find((s) => s.id === current.endpoint.serviceId) ?? null;
    return (
      <div className="services">
        <button className="back" onClick={() => setImpact(null)}>
          <ArrowLeft size={16} />
          返回接口列表
        </button>
        <div className="bar">
          <em>{current.endpoint.method}</em>
          <code className="big">{current.endpoint.path}</code>
          {service && !readOnly && (
            <button
              className="icon"
              title="编辑接口"
              aria-label="编辑接口"
              onClick={() => {
                setImpact(null);
                setEdit({ type: "api", service, api: current.endpoint });
              }}
            >
              <Pencil size={15} />
            </button>
          )}
        </div>
        <p className="muted wrap">
          {service ? `${service.name} · ${service.code}` : "所属服务已不存在"}
          {current.endpoint.description ? ` · ${current.endpoint.description}` : ""}
        </p>
        <ImpactView state={state} impact={current} onLocate={onLocate} onOpenModule={onOpenModule} />
      </div>
    );
  }

  return (
    <div className="services">
      {edit && (
        <>
          <button
            className="back"
            onClick={() => {
              setError("");
              setEdit(null);
            }}
          >
            <ArrowLeft size={16} />
            返回微服务
          </button>
          {edit.type === "link" && (
            <>
              <h3>关联已有微服务</h3>
              <p>关联后不会自动算入它的接口，请在列表里单独勾选本模块实际使用的接口。</p>
              {others.map((s) => (
                <button className="catalogRow" key={s.id} onClick={() => void change({ type: "service.link", serviceId: s.id, moduleId: editId ?? "", linked: true }, `关联服务「${s.name}」`)}>
                  <Server size={19} />
                  <span>
                    {s.name}
                    <small>
                      {s.code} · {s.moduleIds.length} 个模块 · {state.endpoints.filter((e) => e.serviceId === s.id).length} 个接口
                    </small>
                  </span>
                  <Plus size={18} />
                </button>
              ))}
              {!others.length && <p>没有可关联的其他服务，可以新建一个。</p>}
              <button className="outlined" onClick={() => setEdit({ type: "service", service: null })}>
                <Plus size={16} />
                新建微服务
              </button>
            </>
          )}
          {edit.type !== "link" && (
            <form onSubmit={(event) => void submit(event)}>
              {edit.type === "unlink" && (
                <>
                  <h3>解除与「{edit.service.name}」的关联？</h3>
                  <p>此模块将同时取消勾选该服务下的接口。服务记录、历史请求量及其他模块的关联都会保留。</p>
                </>
              )}
              {edit.type === "service" && (
                <>
                  <h3>{edit.service ? "编辑" : "新建并关联"}微服务</h3>
                  <label>
                    服务名称
                    <input required maxLength={45} defaultValue={edit.service?.name} name="name" placeholder="例如，消息服务" />
                  </label>
                  <label>
                    服务标识
                    <input required maxLength={90} name="code" defaultValue={edit.service?.code} placeholder="message-service" pattern="[a-zA-Z0-9][a-zA-Z0-9._-]*" title="字母、数字、点、下划线和连字符" />
                  </label>
                  <label>
                    仓库地址（可选）
                    <input maxLength={1000} name="repo" defaultValue={edit.service?.repo} placeholder="https://…" />
                  </label>
                  {edit.service && <p>服务信息会同步更新到{names(state, edit.service.moduleIds)}。</p>}
                </>
              )}
              {edit.type === "api" && (
                <>
                  <h3>
                    {edit.api ? "编辑" : "新增"}接口 · {edit.service.name}
                  </h3>
                  <div className="fields">
                    <label>
                      请求方法
                      <select name="method" defaultValue={edit.api?.method}>
                        {METHODS.map((m) => (
                          <option key={m}>{m}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      接口路径
                      <input name="path" required defaultValue={edit.api?.path} placeholder="/messages/send" maxLength={500} />
                    </label>
                  </div>
                  <label>
                    说明
                    <input name="description" maxLength={2000} defaultValue={edit.api?.description} placeholder="这个接口做什么" />
                  </label>
                  <label>
                    接口文档（可选）
                    <input name="doc" maxLength={1000} defaultValue={edit.api?.doc} placeholder="https://… 或内部文档路径" />
                  </label>
                  <div className="fields">
                    <label>
                      统计日期
                      <input type="date" required value={date} max={today} onChange={(e) => e.target.value && onDate(e.target.value)} />
                    </label>
                    <label>
                      当日请求量（次）
                      <input key={date} type="number" name="count" min="0" step="1" placeholder="未记录" defaultValue={edit.api ? record(state, edit.api, date)?.count ?? "" : ""} />
                    </label>
                  </div>
                  {edit.api && record(state, edit.api, date)?.sample && (
                    <label className="check">
                      <input name="confirmed" type="checkbox" />
                      将当前示例值确认为手工记录
                    </label>
                  )}
                  <p>只更新所选日期，留空表示清除当天记录。请求量为接口全天总计，修改后所有关联模块同步更新。</p>
                  {edit.api && <p>关联模块 · {names(state, edit.api.moduleIds)}</p>}
                </>
              )}
              <footer>
                <button
                  type="button"
                  onClick={() => {
                    setError("");
                    setEdit(null);
                  }}
                >
                  取消
                </button>
                <button className="primary">{edit.type === "unlink" ? "确认解除" : "保存"}</button>
              </footer>
            </form>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </>
      )}

      {!edit && (
        <>
          <div className="bar">
            <input aria-label="统计日期" type="date" value={date} max={today} onChange={(e) => e.target.value && e.target.value <= today && onDate(e.target.value)} />
            {!readOnly && (
              <button className="outlined" onClick={() => setEdit({ type: "link" })}>
                <Link2 size={16} />
                关联微服务
              </button>
            )}
          </div>
          <div className="totals">
            <span>
              微服务 <b>{linked.length}</b>
            </span>
            <span>
              关联接口 <b>{endpoints.length}</b>
            </span>
            <span>
              {dateLabel(date, today)} <b>{recorded.length ? formatCount(total) : "—"}</b>
            </span>
          </div>
          <p>
            {sample ? "含示例数据 · " : ""}
            {statsLabel({ recorded: recorded.length, covered: endpoints.length, total: recorded.length ? total : null, sample })}
            {readOnly ? "。领域内共享的接口只计一次；到具体模块里维护关联。" : "。共享接口按全部调用方统计，不是本模块独占的流量。"}
          </p>
          {!linked.length && <p>{readOnly ? "这个范围还没有关联微服务。" : "还没有微服务，请先关联或新建服务。"}</p>}
          {linked.map((s) => {
            const apis = state.endpoints.filter((e) => e.serviceId === s.id);
            return (
              <section key={s.id}>
                <div className="bar">
                  <Server size={18} />
                  <b>{s.name}</b>
                  {!readOnly && (
                    <>
                      <button title="编辑微服务" aria-label={`编辑 ${s.name}`} onClick={() => setEdit({ type: "service", service: s })}>
                        <Pencil size={15} />
                      </button>
                      <button className="push" onClick={() => setEdit({ type: "api", service: s, api: null })}>
                        <Plus size={16} />
                        新增接口
                      </button>
                      <button title="解除服务关联" aria-label={`解除 ${s.name}`} onClick={() => setEdit({ type: "unlink", service: s })}>
                        <Link2Off size={16} />
                      </button>
                    </>
                  )}
                </div>
                <small className="wrap">
                  {s.code}
                  {s.repo ? ` · ${s.repo}` : ""} · {names(state, s.moduleIds)}
                </small>
                {apis.length ? (
                  <>
                    <div className="api caption">
                      <span>{readOnly ? "" : "关联"}</span>
                      <span>方法 / 路径</span>
                      <span>{dateLabel(date, today)}（次）</span>
                      <span />
                    </div>
                    {apis.map((a) => {
                      const checked = editId ? a.moduleIds.includes(editId) : a.moduleIds.some((id) => scope.includes(id));
                      return (
                        <div className="api" key={a.id}>
                          {!readOnly && (
                            <input
                              aria-label={`关联 ${a.method} ${a.path}`}
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                void change(
                                  { type: "endpoint.link", endpointId: a.id, moduleId: editId ?? "", linked: e.target.checked },
                                  `${e.target.checked ? "勾选" : "取消勾选"}接口 ${a.method} ${a.path}`,
                                )
                              }
                            />
                          )}
                          <button className="api-name" title="查看影响范围" onClick={() => setImpact(a.id)}>
                            <em>{a.method}</em>
                            <code>{a.path}</code>
                          </button>
                          <Count state={state} endpoint={a} date={date} />
                          {!readOnly ? (
                            <button title="编辑接口和请求量" aria-label={`编辑 ${a.method} ${a.path}`} onClick={() => setEdit({ type: "api", service: s, api: a })}>
                              <Pencil size={15} />
                            </button>
                          ) : (
                            <span />
                          )}
                        </div>
                      );
                    })}
                  </>
                ) : (
                  <p>暂无接口{readOnly ? "" : "，点击「新增接口」开始记录"}。</p>
                )}
              </section>
            );
          })}
          <p>
            勾选接口即关联，取消勾选保留历史数据。请求量按接口和日期手工录入，没有接入监控。
            {!readOnly && "点接口名可以反查它影响的模块和旅程。"}
          </p>
        </>
      )}
    </div>
  );
}

/** 从接口反查：关联模块、相关旅程和步骤。证据只到模块级，所以统一标为「可能受影响」。 */
function ImpactView({ state, impact, onLocate, onOpenModule }: { state: AtlasState; impact: Impact; onLocate: (journeyId: Id, stepIndex: number) => void; onOpenModule: (id: Id) => void }) {
  const days = Object.keys(state.traffic[impact.endpoint.id] ?? {}).sort().reverse();
  const latest = days[0];
  const latestEntry = latest ? state.traffic[impact.endpoint.id][latest] : undefined;
  return (
    <div className="impact-view">
      <p className="muted">
        {latestEntry
          ? `最近有记录的日期 ${latest}：${formatCount(latestEntry.count)} 次${latestEntry.sample ? "（示例值）" : ""}`
          : "还没有请求量记录"}
      </p>
      <div className="notice inline">
        证据只到模块级：下面的步骤<b>可能</b>受影响，不能断言每个步骤都调用了这个接口。
      </div>
      <h3>
        关联模块 <em>{impact.modules.length}</em> · 涉及步骤 <em>{impact.steps}</em>
      </h3>
      {!impact.modules.length && <p className="muted">还没有模块勾选这个接口。</p>}
      {impact.modules.map(({ module: m, usage }) => (
        <div className="impact-module" key={m.id}>
          <button className="link strong" onClick={() => onOpenModule(m.id)}>
            {m.name}
            <ChevronRight size={15} />
          </button>
          {!usage.length && <p className="muted">没有出现在任何旅程里</p>}
          {usage.map(({ journey, indexes }) => (
            <div className="impact-journey" key={journey.id}>
              <small>{journey.name}</small>
              {indexes.map((i) => (
                <button key={i} className="link step" onClick={() => onLocate(journey.id, i)}>
                  <span>
                    {journey.steps[i].optional ? "可选步骤" : `第 ${i + 1} 步`} · {journey.steps[i].title}
                    <small>{journey.roles.find((r) => r.id === journey.steps[i].roleId)?.name ?? "未安排角色"}</small>
                  </span>
                  <ChevronRight size={15} />
                </button>
              ))}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

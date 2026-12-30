import React, { useEffect, useState, useMemo, useRef } from "react";
import {
  Plus,
  Search,
  Download,
  Upload,
  X,
  ChevronLeft,
  ChevronRight,
  FileCode2,
  Pencil,
  Trash2,
} from "lucide-react";
import { nodes, units } from "./model";
import {
  platforms,
  types,
  methods,
  normalize,
  uniqueKey,
  prepareImport,
  storeRows,
} from "./registry";
import "./registry.css";

function examples(routes) {
  const rows = routes.flatMap((r) =>
    r.apis.map((a) => ({
      id: "demo-" + a.id,
      name: nodes[a.id].name,
      platform: platforms[0],
      type: types[
        ["dict", "notify", "setDict", "labDict", "proof"].includes(a.id) ? 1 : 0
      ],
      method: a.method,
      path: r.outer + a.path,
      provider: units[r.unit].id,
      yaml: "",
    })),
  );
  for (const [provider, name, method, path] of [
    ["IDP", "查询组织成员", "GET", "/identity/v2/members/{id}"],
    ["MSG", "发送站内通知", "POST", "/messages/v1/send"],
    ["EDU", "同步课程目录", "GET", "/education/v1/courses"],
    ["SIGN", "签发电子凭证", "POST", "/sign/v1/credentials"],
  ])
    rows.push({
      id: "mall-" + provider,
      name,
      provider,
      path,
      method,
      platform: platforms[1],
      type: types[1],
      yaml: "",
    });
  for (const row of rows)
    if (["demo-api0", "demo-proof", "mall-IDP"].includes(row.id))
      row.yaml =
        "openapi: 3.0.3\ninfo:\n  title: " +
        row.name +
        "\n  version: 1.0.0\npaths:\n  " +
        row.path +
        ":\n    " +
        row.method.toLowerCase() +
        ":\n      summary: " +
        row.name +
        "\n      responses:\n        '200':\n          description: OK\n";
  return rows;
}
function Modal({ title, close, children }) {
  const ref = useRef();
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog className="regModal" ref={ref} aria-label={title} onCancel={close}>
      <div className="modalTitle">
        {title}
        <button aria-label="关闭" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function Editor({ row, env, items, close, save, yamlFocus }) {
  const [entry, set] = useState(row),
    [error, fail] = useState(""),
    [removing, remove] = useState(false),
    [busy, wait] = useState(false);
  const field = (k) => ({
    value: entry[k],
    onChange: (e) => set({ ...entry, [k]: e.target.value }),
  });
  const spec = useRef();
  useEffect(() => {
    if (yamlFocus) spec.current.focus();
  }, []);
  async function submit(e) {
    e.preventDefault();
    try {
      wait(true);
      if (removing) {
        await save([{ id: row.id, deleted: true }]);
        return;
      }
      const clean = normalize(entry);
      if (
        items.some((r) => r.id !== row.id && uniqueKey(r) === uniqueKey(clean))
      )
        throw Error("同一提供方、平台和调用类型下已存在此方法和路径");
      await save([{ ...clean, id: row.id || crypto.randomUUID() }]);
    } catch (e) {
      fail(e.message);
      wait(false);
    }
  }
  return (
    <Modal
      title={(row.id ? "接口详情" : "新增接口") + " · " + env}
      close={close}
    >
      <form onSubmit={submit}>
        <div className="regFields">
          <label>
            接口名称
            <input
              autoFocus={!yamlFocus}
              placeholder="例如 查询学习计划"
              required
              {...field("name")}
            />
          </label>
          <label>
            提供方 API ID
            <input
              list="providers"
              placeholder="例如 SETW"
              required
              {...field("provider")}
            />
          </label>
          <label>
            发布平台
            <select {...field("platform")}>
              {platforms.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            调用类型
            <select {...field("type")}>
              {types.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="regPath">
          <label>
            方法
            <select {...field("method")}>
              {methods.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            路由路径或 URL
            <input required placeholder="/api/..." {...field("path")} />
          </label>
        </div>
        <div className="specTitle">
          YAML 规格 · 可选
          <label className="fileAction">
            <Upload />
            读取文件
            <input
              hidden
              type="file"
              accept=".yaml,.yml"
              onChange={async (e) => {
                const file = e.target.files[0];
                if (file)
                  try {
                    const yaml = await file.text();
                    set((old) => ({ ...old, yaml }));
                  } catch {
                    fail("文件读取失败");
                  }
              }}
            />
          </label>
        </div>
        <textarea
          ref={spec}
          aria-label="YAML 规格"
          placeholder="粘贴规格原文，请勿包含真实凭据"
          spellCheck={false}
          {...field("yaml")}
        />
        <small>仅保存在此浏览器，不会实际发布或调用接口。</small>
        {error && <p role="alert">{error}</p>}
        <div className="regButtons">
          {row.id && !removing && (
            <button
              type="button"
              className="danger"
              onClick={() => remove(true)}
            >
              <Trash2 />
              删除
            </button>
          )}
          {removing && <b>删除这条记录？</b>}
          <button
            type="button"
            onClick={() => (removing ? remove(false) : close())}
          >
            取消
          </button>
          <button
            type="submit"
            disabled={busy}
            className={removing ? "removeConfirm" : "primary"}
          >
            {removing ? "确认删除" : "保存"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
const pageSize = 25;
export function Registry({ env, routes, pause }) {
  const [items, load] = useState([]),
    [ready, mark] = useState(false),
    [message, tell] = useState(""),
    [platform, tab] = useState(""),
    [type, select] = useState(""),
    [provider, provide] = useState(""),
    [method, verb] = useState(""),
    [q, find] = useState(""),
    [page, goto] = useState(0),
    [edit, open] = useState(null),
    [batch, preview] = useState(null);
  const upload = useRef(),
    saving = useRef(false);
  useEffect(() => {
    let live = true;
    async function init() {
      try {
        const response = await fetch("./api-registry.json", {
          cache: "no-store",
        });
        if (!response.ok) throw Error("未找到 api-registry.json");
        const source = await response.json();
        const seed = source.includeExamples ? examples(routes) : [];
        const base = source[env] || [];
        const known = new Set(seed.map(uniqueKey));
        for (const v of base) {
          const r = normalize(v),
            k = uniqueKey(r);
          if (known.has(k)) throw Error("配置中存在重复接口 " + r.path);
          known.add(k);
          seed.push({ ...r, id: "config-" + k });
        }
        const overrides = await storeRows(env);
        const changed = new Set(overrides.map((r) => r.id));
        const local = overrides
          .filter((r) => !r.deleted)
          .sort((a, b) => b.time - a.time);
        const occupied = new Set(local.map(uniqueKey));
        if (live) {
          load([
            ...local,
            ...seed.filter(
              (r) => !changed.has(r.id) && !occupied.has(uniqueKey(r)),
            ),
          ]);
          mark(true);
        }
      } catch (e) {
        if (live) tell("清单加载失败 · " + e.message);
      }
    }
    init();
    return () => {
      live = false;
    };
  }, [env, routes]);
  const providers = useMemo(
    () =>
      [
        ...new Set([
          ...units.map((u) => u.id),
          ...items.map((r) => r.provider),
        ]),
      ].sort(),
    [items],
  );
  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return items.filter(
      (r) =>
        (!platform || platform === r.platform) &&
        (!type || type === r.type) &&
        (!provider || provider === r.provider) &&
        (!method || method === r.method) &&
        (!term ||
          [r.name, r.path, r.provider, r.method]
            .join(" ")
            .toLowerCase()
            .includes(term)),
    );
  }, [items, q, platform, type, provider, method]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages - 1);
  function reset() {
    tab("");
    select("");
    provide("");
    verb("");
    find("");
    goto(0);
  }
  async function save(rows) {
    const now = Date.now();
    const changes = rows.map((r, i) => ({ ...r, time: now - i }));
    if (saving.current) return;
    saving.current = true;
    try {
      await storeRows(env, changes);
    } finally {
      saving.current = false;
    }
    const ids = new Set(changes.map((r) => r.id));
    load((old) => [
      ...changes.filter((r) => !r.deleted),
      ...old.filter((r) => !ids.has(r.id)),
    ]);
    open(null);
    preview(null);
    tell("");
    if (!rows[0].deleted) reset();
  }
  function download() {
    const blob = new Blob(
      [JSON.stringify({ env, items: filtered.map(normalize) }, null, 2)],
      { type: "application/json" },
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "interfaces-" + env + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const show = (row, yaml = false) => {
    open({ row, yaml });
    tell("");
  };
  return (
    <div
      className="registry"
      onPointerDown={pause}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="regTop">
        <h2>接口清单</h2>
        <span>{env} · 本地数据</span>
        <button onClick={() => upload.current.click()} disabled={!ready}>
          <Upload />
          批量导入
        </button>
        <input
          hidden
          type="file"
          ref={upload}
          accept=".json"
          aria-label="导入 JSON"
          onChange={async (e) => {
            const file = e.target.files[0];
            e.target.value = "";
            if (!file) return;
            try {
              const result = prepareImport(
                JSON.parse(await file.text()),
                env,
                items,
              );
              tell("");
              preview(result);
            } catch (e) {
              tell("导入失败 · " + e.message);
            }
          }}
        />
        <button
          onClick={download}
          disabled={!filtered.length}
          title="导出筛选结果 JSON"
        >
          <Download />
          导出
        </button>
        <button
          className="primary"
          disabled={!ready}
          onClick={() =>
            show({
              name: "",
              type: type || (platform === platforms[1] ? types[1] : types[0]),
              platform: platform || platforms[0],
              provider,
              method: method || "GET",
              path: "",
              yaml: "",
            })
          }
        >
          <Plus />
          新增接口
        </button>
      </div>
      <div className="regTabs">
        {["", ...platforms].map((t) => (
          <button
            key={t}
            aria-pressed={platform === t}
            onClick={() => {
              tab(t);
              goto(0);
            }}
          >
            {t || "全部"}
            <span>
              {t ? items.filter((r) => r.platform === t).length : items.length}
            </span>
          </button>
        ))}
      </div>
      <div className="regFilters">
        <label>
          <Search />
          <input
            type="search"
            aria-label="检索接口"
            placeholder="搜索接口名称、路径或提供方"
            value={q}
            onChange={(e) => {
              find(e.target.value);
              goto(0);
            }}
          />
        </label>
        {[
          [types, type, select, "调用类型"],
          [providers, provider, provide, "提供方 API ID"],
          [methods, method, verb, "请求方法"],
        ].map(([opts, value, set, label]) => (
          <select
            key={label}
            aria-label={label}
            value={value}
            onChange={(e) => {
              set(e.target.value);
              goto(0);
            }}
          >
            <option value="">{label}</option>
            {opts.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        ))}
        <button onClick={reset}>重置</button>
      </div>
      <datalist id="providers">
        {providers.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
      {message && (
        <div className="regError" role="alert">
          {message}
        </div>
      )}
      <div
        className="regScroll"
        key={[q, type, platform, method, provider, current].join("|")}
      >
        <table>
          <thead>
            <tr>
              {[
                "接口名称",
                "方法与路由",
                "发布平台",
                "调用类型",
                "提供方 API ID",
                "规格",
                "",
              ].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered
              .slice(current * pageSize, (current + 1) * pageSize)
              .map((r) => (
                <tr key={r.id} onClick={() => show(r)}>
                  <td>
                    <button>{r.name}</button>
                  </td>
                  <td>
                    <div>
                      <b className={"verb v" + r.method}>{r.method}</b>
                      <code title={r.path}>{r.path}</code>
                    </div>
                  </td>
                  <td>{r.platform}</td>
                  <td>
                    <span className={r.type === types[0] ? "human" : "machine"}>
                      {r.type}
                    </span>
                  </td>
                  <td>{r.provider}</td>
                  <td>
                    <button
                      className="specBtn"
                      onClick={(e) => {
                        e.stopPropagation();
                        show(r, true);
                      }}
                    >
                      {r.yaml ? (
                        <>
                          <FileCode2 />
                          YAML
                        </>
                      ) : (
                        "+ 规格"
                      )}
                    </button>
                  </td>
                  <td>
                    <button aria-label={"编辑 " + r.name}>
                      <Pencil />
                    </button>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
        {ready && !filtered.length && (
          <div className="regEmpty">没有匹配的接口</div>
        )}
      </div>
      <div className="regFooter">
        共 {filtered.length} 条 · 每页 {pageSize} 条
        <a className="regTemplate" href="./api-template.json" download>
          导入模板
        </a>
        <button
          disabled={!current}
          aria-label="上一页"
          onClick={() => goto(current - 1)}
        >
          <ChevronLeft />
        </button>
        <input
          type="number"
          aria-label="页码"
          min="1"
          max={pages}
          key={current}
          defaultValue={current + 1}
          onBlur={(e) =>
            goto(
              Math.max(0, Math.min(pages - 1, Math.floor(+e.target.value) - 1)),
            )
          }
          onKeyDown={(e) => {
            if (e.key === "Enter") e.target.blur();
          }}
        />{" "}
        / {pages}
        <button
          disabled={current + 1 >= pages}
          aria-label="下一页"
          onClick={() => goto(current + 1)}
        >
          <ChevronRight />
        </button>
      </div>
      {edit && (
        <Editor {...{ ...edit, env, items, save }} close={() => open(null)} />
      )}
      {batch && (
        <Modal title="批量导入接口" close={() => preview(null)}>
          <p>
            将向 {env} 新增 {batch.rows.length} 条，跳过 {batch.skipped}{" "}
            条重复记录。已有记录保持不变。
          </p>
          {message && <p role="alert">{message}</p>}
          <div className="regButtons">
            <button onClick={() => preview(null)}>取消</button>
            <button
              className="primary"
              disabled={!batch.rows.length}
              onClick={async () => {
                try {
                  await save(
                    batch.rows.map((r) => ({ ...r, id: crypto.randomUUID() })),
                  );
                } catch (e) {
                  tell(e.message);
                }
              }}
            >
              确认导入
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

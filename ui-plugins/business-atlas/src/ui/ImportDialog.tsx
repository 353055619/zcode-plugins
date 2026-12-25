import { FileUp, Upload } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { ImportOptions } from "../shared/importer.ts";
import type { Id } from "../shared/types.ts";
import { ErrorText, Modal } from "./Modal.tsx";
import type { AtlasStore } from "./useAtlas.ts";

interface Preview {
  token: string;
  format: string;
  preview: Record<string, unknown>;
  revision: number;
}

const row = (items: [string, ReactNode][]) => (
  <div className="facts">
    {items.map(([label, value]) => (
      <div key={label}>
        <span>{label}</span>
        <b>{value}</b>
      </div>
    ))}
  </div>
);

type MappingRow = { index: number; name: string; used: boolean; status: string; target?: string; candidates?: string[] };
type ServiceRow = { name: string; code: string; action: string; endpoints: { method: string; path: string; action: string; modules: string[]; days: number; daysToAdd: number }[] };
type HtmlRow = { depth: number; name: string; action: string; href: string; page: string; target?: string };

const STATUS: Record<string, string> = {
  matched: "已匹配",
  resolved: "已指定",
  ambiguous: "多个同名",
  unmatched: "未匹配",
  "will-create": "将新建",
};

/**
 * 导入：先预览差异（模块映射、重复、未匹配），确认后才写入。
 * 支持：原型导出的 services.json、HTML 功能版图（目录与链接）、本插件的备份文件。
 */
export function ImportDialog({ store, close }: { store: AtlasStore; close: () => void }) {
  const state = store.state;
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [options, setOptions] = useState<ImportOptions>({ createMissing: false, createUnder: null, resolve: {} });
  const [result, setResult] = useState<Preview | null>(null);
  const [pasted, setPasted] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  if (!state) return null;

  const preview = async (source: string, label: string, opts: ImportOptions) => {
    setBusy(true);
    setError("");
    try {
      const data = await store.call<Preview>("import_preview", { name: label, text: source, options: opts });
      if (data) setResult(data);
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (!result) return;
    setBusy(true);
    setError("");
    const data = await store.mutate("import_apply", { baseRevision: state.system.revision, name, text, token: result.token, options });
    setBusy(false);
    const change = data?.change as { summary?: string; revision?: number } | undefined;
    if (change) {
      setDone(`已写入：${change.summary ?? "导入完成"}（修订 ${change.revision ?? ""}）`);
      setText("");
      setResult(null);
      setName("");
    }
  };

  const read = async (file: File) => {
    setName(file.name);
    const content = await file.text();
    setText(content);
    await preview(content, file.name, options);
  };

  const p = result?.preview;
  const summary = (p?.summary ?? {}) as Record<string, number | number[]>;
  const domains = state.modules.filter((m) => m.parentId === null);
  const updateOptions = (patch: Partial<ImportOptions>) => {
    const next = { ...options, ...patch };
    setOptions(next);
    if (text) void preview(text, name, next);
  };

  return (
    <Modal title="导入" close={close} className="editor">
      {!result && !done && (
        <>
          <p className="intro">支持三种来源：原型导出的 <code>services.json</code>（模块名称、服务和访问记录）、既有 HTML 功能版图（解析目录与链接，不执行脚本）、本插件导出的备份。先预览差异，确认后才写入；已有的人工记录不会被覆盖。</p>
          <label className="field">
            <span>选择文件</span>
            <input type="file" accept=".json,.html,.htm,.txt,application/json,text/html" onChange={(e) => e.target.files?.[0] && void read(e.target.files[0])} />
          </label>
          <label className="field">
            <span>或粘贴内容</span>
            <textarea
              rows={5}
              value={pasted}
              placeholder={'粘贴 JSON（如 {"modules":[…],"services":[…]}）或 HTML 源码'}
              onChange={(e) => setPasted(e.target.value)}
            />
          </label>
          <button
            className="outlined"
            disabled={!pasted.trim() || busy}
            onClick={() => {
              const label = "粘贴的内容";
              setName(label);
              setText(pasted);
              void preview(pasted, label, options);
            }}
          >
            <FileUp size={16} /> 预览粘贴的内容
          </button>
          {busy && <p className="muted">正在解析…</p>}
        </>
      )}
      {result && p && (
        <>
          <div className="row">
            <b>
              <Upload size={15} /> {name}
            </b>
            <span className="tag">{p.format === "backup" ? "备份文件" : p.format === "html-outline" ? "HTML 功能版图" : "原型 services.json"}</span>
            <span className="spacer" />
            <button className="link" onClick={() => setResult(null)}>
              换一个文件
            </button>
          </div>
          {typeof p.note === "string" && <p className="muted">{p.note}</p>}
          {typeof p.warning === "string" && <div className="notice inline">{p.warning}</div>}
          {row(
            Object.entries(summary).map(([key, value]) => [
              {
                newModules: "新建模块",
                matchedModules: "匹配到的模块",
                unresolvedModules: "未匹配的模块",
                newServices: "新服务",
                existingServices: "已有服务",
                newEndpoints: "新接口",
                existingEndpoints: "已有接口",
                addedDays: "新增请求量记录",
                keptDays: "保留不变的记录",
                existingModules: "匹配到的模块",
                skipped: "跳过",
                newPages: "新建页面",
                existingPages: "已有页面",
                modules: "模块",
                journeys: "旅程",
                services: "服务",
                endpoints: "接口",
                capabilities: "业务能力",
                pages: "页面",
              }[key] ?? key,
              Array.isArray(value) ? `${value[0]} → ${value[1]}` : value,
            ]),
          )}
          {p.format === "prototype-services" && (
            <>
              <h4>模块映射</h4>
              <div className="table">
                {(p.modules as MappingRow[]).map((m) => (
                  <div className="tr" key={m.index}>
                    <span className="mono muted">{m.index + 1}</span>
                    <span>{m.name}</span>
                    <span className={"tag " + m.status}>{STATUS[m.status] ?? m.status}</span>
                    <span className="muted grow">{m.target ?? (m.used ? "" : "文件里没有引用，跳过")}</span>
                    {m.status === "ambiguous" && (
                      <select
                        defaultValue=""
                        aria-label={`为 ${m.name} 指定模块`}
                        onChange={(e) => {
                          const module = state.modules.find((x) => x.name === e.target.value);
                          if (module) updateOptions({ resolve: { ...options.resolve, [m.name]: module.id } });
                        }}
                      >
                        <option value="">指定对应哪一个…</option>
                        {m.candidates?.map((candidate) => (
                          <option key={candidate} value={candidate}>
                            {candidate}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                ))}
              </div>
              <div className="row wrap">
                <label className="check">
                  <input type="checkbox" checked={options.createMissing} onChange={(e) => updateOptions({ createMissing: e.target.checked })} />
                  为未匹配的模块新建功能，放在
                </label>
                <select value={options.createUnder ?? ""} onChange={(e) => updateOptions({ createUnder: (e.target.value || null) as Id | null })}>
                  <option value="">（请选择业务领域）</option>
                  {domains.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <h4>服务与接口</h4>
              {(p.services as ServiceRow[]).map((s) => (
                <div className="svc" key={s.code}>
                  <b>{s.name}</b> <code>{s.code}</code> <span className={"tag " + s.action}>{s.action === "new" ? "新建" : "已存在，合并接口"}</span>
                  {s.endpoints.map((e) => (
                    <div className="tr" key={e.method + e.path}>
                      <span className="mono">
                        {e.method} {e.path}
                      </span>
                      <span className={"tag " + e.action}>{e.action === "new" ? "新接口" : "已存在"}</span>
                      <span className="muted">
                        {[e.modules.join("、") || "未关联模块", e.daysToAdd ? `新增 ${e.daysToAdd} 天记录` : "", e.days - e.daysToAdd ? `${e.days - e.daysToAdd} 天保持不变` : ""]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </>
          )}
          {p.format === "html-outline" && (
            <>
              <h4>目录大纲</h4>
              <div className="table">
                {(p.rows as HtmlRow[]).map((r, i) => (
                  <div className="tr" key={i}>
                    <span style={{ paddingLeft: r.depth * 16 }}>{r.name}</span>
                    <span className={"tag " + r.action}>{r.action === "new" ? "新建" : r.action === "existing" ? "已存在" : "跳过"}</span>
                    {r.href && <code className="muted">{r.href}</code>}
                    {r.page === "new" && <span className="tag">新页面</span>}
                  </div>
                ))}
              </div>
              <div className="row wrap">
                <label className="check">
                  <input type="checkbox" checked={options.createMissing} onChange={(e) => updateOptions({ createMissing: e.target.checked })} />
                  新建未匹配的模块
                </label>
                <span>顶层目录放在</span>
                <select value={options.createUnder ?? ""} onChange={(e) => updateOptions({ createUnder: (e.target.value || null) as Id | null })}>
                  <option value="">版图顶层（作为业务领域）</option>
                  {state.modules.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
          {p.format === "backup" && (
            <>
              <p className="muted">
                备份来自「{String((p.source as { name?: string }).name)}」，导出于 {String((p.source as { exportedAt?: string }).exportedAt || "未知时间")}。
              </p>
              <h4>将发生的变化</h4>
              {(Object.entries((p.changes as Record<string, { added: string[]; removed: string[] }>) ?? {}) as [string, { added: string[]; removed: string[] }][]).map(([key, change]) => (
                <p key={key} className="wrap">
                  <b>{{ modules: "模块", journeys: "旅程", services: "服务", endpoints: "接口" }[key] ?? key}</b>：新增 {change.added.length}
                  {change.added.length ? `（${change.added.slice(0, 6).join("、")}${change.added.length > 6 ? " 等" : ""}）` : ""}；移除 {change.removed.length}
                  {change.removed.length ? `（${change.removed.slice(0, 6).join("、")}${change.removed.length > 6 ? " 等" : ""}）` : ""}
                </p>
              ))}
            </>
          )}
          {Array.isArray(p.duplicates) && (p.duplicates as string[]).length > 0 && (
            <>
              <h4>重复项</h4>
              <ul className="impact-list">
                {(p.duplicates as string[]).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </>
          )}
          {Array.isArray(p.warnings) && (p.warnings as string[]).length > 0 && (
            <>
              <h4>需要留意</h4>
              <ul className="impact-list">
                {(p.warnings as string[]).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </>
          )}
          <ErrorText>{error}</ErrorText>
          <footer>
            <span className="spacer" />
            <button className="outlined" onClick={close}>
              取消
            </button>
            <button className="primary" disabled={busy} onClick={() => void apply()}>
              确认写入
            </button>
          </footer>
        </>
      )}
      {done && (
        <>
          <div className="notice inline">{done}</div>
          <footer>
            <span className="spacer" />
            <button className="primary" onClick={close}>
              完成
            </button>
          </footer>
        </>
      )}
      {error && !result && <ErrorText>{error}</ErrorText>}
    </Modal>
  );
}

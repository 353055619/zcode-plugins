import { Link2, Plus, Trash2, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ancestors, deleteImpact, descendants } from "../shared/selectors.ts";
import { newId } from "../shared/ids.ts";
import { createCapability, createDocLink, createModule, createPage } from "../shared/model.ts";
import type { Capability, DocLink, Id, Module, Page } from "../shared/types.ts";
import { MODULE_ICON_KEYS, moduleIcon } from "./icons.tsx";
import { ErrorText, ImpactList, Modal } from "./Modal.tsx";
import type { AtlasStore } from "./useAtlas.ts";

interface Props {
  store: AtlasStore;
  /** 编辑已有模块时传入；否则新建。 */
  id: Id | null;
  parentId: Id | null;
  close: () => void;
  onDeleted?: () => void;
  /** 保存成功后把新建或编辑的模块 ID 告诉外层，方便顺手选中它。 */
  onSaved?: (id: Id) => void;
}

const copyModule = (m: Module): Module => ({
  ...m,
  capabilityIds: [...m.capabilityIds],
  pageIds: [...m.pageIds],
  docs: m.docs.map((d) => ({ ...d })),
});

/** 可编辑的文本块：名称加一行说明，回车确认。 */
function Chip({ active, title, onClick, children }: { active?: boolean; title?: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={"chip" + (active ? " on" : "")} title={title} onClick={onClick}>
      {children}
    </button>
  );
}

/**
 * 模块编辑：名称、上级、图标、说明、业务能力、关联页面、文档链接，以及删除。
 * 能力和页面是共享对象，这里只维护「引用」；删除模块不会删除它们。
 */
export function ModuleEditor({ store, id, parentId, close, onDeleted, onSaved }: Props) {
  const state = store.state;
  const existing = id ? state?.modules.find((m) => m.id === id) : undefined;
  const [draft, setDraft] = useState<Module>(() => (existing ? copyModule(existing) : blank(parentId)));
  const [caps, setCaps] = useState<Record<Id, Capability>>(() => Object.fromEntries((existing?.capabilityIds ?? []).flatMap((cid) => state?.capabilities.filter((c) => c.id === cid).map((c) => [cid, { ...c, roles: [...c.roles], rules: [...c.rules], docs: c.docs.map((d) => ({ ...d })) }]) ?? [])));
  const [pages, setPages] = useState<Record<Id, Page>>(() => Object.fromEntries((existing?.pageIds ?? []).flatMap((pid) => state?.pages.filter((p) => p.id === pid).map((p) => [pid, { ...p }]) ?? [])));
  const [editing, setEditing] = useState<Id | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!state) return null;
  const set = (patch: Partial<Module>) => setDraft((d) => ({ ...d, ...patch }));
  const forbidden = new Set<Id>([id ?? "", ...descendants(state.modules, id ?? "").map((m) => m.id)]);
  const ordered = [...state.modules].sort((a, b) => [...ancestors(state.modules, a.id), a].map((m) => m.name).join("/").localeCompare([...ancestors(state.modules, b.id), b].map((m) => m.name).join("/"), "zh-CN"));
  const impact = deleteImpact(state, { kind: "module", id: id ?? "" });

  const save = async () => {
    const name = draft.name.trim();
    if (!name) return setError("请填写模块名称");
    setBusy(true);
    let ok = true;
    for (const capability of Object.values(caps)) {
      if (!capability.name.trim()) continue;
      ok = (await store.commit({ type: "capability.save", capability }, `保存能力「${capability.name}」`)) && ok;
    }
    for (const page of Object.values(pages)) {
      if (!page.name.trim()) continue;
      ok = (await store.commit({ type: "page.save", page }, `保存页面「${page.name}」`)) && ok;
    }
    const module: Module = { ...draft, name, capabilityIds: draft.capabilityIds.filter((cid) => caps[cid]?.name.trim()), pageIds: draft.pageIds.filter((pid) => pages[pid]?.name.trim()), docs: draft.docs.filter((d) => d.title.trim() || d.url.trim()) };
    if (existing) {
      const { id: moduleId, ...patch } = module;
      ok = (await store.commit({ type: "module.update", id: moduleId, patch }, `修改「${name}」`)) && ok;
      if (ok && module.parentId !== existing.parentId) {
        ok = (await store.commit({ type: "module.move", id: existing.id, parentId: module.parentId, index: Number.MAX_SAFE_INTEGER }, `移动「${name}」`)) && ok;
      }
    } else {
      ok = await store.commit({ type: "module.create", module }, `新建「${name}」`);
    }
    setBusy(false);
    if (ok) {
      onSaved?.(module.id);
      close();
    }
  };

  const remove = async () => {
    setBusy(true);
    const ok = await store.commit({ type: "module.delete", id: id ?? "" }, `删除「${existing?.name}」`);
    setBusy(false);
    if (ok) {
      onDeleted?.();
      close();
    }
  };

  return (
    <Modal title={existing ? "编辑模块" : "新建模块"} close={close} className="editor">
      <div className="editor-head">
        <div className="icon-picker">
          {MODULE_ICON_KEYS.map((key) => {
            const Icon = moduleIcon(key);
            return (
              <button type="button" key={key} className={"icon-choice" + (draft.icon === key ? " on" : "")} title={key} onClick={() => set({ icon: key })}>
                <Icon size={18} />
              </button>
            );
          })}
        </div>
        <label className="field grow">
          <span>名称</span>
          <input value={draft.name} maxLength={120} autoFocus onChange={(e) => set({ name: e.target.value })} placeholder="例如：消息中心" />
        </label>
      </div>
      <div className="two">
        <label className="field">
          <span>上级（顶层即业务领域）</span>
          <select value={draft.parentId ?? ""} onChange={(e) => set({ parentId: e.target.value || null })}>
            <option value="">顶层 · 业务领域</option>
            {ordered
              .filter((m) => !forbidden.has(m.id))
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {"　".repeat(Math.max(0, ancestors(state.modules, m.id).length)) + m.name}
                </option>
              ))}
          </select>
        </label>
        <label className="field">
          <span>说明</span>
          <input value={draft.description} onChange={(e) => set({ description: e.target.value })} placeholder="这个模块做什么" maxLength={4000} />
        </label>
      </div>

      <section>
        <h4>
          业务能力 <small>系统能做什么，可被多个模块复用</small>
        </h4>
        <div className="chips">
          {draft.capabilityIds.map((cid) => {
            const capability = caps[cid];
            if (!capability) return null;
            return (
              <span key={cid} className={"chip on" + (editing === cid ? " editing" : "")}>
                <button type="button" className="chip-main" onClick={() => setEditing(editing === cid ? null : cid)} title="编辑名称、角色和规则">
                  {capability.name.trim() || "未命名能力"}
                </button>
                <button
                  type="button"
                  className="chip-x"
                  aria-label={`取消关联 ${capability.name}`}
                  onClick={() => {
                    set({ capabilityIds: draft.capabilityIds.filter((x) => x !== cid) });
                    if (editing === cid) setEditing(null);
                  }}
                >
                  <X size={13} />
                </button>
              </span>
            );
          })}
          {state.capabilities
            .filter((c) => !draft.capabilityIds.includes(c.id))
            .map((c) => (
              <Chip key={c.id} onClick={() => set({ capabilityIds: [...draft.capabilityIds, c.id] })}>
                + {c.name}
              </Chip>
            ))}
          <Chip
            onClick={() => {
              // 名字先留空：没起名字的能力在保存时不会写进去
              const cid = newId("cap");
              setCaps((all) => ({ ...all, [cid]: createCapability({ id: cid }) }));
              set({ capabilityIds: [...draft.capabilityIds, cid] });
              setEditing(cid);
            }}
          >
            <Plus size={13} /> 新建能力
          </Chip>
        </div>
        {editing && caps[editing] && (
          <div className="sub-editor">
            <CapabilityFields capability={caps[editing]} onChange={(next) => setCaps((all) => ({ ...all, [editing]: next }))} />
            <div className="row">
              <button
                type="button"
                className="link danger-text"
                onClick={() =>
                  store.commit({ type: "capability.delete", id: editing }, `删除能力「${caps[editing].name}」`).then((ok) => {
                    if (ok) {
                      set({ capabilityIds: draft.capabilityIds.filter((x) => x !== editing) });
                      setEditing(null);
                    }
                  })
                }
              >
                <Trash2 size={14} /> 删除这项能力（引用它的模块只是失去引用）
              </button>
            </div>
          </div>
        )}
      </section>

      <section>
        <h4>
          关联页面 <small>可以直接关联多个页面；弹窗等可以记录操作路径</small>
        </h4>
        <div className="chips">
          {draft.pageIds.map((pid) => {
            const page = pages[pid];
            if (!page) return null;
            return (
              <span key={pid} className={"chip on" + (editing === pid ? " editing" : "")}>
                <button type="button" className="chip-main" onClick={() => setEditing(editing === pid ? null : pid)} title={page.route}>
                  {page.name.trim() || "未命名页面"}
                  {page.route ? <small>{page.route}</small> : null}
                </button>
                <button
                  type="button"
                  className="chip-x"
                  aria-label={`取消关联 ${page.name}`}
                  onClick={() => {
                    set({ pageIds: draft.pageIds.filter((x) => x !== pid) });
                    if (editing === pid) setEditing(null);
                }}
                >
                  <X size={13} />
                </button>
              </span>
            );
          })}
          {state.pages
            .filter((p) => !draft.pageIds.includes(p.id))
            .map((p) => (
              <Chip key={p.id} title={p.route} onClick={() => set({ pageIds: [...draft.pageIds, p.id] })}>
                + {p.name}
              </Chip>
            ))}
          <Chip
            onClick={() => {
              const pid = newId("page");
              setPages((all) => ({ ...all, [pid]: createPage({ id: pid }) }));
              set({ pageIds: [...draft.pageIds, pid] });
              setEditing(pid);
            }}
          >
            <Plus size={13} /> 新建页面
          </Chip>
        </div>
        {editing && pages[editing] && (
          <div className="sub-editor">
            <PageFields page={pages[editing]} onChange={(next) => setPages((all) => ({ ...all, [editing]: next }))} />
            <div className="row">
              <button
                type="button"
                className="link danger-text"
                onClick={() =>
                  store.commit({ type: "page.delete", id: editing }, `删除页面「${pages[editing].name}」`).then((ok) => {
                    if (ok) {
                      set({ pageIds: draft.pageIds.filter((x) => x !== editing) });
                      setEditing(null);
                    }
                  })
                }
              >
                <Trash2 size={14} /> 删除这个页面（引用它的模块只是失去引用）
              </button>
            </div>
          </div>
        )}
      </section>

      <section>
        <h4>
          <Link2 size={15} /> 相关文档和链接
        </h4>
        {draft.docs.map((doc, i) => (
          <div className="row doc-row" key={i}>
            <input value={doc.title} placeholder="标题" maxLength={200} onChange={(e) => set({ docs: draft.docs.map((d, k) => (k === i ? { ...d, title: e.target.value } : d)) })} />
            <input value={doc.url} placeholder="https://… 或内部文档路径" maxLength={2000} onChange={(e) => set({ docs: draft.docs.map((d, k) => (k === i ? { ...d, url: e.target.value } : d)) })} />
            <button type="button" className="icon" aria-label="移除" onClick={() => set({ docs: draft.docs.filter((_, k) => k !== i) })}>
              <X size={15} />
            </button>
          </div>
        ))}
        <button type="button" className="link" onClick={() => set({ docs: [...draft.docs, blankDoc()] })}>
          <Plus size={14} /> 添加文档或链接
        </button>
      </section>

      <ErrorText>{error}</ErrorText>
      <footer>
        {existing && !confirmDelete && (
          <button type="button" className="link danger-text" onClick={() => setConfirmDelete(true)}>
            <Trash2 size={14} /> 删除模块…
          </button>
        )}
        <span className="spacer" />
        <button type="button" className="outlined" onClick={close}>
          取消
        </button>
        <button type="button" className="primary" disabled={busy} onClick={() => void save()}>
          {existing ? "保存" : "创建"}
        </button>
      </footer>
      {confirmDelete && (
        <div className="impact">
          <b>删除「{existing?.name}」？</b>
          <ImpactList items={impact} />
          <div className="row">
            <button type="button" className="outlined" onClick={() => setConfirmDelete(false)}>
              取消
            </button>
            <button type="button" className="danger" disabled={busy} onClick={() => void remove()}>
              确认删除
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function CapabilityFields({ capability, onChange }: { capability: Capability; onChange: (next: Capability) => void }) {
  const set = (patch: Partial<Capability>) => onChange({ ...capability, ...patch });
  return (
    <div className="sub-grid">
      <label className="field">
        <span>能力名称</span>
        <input value={capability.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} placeholder="例如：维护教学内容" />
      </label>
      <label className="field">
        <span>角色（用逗号分隔）</span>
        <input value={capability.roles.join("，")} onChange={(e) => set({ roles: splitList(e.target.value) })} placeholder="教务管理员，教师" />
      </label>
      <label className="field grow">
        <span>说明</span>
        <input value={capability.description} maxLength={4000} onChange={(e) => set({ description: e.target.value })} />
      </label>
      <label className="field grow">
        <span>业务规则（每行一条）</span>
        <textarea rows={3} value={capability.rules.join("\n")} onChange={(e) => set({ rules: e.target.value.split("\n").map((s) => s.trim()).filter(Boolean) })} />
      </label>
    </div>
  );
}

function PageFields({ page, onChange }: { page: Page; onChange: (next: Page) => void }) {
  const set = (patch: Partial<Page>) => onChange({ ...page, ...patch });
  return (
    <div className="sub-grid">
      <label className="field">
        <span>页面名称</span>
        <input value={page.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} placeholder="例如：课程列表；弹窗写操作路径" />
      </label>
      <label className="field">
        <span>路径或操作路径</span>
        <input value={page.route} maxLength={1000} onChange={(e) => set({ route: e.target.value })} placeholder="/course/edit 或 列表 › 编辑 › 提交" />
      </label>
      <label className="field grow">
        <span>备注</span>
        <input value={page.note} maxLength={2000} onChange={(e) => set({ note: e.target.value })} placeholder="例如：弹窗" />
      </label>
    </div>
  );
}

const splitList = (text: string) =>
  text
    .split(/[,，、;；]/)
    .map((s) => s.trim())
    .filter(Boolean);

/** 新建模块的草稿：ID 一开始就生成好，保存时用它。 */
const blank = (parentId: Id | null): Module => createModule({ parentId });

const blankDoc = (): DocLink => createDocLink();

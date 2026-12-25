import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { newId } from "../shared/ids.ts";
import { createJourney } from "../shared/model.ts";
import { deleteImpact } from "../shared/selectors.ts";
import type { Connection, ConnectionKind, Id, Journey, Module, Step } from "../shared/types.ts";
import { ROLE_ICON_KEYS, ROLE_ICON_NAMES, roleIcon } from "./icons.tsx";
import { ErrorText, ImpactList, Modal } from "./Modal.tsx";
import type { AtlasStore } from "./useAtlas.ts";

interface Props {
  store: AtlasStore;
  /** 编辑已有旅程时传入；否则新建。 */
  id: Id | null;
  close: () => void;
  onDeleted?: () => void;
  /** 保存成功后告诉外层旅程 ID，新建的旅程会随即被选中。 */
  onSaved?: (id: Id) => void;
}

const KIND_LABEL: Record<ConnectionKind, string> = { pass: "通过", return: "退回", optional: "可选" };
const uid = newId;

/** 树的先序排列：领域及其下级依次列出，用于下拉选择。 */
function ordered(modules: Module[]): { module: Module; depth: number; domain: string }[] {
  const byParent = new Map<Id | null, Module[]>();
  for (const m of modules) byParent.set(m.parentId, [...(byParent.get(m.parentId) ?? []), m]);
  const out: { module: Module; depth: number; domain: string }[] = [];
  const walk = (parentId: Id | null, depth: number, domain: string) => {
    for (const m of byParent.get(parentId) ?? []) {
      out.push({ module: m, depth, domain: depth === 0 ? m.name : domain });
      walk(m.id, depth + 1, depth === 0 ? m.name : domain);
    }
  };
  walk(null, 0, "");
  return out;
}

const blankStep = (journey: Journey): Step => ({
  id: uid("step"),
  moduleId: null,
  roleId: journey.roles[0]?.id ?? null,
  phaseId: journey.phases[0]?.id ?? null,
  title: "",
  action: "",
  note: "",
  kind: "gap",
  optional: false,
});

/**
 * 旅程编辑：目标、角色、阶段、步骤和连线。
 * 相邻步骤之间默认是「通过」；退回、可选等分支通过显式连线表达。
 */
export function JourneyEditor({ store, id, close, onDeleted, onSaved }: Props) {
  const state = store.state;
  const existing = id ? state?.journeys.find((j) => j.id === id) : undefined;
  const [draft, setDraft] = useState<Journey>(() =>
    existing
      ? { ...existing, roles: existing.roles.map((r) => ({ ...r })), phases: existing.phases.map((p) => ({ ...p })), steps: existing.steps.map((s) => ({ ...s })), connections: existing.connections.map((c) => ({ ...c })) }
      : createJourney({ name: "新旅程" }),
  );
  const [newRole, setNewRole] = useState("");
  const [newPhase, setNewPhase] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!state) return null;

  const set = (patch: Partial<Journey>) => setDraft((d) => ({ ...d, ...patch }));
  const modules = ordered(state.modules);
  const stepName = (stepId: Id) => {
    const i = draft.steps.findIndex((s) => s.id === stepId);
    return i >= 0 ? `${draft.steps[i].optional ? "可选" : `第 ${draft.steps.filter((s, k) => k < i && !s.optional).length + 1} 步`} · ${draft.steps[i].title || "未命名"}` : "（已删除的步骤）";
  };
  const patchStep = (stepId: Id, patch: Partial<Step>) => set({ steps: draft.steps.map((s) => (s.id === stepId ? { ...s, ...patch } : s)) });
  const move = <T,>(list: T[], from: number, to: number) => {
    const out = [...list];
    const [item] = out.splice(from, 1);
    out.splice(to, 0, item);
    return out;
  };
  const dropStep = (stepId: Id) =>
    set({
      steps: draft.steps.filter((s) => s.id !== stepId),
      connections: draft.connections.filter((c) => c.from !== stepId && c.to !== stepId),
    });
  const impact = existing ? deleteImpact(state, { kind: "journey", id: existing.id }) : [];

  const save = async () => {
    if (!draft.name.trim()) return setError("请填写旅程名称");
    if (draft.steps.some((s) => !s.title.trim())) return setError("每个步骤都需要一个名称");
    setBusy(true);
    const ok = await store.commit({ type: "journey.save", journey: { ...draft, name: draft.name.trim() } }, existing ? `修改旅程「${draft.name}」` : `新建旅程「${draft.name}」`);
    setBusy(false);
    if (ok) {
      onSaved?.(draft.id);
      close();
    }
  };
  const remove = async () => {
    setBusy(true);
    const ok = await store.commit({ type: "journey.delete", id: id ?? "" }, `删除旅程「${existing?.name}」`);
    setBusy(false);
    if (ok) {
      onDeleted?.();
      close();
    }
  };

  const numbered = draft.steps.filter((s) => !s.optional).length;

  return (
    <Modal title={existing ? "编辑旅程" : "新建旅程"} close={close} className="editor journey">
      <div className="two">
        <label className="field grow">
          <span>旅程名称</span>
          <input value={draft.name} maxLength={120} autoFocus onChange={(e) => set({ name: e.target.value })} placeholder="例如：从教师开课到学生选课" />
        </label>
        <label className="field grow">
          <span>目标（要达成什么）</span>
          <input value={draft.goal} maxLength={4000} onChange={(e) => set({ goal: e.target.value })} placeholder="例如：教师完成课程送审和发布，学生完成选课" />
        </label>
      </div>

      <section>
        <h4>
          角色 <small>泳道的行</small>
        </h4>
        <div className="chips">
          {draft.roles.map((role) => {
            const Icon = roleIcon(role.icon);
            return (
              <span key={role.id} className="chip on role-chip">
                <i>
                  <Icon size={15} />
                </i>
                <input value={role.name} maxLength={60} onChange={(e) => set({ roles: draft.roles.map((r) => (r.id === role.id ? { ...r, name: e.target.value } : r)) })} />
                <select
                  aria-label={`${role.name} 的图标`}
                  value={role.icon}
                  onChange={(e) => set({ roles: draft.roles.map((r) => (r.id === role.id ? { ...r, icon: e.target.value } : r)) })}
                >
                  {ROLE_ICON_KEYS.map((key) => (
                    <option key={key} value={key}>
                      {ROLE_ICON_NAMES[key] ?? key}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="chip-x"
                  aria-label={`删除角色 ${role.name}`}
                  onClick={() =>
                    set({
                      roles: draft.roles.filter((r) => r.id !== role.id),
                      steps: draft.steps.map((s) => (s.roleId === role.id ? { ...s, roleId: null } : s)),
                    })
                  }
                >
                  <Trash2 size={13} />
                </button>
              </span>
            );
          })}
          <span className="chip add">
            <input value={newRole} placeholder="新角色名" maxLength={60} onChange={(e) => setNewRole(e.target.value)} />
            <button
              type="button"
              className="chip-main"
              onClick={() => {
                if (!newRole.trim()) return;
                set({ roles: [...draft.roles, { id: uid("role"), name: newRole.trim(), icon: "user" }] });
                setNewRole("");
              }}
            >
              <Plus size={13} /> 添加
            </button>
          </span>
        </div>
      </section>

      <section>
        <h4>
          阶段 <small>泳道的列，从左到右</small>
        </h4>
        <div className="chips">
          {draft.phases.map((phase, i) => (
            <span key={phase.id} className="chip on">
              <input
                value={phase.name}
                maxLength={60}
                aria-label={`阶段 ${i + 1}`}
                onChange={(e) => set({ phases: draft.phases.map((p) => (p.id === phase.id ? { ...p, name: e.target.value } : p)) })}
              />
              <button type="button" className="chip-x" aria-label="左移" disabled={i === 0} onClick={() => set({ phases: move(draft.phases, i, i - 1) })}>
                <ArrowLeft size={13} />
              </button>
              <button type="button" className="chip-x" aria-label="右移" disabled={i === draft.phases.length - 1} onClick={() => set({ phases: move(draft.phases, i, i + 1) })}>
                <ArrowRight size={13} />
              </button>
              <button
                type="button"
                className="chip-x"
                aria-label={`删除阶段 ${phase.name}`}
                onClick={() =>
                  set({
                    phases: draft.phases.filter((p) => p.id !== phase.id),
                    steps: draft.steps.map((s) => (s.phaseId === phase.id ? { ...s, phaseId: null } : s)),
                  })
                }
              >
                <Trash2 size={13} />
              </button>
            </span>
          ))}
          <span className="chip add">
            <input value={newPhase} placeholder="新阶段名" maxLength={60} onChange={(e) => setNewPhase(e.target.value)} />
            <button
              type="button"
              className="chip-main"
              onClick={() => {
                if (!newPhase.trim()) return;
                set({ phases: [...draft.phases, { id: uid("phase"), name: newPhase.trim() }] });
                setNewPhase("");
              }}
            >
              <Plus size={13} /> 添加
            </button>
          </span>
        </div>
      </section>

      <section>
        <h4>
          步骤 <small>主线共 {numbered} 步；可选步骤不占序号</small>
        </h4>
        {!draft.steps.length && <p className="muted">还没有步骤。每个步骤选择一个角色和一个阶段；没有系统支撑的步骤可以不绑定模块，会以虚线显示为能力缺口。</p>}
        {draft.steps.map((s, i) => {
          const main = draft.steps.filter((x, k) => k < i && !x.optional).length + 1;
          return (
            <div className={"step-card" + (s.optional ? " optional" : "")} key={s.id}>
              <div className="row">
                <span className="step-no">{s.optional ? "可选" : main}</span>
                <input className="grow" value={s.title} maxLength={120} placeholder="步骤名，例如：收到待办" aria-label={`第 ${i + 1} 个步骤的名称`} onChange={(e) => patchStep(s.id, { title: e.target.value })} />
                <select value={s.moduleId ?? ""} aria-label="绑定的模块" onChange={(e) => patchStep(s.id, { moduleId: e.target.value || null, kind: e.target.value ? "system" : s.kind === "offline" ? "offline" : "gap" })}>
                  <option value="">不绑定模块（{s.kind === "offline" ? "线下步骤" : "能力缺口"}）</option>
                  {modules.map(({ module: m, depth }) => (
                    <option key={m.id} value={m.id}>
                      {"　".repeat(depth) + m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="row">
                <select value={s.roleId ?? ""} aria-label="角色" onChange={(e) => patchStep(s.id, { roleId: e.target.value || null })}>
                  <option value="">未安排角色</option>
                  {draft.roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name || "未命名角色"}
                    </option>
                  ))}
                </select>
                <select value={s.phaseId ?? ""} aria-label="阶段" onChange={(e) => patchStep(s.id, { phaseId: e.target.value || null })}>
                  <option value="">未安排阶段</option>
                  {draft.phases.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name || "未命名阶段"}
                    </option>
                  ))}
                </select>
                <label className="check">
                  <input type="checkbox" checked={s.optional} onChange={(e) => patchStep(s.id, { optional: e.target.checked })} />
                  可选步骤
                </label>
                {!s.moduleId && (
                  <label className="check">
                    <input type="checkbox" checked={s.kind === "offline"} onChange={(e) => patchStep(s.id, { kind: e.target.checked ? "offline" : "gap" })} />
                    线下完成
                  </label>
                )}
                <span className="spacer" />
                <button type="button" className="icon" aria-label="上移" disabled={i === 0} onClick={() => set({ steps: move(draft.steps, i, i - 1) })}>
                  <ArrowUp size={15} />
                </button>
                <button type="button" className="icon" aria-label="下移" disabled={i === draft.steps.length - 1} onClick={() => set({ steps: move(draft.steps, i, i + 1) })}>
                  <ArrowDown size={15} />
                </button>
                <button type="button" className="icon" aria-label="删除步骤" onClick={() => dropStep(s.id)}>
                  <Trash2 size={15} />
                </button>
              </div>
              <div className="row">
                <input className="grow" value={s.action} maxLength={2000} placeholder="用户动作：谁做了什么" aria-label="用户动作" onChange={(e) => patchStep(s.id, { action: e.target.value })} />
                <input className="grow" value={s.note} maxLength={4000} placeholder="条件或说明（可选）" aria-label="条件或说明" onChange={(e) => patchStep(s.id, { note: e.target.value })} />
              </div>
            </div>
          );
        })}
        <button className="link" onClick={() => set({ steps: [...draft.steps, blankStep(draft)] })}>
          <Plus size={14} /> 添加步骤
        </button>
      </section>

      <section>
        <h4>
          连线 <small>相邻的主线步骤之间默认是「通过」。退回、可选路径等分支在这里添加。</small>
        </h4>
        {!draft.connections.length && <p className="muted">还没有额外连线。例如：审核步骤「退回」到编辑步骤，或某个线下步骤走「可选」路径。</p>}
        {draft.connections.map((c) => {
          const patch = (next: Partial<Connection>) => set({ connections: draft.connections.map((x) => (x.id === c.id ? { ...x, ...next } : x)) });
          return (
            <div className="row conn" key={c.id}>
              <select value={c.from} aria-label="起点" onChange={(e) => patch({ from: e.target.value })}>
                {draft.steps.map((s) => (
                  <option key={s.id} value={s.id}>
                    {stepName(s.id)}
                  </option>
                ))}
              </select>
              <select value={c.kind} aria-label="连线类型" onChange={(e) => patch({ kind: e.target.value as ConnectionKind })}>
                {(Object.keys(KIND_LABEL) as ConnectionKind[]).map((kind) => (
                  <option key={kind} value={kind}>
                    {KIND_LABEL[kind]}
                  </option>
                ))}
              </select>
              <span>→</span>
              <select value={c.to} aria-label="终点" onChange={(e) => patch({ to: e.target.value })}>
                {draft.steps.map((s) => (
                  <option key={s.id} value={s.id}>
                    {stepName(s.id)}
                  </option>
                ))}
              </select>
              <input value={c.label} maxLength={60} placeholder="标注，如「退回修改」" aria-label="连线标注" onChange={(e) => patch({ label: e.target.value })} />
              <button type="button" className="icon" aria-label="删除连线" onClick={() => set({ connections: draft.connections.filter((x) => x.id !== c.id) })}>
                <Trash2 size={15} />
              </button>
            </div>
          );
        })}
        {draft.steps.length >= 2 && (
          <button className="link" onClick={() => set({ connections: [...draft.connections, { id: uid("conn"), from: draft.steps[draft.steps.length - 2].id, to: draft.steps[draft.steps.length - 1].id, kind: "return", label: "" }] })}>
            <Plus size={14} /> 添加连线
          </button>
        )}
      </section>

      <ErrorText>{error}</ErrorText>
      <footer>
        {existing && !confirmDelete && (
          <button type="button" className="link danger-text" onClick={() => setConfirmDelete(true)}>
            <Trash2 size={14} /> 删除旅程…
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
          <b>删除旅程「{existing?.name}」？</b>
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

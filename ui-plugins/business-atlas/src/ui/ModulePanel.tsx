import { ArrowRight, ChevronRight, Pencil, Plus } from "lucide-react";
import { children, descendants, moduleUsage, type Usage } from "../shared/selectors.ts";
import type { AtlasState, Id, Module } from "../shared/types.ts";
import { moduleIcon } from "./icons.tsx";
import { Metrics } from "./Metrics.tsx";

/** 「第 3、5 步 · 收到待办 等」 */
const usageLine = (journey: NonNullable<Usage["journey"]>, indexes: number[]) => {
  const nums = indexes.map((i) => (journey.steps[i].optional ? "可选步骤" : `第 ${i + 1} 步`));
  const first = journey.steps[indexes[0]]?.title ?? "";
  return `${nums.join("、")} · ${first}${indexes.length > 1 ? " 等" : ""}`;
};

interface Props {
  state: AtlasState;
  module: Module;
  journeyId: Id | null;
  statsDate: string;
  today: string;
  /** 窄窗口下不排「查看模块详情」（面板本身就是浮层）。 */
  compact: boolean;
  onEdit(id: Id): void;
  onAdd(parentId: Id): void;
  onOpen(id: Id, tab?: "info" | "tech"): void;
  onLocate(journeyId: Id, stepIndex: number): void;
  onSelect(id: Id): void;
}

/** 右侧面板：能力、说明、服务与接口数量、关联旅程，以及管理入口。 */
export function ModulePanel({ state, module, journeyId, statsDate, today, compact, onEdit, onAdd, onOpen, onLocate, onSelect }: Props) {
  const Icon = moduleIcon(module.icon);
  const isDomain = module.parentId === null;
  const scope = isDomain ? [module.id, ...descendants(state.modules, module.id).map((x) => x.id)] : [module.id];
  // 领域层面把所有下级模块涉及的旅程合并，同一旅程的步骤去重排序。
  const merged = new Map<Id, Usage>();
  for (const id of scope) {
    for (const usage of moduleUsage(state, id)) {
      const prev = merged.get(usage.journey.id);
      merged.set(
        usage.journey.id,
        prev ? { journey: usage.journey, indexes: [...new Set([...prev.indexes, ...usage.indexes])].sort((a, b) => a - b) } : usage,
      );
    }
  }
  const usage = [...merged.values()];
  const subs = children(state.modules, module.id);
  const capabilities = module.capabilityIds.flatMap((id) => state.capabilities.filter((c) => c.id === id));
  const parent = state.modules.find((x) => x.id === module.parentId);
  return (
    <>
      <div className="heading">
        <i>
          <Icon />
        </i>
        <div>
          <h2>{module.name}</h2>
          <small>
            {isDomain ? `业务领域 · ${scope.length - 1} 个功能` : `${parent?.name ?? "上级"} / 功能模块`}
            {subs.length && !isDomain ? ` · ${subs.length} 个下级` : ""}
          </small>
        </div>
        <button className="icon" title="编辑" aria-label={`编辑 ${module.name}`} onClick={() => onEdit(module.id)}>
          <Pencil size={16} />
        </button>
      </div>
      <h3>业务能力</h3>
      <p className="wrap">{capabilities.map((c) => c.name).join("、") || "还没有填写业务能力"}</p>
      {capabilities.map(
        (c) =>
          (c.rules.length > 0 || c.roles.length > 0) && (
            <p key={c.id} className="muted wrap">
              {c.roles.length > 0 && `角色：${c.roles.join("、")} `}
              {c.rules.length > 0 && `规则：${c.rules.join("；")}`}
            </p>
          ),
      )}
      {module.description && <p className="muted">{module.description}</p>}
      <Metrics state={state} moduleIds={scope} date={statsDate} today={today} onOpen={() => onOpen(module.id, "tech")} />
      <p className="muted tiny">
        {isDomain ? "领域内共享的接口只计一次" : "共享接口的请求量包含所有调用方"}，点数字看明细
      </p>
      <div className="related">
        <h3>
          {isDomain ? "领域内涉及的旅程" : "关联旅程"} <em>{usage.length}</em>
        </h3>
        {usage.map(({ journey, indexes }) => (
          <button key={journey.id} className={journey.id === journeyId ? "picked" : ""} onClick={() => onLocate(journey.id, indexes[0])}>
            <div>
              {journey.name}
              <small>{usageLine(journey, indexes)}</small>
            </div>
            <ChevronRight size={17} />
          </button>
        ))}
        {!usage.length && <p className="muted">{isDomain ? "这个领域还没有出现在任何旅程里" : "还没有关联旅程"}</p>}
      </div>
      {subs.length > 0 && (
        <div className="related">
          <h3>
            下级功能 <em>{subs.length}</em>
          </h3>
          {subs.map((sub) => (
            <button key={sub.id} onClick={() => onSelect(sub.id)}>
              <div>{sub.name}</div>
              <ChevronRight size={17} />
            </button>
          ))}
        </div>
      )}
      <div className="aside-actions">
        <button className="outlined" onClick={() => onAdd(module.id)}>
          <Plus size={16} /> 添加下级
        </button>
        {!compact && (
          <button className="outlined wide" onClick={() => onOpen(module.id)}>
            查看模块详情 <ArrowRight size={17} />
          </button>
        )}
      </div>
    </>
  );
}

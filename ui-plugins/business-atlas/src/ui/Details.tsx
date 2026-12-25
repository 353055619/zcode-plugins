import { ArrowRight, ChevronRight, ExternalLink, Pencil } from "lucide-react";
import { useEffect, useState } from "react";
import { ancestors, descendants, moduleUsage } from "../shared/selectors.ts";
import type { AtlasState, Id } from "../shared/types.ts";
import { moduleIcon } from "./icons.tsx";
import { Modal } from "./Modal.tsx";
import { Services } from "./Services.tsx";
import type { AtlasStore } from "./useAtlas.ts";

interface Props {
  store: AtlasStore;
  id: Id;
  initialTab: "info" | "tech";
  endpointId?: Id;
  /** 共享的请求量统计日期。 */
  date: string;
  close: () => void;
  onEdit(id: Id): void;
  onOpenModule(id: Id): void;
  onLocate(journeyId: Id, stepIndex: number): void;
  onDate(date: string): void;
  openLink(url: string): void;
}

const isWeb = (url: string) => /^https?:\/\//i.test(url);

/** 模块详情：业务详情与微服务接口两个页签。 */
export function Details({ store, id, initialTab, endpointId, date, close, onEdit, onOpenModule, onLocate, onDate, openLink }: Props) {
  const state: AtlasState | null = store.state;
  const [tab, setTab] = useState<"info" | "tech">(initialTab);
  const module = state?.modules.find((m) => m.id === id);
  useEffect(() => setTab(initialTab), [initialTab, endpointId]);
  if (!state || !module) return null;

  const Icon = moduleIcon(module.icon);
  const isDomain = module.parentId === null;
  const scope = isDomain ? [module.id, ...descendants(state.modules, module.id).map((m) => m.id)] : [module.id];
  const usage = moduleUsage(state, module.id);
  const capabilities = module.capabilityIds.flatMap((cid) => state.capabilities.filter((c) => c.id === cid));
  const pages = module.pageIds.flatMap((pid) => state.pages.filter((p) => p.id === pid));
  const subs = state.modules.filter((m) => m.parentId === module.id);
  const where = isDomain ? `业务领域 · ${scope.length - 1} 个下级功能` : `${ancestors(state.modules, module.id).map((m) => m.name).join(" / ")} / 功能模块`;
  const locate = (journeyId: Id, index: number) => {
    close();
    onLocate(journeyId, index);
  };

  return (
    <Modal title="模块详情" close={close} className="detail">
      <div className="heading detail-head">
        <i>
          <Icon />
        </i>
        <div>
          <h2>{module.name}</h2>
          <small>{where}</small>
        </div>
        <button className="outlined" onClick={() => onEdit(module.id)}>
          <Pencil size={14} /> 编辑
        </button>
      </div>
      <div className="subtabs" role="tablist">
        <button className={tab === "info" ? "on" : ""} onClick={() => setTab("info")}>
          业务详情
        </button>
        <button className={tab === "tech" ? "on" : ""} onClick={() => setTab("tech")}>
          微服务与接口
        </button>
      </div>
      {tab === "tech" ? (
        <Services
          store={store}
          scope={scope}
          editId={isDomain ? null : module.id}
          date={date}
          today={store.today}
          focus={endpointId}
          onDate={onDate}
          onLocate={locate}
          onOpenModule={onOpenModule}
        />
      ) : (
        <>
          <h3>业务能力</h3>
          {!capabilities.length && <p className="muted">还没有填写业务能力。</p>}
          {capabilities.map((c) => (
            <div className="cap" key={c.id}>
              <b>{c.name}</b>
              {c.description && <p className="wrap">{c.description}</p>}
              {c.roles.length > 0 && <small>角色：{c.roles.join("、")}</small>}
              {c.rules.length > 0 && (
                <ul className="rules">
                  {c.rules.map((rule, i) => (
                    <li key={i}>{rule}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
          {module.description && (
            <>
              <h3>说明</h3>
              <p className="wrap">{module.description}</p>
            </>
          )}
          <h3>
            关联页面 <em>{pages.length}</em>
          </h3>
          {!pages.length && <p className="muted">还没有关联页面。</p>}
          {pages.map((p) => (
            <div className="page" key={p.id}>
              <b>{p.name}</b>
              <code>{p.route || "（未填路径）"}</code>
              {p.note && <small>{p.note}</small>}
            </div>
          ))}
          {module.docs.length > 0 && (
            <>
              <h3>文档与链接</h3>
              {module.docs.map((d) => (
                <button
                  key={d.id}
                  className="linkrow"
                  disabled={!isWeb(d.url)}
                  title={isWeb(d.url) ? d.url : "内部路径，请复制后在自己的工具里打开"}
                  onClick={() => isWeb(d.url) && openLink(d.url)}
                >
                  <div>
                    {d.title || d.url}
                    <small className="mono wrap">{d.url}</small>
                  </div>
                  {isWeb(d.url) ? <ExternalLink size={16} /> : null}
                </button>
              ))}
            </>
          )}
          {isDomain && subs.length > 0 && (
            <>
              <h3>下级功能</h3>
              {subs.map((sub) => (
                <button className="linkrow" key={sub.id} onClick={() => onOpenModule(sub.id)}>
                  <div>{sub.name}</div>
                  <ChevronRight size={17} />
                </button>
              ))}
            </>
          )}
          <h3>旅程中的使用位置</h3>
          {!usage.length && <p className="muted">{isDomain ? "业务领域本身不绑定步骤，请在下级功能里查看。" : "还没有出现在任何旅程里。"}</p>}
          {usage.flatMap(({ journey, indexes }) =>
            indexes.map((i) => (
              <button className="linkrow" key={journey.id + i} onClick={() => locate(journey.id, i)}>
                <div>
                  {journey.name}
                  <small>
                    {journey.roles.find((r) => r.id === journey.steps[i].roleId)?.name ?? "未安排角色"} · {journey.steps[i].optional ? "可选步骤" : `第 ${i + 1} 步`} ·{" "}
                    {journey.steps[i].title}
                  </small>
                </div>
                <ArrowRight size={17} />
              </button>
            )),
          )}
        </>
      )}
    </Modal>
  );
}

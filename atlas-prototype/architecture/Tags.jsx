import React, { useState } from "react";
import { Tag, X, Plus } from "lucide-react";
const key = "atlas.4a.tags.v1";
export function useTags() {
  const [tags, set] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(key)) || {};
    } catch {
      return {};
    }
  });
  const [error, warn] = useState(false);
  function save(id, list) {
    const next = { ...tags, [id]: list };
    set(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
      warn(false);
    } catch {
      warn(true);
    }
  }
  return { tags, save, error };
}
export function TagEditor({ id, tags, save, error }) {
  const [draft, type] = useState(""),
    [editing, edit] = useState(false);
  const list = tags[id] || [];
  function add(value) {
    const name = value.trim();
    if (!name) return;
    if (!list.includes(name)) save(id, [...list, name]);
    type("");
    edit(false);
  }
  return (
    <div className="tagBox">
      <div>
        <Tag size={14} />
        {list.map((t) => (
          <span key={t}>
            {t}
            <button
              aria-label={"删除标签 " + t}
              onClick={() =>
                save(
                  id,
                  list.filter((x) => x !== t),
                )
              }
            >
              <X size={12} />
            </button>
          </span>
        ))}
        <button onClick={() => edit(!editing)}>
          <Plus size={14} />
          标签
        </button>
      </div>
      {editing && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add(draft);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") edit(false);
          }}
        >
          <input
            aria-label="标签名称"
            autoFocus
            placeholder="如 自研、教务门户"
            value={draft}
            onChange={(e) => type(e.target.value)}
          />
          <button type="submit" disabled={!draft.trim()}>
            添加
          </button>
          <div>
            {[...new Set(Object.values(tags).flat())]
              .filter((t) => !list.includes(t) && t.includes(draft.trim()))
              .slice(0, 8)
              .map((t) => (
                <button key={t} type="button" onClick={() => add(t)}>
                  {t}
                </button>
              ))}
          </div>
          <small>保存在本浏览器，跨视图和环境共用。搜索 #标签名 可查找。</small>
        </form>
      )}
      {error && <small>存储受限，刷新后本次修改将丢失。</small>}
    </div>
  );
}

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

interface Props {
  title?: ReactNode;
  close: () => void;
  children: ReactNode;
  className?: string;
  /** 右上角标题栏之外的操作区。 */
  aside?: ReactNode;
}

/**
 * 对话框。优先用原生模态对话框；宿主禁用时退化为普通弹出层，功能不受影响。
 */
export function Modal({ title, close, children, className = "", aside }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    try {
      if (!el.open) el.showModal();
    } catch {
      el.setAttribute("open", "");
    }
  }, []);
  return (
    <dialog
      ref={ref}
      className={"modal " + className}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target === ref.current) close();
      }}
    >
      <article>
        {title !== undefined && (
          <div className="modal-head">
            <div className="modal-title">{title}</div>
            {aside}
            <button className="icon" aria-label="关闭" onClick={close}>
              <X />
            </button>
          </div>
        )}
        {children}
      </article>
    </dialog>
  );
}

/** 表单里的一行字段。 */
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

/** 需要用户确认的危险操作说明。 */
export function ImpactList({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="impact">
      <b>影响范围</b>
      <ul>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p className="error" role="alert">
      {children}
    </p>
  );
}

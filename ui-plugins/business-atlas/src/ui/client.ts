import type { CallToolResult } from "@modelcontextprotocol/client";
import { EmptyResultSchema } from "@modelcontextprotocol/core";
import type { App } from "@modelcontextprotocol/ext-apps";
import type { ToolError } from "../shared/types.ts";

export interface RecentEntry {
  directory: string;
  name: string;
  at: string;
}

export interface CurrentInfo {
  directory: string;
  name: string;
  revision: number;
  updatedAt?: string;
  error?: { code: string; message: string };
}

export interface Status {
  current: CurrentInfo | null;
  recent: RecentEntry[];
  home: string;
  today: string;
  sample: string;
  /** 新建系统时建议的目录。 */
  suggest?: string;
}

/** 工具调用失败。code 与服务端的错误码一致，界面据此给出恢复动作。 */
export class ClientError extends Error {
  code: string;
  detail: Record<string, unknown>;
  constructor(code: string, message: string, detail: Record<string, unknown> = {}) {
    super(message);
    this.code = code;
    this.detail = detail;
  }
}

export interface Client {
  status(): Promise<Status>;
  call<T = Record<string, unknown>>(name: string, args?: Record<string, unknown>): Promise<T>;
}

const textOf = (result: CallToolResult) =>
  result.content.find((c): c is { type: "text"; text: string } => c.type === "text")?.text ?? "";

/** 解析工具结果：优先用结构化数据，失败时还原成 ClientError。 */
export function unwrap(result: CallToolResult): Record<string, unknown> {
  const structured = result.structuredContent;
  const error = (structured as { error?: ToolError } | undefined)?.error;
  if (result.isError) {
    const text = textOf(result);
    throw new ClientError(error?.code ?? "tool_error", error?.message ?? (text || "操作没有完成"), error?.detail);
  }
  if (structured && typeof structured === "object") return structured as Record<string, unknown>;
  // 个别宿主可能不透传 structuredContent，这时从文本里找回 JSON。
  try {
    const parsed = JSON.parse(textOf(result)) as unknown;
    if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
  } catch {
    /* 文本不是 JSON，按原样返回 */
  }
  return { message: textOf(result) };
}

/** 面板页面里的客户端：所有请求经宿主转给自己的 MCP 服务端。 */
export function createHostClient(app: App): Client {
  const invoke = async (name: string, args: Record<string, unknown>) => {
    try {
      return await app.callServerTool({ name, arguments: args });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new ClientError("transport", `无法连接到版图服务：${message}`);
    }
  };
  return {
    async status() {
      return unwrap(await invoke("system_status", {})) as unknown as Status;
    },
    async call<T>(name: string, args = {}) {
      return unwrap(await invoke(name, args)) as T;
    },
  };
}

/** 与数据无关的宿主能力：主题上下文和会话内的视图状态。 */
export interface HostExtras {
  context(): Record<string, unknown> | undefined;
  supportsViewState(): boolean;
  saveViewState(state: Record<string, unknown>): Promise<void>;
  /** 打开外部链接：交给宿主处理，沙箱页面自己不一定能开新窗口。 */
  openLink(url: string): Promise<void>;
}

export function createHostExtras(app: App): HostExtras {
  return {
    context: () => app.getHostContext() as unknown as Record<string, unknown> | undefined,
    supportsViewState: () => Boolean(app.getHostCapabilities()?.experimental?.["zcode/widgetState"]),
    async openLink(url) {
      if (app.getHostCapabilities()?.openLinks) {
        await app.openLink({ url });
        return;
      }
      window.open(url, "_blank", "noopener");
    },
    async saveViewState(state) {
      // 视图状态只是临时的呈现状态（选中项、视口等）；正式数据始终在服务端的目录里。
      await app.request({ method: "ui/set-widget-state", params: { widgetState: state } }, EmptyResultSchema);
    },
  };
}

export function widgetStateOf(context: Record<string, unknown> | undefined): Record<string, unknown> | null {
  const value = context?.["zcode/widgetState"];
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

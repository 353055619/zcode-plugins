/**
 * 开发用的「假宿主」：用官方 AppBridge 把构建出来的面板页面装进 iframe，
 * 面板发出的工具调用经 /mcp 转发给真实的服务端进程。
 * 只用来在浏览器里验证产物；真实宿主的行为以 ZCode 为准。
 */
import { Client } from "@modelcontextprotocol/client";
import { AppBridge, PostMessageTransport } from "@modelcontextprotocol/ext-apps/app-bridge";

/** 一条消息一次 POST；请求等回应，通知不等。 */
class HttpTransport {
  onmessage: ((message: { jsonrpc: "2.0"; [key: string]: unknown }) => void) | undefined;
  onclose: (() => void) | undefined;
  onerror: ((error: Error) => void) | undefined;

  async start(): Promise<void> {}

  async send(message: { jsonrpc: "2.0"; id?: unknown; method?: string }): Promise<void> {
    const response = await fetch("/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(message) });
    // 通知和对服务端请求的回应没有回复
    if (message.id === undefined || message.method === undefined) return;
    const reply = (await response.json()) as { jsonrpc: "2.0"; id: unknown };
    this.onmessage?.({ jsonrpc: "2.0", ...reply });
  }

  async close(): Promise<void> {
    this.onclose?.();
  }
}

const status = document.getElementById("status") as HTMLElement;
try {
  const client = new Client({ name: "atlas-dev-host", version: "0.0.0" });
  await client.connect(new HttpTransport());

  const iframe = document.getElementById("app") as HTMLIFrameElement;
  const bridge = new AppBridge(
    client,
    { name: "atlas-dev-host", version: "0.0.0" },
    { openLinks: {}, serverTools: {}, logging: {} },
    {
      hostContext: {
        displayMode: "fullscreen",
        theme: "light",
        platform: "web",
        locale: "zh-CN",
        maxMessageSize: 4_000_000,
        safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0 },
        containerDimensions: { width: 1280, height: 760 },
        availableDisplayModes: ["fullscreen"],
      },
    },
  );
  bridge.oninitialized = () => {
    status.textContent = "面板已完成初始化";
    (window as unknown as { __atlasReady: boolean }).__atlasReady = true;
  };
  // host.html?reduced=1：按「减少动态效果」的系统设置加载面板
  iframe.src = new URLSearchParams(location.search).has("reduced") ? "/app.html?reduced=1" : "/app.html";
  await bridge.connect(new PostMessageTransport(iframe.contentWindow!, iframe.contentWindow!));
  (window as unknown as { __atlasBridge: unknown }).__atlasBridge = bridge;
} catch (error) {
  status.textContent = `连接失败：${(error as Error).message}`;
  throw error;
}

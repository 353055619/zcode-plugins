/**
 * 业务能力版图工作台 —— MCP 服务端入口。
 * 所有工具都只给面板页面使用（visibility: ["app"]），另有一个 open_atlas 供对话里打开面板。
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { NodeStorage } from "./node-storage.ts";
import { AtlasService, TOOLS } from "./service.ts";
import { publicSchemaOf, toResult } from "./protocol.ts";
import { SYSTEM_KIND } from "../shared/types.ts";

export const PLUGIN_NAME = "business-atlas";
export const PANEL_URI = `ui://${PLUGIN_NAME}/app.html`;
export const SURFACE_ID = "atlas";
export const APP_MIME = "text/html;profile=mcp-app";

const here = dirname(fileURLToPath(import.meta.url));
const build = JSON.parse(readFileSync(join(here, "build-info.json"), "utf8")) as { version: string };
const html = readFileSync(join(here, "ui", "app.html"), "utf8");

// 宿主会把 ${ZCODE_PLUGIN_DATA} 替换成插件专属目录；没替换成功时退回默认位置，避免把数据写进项目目录。
const supplied = process.env.ZCODE_ATLAS_DATA || process.env.ZCODE_PLUGIN_DATA || "";
const dataDir = supplied.startsWith("/") && !supplied.includes("$")
  ? supplied
  : join(homedir(), ".zcode", "plugin-data", PLUGIN_NAME);
const home = homedir();

export const service = new AtlasService(new NodeStorage(), join(dataDir, "prefs.json"), {
  home,
  resolvePath: (input) => resolve(input.replace(/^~(?=\/|$)/, home)),
});

export function createServer(): McpServer {
  const server = new McpServer({ name: PLUGIN_NAME, version: build.version }, { capabilities: { resources: {}, tools: {} } });
  const metadata = { ui: { prefersBorder: false, backgroundRetention: true } };

  server.registerResource(
    "app",
    PANEL_URI,
    { mimeType: APP_MIME, title: "业务能力版图工作台", _meta: metadata },
    async () => ({ contents: [{ uri: PANEL_URI, mimeType: APP_MIME, _meta: metadata, text: html }] }),
  );

  for (const tool of TOOLS) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: publicSchemaOf(tool.schema),
        annotations: tool.annotations,
        _meta: { ui: { visibility: ["app"] } },
      },
      async (args: unknown) => toResult(await service.call(tool.name, args)),
    );
  }

  // 对话里可调用：打开面板，并告诉模型当前打开的是哪个系统。
  server.registerTool(
    "open_atlas",
    {
      title: "打开业务能力版图",
      description:
        "Open the Business Atlas workbench panel: the business capability map, user journeys, and the module ↔ microservice ↔ API reverse lookup. " +
        "The panel is interactive; this tool only reports which system is currently open. Data lives in a local directory chosen by the user.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      _meta: { ui: { resourceUri: PANEL_URI, surface: SURFACE_ID, visibility: ["model", "app"] } },
    },
    async () => {
      const store = service.current;
      if (!store) {
        return {
          structuredContent: { opened: true, system: null },
          content: [{ type: "text" as const, text: "业务能力版图工作台已打开，但还没有选择数据目录。请在面板里新建系统或打开已有目录。" }],
        };
      }
      const { state } = await store.peek();
      const text = `业务能力版图已打开：「${state.system.name}」（${state.modules.length} 个功能模块、${state.journeys.length} 条用户旅程、${state.services.length} 个微服务、${state.endpoints.length} 个接口）。数据目录：${store.dir}`;
      return {
        structuredContent: {
          opened: true,
          system: { kind: SYSTEM_KIND, name: state.system.name, directory: store.dir, revision: state.system.revision },
        },
        content: [{ type: "text" as const, text }],
      };
    },
  );

  return server;
}

const server = createServer();
await service.init();
await server.connect(new StdioServerTransport());

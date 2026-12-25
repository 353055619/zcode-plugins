import { App } from "@modelcontextprotocol/ext-apps";
import { useDocumentTheme, useHostStyles } from "@modelcontextprotocol/ext-apps/react";
import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Atlas } from "./Atlas.tsx";
import { createHostClient, createHostExtras } from "./client.ts";
import { useAtlas } from "./useAtlas.ts";
import "./atlas.css";

// 页面上只有一个 App 连接；处理器要在 connect 之前注册，才不会漏掉最初的工具结果。
const app = new App({ name: "business-atlas", version: __BUILD_VERSION__ }, {}, { autoResize: false });
await app.connect();

const client = createHostClient(app);
const extras = createHostExtras(app);

function Root() {
  useHostStyles(app);
  const theme = useDocumentTheme();
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.lang = "zh-CN";
  }, [theme]);
  const store = useAtlas(client);
  return <Atlas store={store} extras={extras} />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);

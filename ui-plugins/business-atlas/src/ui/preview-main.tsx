/**
 * 浏览器预览入口：不经过 ZCode 宿主，直接用内存版存储跑同一套服务层。
 * 数据保存在当前浏览器的 localStorage 里，只用于预览和交互检查，不是正式的数据目录。
 * URL 参数：?blank 打开空白系统；?reset 清空预览数据后重新载入示例。
 */
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { AtlasService } from "../server/service.ts";
import { MemoryStorage } from "../server/storage.ts";
import { SAMPLE_NAME } from "../shared/sample.ts";
import { Atlas } from "./Atlas.tsx";
import { ClientError, type Client, type HostExtras } from "./client.ts";
import { useAtlas } from "./useAtlas.ts";
import "./atlas.css";

const KEY = "business-atlas.preview.v1";
const params = new URLSearchParams(location.search);
const storage = new MemoryStorage();
if (!params.has("reset")) {
  try {
    for (const [path, entry] of Object.entries(JSON.parse(localStorage.getItem(KEY) ?? "{}"))) {
      storage.files.set(path, entry as { data: string; time: number });
    }
  } catch {
    // 预览数据损坏时从空白开始。
  }
}
let timer = 0;
const persist = () => {
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(storage.files)));
    } catch {
      // 存不下就算了，预览数据丢了可以重置。
    }
  }, 300);
};
const patch = storage.writeTemp.bind(storage);
storage.writeTemp = async (path, data) => {
  const tmp = await patch(path, data);
  persist();
  return tmp;
};

const service = new AtlasService(storage, "/preview/.prefs", {
  home: "/preview",
  suggest: (name) => `/preview/${name}`,
});
await service.init();
if (!service.current) {
  await service.call("system_create", { directory: `/preview/${params.has("blank") ? "空白系统" : SAMPLE_NAME}`, sample: !params.has("blank") });
}

const unpack = (payload: Awaited<ReturnType<AtlasService["call"]>>) => {
  if (payload.ok) return payload.data;
  throw new ClientError(payload.error.code, payload.error.message, payload.error.detail);
};
const client: Client = {
  status: async () => unpack(await service.call("system_status", {})) as never,
  call: async <T,>(name: string, args = {}) => unpack(await service.call(name, args)) as T,
};
const VIEW_KEY = "business-atlas.preview.view";
const extras: HostExtras = {
  context: () => ({ theme: "light", locale: "zh-CN", "zcode/widgetState": JSON.parse(localStorage.getItem(VIEW_KEY) ?? "null") }),
  supportsViewState: () => true,
  saveViewState: async (state) => localStorage.setItem(VIEW_KEY, JSON.stringify(state)),
  openLink: async (url) => {
    window.open(url, "_blank", "noopener");
  },
};

function Preview() {
  const store = useAtlas(client);
  const [theme, setTheme] = useState("light");
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  return (
    <>
      <Atlas store={store} extras={extras} />
      <div className="preview-bar">
        浏览器预览：数据只存在这个浏览器里，不是真实的文件目录。
        <select value={theme} onChange={(e) => setTheme(e.target.value)} aria-label="预览主题">
          <option value="light">浅色</option>
          <option value="dark">深色</option>
        </select>
        <a href="?reset">重置为示例</a>
        <a href="?reset&blank">空白系统</a>
      </div>
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Preview />
  </StrictMode>,
);

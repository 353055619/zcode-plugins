import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// 界面打成一个自包含的 HTML：脚本、样式全部内联，由插件自己的 MCP 资源提供给宿主。
// 默认入口是 index.html（插件页面）；--mode preview 时构建 preview.html（浏览器预览）。
export default defineConfig(({ mode }) => ({
  plugins: [react(), viteSingleFile()],
  define: { __BUILD_VERSION__: JSON.stringify(process.env.npm_package_version ?? "dev") },
  build: {
    outDir: mode === "preview" ? "dist-preview" : "dist/ui",
    emptyOutDir: true,
    target: "es2022",
    cssCodeSplit: false,
    minify: "esbuild",
    rollupOptions: { input: mode === "preview" ? "preview.html" : "index.html" },
  },
  server: { port: 5300, strictPort: true },
}));

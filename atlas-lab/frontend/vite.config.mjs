import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// 开发时 /api 与 /gateway 代理到网关；生产由 server.mjs 做同样的反向代理。
const gateway = process.env.ATLAS_GATEWAY_URL || 'http://127.0.0.1:18100';
const proxy = { target: gateway, changeOrigin: true };

export default defineConfig({
  base: './',
  // 通用小组件用字符串模板书写，需要带编译器的完整版 Vue
  resolve: { alias: { vue: 'vue/dist/vue.esm-bundler.js' } },
  plugins: [vue()],
  server: { port: Number(process.env.ATLAS_PORT) || 18180, host: '127.0.0.1', proxy: { '/api': proxy, '/gateway': proxy } },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 900 },
});

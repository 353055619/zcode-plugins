import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// 产物直接写进工服的静态资源目录：页面由 common-service 自己提供，访问 /admin/
export default defineConfig({
  base: './',
  plugins: [vue()],
  build: { outDir: '../common-service/src/main/resources/static/admin', emptyOutDir: true },
  server: {
    port: Number(process.env.ATLAS_PORT) || 18190,
    host: '127.0.0.1',
    // 本地开发时把工服接口代理过去；网关接口由页面按主机名 + 网关端口直连
    proxy: Object.fromEntries(['/routes', '/dicts', '/users', '/admin', '/auth'].map((p) => [p, { target: 'http://127.0.0.1:18110', changeOrigin: true }])),
  },
});

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { defineConfig } from "vite";

// 宿主联调页的开发服务器：提供 dev/host.html，并把 /mcp 收到的消息转发给真实的插件服务端。
const root = resolve(import.meta.dirname);
const repo = resolve(root, "../..");
const install = join(repo, "plugins", "business-atlas");

export default defineConfig({
  root: join(root, "dev"),
  server: { port: 5301, strictPort: true },
  plugins: [
    {
      name: "atlas-dev-host",
      configureServer(server) {
        // 数据目录和用户目录都放在临时位置，不碰真实数据；
        // 想验证「关掉再打开」时，用 ATLAS_DEV_HOME 指定一个固定位置
        const keep = process.env.ATLAS_DEV_HOME;
        const data = keep ? join(keep, "data") : mkdtempSync(join(tmpdir(), "atlas-host-data-"));
        const home = keep ? join(keep, "home") : mkdtempSync(join(tmpdir(), "atlas-host-home-"));
        mkdirSync(data, { recursive: true });
        mkdirSync(home, { recursive: true });
        const child = spawn(process.execPath, [join(install, "dist", "server.mjs")], {
          env: { ...process.env, HOME: home, ZCODE_ATLAS_DATA: data, ZCODE_PLUGIN_DATA: "${ZCODE_PLUGIN_DATA}", ZCODE_PROJECT_DIR: repo },
          stdio: ["pipe", "pipe", "inherit"],
        });
        const pending = new Map();
        let buffer = "";
        child.stdout.on("data", (chunk) => {
          buffer += String(chunk);
          for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
            const line = buffer.slice(0, at);
            buffer = buffer.slice(at + 1);
            if (!line.trim()) continue;
            const message = JSON.parse(line);
            const reply = pending.get(message.id);
            if (reply) {
              pending.delete(message.id);
              reply(message);
            }
          }
        });
        child.on("exit", (code) => console.log(`[atlas-dev-host] 插件服务端已退出（${code}）`));
        server.httpServer?.once("close", () => child.kill());

        server.middlewares.use((req, res, next) => {
          if (req.method === "GET" && req.url && req.url.startsWith("/app.html")) {
            // 和宿主一样：页面作为资源原样交给 iframe。
            // 带 ?reduced 时先声明「减少动态效果」，用来检查面板对这项系统设置的响应
            const html = readFileSync(join(install, "dist", "ui", "app.html"), "utf8");
            const head = req.url.includes("reduced")
              ? "<script>const real = window.matchMedia.bind(window); window.matchMedia = (q) => (q.includes('prefers-reduced-motion') ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : real(q));</script>"
              : "";
            res.setHeader("content-type", "text/html; charset=utf-8");
            res.setHeader("cache-control", "no-store");
            res.end(head + html);
            return;
          }
          if (req.method === "POST" && req.url === "/mcp") {
            let body = "";
            req.setEncoding("utf8");
            req.on("data", (part) => (body += part));
            req.on("end", () => {
              let message;
              try {
                message = JSON.parse(body);
              } catch {
                res.statusCode = 400;
                res.end();
                return;
              }
              child.stdin.write(`${body}\n`);
              if (message.id === undefined || message.method === undefined) {
                res.end();
                return;
              }
              const timer = setTimeout(() => {
                pending.delete(message.id);
                res.statusCode = 504;
                res.end(JSON.stringify({ jsonrpc: "2.0", id: message.id, error: { code: -32000, message: "等待插件服务端回应超时" } }));
              }, 20_000);
              pending.set(message.id, (reply) => {
                clearTimeout(timer);
                res.setHeader("content-type", "application/json");
                res.end(JSON.stringify(reply));
              });
            });
            return;
          }
          next();
        });
      },
    },
  ],
});

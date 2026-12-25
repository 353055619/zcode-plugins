#!/usr/bin/env node
/**
 * 构建 business-atlas：
 *   1. 界面（Vite，打成单个自包含 HTML）→ dist/ui/app.html
 *   2. 服务端（esbuild，依赖全部内联，运行时不需要 node_modules）→ dist/server.mjs
 *   3. 把产物、清单、说明和第三方声明放进安装目录 plugins/business-atlas/
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { build } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repo = resolve(root, "../..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const dist = join(root, "dist");
const install = join(repo, "plugins", pkg.name);
const manifestPath = join(install, ".zcode-plugin", "plugin.json");

if (!existsSync(manifestPath)) throw new Error(`缺少插件清单：${manifestPath}`);
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
if (manifest.name !== pkg.name) throw new Error(`清单名称 ${manifest.name} 与包名 ${pkg.name} 不一致`);
if (manifest.version !== pkg.version) throw new Error(`清单版本 ${manifest.version} 与包版本 ${pkg.version} 不一致`);

const started = Date.now();
await build({ configFile: join(root, "vite.config.mjs"), logLevel: "warn" });
// Vite 按入口文件名输出；清单里登记的资源是 app.html
renameSync(join(dist, "ui", "index.html"), join(dist, "ui", "app.html"));

await esbuild.build({
  entryPoints: [join(root, "src/server/main.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  outfile: join(dist, "server.mjs"),
  legalComments: "eof",
  logLevel: "info",
  // 依赖里有 CommonJS 包，ESM 产物中的 require 需要这个垫片。
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
});

let version = null;
try {
  version = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: repo, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
} catch {
  // 仓库还没有提交时没有版本号可记。
}
writeFileSync(
  join(dist, "build-info.json"),
  JSON.stringify({ name: pkg.name, version: pkg.version, builtAt: new Date().toISOString(), commit: version || null }, null, 2) + "\n",
);

// 安装目录里只放运行需要的东西。
rmSync(join(install, "dist"), { recursive: true, force: true });
cpSync(dist, join(install, "dist"), { recursive: true });
for (const file of ["README.md", "LICENSE"]) {
  if (existsSync(join(root, file))) cpSync(join(root, file), join(install, file));
}
mkdirSync(join(install, "licenses"), { recursive: true });
writeFileSync(join(install, "licenses", "THIRD-PARTY-NOTICES.txt"), thirdPartyNotices(repo));

const size = (path) => (existsSync(path) ? readFileSync(path).length : 0);
const html = size(join(install, "dist/ui/app.html"));
if (html > 4 * 1024 * 1024) throw new Error(`页面资源 ${html} 字节，超过宿主 4 MiB 的上限`);
console.log(`business-atlas ${pkg.version}: 页面 ${(html / 1024).toFixed(0)} KB，服务端 ${(size(join(install, "dist/server.mjs")) / 1024).toFixed(0)} KB，用时 ${((Date.now() - started) / 1000).toFixed(1)}s → ${install}`);

/** 收集 lockfile 解析到的全部依赖（含传递依赖）的许可信息。 */
function thirdPartyNotices(repoRoot) {
  const store = join(repoRoot, "node_modules", ".pnpm");
  const packages = new Map();
  if (existsSync(store)) {
    for (const entry of readdirSync(store)) {
      const match = entry.match(/^(.+)@([^_]+)(_|$)/);
      if (!match) continue;
      const dir = join(store, entry, "node_modules", match[1], "package.json");
      if (!existsSync(dir) || packages.has(`${match[1]}@${match[2]}`)) continue;
      try {
        const info = JSON.parse(readFileSync(dir, "utf8"));
        packages.set(`${match[1]}@${match[2]}`, {
          name: info.name,
          version: info.version,
          license: typeof info.license === "string" ? info.license : Array.isArray(info.licenses) ? info.licenses.map((l) => l.type ?? l).join(", ") : "UNLICENSED",
          author: typeof info.author === "string" ? info.author : info.author?.name ?? "",
          homepage: info.homepage ?? info.repository?.url ?? "",
        });
      } catch {
        // 个别包的 package.json 读不了时跳过。
      }
    }
  }
  const lines = [
    "business-atlas 第三方依赖声明",
    "",
    "本插件打包了以下开源软件。完整许可证文本以各软件包自带的 LICENSE 文件为准。",
    "范围：构建时 lockfile 解析到的全部依赖（含仅开发期使用的依赖）。",
    "",
  ];
  for (const info of [...packages.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    lines.push(`${info.name} ${info.version} — ${info.license}${info.author ? ` — ${info.author}` : ""}${info.homepage ? ` — ${info.homepage}` : ""}`);
  }
  return lines.join("\n") + "\n";
}

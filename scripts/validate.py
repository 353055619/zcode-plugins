#!/usr/bin/env python3
"""校验仓库里的插件能不能安装：清单、市场登记、安装产物三处对得上。

用法：python3 scripts/validate.py [插件名 ...]
不带参数时检查市场里登记的全部插件。任何一项不通过都以非 0 退出码结束。
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NAME_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")
VERSION_RE = re.compile(r"^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$")
# 常见的密钥外形；命中就说明有人把凭据放进了仓库
SECRET_PATTERNS = [
    re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"),
    re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    re.compile(r"\bgh[pousr]_[A-Za-z0-9]{30,}\b"),
    re.compile(r"\bsk-[A-Za-z0-9]{32,}\b"),
    re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}\b"),
]
TEXT_SUFFIXES = {".json", ".mjs", ".js", ".ts", ".tsx", ".md", ".txt", ".html", ".css", ".py", ".yaml", ".yml"}


class Report:
    def __init__(self) -> None:
        self.errors = 0
        self.warnings = 0

    def ok(self, message: str) -> None:
        print(f"  ✓ {message}")

    def warn(self, message: str) -> None:
        self.warnings += 1
        print(f"  ! {message}")

    def fail(self, message: str) -> None:
        self.errors += 1
        print(f"  ✗ {message}")


def load_json(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    except json.JSONDecodeError as error:
        raise SystemExit(f"{path} 不是有效的 JSON：{error}") from None


def newest(paths: list[Path]) -> float:
    latest = 0.0
    for path in paths:
        if path.is_file():
            latest = max(latest, path.stat().st_mtime)
    return latest


def check_plugin(name: str, source: str, version: str | None, report: Report) -> None:
    print(f"\n[{name}]")
    install = (ROOT / source).resolve()
    if not install.is_dir() or ROOT not in install.parents:
        report.fail(f"市场登记的目录不存在或不在仓库内：{source}")
        return
    if install.name != name:
        report.fail(f"目录名 {install.name} 与插件名 {name} 不一致")
    if not NAME_RE.match(name):
        report.fail(f"插件名只能用小写字母、数字和连字符：{name}")

    manifest = load_json(install / ".zcode-plugin" / "plugin.json")
    if manifest is None:
        report.fail(f"缺少清单：{install / '.zcode-plugin' / 'plugin.json'}")
        return
    if manifest.get("name") != name:
        report.fail(f"清单里的名称 {manifest.get('name')!r} 与 {name!r} 不一致")
    manifest_version = str(manifest.get("version", ""))
    if not VERSION_RE.match(manifest_version):
        report.fail(f"清单版本号不是 x.y.z 格式：{manifest_version!r}")
    if version is not None and str(version) != manifest_version:
        report.fail(f"市场登记的版本 {version} 与清单版本 {manifest_version} 不一致")
    else:
        report.ok(f"版本一致：{manifest_version}")

    # 源码包的版本也要跟上
    project = ROOT / "ui-plugins" / name / "package.json"
    if project.is_file():
        pkg_version = load_json(project).get("version")
        if str(pkg_version) != manifest_version:
            report.fail(f"ui-plugins/{name}/package.json 的版本 {pkg_version} 与清单版本 {manifest_version} 不一致")
        else:
            report.ok(f"源码包版本一致：{pkg_version}")
    else:
        report.warn(f"没有找到源码包 ui-plugins/{name}（只检查安装目录）")

    servers = manifest.get("mcpServers") or {}
    if not servers:
        report.fail("清单没有声明 mcpServers")
    for server_name, server in servers.items():
        if server.get("type", "stdio") != "stdio":
            report.warn(f"{server_name} 不是 stdio 类型，请确认宿主支持")
        args = server.get("args") or []
        for arg in args:
            match = re.match(r"^\$\{ZCODE_PLUGIN_ROOT\}/(.+)$", arg)
            if match and not (install / match.group(1)).is_file():
                report.fail(f"{server_name} 引用的文件不存在：{match.group(1)}")
        if args and any(re.match(r"^\$\{ZCODE_PLUGIN_ROOT\}/", arg) for arg in args):
            report.ok(f"{server_name} 的入口文件存在")

    # 清单里登记的面板要能对应到构建出来的页面
    surfaces = (manifest.get("ui") or {}).get("surfaces") or []
    page_files = sorted((install / "dist" / "ui").glob("*.html")) if (install / "dist" / "ui").is_dir() else []
    if surfaces:
        for surface in surfaces:
            uri = str(surface.get("resourceUri", ""))
            if surface.get("server") not in servers:
                report.fail(f"面板 {surface.get('id')} 指向未声明的服务 {surface.get('server')}")
            expected = uri.split("://", 1)[-1].split("/", 1)[-1] if "://" in uri else ""
            if expected and not (install / "dist" / "ui" / expected).is_file():
                report.fail(f"面板 {surface.get('id')} 的页面没有构建出来：dist/ui/{expected}")
        if page_files:
            report.ok(f"面板页面：{', '.join(p.name for p in page_files)}")
    else:
        report.warn("清单没有声明面板（ui.surfaces）")

    build_info = load_json(install / "dist" / "build-info.json")
    if build_info is None:
        report.fail("没有构建产物（缺少 dist/build-info.json），请先运行 pnpm build")
    else:
        if str(build_info.get("version")) != manifest_version:
            report.fail(f"构建产物的版本 {build_info.get('version')} 与清单版本 {manifest_version} 不一致，请重新构建")
        else:
            report.ok(f"构建产物版本一致：{build_info.get('builtAt', '')}")
        sources = [p for p in (ROOT / "ui-plugins" / name).rglob("*") if p.is_file() and p.suffix in TEXT_SUFFIXES and "node_modules" not in p.parts and "dist" not in p.parts]
        built = (install / "dist" / "build-info.json").stat().st_mtime
        newest_source = newest(sources)
        if newest_source > built + 1:
            report.warn("源码在构建之后又改过，安装的可能不是最新版本，建议重新运行 pnpm build")

    # 安装目录只放运行需要的东西
    stray = [p for p in install.rglob("*") if p.name == "node_modules" or p.suffix in {".map", ".ts", ".tsx"}]
    if stray:
        report.fail(f"安装目录里有不该发布的文件：{', '.join(str(p.relative_to(install)) for p in stray[:5])}")
    else:
        report.ok("安装目录里没有依赖、源码和调试映射")
    for required in ("README.md", "LICENSE"):
        if (install / required).is_file():
            report.ok(f"包含 {required}")
        else:
            report.warn(f"缺少 {required}")

    # 不把凭据带进仓库
    scanned = 0
    for base in (install, ROOT / "ui-plugins" / name):
        for path in base.rglob("*"):
            if not path.is_file() or path.suffix not in TEXT_SUFFIXES or "node_modules" in path.parts:
                continue
            scanned += 1
            try:
                text = path.read_text(encoding="utf-8")
            except (UnicodeDecodeError, OSError):
                continue
            for pattern in SECRET_PATTERNS:
                if pattern.search(text):
                    report.fail(f"疑似凭据：{path.relative_to(ROOT)} 命中 {pattern.pattern[:24]}…")
    report.ok(f"凭据检查完成（扫描 {scanned} 个文本文件）")

    # 安装目录下不该有插件自己的数据：数据必须放在用户选择的目录
    for marker in ("system.json", "changes.jsonl", ".atlas-lock"):
        if (install / marker).exists():
            report.fail(f"安装目录里出现了业务数据文件 {marker}")


def main(argv: list[str]) -> int:
    marketplace_path = ROOT / "marketplace.json"
    marketplace = load_json(marketplace_path)
    if marketplace is None:
        print(f"缺少 {marketplace_path}")
        return 1
    plugins = marketplace.get("plugins") or []
    wanted = set(argv)
    names = [p.get("name") for p in plugins]
    if len(names) != len(set(names)):
        print("市场里有重复登记的插件")
        return 1
    report = Report()
    for entry in plugins:
        name = entry.get("name")
        if not name or (wanted and name not in wanted):
            continue
        check_plugin(name, str(entry.get("source", "")), entry.get("version"), report)
    for name in wanted - set(names):
        report.fail(f"市场里没有登记插件 {name}")
    # 市场登记之外如果还有别的插件目录，提醒一下
    registered = {str((ROOT / p.get("source", "")).resolve()) for p in plugins}
    plugins_dir = ROOT / "plugins"
    if plugins_dir.is_dir():
        for child in plugins_dir.iterdir():
            if child.is_dir() and str(child.resolve()) not in registered:
                report.warn(f"plugins/{child.name} 没有在 marketplace.json 里登记")
    print(f"\n{'通过' if not report.errors else '未通过'}：{report.errors} 项不通过，{report.warnings} 项提醒")
    return 1 if report.errors else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

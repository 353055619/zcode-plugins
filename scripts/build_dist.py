#!/usr/bin/env python3
"""把安装目录打包成可分发的压缩包，放在 out/ 下。

用法：python3 scripts/build_dist.py [插件名 ...]
不带参数时打包市场里登记的全部插件。打包前先做一遍 validate.py 的检查，不通过就不打包。
"""
from __future__ import annotations

import importlib.util
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "out"


def load_validator():
    spec = importlib.util.spec_from_file_location("atlas_validate", ROOT / "scripts" / "validate.py")
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


def main(argv: list[str]) -> int:
    validator = load_validator()
    if validator.main(argv) != 0:
        print("\n检查没有通过，未打包。")
        return 1
    marketplace = validator.load_json(ROOT / "marketplace.json") or {}
    wanted = set(argv)
    OUT.mkdir(exist_ok=True)
    for entry in marketplace.get("plugins", []):
        name = entry.get("name")
        if not name or (wanted and name not in wanted):
            continue
        install = (ROOT / entry["source"]).resolve()
        manifest = validator.load_json(install / ".zcode-plugin" / "plugin.json") or {}
        target = OUT / f"{name}-{manifest.get('version')}.zip"
        files = sorted(p for p in install.rglob("*") if p.is_file() and p.name != ".DS_Store")
        with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
            for path in files:
                archive.write(path, Path(name) / path.relative_to(install))
        print(f"已打包 {target.relative_to(ROOT)}（{len(files)} 个文件，{target.stat().st_size // 1024} KB）")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

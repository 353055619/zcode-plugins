#!/bin/bash
# 重置数据：停止全部服务，删除 H2 数据文件，重新启动（启动时自动写回初始账号、路由、字典、量规与挑战）。
#   scripts/reset.sh            重置为空白演示数据
#   scripts/reset.sh --seed     重置后再写入一套演示数据（若干学生做完不同阶段的真实流程）
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

# 容器方式运行时转给 scripts/container.sh（删除的是数据卷）
if in_container_mode; then exec "$(dirname "${BASH_SOURCE[0]}")/container.sh" reset "$@"; fi

"$(dirname "${BASH_SOURCE[0]}")/stop.sh"
count=$(find "$ATLAS_DATA_DIR" -name '*.db' 2>/dev/null | wc -l | tr -d ' ')
find "$ATLAS_DATA_DIR" -name '*.db' -delete 2>/dev/null
echo "已删除 $count 个数据文件：$ATLAS_DATA_DIR"
"$(dirname "${BASH_SOURCE[0]}")/start.sh" "$([ "${1:-}" = "--seed" ] && echo --no-frontend || echo "")" || exit 1
if [ "${1:-}" = "--seed" ]; then
  echo "写入演示数据…"
  node "$ROOT/scripts/seed-demo.mjs" && echo "演示数据已写入"
  "$(dirname "${BASH_SOURCE[0]}")/start.sh" || true
fi

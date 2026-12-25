#!/bin/bash
# 一键构建：四个后端 jar + 两个前端。运行中的服务会先被停止（jar 不能在进程运行时替换）。
#   scripts/build.sh              全部构建
#   scripts/build.sh --frontend   只构建前端
#   scripts/build.sh --backend    只构建后端
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
what="${1:-all}"
here="$(dirname "${BASH_SOURCE[0]}")"

if [ "$what" != "--frontend" ]; then
  running=0
  for s in "${SERVICES[@]}"; do [ -n "$(pids_on_port "$(port_of "$s")")" ] && running=1; done
  if [ "$running" = 1 ]; then echo "服务正在运行，先停止（构建完成后用 scripts/start.sh 重新启动）"; "$here/stop.sh" >/dev/null; fi
  echo ">> 构建工服管理界面"
  ( cd "$ROOT/admin-ui" && [ -d node_modules ] || npm install --no-audit --no-fund ) 
  ( cd "$ROOT/admin-ui" && npm run build )
  echo ">> 构建 Java 后端（Maven）"
  ( cd "$ROOT" && mvn -q -DskipTests package )
  for s in "${SERVICES[@]}"; do n="$(name_of "$s")"; ls -la "$ROOT/$n/target/$n-1.0.0.jar" | awk '{print "   " $5 " 字节  " $9}'; done
fi

if [ "$what" != "--backend" ]; then
  echo ">> 构建业务前端"
  ( cd "$ROOT/frontend" && [ -d node_modules ] || npm install --no-audit --no-fund )
  ( cd "$ROOT/frontend" && npm run build )
fi
echo "构建完成。启动：scripts/start.sh"

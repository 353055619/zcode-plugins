#!/bin/bash
# 一键停止：按 pid 文件停止，找不到时按端口兜底。
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

# 容器方式运行时转给 scripts/container.sh
if in_container_mode; then exec "$(dirname "${BASH_SOURCE[0]}")/container.sh" down "$@"; fi

if [ -f "$RUN/frontend.pid" ]; then kill "$(cat "$RUN/frontend.pid")" 2>/dev/null || true; rm -f "$RUN/frontend.pid"; fi
for p in $(pids_on_port "$FRONTEND_PORT"); do
  if ps -p "$p" -o command= 2>/dev/null | grep -q "server.mjs"; then kill "$p" 2>/dev/null || true; fi
done
echo "frontend 已停止"
for s in $(printf '%s\n' "${SERVICES[@]}" | sort -t: -k3 -nr); do
  stop_one "$(name_of "$s")" "$(port_of "$s")"
done

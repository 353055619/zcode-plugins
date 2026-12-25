#!/bin/bash
# 查看五个进程的状态、端口与健康。
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
printf "%-16s %-7s %-8s %-7s %s\n" 服务 端口 状态 PID 说明
for s in "${SERVICES[@]}"; do
  n="$(name_of "$s")"; p="$(port_of "$s")"; pid="-"; st="DOWN"
  [ -f "$(pid_file "$n")" ] && pid="$(cat "$(pid_file "$n")")"
  if is_up "$p"; then st="UP"; [ "$pid" = "-" ] && pid="$(pids_on_port "$p" | head -1)"; fi
  printf "%-16s %-7s %-8s %-7s %s\n" "$n" "$p" "$st" "$pid" "http://127.0.0.1:$p"
done
pid="-"; st="DOWN"; [ -f "$RUN/frontend.pid" ] && pid="$(cat "$RUN/frontend.pid")"
curl -s -o /dev/null --max-time 2 "http://127.0.0.1:$FRONTEND_PORT/healthz" && { st="UP"; [ "$pid" = "-" ] && pid="$(pids_on_port "$FRONTEND_PORT" | head -1)"; }
printf "%-16s %-7s %-8s %-7s %s\n" frontend "$FRONTEND_PORT" "$st" "$pid" "http://127.0.0.1:$FRONTEND_PORT"
echo
echo "网关当前路由："
curl -s --max-time 3 "http://127.0.0.1:$GATEWAY_PORT/gateway/routes" | python3 -c "
import sys,json
try:
    d=json.load(sys.stdin)['data']
    print('  版本', d['version'], '来源', d['source'], '更新于', __import__('datetime').datetime.fromtimestamp(d['loadedAt']/1000).strftime('%H:%M:%S'))
    for r in d['rules']: print('  ', r['prefix'], '->', r['targetService'])
except Exception as e: print('  网关未运行')" 2>/dev/null

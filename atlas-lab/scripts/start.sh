#!/bin/bash
# 一键启动：四个 Java 后端 + Vue 前端微服务（需要先执行 scripts/build.sh）。
#   scripts/start.sh            启动全部并等待就绪；容器方式下（scripts/container.sh up 之后）启动的是容器
#   scripts/start.sh --no-frontend  只启动后端
#   scripts/start.sh --local    用本机 jar 启动，并从容器方式切回本机方式
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

if [ "${1:-}" = "--local" ]; then   # 明确切回本机方式：清掉容器方式的标记
  rm -f "$RUN/container-mode"; shift
elif in_container_mode; then        # 容器方式运行时转给 scripts/container.sh
  exec "$(dirname "${BASH_SOURCE[0]}")/container.sh" up "$@"
fi
echo "运行方式：本机 jar"

if [ "${1:-}" != "--no-frontend" ]; then
  missing=0
  for s in "${SERVICES[@]}"; do [ -f "$ROOT/$(name_of "$s")/target/$(name_of "$s")-1.0.0.jar" ] || { echo "缺少 $(name_of "$s") 的 jar"; missing=1; }; done
  if [ "$missing" = 1 ]; then echo "请先执行 scripts/build.sh"; exit 1; fi
fi

for s in $(printf '%s\n' "${SERVICES[@]}" | sort -t: -k3 -n); do
  ATLAS_PORT="$(port_of "$s")" start_java "$(name_of "$s")" "$(port_of "$s")" || exit 1
done

if [ "${1:-}" != "--no-frontend" ]; then
  if [ ! -d "$ROOT/frontend/dist" ] || [ ! -f "$ROOT/frontend/server.mjs" ]; then
    echo "前端尚未构建（frontend/dist 不存在），跳过。执行 scripts/build.sh 后再运行 scripts/start.sh 即可启动前端。"
  elif curl -s -o /dev/null --max-time 2 "http://127.0.0.1:$FRONTEND_PORT/healthz"; then
    echo "frontend 已在运行（端口 ${FRONTEND_PORT}）"
  else
    # 子 shell 里 exec 成 node：只有一个进程，$! 就是 node 的 pid；
    # 不能写成 "cd … && nohup node … &"——那样 & 作用于整条与列表，会多留一层 bash 攥着输出管道，脚本接了管道就永远不返回
    ( cd "$ROOT/frontend" && exec env ATLAS_PORT="$FRONTEND_PORT" ATLAS_GATEWAY_URL="$ATLAS_GATEWAY_URL" nohup node server.mjs > "$LOGS/frontend.log" 2>&1 < /dev/null ) &
    echo $! > "$RUN/frontend.pid" 
    for _ in $(seq 1 20); do curl -s -o /dev/null --max-time 2 "http://127.0.0.1:$FRONTEND_PORT/healthz" && break; sleep 0.5; done
    if curl -s -o /dev/null --max-time 2 "http://127.0.0.1:$FRONTEND_PORT/healthz"; then
      echo "frontend 已启动  端口 $FRONTEND_PORT  日志 logs/frontend.log"
    else
      echo "前端启动失败，最近日志："; tail -n 20 "$LOGS/frontend.log"
    fi
  fi
fi

echo
echo "业务前端（学生 / 教学管理）  http://127.0.0.1:$FRONTEND_PORT"
echo "工服管理界面                 http://127.0.0.1:$COMMON_PORT/admin/"
echo "网关健康与路由               http://127.0.0.1:$GATEWAY_PORT/gateway/health"

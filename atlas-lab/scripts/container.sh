#!/bin/bash
# 容器方式运行（macOS 的 container 工具）。与 docker-compose.yml 是同一套编排：同样的服务、端口、环境变量和数据卷，
# 只是本机的 container 没有 compose 子命令，所以这里直接用 container build / container run。
#   scripts/container.sh build              构建五个镜像（在容器里从源码构建，首次要下载依赖）
#   scripts/container.sh up                 启动并等待就绪；端口与本机 jar 版相同，会先停掉 jar 版服务
#   scripts/container.sh up --no-frontend   只启动四个后端
#   scripts/container.sh reset [--seed]     删除数据卷后重新启动（--seed 再写入演示数据）
#   scripts/container.sh down [-v]          停止并删除容器；-v 连数据卷一起删除
#   scripts/container.sh status             各容器的状态、端口与健康
#   scripts/container.sh logs <服务> [-f]   查看日志：common / gateway / learn / assess / frontend
# 容器方式下，scripts/start.sh、stop.sh、reset.sh、status.sh 和各验收脚本会自动转到这里；
# 停止之后这个方式会保持，scripts/start.sh 重新启动的仍是容器。
# 切回本机 jar 版：scripts/container.sh down 之后执行 scripts/start.sh --local。
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
command -v container >/dev/null 2>&1 || { echo "没有找到 container 命令（macOS 的容器工具）"; exit 1; }

PREFIX=atlas-lab            # 镜像名
MODE_FILE="$RUN/container-mode"
ENV_FILE="$RUN/container.env"
ALL=(common-service gateway learn-service assess-service frontend)

short_of() { echo "${1%-service}"; }               # common-service → common
cname()    { echo "atlas-$(short_of "$1")"; }      # 容器名，也是容器之间互访的主机名
image_of() { echo "$PREFIX/$(short_of "$1"):1.0.0"; }
module_of() { [ "$1" = gateway ] && echo gateway || echo "$1-service"; }   # 源码目录名（网关的目录不带 -service）
# 数据卷：每个后端一个。container 的数据卷是块设备，同一时间只能挂给一个容器，四个服务不能共用
volume_of() { echo "$PREFIX-$(short_of "$1")-data"; }
port_of_svc() {   # 服务名 → 端口（与 env.sh 里的 SERVICES 一致）
  local s
  for s in "${SERVICES[@]}"; do [ "$(name_of "$s")" = "$1" ] && { port_of "$s"; return; }; done
  echo "$FRONTEND_PORT"
}
exists()  { container list -a -q 2>/dev/null | grep -qx -- "$(cname "$1")"; }
running() { container list -q   2>/dev/null | grep -qx -- "$(cname "$1")"; }
healthy() { curl -s --max-time 2 "$1" 2>/dev/null | grep -q -- "$2"; }

build() {
  local svc f args t0
  for svc in frontend common gateway learn assess; do
    args=(); f=deploy/docker/JavaService.Dockerfile
    case "$svc" in
      frontend) f=deploy/docker/Frontend.Dockerfile ;;
      common)   f=deploy/docker/CommonService.Dockerfile ;;
      *)        args=(--build-arg "SERVICE=$(module_of "$svc")") ;;
    esac
    echo ">> 构建 ${svc}（${f}）"
    t0=$SECONDS
    container build --progress plain -t "$(image_of "$svc")" -f "$f" ${args[@]+"${args[@]}"} "$ROOT" || { echo "构建 $svc 失败"; return 1; }
    echo "   完成，用时 $((SECONDS - t0)) 秒"
  done
  echo
  container image list | grep -E "NAME|$PREFIX/"
}

write_env() {
  cat > "$ENV_FILE" <<EOF
# 四个后端共用的环境（scripts/container.sh 生成，勿手改）
SERVER_ADDRESS=0.0.0.0
ATLAS_DATA_DIR=/data
ATLAS_AUTH_SECRET=$ATLAS_AUTH_SECRET
ATLAS_INTERNAL_TOKEN=$ATLAS_INTERNAL_TOKEN
ATLAS_COMMON_URL=http://$(cname common-service):$COMMON_PORT
ATLAS_GATEWAY_URL=http://$(cname gateway):$GATEWAY_PORT
ATLAS_LEARN_URL=http://$(cname learn-service):$LEARN_PORT
ATLAS_ASSESS_URL=http://$(cname assess-service):$ASSESS_PORT
EOF
}

wait_health() {   # 服务名 端口
  local n="$1" port="$2" c url ok
  c="$(cname "$n")"
  url="http://127.0.0.1:$port/actuator/health"; ok='"UP"'
  [ "$n" = frontend ] && { url="http://127.0.0.1:$port/healthz"; ok='"ok":true'; }
  for _ in $(seq 1 90); do
    healthy "$url" "$ok" && { echo "$n 已启动  端口 $port  容器 $c"; return 0; }
    running "$n" || break
    sleep 1
  done
  echo "$n 启动失败，最近日志："; container logs -n 25 "$c" 2>&1 | cut -c1-220; return 1
}

start_backend() {   # 服务名
  local name="$1" port c args=()
  port="$(port_of_svc "$name")"; c="$(cname "$name")"
  if [ "$name" = learn-service ]; then
    # local = 本地模拟 Agent（无需外部密钥）；remote = OpenAI 兼容接口
    args=(-e "ATLAS_AGENT_BACKEND=${ATLAS_AGENT_BACKEND:-local}")
    [ -n "${ATLAS_AGENT_REMOTE_URL:-}" ] && args+=(-e "ATLAS_AGENT_REMOTE_URL=$ATLAS_AGENT_REMOTE_URL" -e "ATLAS_AGENT_MODEL=${ATLAS_AGENT_MODEL:-}" -e "ATLAS_AGENT_API_KEY=${ATLAS_AGENT_API_KEY:-}")
  fi
  container run -d --name "$c" --env-file "$ENV_FILE" -e "ATLAS_PORT=$port" ${args[@]+"${args[@]}"} \
      --mount "type=volume,source=$(volume_of "$name"),target=/data" -p "127.0.0.1:$port:$port" "$(image_of "$name")" \
      || { echo "启动 $c 失败"; return 1; }
  wait_health "$name" "$port"
}

start_frontend() {
  local c; c="$(cname frontend)"
  container run -d --name "$c" -e "ATLAS_PORT=$FRONTEND_PORT" -e ATLAS_BIND=0.0.0.0 \
      -e "ATLAS_GATEWAY_URL=http://$(cname gateway):$GATEWAY_PORT" -p "127.0.0.1:$FRONTEND_PORT:$FRONTEND_PORT" "$(image_of frontend)" \
      || { echo "启动 $c 失败"; return 1; }
  wait_health frontend "$FRONTEND_PORT"
}

# 容器重建后地址会变，名字解析要 8~12 秒才更新，这段时间容器之间互相连不上（宿主机能访问到容器不代表容器之间能）。
# 所以除了各自健康，还要等"从别的容器按名字能连通"，才对外宣布就绪。
reach() { container exec "$1" curl -6 -s --max-time 2 "http://$2:$3/actuator/health" 2>/dev/null | grep -q '"UP"'; }
wait_cluster() {
  local i
  for i in $(seq 1 60); do
    if reach "$(cname gateway)" "$(cname common-service)" "$COMMON_PORT" \
       && reach "$(cname gateway)" "$(cname learn-service)" "$LEARN_PORT" \
       && reach "$(cname gateway)" "$(cname assess-service)" "$ASSESS_PORT" \
       && reach "$(cname common-service)" "$(cname gateway)" "$GATEWAY_PORT"; then
      echo "容器之间已能按名字互相访问（等待 ${i} 秒）"; return 0
    fi
    sleep 1
  done
  echo "容器之间在 60 秒内未能按名字互相访问，请查看 scripts/container.sh logs gateway"; return 1
}

remove_all() {   # 停止并删除五个容器（数据卷保留）
  local s c
  for s in frontend assess-service learn-service gateway common-service; do
    c="$(cname "$s")"
    exists "$s" || continue
    container stop -t 10 "$c" >/dev/null 2>&1 || true
    container delete "$c" >/dev/null 2>&1 || true
    echo "$c 已停止并删除"
  done
  rm -f "$ENV_FILE"   # 运行方式标记（container-mode）保留：停止之后再 start 仍然是容器方式
}

entries() {
  echo
  echo "业务前端（学生 / 教学管理）  http://127.0.0.1:$FRONTEND_PORT"
  echo "工服管理界面                 http://127.0.0.1:$COMMON_PORT/admin/"
  echo "网关健康与路由               http://127.0.0.1:$GATEWAY_PORT/gateway/health"
  echo "日志：scripts/container.sh logs <服务>    切回本机版：scripts/container.sh down 后执行 scripts/start.sh --local"
}

stop_local_stack() {   # 停掉本机 jar 版服务，给容器让出端口。只按 pid 文件停，不按端口杀：端口上可能是 container 自己的进程
  local s n p holder busy
  if [ -f "$RUN/frontend.pid" ]; then kill "$(cat "$RUN/frontend.pid")" 2>/dev/null || true; rm -f "$RUN/frontend.pid"; fi
  for s in "${SERVICES[@]}"; do
    n="$(name_of "$s")"
    [ -f "$(pid_file "$n")" ] || continue
    kill "$(cat "$(pid_file "$n")")" 2>/dev/null || true
    rm -f "$(pid_file "$n")"
  done
  for _ in $(seq 1 30); do
    busy=0
    for p in "$COMMON_PORT" "$GATEWAY_PORT" "$LEARN_PORT" "$ASSESS_PORT" "$FRONTEND_PORT"; do [ -n "$(pids_on_port "$p")" ] && busy=1; done
    [ "$busy" = 0 ] && return 0
    sleep 0.5
  done
  for p in "$COMMON_PORT" "$GATEWAY_PORT" "$LEARN_PORT" "$ASSESS_PORT" "$FRONTEND_PORT"; do
    [ -n "$(pids_on_port "$p")" ] || continue
    holder="$(lsof -nP -iTCP:"$p" -sTCP:LISTEN 2>/dev/null | sed -n '2p' | awk '{print $1, "pid", $2}')"
    echo "端口 $p 仍被占用（${holder:-未知进程}），无法启动容器；请先停掉它再执行 scripts/container.sh up"
    return 1
  done
}

up() {
  local with_frontend=1 s
  [ "${1:-}" = "--no-frontend" ] && with_frontend=0
  for s in "${ALL[@]}"; do
    container image inspect "$(image_of "$s")" >/dev/null 2>&1 || { echo "缺少镜像 $(image_of "$s")，请先执行 scripts/container.sh build"; return 1; }
  done
  # 端口与本机 jar 版相同：先清掉旧容器，再停 jar 版服务，最后才建新容器
  remove_all
  touch "$MODE_FILE"
  stop_local_stack || { rm -f "$MODE_FILE"; return 1; }
  write_env
  for s in "${SERVICES[@]}"; do container volume create "$(volume_of "$(name_of "$s")")" >/dev/null 2>&1 || true; done   # 已存在时会报错，忽略
  start_backend common-service || return 1
  for s in gateway learn-service assess-service; do start_backend "$s" || return 1; done
  wait_cluster || return 1
  [ "$with_frontend" = 1 ] && start_frontend
  entries
}

down() {
  local s v
  remove_all
  if [ "${1:-}" = "-v" ]; then
    for s in "${SERVICES[@]}"; do
      v="$(volume_of "$(name_of "$s")")"
      container volume rm "$v" >/dev/null 2>&1 && echo "数据卷 $v 已删除"
    done
  fi
}

reset() {
  down -v
  up "$([ "${1:-}" = "--seed" ] && echo --no-frontend)" || return 1
  if [ "${1:-}" = "--seed" ]; then
    echo "写入演示数据…"
    node "$ROOT/scripts/seed-demo.mjs" && echo "演示数据已写入"
    start_frontend
  fi
}

status() {
  local s c p st note url ok
  echo "运行方式：容器（Apple container）"
  printf "%-16s %-16s %-7s %-9s %s\n" 服务 容器 端口 状态 说明
  for s in "${ALL[@]}"; do
    c="$(cname "$s")"; p="$(port_of_svc "$s")"; st=DOWN; note="-"
    url="http://127.0.0.1:$p/actuator/health"; ok='"UP"'
    [ "$s" = frontend ] && { url="http://127.0.0.1:$p/healthz"; ok='"ok":true'; }
    if running "$s"; then
      st=UP; note="http://127.0.0.1:$p"
      healthy "$url" "$ok" || note="${note}（未就绪）"
    elif exists "$s"; then st=STOPPED
    fi
    printf "%-16s %-16s %-7s %-9s %s\n" "$s" "$c" "$p" "$st" "$note"
  done
  echo
  echo "网关当前路由："
  print_routes
}

case "${1:-}" in
  build)  build ;;
  up)     shift; up "$@" ;;
  reset)  shift; reset "$@" ;;
  down)   shift; down "$@"; echo "容器已停止。运行方式仍是容器：scripts/start.sh 会重新启动容器；要切回本机 jar 版请执行 scripts/start.sh --local" ;;
  status) status ;;
  logs)
    [ $# -ge 2 ] || { sed -n '3,10p' "${BASH_SOURCE[0]}"; exit 1; }
    container logs ${3:+-f} -n 120 "$(cname "$2")" ;;
  *)      sed -n '3,10p' "${BASH_SOURCE[0]}"; exit 1 ;;
esac

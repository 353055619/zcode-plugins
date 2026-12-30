# 所有脚本共用的环境定义。端口都可以用环境变量覆盖。
# 兼容 bash 与 zsh：定位本文件所在目录，再向上一级
if [ -n "${BASH_SOURCE:-}" ]; then _self="${BASH_SOURCE[0]}"; else _self="${(%):-%x}"; fi
ROOT="$(cd "$(dirname "$_self")/.." && pwd)"
cd "$ROOT"

COMMON_PORT="${ATLAS_COMMON_PORT:-18110}"
GATEWAY_PORT="${ATLAS_GATEWAY_PORT:-18100}"
LEARN_PORT="${ATLAS_LEARN_PORT:-18120}"
ASSESS_PORT="${ATLAS_ASSESS_PORT:-18130}"
FRONTEND_PORT="${ATLAS_FRONTEND_PORT:-18180}"

export ATLAS_DATA_DIR="${ATLAS_DATA_DIR:-$ROOT/data}"
export ATLAS_AUTH_SECRET="${ATLAS_AUTH_SECRET:-atlas-lab-dev-secret-change-me}"
export ATLAS_INTERNAL_TOKEN="${ATLAS_INTERNAL_TOKEN:-atlas-lab-internal-token}"
export ATLAS_COMMON_URL="http://127.0.0.1:$COMMON_PORT"
export ATLAS_GATEWAY_URL="http://127.0.0.1:$GATEWAY_PORT"
export ATLAS_LEARN_URL="http://127.0.0.1:$LEARN_PORT"
export ATLAS_ASSESS_URL="http://127.0.0.1:$ASSESS_PORT"

LOGS="$ROOT/logs"
RUN="$ROOT/run"
mkdir -p "$LOGS" "$RUN" "$ATLAS_DATA_DIR"

# 服务名 端口 启动顺序（工服最先，其余依赖它）
SERVICES=(common-service:$COMMON_PORT:1 gateway:$GATEWAY_PORT:2 learn-service:$LEARN_PORT:3 assess-service:$ASSESS_PORT:4)

port_of()  { echo "$1" | cut -d: -f2; }
name_of()  { echo "${1%%:*}"; }

pid_file() { echo "$RUN/$1.pid"; }

# 容器方式运行（scripts/container.sh）：有标记，或者 atlas 容器还在（标记文件被清掉时），都按容器方式处理
in_container_mode() {
  [ -f "$RUN/container-mode" ] && return 0
  command -v container >/dev/null 2>&1 && container list -a -q 2>/dev/null | grep -qx atlas-gateway
}

is_up() { curl -s -o /dev/null --max-time 2 "http://127.0.0.1:$1/actuator/health" || return 1; }

# 网关当前加载的路由（status 输出的最后一段）
print_routes() {
  curl -s --max-time 3 "http://127.0.0.1:$GATEWAY_PORT/gateway/routes" | python3 -c "
import sys,json
try:
    d=json.load(sys.stdin)['data']
    print('  版本', d['version'], '来源', d['source'], '更新于', __import__('datetime').datetime.fromtimestamp(d['loadedAt']/1000).strftime('%H:%M:%S'))
    for r in d['rules']: print('  ', r['prefix'], '->', r['targetService'])
except Exception as e: print('  网关未运行')" 2>/dev/null
}

# 按端口找占用进程（pid 文件失效时的兜底）
pids_on_port() { lsof -ti "tcp:$1" -sTCP:LISTEN 2>/dev/null || true; }

start_java() {
  local name="$1" port="$2" jar="$ROOT/$1/target/$1-1.0.0.jar"
  if [ ! -f "$jar" ]; then echo "缺少 ${jar}，请先执行 scripts/build.sh"; return 1; fi
  if is_up "$port"; then echo "$name 已在运行（端口 ${port}）"; return 0; fi
  if [ -n "$(pids_on_port "$port")" ]; then echo "端口 $port 被其他进程占用，拒绝启动 $name"; return 1; fi
  nohup java -XX:+UseSerialGC -Xms64m -Xmx320m -jar "$jar" > "$LOGS/$name.log" 2>&1 < /dev/null &
  echo $! > "$(pid_file "$name")"
  for _ in $(seq 1 60); do
    if is_up "$port"; then echo "$name 已启动  端口 $port  pid $(cat "$(pid_file "$name")")  日志 logs/$name.log"; return 0; fi
    if ! kill -0 "$(cat "$(pid_file "$name")")" 2>/dev/null; then echo "$name 启动失败，最近日志："; tail -n 20 "$LOGS/$name.log" | cut -c1-220; return 1; fi
    sleep 1
  done
  echo "$name 在 60 秒内未就绪"; return 1
}

stop_one() {
  local name="$1" port="$2" pid=""
  # 容器方式：停对应的容器。不能走下面按端口找进程的逻辑——端口是 container 自己的进程
  if in_container_mode; then
    container stop -t 10 "atlas-${name%-service}" >/dev/null 2>&1 || true
    echo "$name 已停止"; return 0
  fi
  [ -f "$(pid_file "$name")" ] && pid="$(cat "$(pid_file "$name")")"
  for p in $pid $(pids_on_port "$port"); do
    kill "$p" 2>/dev/null || true
  done
  for _ in $(seq 1 20); do
    [ -z "$(pids_on_port "$port")" ] && break
    sleep 0.5
  done
  if [ -n "$(pids_on_port "$port")" ]; then pids_on_port "$port" | xargs kill -9 2>/dev/null || true; fi
  rm -f "$(pid_file "$name")"
  echo "$name 已停止"
}

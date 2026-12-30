#!/bin/bash
# 一键自动化验收：重置 → 六条旅程/权限/AI 边界/网关统计/路由字典 → 失败分支 → 重启 → 持久化。
# 结果写入 docs/e2e-report.json，终端打印汇总。
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
here="$(dirname "${BASH_SOURCE[0]}")"
fail=0

echo "#### 1/4 重置并启动"
"$here/reset.sh" >/dev/null 2>&1 || { echo "启动失败"; exit 1; }
"$here/status.sh"

echo; echo "#### 2/4 主阶段：六条旅程、权限边界、AI 使用边界、网关统计、路由与字典"
node "$ROOT/tests/e2e.mjs" main || fail=1

echo; echo "#### 3/4 失败分支：停止评估服务后，依赖它的操作应被明确拒绝"
stop_one assess-service "$ASSESS_PORT" >/dev/null
node "$ROOT/tests/e2e.mjs" down || fail=1

echo; echo "#### 4/4 重启全部服务，验证数据仍在"
"$here/stop.sh" >/dev/null
"$here/start.sh" --no-frontend >/dev/null 2>&1 || { echo "重启失败"; "$here/status.sh"; exit 1; }
"$here/status.sh"   # 写明运行方式：这一段验证的是谁的重启持久化（容器 / 本机 jar）
node "$ROOT/tests/e2e.mjs" persist || fail=1

echo; echo "#### 汇总"
python3 - <<'PY'
import json
d = json.load(open('docs/e2e-report.json'))
total = passed = 0
for phase in ('main', 'down', 'persist'):
    if phase in d:
        p = d[phase]
        total += p['passed'] + p['failed']; passed += p['passed']
        print(f"  {phase:8s} 通过 {p['passed']:3d}  失败 {p['failed']}")
        for r in p['results']:
            if not r['ok']: print(f"     FAIL {r['id']} {r['name']} -> {json.dumps(r['detail'], ensure_ascii=False)[:200]}")
print(f"  合计 {passed}/{total}")
PY
[ $fail = 0 ] && echo "验收通过" || echo "验收有失败项"
exit $fail

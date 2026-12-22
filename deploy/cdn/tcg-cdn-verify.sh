#!/usr/bin/env bash
# CDN 接入验收：
#   sudo tcg-cdn-verify                  # 只验收源站（缓存头、回源锁状态、API）
#   sudo tcg-cdn-verify https://tcg.example.com   # 追加验收 CDN 域名命中与静态资源
set -euo pipefail

CDN_BASE="${1:-}"
TOKEN_CONF=/etc/nginx/conf.d/tcg-cdn-token.conf
TOKEN=$(sed -n 's/.*"\([0-9a-f]\{48\}\)".*/\1/p' "$TOKEN_CONF" 2>/dev/null | head -n 1 || true)
CARD=$(node -e 'const m=require("/var/www/TCG-Management-System/frontend/dist/card-library-map.json");console.log(Object.values(m.files)[0])')
# 用非回环地址自检，避免 127.0.0.1 本机白名单掩盖回源令牌配置问题
ORIGIN_IP=$(hostname -I 2>/dev/null | awk '{print $1}')
[ -n "$ORIGIN_IP" ] || ORIGIN_IP=127.0.0.1

fail=0
check() {
  local desc="$1" expect="$2" url="$3"; shift 3
  local code
  code=$(curl --noproxy '*' -sS -o /dev/null -w '%{http_code}' --max-time 20 "$@" "$url" || echo 000)
  if [ "$code" = "$expect" ]; then
    echo "OK   $desc ($code)"
  else
    echo "FAIL $desc (expected $expect, got $code)"
    fail=$((fail + 1))
  fi
}

echo "=== 源站检查 ==="
check "API 健康检查"          200 "http://127.0.0.1/api/health"
check "卡图映射表(带回源令牌)" 200 "http://$ORIGIN_IP/card-library-map.json" -H "X-Tcg-Cdn-Token: $TOKEN"
check "卡图 WebP(带回源令牌)"  200 "http://$ORIGIN_IP/card-library/$CARD" -H "X-Tcg-Cdn-Token: $TOKEN"

LOCK_STATE=$(grep -o '[01];' /etc/nginx/snippets/tcg-cdn-lock.conf | head -n 1 || true)
if [ "$LOCK_STATE" = "1;" ]; then
  check "防直连：无令牌静态资源应 403" 403 "http://$ORIGIN_IP/card-library-map.json"
  check "防直连：API 不受影响"        200 "http://127.0.0.1/api/health"
else
  echo "INFO 回源锁待命（未拦截无令牌静态请求）；CDN 验证通过后执行 sudo tcg-cdn-lock enable"
fi

echo "=== 缓存头检查 ==="
curl --noproxy '*' -sS -D - -o /dev/null "http://127.0.0.1/card-library/$CARD" -H "X-Tcg-Cdn-Token: $TOKEN" \
  | grep -iE '^(Cache-Control|Content-Type):' || true
curl --noproxy '*' -sS -D - -o /dev/null "http://127.0.0.1/api/health" \
  | grep -iE '^Cache-Control:' || true

if [ -n "$CDN_BASE" ]; then
  CDN_BASE="${CDN_BASE%/}"
  echo "=== CDN 检查：$CDN_BASE ==="
  check "CDN 首页"            200 "$CDN_BASE/"
  check "CDN 卡图映射表"      200 "$CDN_BASE/card-library-map.json"
  check "CDN 卡图 WebP"       200 "$CDN_BASE/card-library/$CARD"
  check "CDN 抽卡模拟器"      200 "$CDN_BASE/sve-gacha/index.html"
  check "CDN API 回源"        200 "$CDN_BASE/api/health"
  echo "=== CDN 命中头（首次/再次）==="
  for i in 1 2; do
    curl --noproxy '*' -sS -D - -o /dev/null "$CDN_BASE/card-library/$CARD" \
      | grep -iE '^(X-Cache|Cache-Control|Age|Server):' || true
    echo "---"
  done
fi

echo "=== SUMMARY: failed=$fail ==="
[ "$fail" -eq 0 ]

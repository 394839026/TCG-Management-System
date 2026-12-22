#!/usr/bin/env bash
# CDN 回源锁开关：
#   enable  - 仅允许带 X-Tcg-Cdn-Token 的 CDN 回源与本机访问静态资源（/api/ 不受影响）
#   disable - 恢复公网 IP 直接访问静态资源
#   status  - 查看当前状态
# 安装位置：sudo install -m 755 deploy/cdn/tcg-cdn-lock.sh /usr/local/bin/tcg-cdn-lock
set -euo pipefail

LOCK=/etc/nginx/snippets/tcg-cdn-lock.conf

case "${1:-status}" in
  enable)
    echo 'set $tcg_cdn_lock 1;' > "$LOCK"
    if ! nginx -t; then
      echo 'set $tcg_cdn_lock 0;' > "$LOCK"
      echo 'NGINX_TEST_FAILED: 已回滚到待命状态' >&2
      exit 1
    fi
    systemctl reload nginx
    echo 'CDN_ORIGIN_LOCK=ENABLED'
    ;;
  disable)
    echo 'set $tcg_cdn_lock 0;' > "$LOCK"
    nginx -t
    systemctl reload nginx
    echo 'CDN_ORIGIN_LOCK=DISABLED'
    ;;
  status)
    cat "$LOCK"
    ;;
  *)
    echo "usage: sudo tcg-cdn-lock {enable|disable|status}" >&2
    exit 2
    ;;
esac

#!/usr/bin/env bash
# 域名解析生效后，一键签发 Let's Encrypt 证书并启用 HTTPS。
# 用法：sudo tcg-https-setup [域名] [通知邮箱]
# 默认：sudo tcg-https-setup chenxingzhijian.cn 394839026@qq.com
set -euo pipefail

DOMAIN="${1:-chenxingzhijian.cn}"
EMAIL="${2:-394839026@qq.com}"
case "$DOMAIN" in
  -*|*[^a-zA-Z0-9.-]*) echo "usage: sudo tcg-https-setup [域名] [通知邮箱]" >&2; exit 2 ;;
esac
WWW="www.$DOMAIN"
LE_ROOT=/var/www/letsencrypt
CONF=/etc/nginx/sites-available/default
TEMPLATE=/var/www/TCG-Management-System/deploy/cdn/nginx-https-site.conf

mkdir -p "$LE_ROOT/.well-known/acme-challenge"

# 1. 等待 DNS A 记录指向本机公网 IP（最多等 10 分钟）
PUBLIC_IP=$(curl --noproxy '*' -sS -4 --max-time 10 https://ipv4.icanhazip.com 2>/dev/null | tr -d '\r\n' || true)
if [ -z "$PUBLIC_IP" ]; then
  echo "WARN 无法获取公网出口 IP，跳过 DNS 一致性等待" >&2
else
  RESOLVED=""
  for i in $(seq 1 60); do
    RESOLVED=$(getent hosts "$DOMAIN" | awk '{print $1}' | head -n 1 || true)
    if [ "$RESOLVED" = "$PUBLIC_IP" ]; then
      echo "DNS_OK $DOMAIN -> $RESOLVED"
      break
    fi
    echo "等待 DNS 生效 ($i/60): $RESOLVED (期望 $PUBLIC_IP)"
    sleep 10
  done
  if [ "$RESOLVED" != "$PUBLIC_IP" ]; then
    echo "DNS_NOT_READY: $DOMAIN 未解析到 $PUBLIC_IP，请先在 DNSPod 添加 A 记录" >&2
    exit 1
  fi
fi

# 2. 签发证书（HTTP-01 webroot；若域名未备案被云厂商拦截，需改用 DNS-01）
echo "=== 签发证书 ==="
certbot certonly --webroot -w "$LE_ROOT" \
  -d "$DOMAIN" -d "$WWW" \
  --email "$EMAIL" --agree-tos --non-interactive --keep-until-expiring

CERT="/etc/letsencrypt/live/$DOMAIN/fullchain.pem"
[ -f "$CERT" ] || { echo "CERT_NOT_FOUND: $CERT" >&2; exit 1; }

# 3. 备份并写入 HTTPS 站点配置
if [ ! -f "$CONF.bak-http" ]; then
  cp -a "$CONF" "$CONF.bak-http"
fi
sed "s|chenxingzhijian.cn|$DOMAIN|g" "$TEMPLATE" > "$CONF"

if ! nginx -t; then
  cp -a "$CONF.bak-http" "$CONF"
  echo "NGINX_TEST_FAILED: 已回滚 HTTP 配置" >&2
  exit 1
fi
systemctl reload nginx

# 4. 验收
echo "=== HTTPS 验收 ==="
curl --noproxy '*' -sS -o /dev/null -w "https homepage: %{http_code}\n" "https://$DOMAIN/"
curl --noproxy '*' -sS -o /dev/null -w "https api:       %{http_code}\n" "https://$DOMAIN/api/health"
curl --noproxy '*' -sS -o /dev/null -w "http redirect:   %{http_code}\n" "http://$DOMAIN/"
echo "HTTPS_READY"
echo "续期为系统 certbot.timer 自动执行，可用 sudo certbot renew --dry-run 验证"

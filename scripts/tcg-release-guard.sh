#!/usr/bin/env bash
# 线上发布防线（部署到 /usr/local/bin/tcg-release-guard，ubuntu 用户每 5 分钟执行）
#
# 背景：safe-build.cjs 的发布前守卫只能约束「从当前源码执行构建」，
# 无法阻止其他会话把外部旧工作区的 dist 直接拷贝覆盖线上。
# 本脚本通过 .release-baseline.json 校验线上入口是否仍为权威构建：
#   - 一致：静默返回 0（仅在状态变化时写日志）
#   - 源码未被改动但 dist 被覆盖：自动从服务器权威源码执行 npm run build 恢复
#   - 源码已被改动但未走 safe-build：只告警，不自动重建，避免与合法开发打架
#
# 参数：--check 只读校验；--dry-run 打印将要执行的恢复动作但不修改线上
set -u

FE=/var/www/TCG-Management-System/frontend
BASE="$FE/.release-baseline.json"
LOG="$FE/.release-guard.log"
STATE=/var/tmp/tcg-release-guard.state
LOCK=/var/tmp/tcg-release-guard.lock
CHECK_ONLY=0
DRY_RUN=0
for arg in "$@"; do
  case "$arg" in
    --check) CHECK_ONLY=1 ;;
    --dry-run) DRY_RUN=1 ;;
  esac
done

log() { echo "[$(date '+%F %T')] $*" >> "$LOG" 2>/dev/null || true; }

# 返回码：0 正常；10 dist 被覆盖；11 源码与基线不符；12 基线缺失/损坏
verify() {
  python3 - "$FE" "$BASE" <<'PY'
import hashlib, json, os, re, sys
fe, base = sys.argv[1], sys.argv[2]
if not os.path.exists(base):
    print('NO_BASELINE'); sys.exit(12)
try:
    b = json.load(open(base, encoding='utf-8'))
    entry, entry_md5 = b['entry'], b['entryMd5']
except Exception as e:
    print('BAD_BASELINE', e); sys.exit(12)
md5 = lambda p: hashlib.md5(open(p, 'rb').read()).hexdigest()
try:
    src = b.get('sourceHashes', {})
    for rel, expect in src.items():
        p = os.path.join(fe, rel)
        if not os.path.exists(p) or md5(p) != expect:
            print('SOURCE_CHANGED', rel); sys.exit(11)
except Exception as e:
    print('SOURCE_CHECK_ERROR', e); sys.exit(11)
idx = os.path.join(fe, 'dist', 'index.html')
chunk = os.path.join(fe, 'dist', 'assets', entry)
if not os.path.exists(idx):
    print('NO_INDEX'); sys.exit(10)
html = open(idx, encoding='utf-8').read()
if f'/assets/{entry}' not in html:
    found = re.search(r'/assets/(index-[A-Za-z0-9_-]+\.js)', html)
    print('ENTRY_MISMATCH', entry, '->', found.group(1) if found else 'unknown'); sys.exit(10)
if not os.path.exists(chunk):
    print('NO_ENTRY_CHUNK', entry); sys.exit(10)
if md5(chunk) != entry_md5:
    print('ENTRY_HASH_MISMATCH', entry); sys.exit(10)
assets = os.path.join(fe, 'dist', 'assets')
mobile = len([n for n in os.listdir(assets) if n.startswith('Mobile') and n.endswith('.js')])
if mobile < 50:
    print('MOBILE_CHUNKS_MISSING', mobile); sys.exit(10)
print('OK', entry)
PY
}

# flock 防止与 safe-build 并发
exec 9>"$LOCK"
if ! command -v flock >/dev/null 2>&1; then
  echo "flock 不可用，跳过本次校验" >&2
  exit 0
fi
flock -n 9 || exit 0

if [ "$CHECK_ONLY" = "0" ] && [ "$DRY_RUN" = "0" ]; then
  # 正在执行合法构建时跳过，避免互相打断
  if pgrep -f 'safe-build.cjs' >/dev/null 2>&1; then exit 0; fi
fi

OUT=$(verify 2>&1)
RC=$?
if [ "$RC" = "0" ]; then
  if [ "$(cat "$STATE" 2>/dev/null)" != "OK" ]; then
    log "OK $OUT"
    echo "OK" > "$STATE"
  fi
  exit 0
fi

if [ "$RC" = "11" ] || [ "$RC" = "12" ]; then
  if [ "$(cat "$STATE" 2>/dev/null)" != "ALERT:$RC" ]; then
    log "ALERT($RC) $OUT — 源码或基线被改动但未走 safe-build，未自动重建，请人工确认"
    echo "ALERT:$RC" > "$STATE"
  fi
  exit 0
fi

log "DETECT($RC) $OUT — 线上产物与权威基线不符"
if [ "$CHECK_ONLY" = "1" ]; then
  echo "$OUT"
  exit 1
fi
if [ "$DRY_RUN" = "1" ]; then
  echo "WOULD_REBUILD: cd $FE && VITE_MOBILE_AUTO_REDIRECT=false npm run build"
  exit 1
fi

echo "ALERT:$RC" > "$STATE"
log "REBUILD 开始：从服务器权威源码重新构建"
cd "$FE" || exit 1
if VITE_MOBILE_AUTO_REDIRECT=false npm run build >> "$LOG" 2>&1; then
  AFTER=$(verify 2>&1)
  if [ "$?" = "0" ]; then
    log "RECOVERED $AFTER"
    echo "OK" > "$STATE"
    exit 0
  fi
  log "REBUILD_VERIFY_FAILED $AFTER"
else
  log "REBUILD_FAILED exit=$?"
fi
exit 1

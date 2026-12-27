#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

PVE_HOST="root@192.168.178.41"
CTID=134
TARGET_IP=192.168.178.238
SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=10)

pve_ssh() {
  env -u SSH_AUTH_SOCK ssh "${SSH_OPTS[@]}" "$PVE_HOST" "$@"
}
pve_scp() {
  env -u SSH_AUTH_SOCK scp "${SSH_OPTS[@]}" "$@"
}

TMP_TAR=""
CA_TMP=""
cleanup() {
  [ -n "$TMP_TAR" ] && rm -f "$TMP_TAR"
  [ -n "$CA_TMP" ] && rm -f "$CA_TMP"
}
trap cleanup EXIT

fail() {
  echo "ERROR: $*" >&2
  exit 1
}

echo "[deploy] Preflight: checking CT $CTID and TLS provisioning"
if ! pve_ssh "set -e
pct status $CTID | grep -q 'status: running'
pct exec $CTID -- test -d /srv/rotorfield/releases
pct exec $CTID -- test -L /srv/rotorfield/current
pct exec $CTID -- test -f /etc/rotorfield/tls/ca.crt
pct exec $CTID -- test -f /etc/rotorfield/tls/server.crt
pct exec $CTID -- test -f /etc/rotorfield/tls/server.key
pct exec $CTID -- test -f /etc/nginx/conf.d/rotorfield.conf
pct exec $CTID -- test -f /srv/rotorfield/public/rotorfield-ca.crt"; then
  fail "CT $CTID or its TLS/nginx provisioning is absent. Run deploy/host/provision.sh first."
fi

echo "[deploy] Installing locked dependencies and building"
npm ci --no-audit --no-fund
npm run build

[ -f dist/index.html ] || fail "dist/index.html was not produced"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
TMP_TAR="$(mktemp /tmp/rotorfield-dist-XXXXXX.tgz)"
tar -C dist -czf "$TMP_TAR" .

REMOTE_TAR="/tmp/rotorfield-${STAMP}.tgz"
echo "[deploy] Uploading release $STAMP to $PVE_HOST"
pve_scp "$TMP_TAR" "${PVE_HOST}:${REMOTE_TAR}"

env -u SSH_AUTH_SOCK ssh "${SSH_OPTS[@]}" "$PVE_HOST" bash -s -- "$STAMP" "$REMOTE_TAR" "$CTID" <<'REMOTE_SCRIPT'
set -euo pipefail
STAMP="$1"
REMOTE_TAR="$2"
CTID="$3"
REMOTE_CT_TAR="/tmp/rotorfield-${STAMP}.tgz"
REL="/srv/rotorfield/releases/${STAMP}"

pct push "$CTID" "$REMOTE_TAR" "$REMOTE_CT_TAR" --perms 0600

pct exec "$CTID" -- bash -c 'set -euo pipefail
STAMP="$1"
REL="/srv/rotorfield/releases/${STAMP}"
TAR="/tmp/rotorfield-${STAMP}.tgz"
if [ -e "$REL" ]; then
  echo "ERROR: release directory $REL already exists" >&2
  exit 1
fi
install -d -m 755 "$REL"
tar -xzf "$TAR" -C "$REL"
rm -f "$TAR"
chown -R root:www-data "$REL"
find "$REL" -type d -exec chmod 755 {} +
find "$REL" -type f -exec chmod 644 {} +
ln -sfn "$REL" /srv/rotorfield/.current.new
mv -Tf /srv/rotorfield/.current.new /srv/rotorfield/current
nginx -t
systemctl reload nginx
ls -1dt /srv/rotorfield/releases/*/ | tail -n +4 | xargs -r rm -rf --
' _ "$STAMP"

rm -f "$REMOTE_TAR"
REMOTE_SCRIPT

echo "[deploy] Smoke-testing HTTP CA enrollment, HTTPS certificate and assets"
CA_TMP="$(mktemp /tmp/rotorfield-ca-XXXXXX.crt)"

HTTP_CA_CODE=$(curl -sS --max-time 15 -o "$CA_TMP" -w '%{http_code}' "http://${TARGET_IP}/rotorfield-ca.crt")
[ "$HTTP_CA_CODE" = "200" ] || fail "CA download returned HTTP $HTTP_CA_CODE"
grep -q 'BEGIN CERTIFICATE' "$CA_TMP" || fail "downloaded CA is not a PEM certificate"
openssl x509 -in "$CA_TMP" -noout -subject | grep -q 'ROTORFIELD Local CA' || fail "downloaded CA subject mismatch"

HTTP_REDIRECT_CODE=$(curl -sS --max-time 15 -o /dev/null -w '%{http_code}' "http://${TARGET_IP}/")
[ "$HTTP_REDIRECT_CODE" = "308" ] || fail "HTTP root returned $HTTP_REDIRECT_CODE instead of 308 redirect"

ROOT_HTML=$(curl -fsS --max-time 15 --cacert "$CA_TMP" "https://${TARGET_IP}/") || fail "HTTPS root failed certificate validation or fetch"
printf '%s' "$ROOT_HTML" | grep -q '<title>ROTORFIELD' || fail "HTTPS root did not return the ROTORFIELD document"

if command -v openssl >/dev/null 2>&1; then
  SERVER_CERT=$(echo | openssl s_client -connect "${TARGET_IP}:443" -CAfile "$CA_TMP" 2>/dev/null | openssl x509 2>/dev/null || true)
  [ -n "$SERVER_CERT" ] || fail "could not retrieve server certificate over TLS"
  printf '%s\n' "$SERVER_CERT" | openssl x509 -noout -ext subjectAltName 2>/dev/null | grep -q "IP Address:${TARGET_IP}" \
    || fail "TLS certificate SAN does not include IP ${TARGET_IP}"
fi

ASSETS=$(printf '%s' "$ROOT_HTML" | grep -oE '/assets/[^"'"'"' ]+\.(js|css|wasm)' | sort -u || true)
[ -n "$ASSETS" ] || fail "no hashed JS/CSS assets found in index.html"

for ASSET in $ASSETS; do
  HEADERS_FILE=$(mktemp /tmp/rotorfield-headers-XXXXXX.txt)
  ASSET_CODE=$(curl -sS --max-time 15 --cacert "$CA_TMP" -D "$HEADERS_FILE" -o /dev/null -w '%{http_code}' "https://${TARGET_IP}${ASSET}") || {
    rm -f "$HEADERS_FILE"
    fail "asset $ASSET failed certificate validation or download"
  }
  [ "$ASSET_CODE" = "200" ] || { rm -f "$HEADERS_FILE"; fail "asset $ASSET returned HTTP $ASSET_CODE"; }
  case "$ASSET" in
    *.js) grep -qi '^content-type:.*javascript' "$HEADERS_FILE" || { rm -f "$HEADERS_FILE"; fail "asset $ASSET has wrong MIME type"; } ;;
    *.css) grep -qi '^content-type:.*text/css' "$HEADERS_FILE" || { rm -f "$HEADERS_FILE"; fail "asset $ASSET has wrong MIME type"; } ;;
    *.wasm) grep -qi '^content-type:.*application/wasm' "$HEADERS_FILE" || { rm -f "$HEADERS_FILE"; fail "asset $ASSET has wrong MIME type"; } ;;
  esac
  grep -qi '^cache-control:.*immutable' "$HEADERS_FILE" || { rm -f "$HEADERS_FILE"; fail "asset $ASSET is missing immutable caching"; }
  rm -f "$HEADERS_FILE"
done

INDEX_HEADERS=$(mktemp /tmp/rotorfield-index-headers-XXXXXX.txt)
INDEX_CODE=$(curl -sS --max-time 15 --cacert "$CA_TMP" -D "$INDEX_HEADERS" -o /dev/null -w '%{http_code}' "https://${TARGET_IP}/index.html")
rm -f "$INDEX_HEADERS"
[ "$INDEX_CODE" = "200" ] || fail "index.html returned HTTP $INDEX_CODE"

echo "[deploy] Release $STAMP is live at https://${TARGET_IP}"

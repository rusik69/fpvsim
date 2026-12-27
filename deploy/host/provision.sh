#!/usr/bin/env bash
set -euo pipefail

HOST_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CTID=134
CT_HOSTNAME=fpv-sim
CT_IP=192.168.178.238
CT_GW=192.168.178.1
TEMPLATE='hdd:vztmpl/debian-13-standard_13.6-1_amd64.tar.zst'
RUNNING_PREV=0

fail() {
  echo "ERROR: $*" >&2
  exit 1
}

echo "[provision] Preflight checks (no host changes yet)"
command -v pct >/dev/null || fail "pct not found; run this on the Proxmox host"
command -v pvesm >/dev/null || fail "pvesm not found"
command -v pve-firewall >/dev/null || fail "pve-firewall not found"

pve-firewall status 2>&1 | grep -q 'Status: disabled' \
  || fail "PVE firewall is not disabled; refusing to provision"

# No other guest configuration may reference our IP.
OTHER_REFS=$(grep -R -l --include='*.conf' "$CT_IP" /etc/pve/lxc /etc/pve/qemu-server 2>/dev/null | grep -v "/${CTID}\.conf$" || true)
if [ -n "$OTHER_REFS" ]; then
  echo "$OTHER_REFS" >&2
  fail "another guest configuration references $CT_IP"
fi

CT_EXISTS=0
if pct config "$CTID" >/dev/null 2>&1; then
  CT_EXISTS=1
fi

if [ "$CT_EXISTS" -eq 1 ]; then
  CFG=$(pct config "$CTID")
  echo "$CFG" | grep -q "^hostname: ${CT_HOSTNAME}$" \
    || fail "CT $CTID exists but does not have hostname $CT_HOSTNAME"
  echo "$CFG" | grep -q "ip=${CT_IP}/24" \
    || fail "CT $CTID exists but does not use static IP $CT_IP/24"
  if echo "$CFG" | grep -qE '^features:.*nesting=1'; then
    fail "CT $CTID has nesting enabled; expected no nesting"
  fi
  if [ "$(pct status "$CTID" | awk '{print $2}')" = "running" ]; then
    RUNNING_PREV=1
  fi
  echo "[provision] Reusing existing CT $CTID ($CT_HOSTNAME, $CT_IP); keeping its local CA."
else
  # Initial provisioning: the target IP must be unused on the LAN.
  if ping -c1 -W2 "$CT_IP" >/dev/null 2>&1; then
    fail "$CT_IP replies to ping; refusing to create CT $CTID"
  fi
  if ip neigh show "$CT_IP" | grep -q 'lladdr'; then
    ip neigh show "$CT_IP" >&2
    fail "$CT_IP has a neighbour entry after probing; refusing to create CT $CTID"
  fi

  pveam list hdd 2>&1 | grep -q 'debian-13-standard_13.6-1_amd64.tar.zst' \
    || fail "template $TEMPLATE is not available on hdd"
  pvesm status --storage local-lvm | awk '$1=="local-lvm" && $3=="active"{found=1} END{exit !found}' \
    || fail "storage local-lvm is not active"
  AVAIL_KIB=$(pvesm status --storage local-lvm | awk '$1=="local-lvm"{print $6}')
  [ "${AVAIL_KIB:-0}" -ge $((9 * 1024 * 1024)) ] \
    || fail "local-lvm has less than 9 GiB available for the 8 GiB rootfs"

  RAND_MAC=$(od -An -N3 -tx1 /dev/urandom | tr -d ' \n' | sed 's/../&:/g;s/:$//' | tr 'a-f' 'A-F')
  MAC="BC:24:11:${RAND_MAC}"
  echo "[provision] Creating unprivileged CT $CTID ($CT_HOSTNAME, $CT_IP/24, MAC $MAC)"
  pct create "$CTID" "$TEMPLATE" \
    --hostname "$CT_HOSTNAME" \
    --cores 2 \
    --memory 2048 \
    --swap 512 \
    --rootfs local-lvm:8 \
    --unprivileged 1 \
    --net0 "name=eth0,bridge=vmbr0,ip=${CT_IP}/24,gw=${CT_GW},hwaddr=${MAC},firewall=0" \
    --nameserver "$CT_GW" \
    --ostype debian \
    --arch amd64 \
    --onboot 1
fi

CFG=$(pct config "$CTID")
echo "$CFG" | grep -q '^onboot: 1' || fail "CT $CTID does not have onboot=1"
echo "$CFG" | grep -q "ip=${CT_IP}/24" || fail "CT $CTID does not have static IP $CT_IP/24"
echo "$CFG" | grep -q "gw=${CT_GW}" || fail "CT $CTID does not have gateway $CT_GW"
echo "$CFG" | grep -q "bridge=vmbr0" || fail "CT $CTID is not on vmbr0"
if echo "$CFG" | grep -qE '^features:.*nesting=1'; then
  fail "CT $CTID has nesting enabled"
fi

if [ "$(pct status "$CTID" | awk '{print $2}')" != "running" ]; then
  echo "[provision] Starting CT $CTID"
  pct start "$CTID"
fi

READY=0
for _ in $(seq 1 60); do
  if pct exec "$CTID" -- true >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 1
done
[ "$READY" -eq 1 ] || fail "CT $CTID did not become reachable through pct exec"

echo "[provision] Installing nginx, openssl, ca-certificates, curl"
pct exec "$CTID" -- bash -c 'set -euo pipefail; export DEBIAN_FRONTEND=noninteractive; apt-get update -qq; apt-get install -y -qq --no-install-recommends nginx openssl ca-certificates curl'

echo "[provision] Preparing directories"
pct exec "$CTID" -- install -d -m 755 /srv/rotorfield /srv/rotorfield/releases /srv/rotorfield/public
pct exec "$CTID" -- install -d -m 700 /etc/rotorfield/tls
pct exec "$CTID" -- install -d -m 755 /etc/nginx/snippets /etc/nginx/conf.d /etc/systemd/system

# Bootstrap current symlink so nginx has a valid root before the first release.
pct exec "$CTID" -- bash -c 'set -euo pipefail
if [ ! -e /srv/rotorfield/current ] && [ ! -L /srv/rotorfield/current ]; then
  install -d -m 755 /srv/rotorfield/releases/.bootstrap
  printf "%s\n" "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>ROTORFIELD</title></head><body><h1>ROTORFIELD</h1><p>Deployment pending.</p></body></html>" > /srv/rotorfield/releases/.bootstrap/index.html
  chmod 644 /srv/rotorfield/releases/.bootstrap/index.html
  ln -sfn /srv/rotorfield/releases/.bootstrap /srv/rotorfield/current
fi'

echo "[provision] Setting up local TLS CA and leaf certificate"
pct push "$CTID" "$HOST_DIR/ct-tls.sh" /usr/local/sbin/rotorfield-setup-tls --perms 0755
pct exec "$CTID" -- /usr/local/sbin/rotorfield-setup-tls

echo "[provision] Installing nginx configuration"
pct push "$CTID" "$HOST_DIR/headers.conf" /etc/nginx/snippets/rotorfield-headers.conf --perms 0644
pct push "$CTID" "$HOST_DIR/nginx.conf" /etc/nginx/conf.d/rotorfield.conf --perms 0644
pct exec "$CTID" -- rm -f /etc/nginx/sites-enabled/default
pct exec "$CTID" -- bash -c 'set -euo pipefail
if ! grep -q "application/wasm" /etc/nginx/mime.types; then
  sed -i "/application\/javascript/a \\    application/wasm wasm;" /etc/nginx/mime.types
fi'

echo "[provision] Installing certificate renewal timer"
pct push "$CTID" "$HOST_DIR/rotorfield-renew-cert" /usr/local/sbin/rotorfield-renew-cert --perms 0755
pct push "$CTID" "$HOST_DIR/rotorfield-renew-cert.service" /etc/systemd/system/rotorfield-renew-cert.service --perms 0644
pct push "$CTID" "$HOST_DIR/rotorfield-renew-cert.timer" /etc/systemd/system/rotorfield-renew-cert.timer --perms 0644

pct exec "$CTID" -- nginx -t
pct exec "$CTID" -- systemctl enable nginx >/dev/null
pct exec "$CTID" -- systemctl restart nginx
pct exec "$CTID" -- systemctl daemon-reload
pct exec "$CTID" -- systemctl enable --now rotorfield-renew-cert.timer >/dev/null

echo "[provision] Verification"
echo -n "nginx enabled: "
pct exec "$CTID" -- systemctl is-enabled nginx
echo -n "renewal timer enabled: "
pct exec "$CTID" -- systemctl is-enabled rotorfield-renew-cert.timer
echo -n "onboot: "
pct config "$CTID" | awk -F': ' '$1=="onboot"{print $2}'
echo "CA SHA-256 fingerprint:"
pct exec "$CTID" -- openssl x509 -in /etc/rotorfield/tls/ca.crt -noout -fingerprint -sha256
echo "[provision] Done. CT $CTID ($CT_HOSTNAME) is ready at https://$CT_IP"

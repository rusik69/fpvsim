#!/usr/bin/env bash
set -euo pipefail
umask 077

TLS_DIR=/etc/rotorfield/tls
PUBLIC_DIR=/srv/rotorfield/public
CA_KEY="$TLS_DIR/ca.key"
CA_CRT="$TLS_DIR/ca.crt"
SERVER_KEY="$TLS_DIR/server.key"
SERVER_CRT="$TLS_DIR/server.crt"
SERVER_CSR="$TLS_DIR/server.csr"
LEAF_EXT="$TLS_DIR/leaf.ext"
CA_SERIAL="$TLS_DIR/ca.srl"
IP=192.168.178.238
DAYS=397

install -d -m 700 "$TLS_DIR"
install -d -m 755 "$PUBLIC_DIR"

# The local CA is generated exactly once. Re-provisioning must never replace it.
if [ -f "$CA_KEY" ] || [ -f "$CA_CRT" ]; then
  if [ ! -f "$CA_KEY" ] || [ ! -f "$CA_CRT" ]; then
    echo "ERROR: existing ROTORFIELD CA is incomplete; refusing to regenerate it." >&2
    exit 1
  fi
else
  openssl req -x509 -newkey rsa:4096 -nodes -sha256 -days 3650 \
    -keyout "$CA_KEY" -out "$CA_CRT" \
    -subj "/CN=ROTORFIELD Local CA" \
    -addext "basicConstraints=critical,CA:TRUE" \
    -addext "keyUsage=critical,keyCertSign,cRLSign" \
    -addext "subjectKeyIdentifier=hash"
fi
chmod 600 "$CA_KEY"
chmod 644 "$CA_CRT"
install -m 644 "$CA_CRT" "$PUBLIC_DIR/rotorfield-ca.crt"

cat > "$LEAF_EXT" <<'EXT'
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=IP:192.168.178.238
EXT
chmod 644 "$LEAF_EXT"

need_leaf=1
if [ -f "$SERVER_CRT" ] && [ -f "$SERVER_KEY" ] \
  && openssl verify -CAfile "$CA_CRT" "$SERVER_CRT" >/dev/null 2>&1 \
  && openssl x509 -in "$SERVER_CRT" -noout -checkend 0 >/dev/null 2>&1 \
  && openssl x509 -in "$SERVER_CRT" -noout -ext subjectAltName 2>/dev/null | grep -q "IP Address:$IP"; then
  need_leaf=0
fi

if [ "$need_leaf" -eq 1 ]; then
  TMP_DIR=$(mktemp -d "$TLS_DIR/.leaf.XXXXXX")
  trap 'rm -rf "$TMP_DIR"' EXIT
  openssl genrsa -out "$TMP_DIR/server.key" 2048
  openssl req -new -key "$TMP_DIR/server.key" -out "$TMP_DIR/server.csr" -subj "/CN=$IP"
  openssl x509 -req -in "$TMP_DIR/server.csr" -CA "$CA_CRT" -CAkey "$CA_KEY" \
    -CAserial "$CA_SERIAL" -CAcreateserial -out "$TMP_DIR/server.crt" \
    -days "$DAYS" -sha256 -extfile "$LEAF_EXT"
  openssl verify -CAfile "$CA_CRT" "$TMP_DIR/server.crt" >/dev/null
  openssl x509 -in "$TMP_DIR/server.crt" -noout -ext subjectAltName | grep -q "IP Address:$IP"
  install -m 600 "$TMP_DIR/server.key" "$SERVER_KEY"
  install -m 644 "$TMP_DIR/server.crt" "$SERVER_CRT"
  install -m 644 "$TMP_DIR/server.csr" "$SERVER_CSR"
  rm -rf "$TMP_DIR"
  trap - EXIT
fi

chmod 600 "$SERVER_KEY" "$CA_KEY"
chmod 644 "$SERVER_CRT" "$CA_CRT" "$LEAF_EXT"

# Public CA must remain reachable over HTTP enrollment.
install -m 644 "$CA_CRT" "$PUBLIC_DIR/rotorfield-ca.crt"

echo "ROTORFIELD Local CA:"
openssl x509 -in "$CA_CRT" -noout -subject -fingerprint -sha256 -dates

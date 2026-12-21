#!/usr/bin/env bash
# Prepares a developer's PC for a Handshake server that has its own certificate.
#   bash client-setup.sh https://handshake.local:8443 SHA256-FINGERPRINT
# Needs no sudo, and can be run again at any time.
set -euo pipefail

say() { printf '%s\n' "$*"; }
fail() { printf 'Error: %s\n' "$*" >&2; exit 1; }

[ $# -eq 2 ] || fail "usage: client-setup.sh <address> <certificate fingerprint>"
url=${1%/}
[[ $url == https://* ]] || fail "the address must start with https://"
plain() { printf '%s' "$1" | tr -d ':' | tr '[:lower:]' '[:upper:]'; }
expected=$(plain "$2")
[[ $expected =~ ^[0-9A-F]{64}$ ]] || fail "the fingerprint must have 64 hex digits"

for tool in curl openssl; do
  command -v "$tool" >/dev/null || fail "$tool is missing, install it first"
done

dir="$HOME/.handshake"
cert="$dir/handshake-root.crt"
new=$(mktemp)
trap 'rm -f "$new"' EXIT

# This one download cannot be verified by curl, so the fingerprint decides whether we trust it.
curl -fsSk --max-time 15 "$url/handshake-root.crt" -o "$new" ||
  fail "cannot reach $url. Are you on the same network as the server?"
actual=$(openssl x509 -in "$new" -noout -fingerprint -sha256 2>/dev/null | cut -d= -f2) || true
[ "$(plain "$actual")" = "$expected" ] ||
  fail "the certificate has another fingerprint. Nothing was changed. Ask the person who runs the server."
curl -fsS --max-time 15 --cacert "$new" "$url/api/health" >/dev/null ||
  fail "the certificate is right, but Handshake does not answer at $url"

mkdir -p "$dir"
# Only the checked certificate, without any other text or certificate from the download.
openssl x509 -in "$new" -out "$cert"
say "[ok] Certificate checked and saved: $cert"

# Node.js and Claude Code read this variable when they start.
line='export NODE_EXTRA_CA_CERTS="$HOME/.handshake/handshake-root.crt"'
case "${SHELL:-}" in
  */zsh) profile="$HOME/.zshrc" ;;
  */bash) profile="$HOME/.bashrc" ;;
  *) profile="" ;;
esac
if [ -n "$profile" ] && grep -qxF "$line" "$profile" 2>/dev/null; then
  say "[ok] Node.js already uses it ($profile)"
elif { [ -n "${NODE_EXTRA_CA_CERTS:-}" ] && [ "$NODE_EXTRA_CA_CERTS" != "$cert" ]; } ||
  { [ -n "$profile" ] && grep -q '^[^#]*NODE_EXTRA_CA_CERTS=' "$profile" 2>/dev/null; }; then
  say "[!!] NODE_EXTRA_CA_CERTS already points to another file, and only one is possible."
  say "     Add the content of $cert to that file."
elif [ -n "$profile" ]; then
  printf '\n# Handshake: trust the certificate of the office server\n%s\n' "$line" >>"$profile"
  say "[ok] Node.js will use it in new terminals ($profile)"
else
  say "[!!] Add this to the start file of your shell: $line"
fi

# Firefox has one store per profile. Chrome and Chromium share one.
stores=()
for db in "$HOME"/.pki/nssdb/cert9.db "$HOME"/.mozilla/firefox/*/cert9.db \
  "$HOME"/.config/mozilla/firefox/*/cert9.db "$HOME"/snap/firefox/common/.mozilla/firefox/*/cert9.db; do
  if [ -f "$db" ]; then stores+=("$(dirname "$db")"); fi
done
imported=0
if command -v certutil >/dev/null && [ ${#stores[@]} -gt 0 ]; then
  for store in "${stores[@]}"; do
    # Removes the certificate of an earlier run first, so a new one replaces it.
    certutil -D -d "sql:$store" -n Handshake >/dev/null 2>&1 || true
    if certutil -A -d "sql:$store" -n Handshake -t C,, -i "$cert" </dev/null >/dev/null 2>&1; then
      imported=$((imported + 1))
    fi
  done
fi
if [ "$imported" -gt 0 ] && [ "$imported" -eq ${#stores[@]} ]; then
  say "[ok] Browser stores updated: $imported. Restart the browser."
else
  say "[!!] Browser stores updated: $imported of ${#stores[@]}. If your browser shows a warning, import"
  say "     $cert as a certificate authority in its settings. Or install certutil"
  say "     (Ubuntu: libnss3-tools, Fedora: nss-tools) and run this script again."
fi

major=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if [ "$major" -ge 22 ]; then say "[ok] Node.js $major"; else say "[!!] Install Node.js 22 or newer"; fi
if command -v claude >/dev/null; then say "[ok] Claude Code"; else say "[!!] Install Claude Code"; fi

say ""
say "Next: open a new terminal and $url in the browser. Create an account, connect an"
say "agent, and run the command from the page in the folder of that agent."

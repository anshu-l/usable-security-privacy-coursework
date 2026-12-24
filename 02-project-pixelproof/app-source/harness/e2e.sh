#!/usr/bin/env bash
# Starts two throwaway registries on temp databases and runs the end-to-end
# check (src/e2e.ts):
#   main    RATE_LIMIT_PROFILE=demo  all flows; the demo profile multiplies the IP
#                                    limits by 5 so one machine acting as several
#                                    phones does not trip them by accident
#   limits  default profile          only the explicit rate-limit checks
# Needs server/.venv and the harness corpus (harness/data/corpus, see README).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
server="$here/../server"
port="${PORT:-8765}"
lport="${LIMITS_PORT:-$((port + 1))}"
tmp="$(mktemp -d)"
trap 'kill ${pid:-} ${lpid:-} 2>/dev/null || true; rm -rf "$tmp"' EXIT

start() { # name port profile
  "$server/.venv/bin/pxp-admin" --db "$tmp/$1.db" migrate >/dev/null
  (
    cd "$server"
    ENV=development MOCK_MAIL=1 DB_PATH="$tmp/$1.db" ALLOWED_HOSTS=127.0.0.1,localhost RATE_LIMIT_PROFILE="$3" \
    ALLOWED_EMAIL_DOMAINS=iiitd.ac.in \
    OTP_HMAC_KEY="$(openssl rand -hex 32)" EMAIL_PEPPER="$(openssl rand -hex 32)" IP_HASH_SALT="$(openssl rand -hex 32)" \
    exec .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port "$2" --workers 1 \
      --no-access-log --no-server-header --no-proxy-headers >"$tmp/$1.log" 2>&1
  ) &
}
start main "$port" demo; pid=$!
start limits "$lport" normal; lpid=$!
for p in "$port" "$lport"; do
  for _ in $(seq 50); do
    curl -sf "http://127.0.0.1:$p/v1/health" >/dev/null && break
    sleep 0.2
  done
done

cd "$here"
status=0
npx tsx src/e2e.ts --base-url "http://127.0.0.1:$port" --limits-url "http://127.0.0.1:$lport" || status=$?
# The registry must never log a Photo ID (PRD 13).
if cat "$tmp/main.log" "$tmp/limits.log" | grep -Eq '\b[0-9a-f]{16}\b'; then
  echo "FAIL  server log contains a 16-hex value (possible Photo ID)"; exit 1
fi
echo "PASS  server log contains no Photo ID"
exit $status

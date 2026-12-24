#!/usr/bin/env bash
# Runs the PixelProof registry and Caddy in Docker on this machine, in place of
# steps 1 and 2 of docs/BUILD_AND_TEST_GUIDE.md. Needs only docker, curl and openssl.
#
#   deploy/docker/pxp.sh test            build the test image, run ruff + bandit + pytest
#   deploy/docker/pxp.sh jstest          proto, wm-core, app (+ harness typecheck): tsc, eslint, tests, audit
#   deploy/docker/pxp.sh up [HOST]       build, migrate, start registry + Caddy + jobs on https://HOST
#   deploy/docker/pxp.sh ca              copy Caddy's root CA to deploy/docker/out/root.crt
#   deploy/docker/pxp.sh mail            follow the mock email codes (MOCK_MAIL=1; Ctrl-C to stop)
#   deploy/docker/pxp.sh smtp            send real email: asks for the Gmail address + app password
#   deploy/docker/pxp.sh admin ARGS...   any pxp-admin command, e.g. `admin stats`
#   deploy/docker/pxp.sh logs            follow the registry log
#   deploy/docker/pxp.sh jobs            follow the purge/backup log (pxp-jobs)
#   deploy/docker/pxp.sh backups         copy the database backups to deploy/docker/out/backups
#   deploy/docker/pxp.sh apk [HOST]      build the preview APK for https://HOST into deploy/docker/out/apk/
#                                        (another server's CA: APK_CA=path/to/root.crt)
#                                        (arm64 only, 8 GB / 3 cores / 1 worker; ANDROID_ABIS, APK_MEMORY, APK_CPUS)
#   deploy/docker/pxp.sh down            stop all containers (data volumes are kept)
#   deploy/docker/pxp.sh reset           down, then delete the database, backups and Caddy's CA
#
# pxp-jobs replaces the runbook's cron lines (deploy/docker/jobs.sh): purge every
# 10 minutes and a checked backup into the data volume once a day, keeping 7.
#
# Registry and Caddy use host networking so the Caddyfile and the app's
# "trust X-Forwarded-For only from 127.0.0.1" rule work unchanged: uvicorn
# listens on the host's 127.0.0.1:8000 and is not reachable from the network.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
env_file="$here/.env"
out="$here/out"

IMAGE=pixelproof-registry
TEST_IMAGE=pixelproof-registry-test
APK_IMAGE=pixelproof-android-build
CADDY_IMAGE=caddy:2.10.2-alpine
REG=pxp-registry
CADDY=pxp-caddy
JOBS=pxp-jobs
DATA_VOL=pxp-registry-data
DB=/var/lib/pixelproof/pixelproof.db
BACKUPS=/var/lib/pixelproof/backups

die() { echo "pxp.sh: $*" >&2; exit 1; }

lan_ip() {
  ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p'
}

# Secrets are generated once and kept, because a new EMAIL_PEPPER makes the
# registry forget every address it has seen (recovery breaks for every account).
ensure_env() {
  umask 077
  if [[ ! -f "$env_file" ]]; then
    cat >"$env_file" <<EOF
ENV=demo
MOCK_MAIL=1
ALLOWED_EMAIL_DOMAINS=iiitd.ac.in
RATE_LIMIT_PROFILE=demo
DHASH_TAU=11
OTP_HMAC_KEY=$(openssl rand -hex 32)
EMAIL_PEPPER=$(openssl rand -hex 32)
IP_HASH_SALT=$(openssl rand -hex 32)
EOF
    echo "wrote $env_file (secrets; keep it, never commit it)"
    return
  fi
  # A file from before the switch from phone numbers to email addresses.
  grep -q '^EMAIL_PEPPER=' "$env_file" && return
  local tmp add=""
  grep -q '^ALLOWED_EMAIL_DOMAINS=' "$env_file" || add+=$'ALLOWED_EMAIL_DOMAINS=iiitd.ac.in\n'
  grep -q '^MOCK_MAIL=' "$env_file" || add+=$'MOCK_MAIL=1\n'
  tmp=$(mktemp "$env_file.XXXXXX")
  grep -v -E '^(PHONE_PEPPER|MOCK_SMS)=' "$env_file" >"$tmp" || true
  printf '%sEMAIL_PEPPER=%s\n' "$add" "$(openssl rand -hex 32)" >>"$tmp"
  mv "$tmp" "$env_file"
  echo "upgraded $env_file for email codes (new EMAIL_PEPPER; phone-era accounts cannot recover)"
}

# Real email instead of the mock inbox. The address and app password are read
# at prompts (the password hidden), so they never reach the command line, shell
# history or a chat; they are written only to the git-ignored, mode-600 .env.
cmd_smtp() {
  ensure_env
  local user pass tmp
  read -rp "Sending Gmail address: " user
  [[ "$user" =~ ^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$ ]] || die "not an email address"
  read -rsp "App password (hidden): " pass
  echo
  pass=${pass// /}
  [[ "$pass" =~ ^[A-Za-z0-9]{8,64}$ ]] || die "an app password is letters and digits only"
  umask 077
  tmp=$(mktemp "$env_file.XXXXXX")
  # ENV=production turns on the guards that matter once real users sign up: the
  # server refuses to start with the mock inbox or without a complete SMTP setup.
  grep -v -E '^(ENV|MOCK_MAIL|SMTP_HOST|SMTP_PORT|SMTP_USER|SMTP_PASSWORD|MAIL_FROM)=' "$env_file" >"$tmp" || true
  printf 'ENV=production\nMOCK_MAIL=0\nSMTP_HOST=smtp.gmail.com\nSMTP_PORT=587\nSMTP_USER=%s\nSMTP_PASSWORD=%s\n' \
    "$user" "$pass" >>"$tmp"
  mv "$tmp" "$env_file"
  echo "saved SMTP settings (ENV=production) in $env_file; restart with: deploy/docker/pxp.sh up"
}

build() {
  docker build -f "$repo/server/Dockerfile" --target runtime -t "$IMAGE" "$repo"
}

run_admin() { # pxp-admin in a throwaway container against the data volume
  docker run --rm --network none --read-only --tmpfs /tmp --cap-drop ALL \
    --security-opt no-new-privileges -v "$DATA_VOL:/var/lib/pixelproof" \
    "$IMAGE" pxp-admin --db "$DB" "$@"
}

wait_health() { # url curl-args...
  local url=$1; shift
  for _ in $(seq 40); do
    if curl -fsS "$@" "$url" >/dev/null 2>&1; then return 0; fi
    sleep 0.5
  done
  return 1
}

export_ca() {
  mkdir -p "$out"
  docker cp "$CADDY:/data/caddy/pki/authorities/local/root.crt" "$out/root.crt" >/dev/null
  echo "Caddy root CA: $out/root.crt"
  openssl x509 -in "$out/root.crt" -noout -subject -fingerprint -sha256
}

cmd_test() {
  docker build -f "$repo/server/Dockerfile" --target test -t "$TEST_IMAGE" "$repo"
  docker run --rm "$TEST_IMAGE"
}

cmd_up() {
  local host=${1:-${PXP_HOST:-$(lan_ip)}}
  [[ -n "$host" ]] || die "could not find this machine's LAN IP; pass it: pxp.sh up 192.168.x.y"
  [[ "$host" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "HOST must be an IPv4 address (phones cannot resolve .local names)"
  ensure_env
  build
  docker volume create "$DATA_VOL" >/dev/null
  run_admin migrate
  stop_all

  docker run -d --name "$REG" --restart unless-stopped --network host \
    --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
    --env-file "$env_file" -e ALLOWED_HOSTS="$host,127.0.0.1" \
    -v "$DATA_VOL:/var/lib/pixelproof" "$IMAGE" >/dev/null
  if ! wait_health http://127.0.0.1:8000/v1/health; then
    docker logs --tail 40 "$REG" >&2
    die "registry did not become healthy"
  fi

  # Same image and volume as the registry, but no network and no secrets: purge
  # and backup only need the database file.
  docker run -d --name "$JOBS" --restart unless-stopped --network none \
    --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
    -v "$DATA_VOL:/var/lib/pixelproof" -v "$here/jobs.sh:/opt/pxp/jobs.sh:ro" \
    "$IMAGE" sh /opt/pxp/jobs.sh >/dev/null

  docker run -d --name "$CADDY" --restart unless-stopped --network host \
    --read-only --tmpfs /tmp --cap-drop ALL --cap-add NET_BIND_SERVICE \
    --security-opt no-new-privileges -e PXP_HOST="$host" \
    -v "$repo/deploy/Caddyfile:/etc/caddy/Caddyfile:ro" \
    -v pxp-caddy-data:/data -v pxp-caddy-config:/config \
    "$CADDY_IMAGE" caddy run --config /etc/caddy/Caddyfile >/dev/null
  # Caddy creates its CA on first start; wait for the file before copying it.
  for _ in $(seq 40); do
    docker exec "$CADDY" test -f /data/caddy/pki/authorities/local/root.crt 2>/dev/null && break
    sleep 0.5
  done
  export_ca
  if ! wait_health "https://$host/v1/health" --cacert "$out/root.crt"; then
    docker logs --tail 40 "$CADDY" >&2
    die "https://$host/v1/health did not answer (firewall on port 443?)"
  fi
  echo "registry up: https://$host/v1/health -> $(curl -fsS --cacert "$out/root.crt" "https://$host/v1/health")"
}

# Node, JDK and Android SDK live only in the build image and its volumes. The
# image is built without a context (the Dockerfile on stdin), so neither .env
# nor the CA's directory is ever sent to the Docker daemon.
cmd_apk() {
  local host=${1:-${PXP_HOST:-$(lan_ip)}}
  [[ "$host" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "HOST must be an IPv4 address"
  # APK_CA builds for another server (e.g. the VM's CA copied to this machine);
  # the app trusts only this certificate for HOST, so the two must belong together.
  local ca=${APK_CA:-$out/root.crt}
  [[ -f "$ca" ]] || die "no CA at $ca (run pxp.sh up first, or set APK_CA)"
  # The file is mounted into a container that runs npm install scripts with
  # network access and is baked into the APK: it must be a public certificate,
  # never Caddy's private key (which sits next to root.crt on the server).
  ! grep -q "PRIVATE KEY" "$ca" || die "$ca contains a private key; use the CA's root.crt"
  local fp
  fp=$(openssl x509 -in "$ca" -noout -fingerprint -sha256 2>/dev/null) \
    || die "$ca is not a PEM certificate"
  [[ "$ca" != *:* ]] || die "APK_CA path must not contain ':'"
  ca=$(cd "$(dirname "$ca")" && pwd)/$(basename "$ca")
  echo "APK for https://$host trusting $fp"
  docker build -t "$APK_IMAGE" - <"$here/android.Dockerfile"
  mkdir -p "$out/apk"
  # Only app/, packages/ and the public CA go in: npm install scripts run here
  # with network access and must never see .env secrets or database backups.
  # Capped so a build cannot freeze the desktop (it did once without limits).
  # --cpuset-cpus, not just --cpus: the C++ build (ninja) starts one compiler per
  # core it can see (nproc+2); with all 12 visible it ran ~14 at once, filled the
  # 6 GB and thrashed. Pinning to N cores makes nproc report N.
  local cpus=${APK_CPUS:-3}
  # Checked before $((...)): bash arithmetic would evaluate an expression here.
  [[ "$cpus" =~ ^[1-9][0-9]?$ ]] && (( cpus <= $(nproc) )) \
    || die "APK_CPUS must be a whole number from 1 to $(nproc)"
  docker run --rm --name pxp-apk-build \
    --memory "${APK_MEMORY:-8g}" --memory-swap "${APK_MEMORY:-8g}" \
    --cpuset-cpus "0-$((cpus - 1))" \
    --cap-drop ALL --security-opt no-new-privileges \
    -e ANDROID_ABIS="${ANDROID_ABIS:-arm64-v8a}" -e GRADLE_WORKERS="${GRADLE_WORKERS:-1}" \
    -e PXP_HOST="$host" -e APP_VARIANT="${APP_VARIANT:-preview}" \
    -e EXPO_PUBLIC_EMAIL_DOMAIN="${EMAIL_DOMAIN:-iiitd.ac.in}" \
    -v "$repo/app:/src/app:ro" -v "$repo/packages:/src/packages:ro" \
    -v "$here/apk-build.sh:/opt/apk-build.sh:ro" -v "$ca:/ca/root.crt:ro" \
    -v "$out/apk:/out" \
    -v pxp-apk-work:/work -v pxp-apk-gradle:/home/node/.gradle \
    -v pxp-apk-npm:/home/node/.npm -v pxp-android-sdk:/opt/android-sdk \
    "$APK_IMAGE" sh /opt/apk-build.sh
}

cmd_jstest() {
  docker build -t "$APK_IMAGE" - <"$here/android.Dockerfile"
  docker run --rm --name pxp-js-check \
    --cap-drop ALL --security-opt no-new-privileges \
    -v "$repo/app:/src/app:ro" -v "$repo/packages:/src/packages:ro" \
    -v "$repo/spec:/src/spec:ro" -v "$repo/harness:/src/harness:ro" \
    -v "$here/js-check.sh:/opt/js-check.sh:ro" \
    -v pxp-apk-work:/work -v pxp-apk-npm:/home/node/.npm \
    "$APK_IMAGE" sh /opt/js-check.sh
}

# SIGTERM with time to spare first: the registry hands queued sign-up codes to
# the mail server for up to 20 s on shutdown, which `docker rm -f` (SIGKILL) and
# Docker's default 10 s stop timeout would cut off.
stop_all() {
  docker stop -t 25 "$REG" >/dev/null 2>&1 || true
  docker rm -f "$REG" "$CADDY" "$JOBS" >/dev/null 2>&1 || true
}

cmd_down() { stop_all; echo "stopped"; }

# Backups live in the data volume, so `reset` or a lost volume takes them too;
# this copies them next to the CA (out/ is git- and docker-ignored).
cmd_backups() {
  docker inspect "$JOBS" >/dev/null 2>&1 || die "$JOBS is not running (pxp.sh up)"
  rm -rf "$out/backups"
  mkdir -p -m 700 "$out"
  docker cp "$JOBS:$BACKUPS" "$out/backups" >/dev/null || die "no backups yet"
  chmod 700 "$out/backups"
  chmod 600 "$out/backups"/*.db 2>/dev/null || true
  ls -l "$out/backups"
}

cmd_reset() {
  cmd_down
  docker volume rm "$DATA_VOL" pxp-caddy-data pxp-caddy-config >/dev/null 2>&1 || true
  rm -rf "$out"
  echo "database, backups and Caddy CA deleted (the app must be rebuilt with the new CA)"
}

case "${1:-}" in
  test) cmd_test ;;
  up) shift; cmd_up "$@" ;;
  down) cmd_down ;;
  reset) cmd_reset ;;
  ca) export_ca ;;
  logs) docker logs -f "$REG" ;;
  jobs) docker logs -f "$JOBS" ;;
  backups) cmd_backups ;;
  apk) shift; cmd_apk "$@" ;;
  jstest) cmd_jstest ;;
  mail) docker exec -it "$REG" pxp-admin --db "$DB" mail-tail -f ;;
  smtp) cmd_smtp ;;
  admin) shift; docker exec "$REG" pxp-admin --db "$DB" "$@" ;;
  *) sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac

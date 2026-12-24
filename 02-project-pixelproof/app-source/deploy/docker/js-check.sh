#!/bin/sh
# Runs inside the pixelproof-android-build container (see android.Dockerfile):
# the same JS checks as CI (.github/workflows/ci.yml) for packages/proto,
# packages/wm-core and app, without Node on the host.
#   /src/app, /src/packages, /src/spec   read-only bind mounts (spec/vectors is
#                             read by the proto and wm-core tests)
#   /work                     pxp-apk-work volume: copies plus cached node_modules
set -eu

mkdir -p /work/app /work/packages /work/spec /work/harness
rsync -a --delete --exclude node_modules --exclude android --exclude .expo /src/app/ /work/app/
rsync -a --delete --exclude node_modules /src/packages/ /work/packages/
rsync -a --delete /src/spec/ /work/spec/
rsync -a --delete --exclude node_modules --exclude data --exclude out --exclude .venv /src/harness/ /work/harness/

# npm ci only when a lockfile changed since the last run in this volume.
install() {
  if ! cmp -s package-lock.json node_modules/.pxp-lock 2>/dev/null; then
    npm ci --no-audit
    cp package-lock.json node_modules/.pxp-lock
  fi
}

for pkg in proto wm-core; do
  echo "== packages/$pkg: typecheck + tests"
  cd "/work/packages/$pkg"
  install
  npx tsc --noEmit
  npm test
done

echo "== app: typecheck, lint, tests"
cd /work/app
install
npx tsc --noEmit
npx expo lint
npx jest --ci

echo "== harness: typecheck (install scripts off: sharp's native download is not needed)"
cd /work/harness
if ! cmp -s package-lock.json node_modules/.pxp-lock 2>/dev/null; then
  npm ci --no-audit --ignore-scripts
  cp package-lock.json node_modules/.pxp-lock
fi
npx tsc --noEmit

echo "== npm audit (runtime deps, report only)"
for dir in /work/packages/proto /work/packages/wm-core /work/app; do
  (cd "$dir" && npm audit --omit=dev --audit-level=high) || echo "audit findings in $dir (see above)"
done
echo "== js checks passed"

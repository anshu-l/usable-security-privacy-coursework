#!/bin/sh
# Runs inside the pixelproof-android-build container (see android.Dockerfile).
#   /src/app, /src/packages   read-only bind mounts of the repo's folders
#   /ca/root.crt              this machine's Caddy root CA (public), read-only
#   /work                     pxp-apk-work volume: a copy of both plus node_modules
#   /out                      deploy/docker/out/apk on the host
# Env: PXP_HOST (registry IP), APP_VARIANT (preview by default),
# EXPO_PUBLIC_EMAIL_DOMAIN (sign-up domain hint, default iiitd.ac.in).
#
# The tracked app/certs/pixelproof_ca.crt is a placeholder; the copy in /work
# gets this machine's Caddy root instead, so the repo itself is never edited.
set -eu

: "${PXP_HOST:?PXP_HOST is required}"
APP_VARIANT=${APP_VARIANT:-preview}
export APP_VARIANT PXP_VM_HOST="$PXP_HOST" EXPO_PUBLIC_API_BASE_URL="https://$PXP_HOST"
export EXPO_PUBLIC_EMAIL_DOMAIN="${EXPO_PUBLIC_EMAIL_DOMAIN:-iiitd.ac.in}"

[ -f /ca/root.crt ] || { echo "apk-build: /ca/root.crt missing (run pxp.sh up first)" >&2; exit 1; }

echo "== sync sources"
mkdir -p /work/app /work/packages
rsync -a --delete --exclude node_modules --exclude android --exclude .expo /src/app/ /work/app/
rsync -a --delete --exclude node_modules /src/packages/ /work/packages/
cp /ca/root.crt /work/app/certs/pixelproof_ca.crt

cd /work/app
# Reinstall only when the lockfile changed since the last build in this volume.
if ! cmp -s package-lock.json node_modules/.pxp-lock 2>/dev/null; then
  echo "== npm ci"
  npm ci --no-audit
  cp package-lock.json node_modules/.pxp-lock
fi

echo "== expo prebuild ($APP_VARIANT, https://$PXP_HOST)"
npx expo prebuild --platform android --clean --no-install

echo "== gradle assembleRelease"
cd android
# One build must not freeze the machine: Gradle, the Kotlin daemon and R8 can
# take several GB. Fewer workers and one processor type (arm64-v8a covers
# practically every phone of the last 7+ years) roughly halve time and memory.
abis=${ANDROID_ABIS:-arm64-v8a}
[ "$abis" = all ] && abis=armeabi-v7a,arm64-v8a,x86,x86_64
echo "   ABIs: $abis, workers: ${GRADLE_WORKERS:-1}"
./gradlew assembleRelease --no-daemon --console=plain --max-workers="${GRADLE_WORKERS:-1}" \
  -PreactNativeArchitectures="$abis" -Pkotlin.daemon.jvmargs=-Xmx1g \
  -Dorg.gradle.jvmargs="-Xmx2g -XX:MaxMetaspaceSize=768m"

apk=app/build/outputs/apk/release/app-release.apk
# The server address is in the name: each APK only works with the server (and CA)
# it was built for.
name="pixelproof-$APP_VARIANT-$PXP_HOST.apk"
cp "$apk" "/out/$name"
cd /out && sha256sum "$name" > "$name.sha256"
echo "== built /out/$name"
cat "$name.sha256"

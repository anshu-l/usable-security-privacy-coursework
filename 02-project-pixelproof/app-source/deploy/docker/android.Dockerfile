# Toolchain for building the PixelProof APK without installing Node, a JDK or
# the Android SDK on the host. It holds no project files: deploy/docker/pxp.sh
# builds it from stdin (no build context) and mounts the repo read-only at run
# time; apk-build.sh does the actual build.
#
# Gradle installs the SDK platform, build-tools, NDK and CMake that the
# generated android/ project asks for on first build (licenses are accepted
# here), into the pxp-android-sdk volume so later builds reuse them.

FROM node:24-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      openjdk-17-jdk-headless unzip curl ca-certificates git rsync \
 && rm -rf /var/lib/apt/lists/*

ENV JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64 \
    ANDROID_HOME=/opt/android-sdk \
    EXPO_NO_TELEMETRY=1 \
    CI=1 \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false
ENV PATH=$PATH:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools

ARG CMDLINE_TOOLS=commandlinetools-linux-13114758_latest.zip
RUN mkdir -p "$ANDROID_HOME/cmdline-tools" \
 && curl -fsSL "https://dl.google.com/android/repository/$CMDLINE_TOOLS" -o /tmp/tools.zip \
 && unzip -q /tmp/tools.zip -d /tmp/tools \
 && mv /tmp/tools/cmdline-tools "$ANDROID_HOME/cmdline-tools/latest" \
 && rm -rf /tmp/tools /tmp/tools.zip \
 && yes | sdkmanager --licenses >/dev/null \
 && sdkmanager --install platform-tools >/dev/null \
 && mkdir -p /work /home/node/.gradle /home/node/.npm \
 && chown -R node:node "$ANDROID_HOME" /work /home/node/.gradle /home/node/.npm

# uid 1000, so the APK copied to the bind-mounted out/ belongs to the host user.
USER node
WORKDIR /work

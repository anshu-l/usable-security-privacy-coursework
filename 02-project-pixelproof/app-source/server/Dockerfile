# PixelProof registry in a container, as an alternative to the systemd unit in
# deploy/pixelproof.service. Build from the repo root (tests read spec/ and deploy/):
#
#   docker build -f server/Dockerfile --target test -t pixelproof-registry-test .
#   docker build -f server/Dockerfile -t pixelproof-registry .
#
# deploy/docker/pxp.sh wraps both and runs the image next to Caddy.

ARG PYTHON_IMAGE=python:3.12-slim-bookworm

# ---- test: ruff, bandit and pytest, same as CI -----------------------------
FROM ${PYTHON_IMAGE} AS test
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 PIP_NO_CACHE_DIR=1 PIP_ROOT_USER_ACTION=ignore
RUN useradd --create-home --uid 10001 tester
WORKDIR /src/server
COPY server/requirements-dev.lock ./
RUN pip install --require-hashes -r requirements-dev.lock
COPY --chown=tester server/ ./
COPY --chown=tester spec/ /src/spec/
COPY --chown=tester deploy/ /src/deploy/
RUN pip install --no-deps -e . && chown tester /src /src/server
# Non-root so the umask/permission tests mean what they say (root ignores modes).
USER tester
CMD ["sh", "-c", "ruff check . && bandit -q -r app admin -ll && pytest -q"]

# ---- runtime (default target) ----------------------------------------------
FROM ${PYTHON_IMAGE} AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 PIP_NO_CACHE_DIR=1 PIP_ROOT_USER_ACTION=ignore \
    DB_PATH=/var/lib/pixelproof/pixelproof.db
COPY server/requirements.lock /tmp/build/
RUN pip install --require-hashes -r /tmp/build/requirements.lock
COPY server/pyproject.toml server/README.md /tmp/build/
COPY server/app /tmp/build/app
COPY server/admin /tmp/build/admin
COPY server/migrations /tmp/build/migrations
# A regular (non-editable) install puts migrations inside the wheel, so the
# source tree can go.
RUN pip install --no-deps /tmp/build && rm -rf /tmp/build

RUN useradd --system --uid 10001 --home-dir /var/lib/pixelproof --shell /usr/sbin/nologin pixelproof \
 && install -d -o pixelproof -g pixelproof -m 700 /var/lib/pixelproof \
 && install -d -o root -g root -m 755 /opt/pixelproof
# uvicorn puts the working directory first on sys.path; keep it root-owned and
# empty so nothing the service can write shadows the installed code.
WORKDIR /opt/pixelproof
USER pixelproof
VOLUME ["/var/lib/pixelproof"]

# Same flags as deploy/pixelproof.service (tests/unit/test_deploy.py pins them there).
CMD ["sh", "-c", "umask 077 && exec uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1 --no-access-log --no-server-header --no-proxy-headers --no-use-colors --timeout-keep-alive 5 --limit-concurrency 64"]

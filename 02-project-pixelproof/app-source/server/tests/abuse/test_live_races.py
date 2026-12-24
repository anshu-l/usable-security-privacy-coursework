"""Concurrency attacks against a real uvicorn process with a file database (WAL).

TestClient serialises requests, so it cannot show lost updates or `database is
locked` errors. These tests start uvicorn exactly as the systemd unit does (one
worker, threadpool for sync endpoints) and fire requests from real threads
released together by a barrier.
"""

from __future__ import annotations

import base64
import os
import socket
import sqlite3
import subprocess
import sys
import threading
import time
from collections import Counter
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import httpx
import pytest

from app.db.migrate import migrate
from tests.helpers import Device, dumps

SERVER_DIR = Path(__file__).resolve().parents[2]
THREADS = 8


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Live:
    def __init__(self, base: str, db_path: str) -> None:
        self.base = base
        self.db_path = db_path
        self.http = httpx.Client(base_url=base, timeout=15)

    def code(self) -> str:
        conn = sqlite3.connect(self.db_path)
        try:
            return conn.execute("SELECT code FROM mock_mail ORDER BY id DESC LIMIT 1").fetchone()[0]
        finally:
            conn.close()

    def token(self, email: str) -> dict[str, Any]:
        r = self.http.post("/v1/otp/request", json={"email": email})
        assert r.status_code == 202, r.text
        r = self.http.post(
            "/v1/otp/verify", json={"otp_id": r.json()["otp_id"], "code": self.code()}
        )
        assert r.status_code == 200, r.text
        return r.json()

    def register(self, device: Device, email: str) -> None:
        tok = self.token(email)["onboarding_token"]
        body = {
            "alg": "ed25519",
            "public_key": device.public_b64,
            "pop_signature": device.pop(tok),
            "display_mode": "hidden",
            "display_name": None,
        }
        r = self.http.post("/v1/creators", json=body, headers={"Authorization": f"Bearer {tok}"})
        assert r.status_code == 201, r.text
        device.key_id = r.json()["key_id"]

    def signed(self, device: Device, method: str, url: str, body: Any = None, **kw: Any):
        raw = dumps(body) if body is not None else b""
        headers = device.headers(method, url, raw, **kw)
        with httpx.Client(base_url=self.base, timeout=15) as c:
            return c.request(method, url, content=raw or None, headers=headers)


@pytest.fixture(scope="module")
def live(tmp_path_factory: pytest.TempPathFactory) -> Iterator[Live]:
    db_path = str(tmp_path_factory.mktemp("live") / "pxp.db")
    migrate(db_path)
    port = _free_port()
    env = {
        **os.environ,
        "ENV": "test",
        "DB_PATH": db_path,
        "OTP_HMAC_KEY": "k" * 32,
        "EMAIL_PEPPER": "p" * 32,
        "IP_HASH_SALT": "s" * 32,
        "ALLOWED_EMAIL_DOMAINS": "iiitd.ac.in",
        "MOCK_MAIL": "1",
        "RATE_LIMIT_PROFILE": "demo",
        "ALLOWED_HOSTS": "127.0.0.1",
    }
    # A file, not a PIPE: nobody drains a pipe, and a full one blocks the server's logging.
    log_file = (db_path_dir := Path(db_path).parent / "server.log").open("wb")
    proc = subprocess.Popen(  # noqa: S603 - fixed argv, test only
        [
            sys.executable,
            "-m",
            "uvicorn",
            "app.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
            "--workers",
            "1",
            "--no-access-log",
            "--log-level",
            "warning",
        ],
        cwd=SERVER_DIR,
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=log_file,
    )
    base = f"http://127.0.0.1:{port}"
    deadline = time.monotonic() + 15
    while True:
        try:
            if httpx.get(base + "/v1/health", timeout=1).status_code == 200:
                break
        except httpx.HTTPError:
            pass
        if proc.poll() is not None or time.monotonic() > deadline:
            proc.kill()
            raise RuntimeError(db_path_dir.read_text())
        time.sleep(0.05)
    try:
        yield Live(base, db_path)
    finally:
        proc.terminate()
        proc.wait(10)


def _race(fns: list[Callable[[], httpx.Response]]) -> list[httpx.Response]:
    barrier = threading.Barrier(len(fns))

    def run(fn: Callable[[], httpx.Response]) -> httpx.Response:
        barrier.wait()
        return fn()

    with ThreadPoolExecutor(len(fns)) as pool:
        return list(pool.map(run, fns))


def _wall_device() -> Device:
    d = Device()
    d.clock = time.time  # type: ignore[assignment]
    return d


def test_identical_record_posts_in_parallel_are_idempotent(live: Live) -> None:
    dev = _wall_device()
    live.register(dev, "race1@iiitd.ac.in")
    seen: Counter[int] = Counter()
    for _ in range(6):
        rec = dev.record()
        results = _race([lambda rec=rec: live.signed(dev, "POST", "/v1/records", rec)] * THREADS)
        statuses = Counter(r.status_code for r in results)
        seen.update(statuses)
        assert statuses[201] == 1, [r.text for r in results]
        assert set(statuses) <= {200, 201}, [r.text for r in results]
        assert len({r.json()["received_at"] for r in results}) == 1
    assert 500 not in seen


def test_same_signed_request_in_parallel_is_accepted_once(live: Live) -> None:
    dev = _wall_device()
    live.register(dev, "race2@iiitd.ac.in")
    headers = dev.headers("GET", "/v1/creators/me")

    def call() -> httpx.Response:
        with httpx.Client(base_url=live.base, timeout=15) as c:
            return c.get("/v1/creators/me", headers=headers)

    results = _race([call] * THREADS)
    codes = Counter(r.status_code for r in results)
    assert codes == {200: 1, 401: THREADS - 1}, [r.text for r in results]
    assert {r.json()["code"] for r in results if r.status_code == 401} == {"replayed_nonce"}


def test_same_otp_code_in_parallel_yields_one_token(live: Live) -> None:
    r = live.http.post("/v1/otp/request", json={"email": "race3@iiitd.ac.in"})
    otp_id, code = r.json()["otp_id"], live.code()

    def call() -> httpx.Response:
        with httpx.Client(base_url=live.base, timeout=15) as c:
            return c.post("/v1/otp/verify", json={"otp_id": otp_id, "code": code})

    results = _race([call] * THREADS)
    codes = Counter(r.status_code for r in results)
    assert codes[200] == 1 and 500 not in codes, [r.text for r in results]


def test_parallel_signed_key_replacements_leave_one_winner(live: Live) -> None:
    """Only one replacement may succeed per old key; the losers' key is already
    revoked when they reach the write, so they must not revoke the winner's key."""
    dev = _wall_device()
    live.register(dev, "race4@iiitd.ac.in")
    new_devices = [Device() for _ in range(THREADS)]

    def replace(new: Device) -> httpx.Response:
        nonce = base64.urlsafe_b64encode(os.urandom(16)).decode().rstrip("=")
        body = {"alg": "ed25519", "public_key": new.public_b64, "pop_signature": new.pop(nonce)}
        return live.signed(dev, "POST", "/v1/keys/replace", body, nonce=nonce)

    results = _race([lambda n=n: replace(n) for n in new_devices])
    winners = [r for r in results if r.status_code == 201]
    assert len(winners) == 1, [r.text for r in results]
    assert {r.json()["code"] for r in results if r.status_code != 201} == {"key_revoked"}
    conn = sqlite3.connect(live.db_path)
    try:
        active = conn.execute(
            "SELECT key_id FROM keys WHERE status = 'active' AND creator_id ="
            " (SELECT creator_id FROM keys WHERE key_id = ?)",
            (dev.key_id,),
        ).fetchall()
    finally:
        conn.close()
    assert active == [(winners[0].json()["key_id"],)]


def test_same_onboarding_token_in_parallel_creates_one_creator(live: Live) -> None:
    tok = live.token("race5@iiitd.ac.in")["onboarding_token"]
    devs = [_wall_device() for _ in range(4)]

    def reg(dev: Device) -> httpx.Response:
        body = {
            "alg": "ed25519",
            "public_key": dev.public_b64,
            "pop_signature": dev.pop(tok),
            "display_mode": "hidden",
            "display_name": None,
        }
        with httpx.Client(base_url=live.base, timeout=15) as c:
            return c.post("/v1/creators", json=body, headers={"Authorization": f"Bearer {tok}"})

    results = _race([lambda d=d: reg(d) for d in devs])
    codes = Counter(r.status_code for r in results)
    assert codes == {201: 1, 401: 3}, [r.text for r in results]

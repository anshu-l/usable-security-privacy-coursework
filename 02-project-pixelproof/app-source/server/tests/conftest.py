from __future__ import annotations

from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.core.logging import install_record_factory
from app.db.migrate import migrate
from app.main import create_app
from tests.helpers import Device, FakeClock

install_record_factory()


def make_settings(db_path: str, **over: Any) -> Settings:
    base: dict[str, Any] = {
        "env": "test",
        "db_path": db_path,
        "otp_hmac_key": b"k" * 32,
        "email_pepper": b"p" * 32,
        "ip_hash_salt": b"s" * 32,
        "allowed_email_domains": ("iiitd.ac.in",),
        "mock_mail": True,
        "rate_limit_profile": "normal",
        "allowed_hosts": ("testserver", "localhost", "127.0.0.1"),
        "dhash_tau": 10,
    }
    base.update(over)
    return Settings(**base)


@pytest.fixture
def db_path(tmp_path: Path) -> str:
    path = str(tmp_path / "pxp.db")
    migrate(path)
    return path


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock()


@pytest.fixture
def make_client(db_path: str, clock: FakeClock) -> Iterator[Callable[..., TestClient]]:
    clients: list[TestClient] = []

    def factory(peer: str = "127.0.0.1", mail_outbox: Any = None, **over: Any) -> TestClient:
        app = create_app(make_settings(db_path, **over), clock=clock, mail_outbox=mail_outbox)
        c = TestClient(app, client=(peer, 50000), raise_server_exceptions=False)
        clients.append(c)
        return c

    yield factory
    for c in clients:
        c.close()


@pytest.fixture
def client(make_client: Callable[..., TestClient]) -> TestClient:
    return make_client()


@pytest.fixture
def device(clock: FakeClock) -> Device:
    d = Device.from_seed()
    d.clock = clock
    return d


@pytest.fixture
def other_device(clock: FakeClock) -> Device:
    d = Device()
    d.clock = clock
    return d

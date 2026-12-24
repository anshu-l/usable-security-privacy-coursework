"""API conventions: headers, error shape, body rules, hosts, docs, startup checks."""

from __future__ import annotations

import sqlite3

import pytest
from fastapi.testclient import TestClient

from app.config import ConfigError, Settings
from app.db.migrate import migrate
from app.main import create_app, create_app_from_env
from tests.conftest import make_settings

ERROR_KEYS = {"type", "title", "status", "code", "detail", "request_id"}

# The least a production config needs (no mail is actually sent in these tests).
PROD = {
    "env": "production",
    "mock_mail": False,
    "smtp_host": "smtp.example.org",
    "smtp_user": "u@example.org",
    "smtp_password": "pw",
}


def test_standard_headers_on_success_and_error(client):
    for r in (
        client.get("/v1/time"),
        client.get("/v1/nope"),
        client.post("/v1/otp/request", content=b"x"),
    ):
        assert r.headers["cache-control"] == "no-store"
        assert len(r.headers["x-request-id"]) == 36
        assert r.headers["x-content-type-options"] == "nosniff"
        assert "server" not in r.headers


def test_request_ids_are_unique_and_in_error_body(client):
    a, b = client.get("/v1/nope"), client.get("/v1/nope")
    assert a.headers["x-request-id"] != b.headers["x-request-id"]
    assert a.json()["request_id"] == a.headers["x-request-id"]


def test_error_shape(client):
    r = client.get("/v1/records/1234567890abcdef")
    assert set(r.json()) == ERROR_KEYS
    assert r.json()["type"] == "https://pixelproof.local/errors/not_found"
    assert r.headers["content-type"] == "application/problem+json"


def test_unknown_route_and_method_are_not_found(client):
    assert client.get("/v1/unknown").json()["code"] == "not_found"
    assert client.put("/v1/time").json()["code"] == "not_found"


def test_body_too_large(client):
    r = client.post(
        "/v1/otp/request",
        content=b"{" + b" " * 16 * 1024 + b"}",
        headers={"Content-Type": "application/json"},
    )
    assert r.status_code == 413 and r.json()["code"] == "payload_too_large"
    assert set(r.json()) == ERROR_KEYS


def test_body_too_large_chunked(client):
    def gen():
        for _ in range(20):
            yield b" " * 1024

    r = client.post("/v1/otp/request", content=gen(), headers={"Content-Type": "application/json"})
    assert r.status_code == 413


def test_bad_content_length(client):
    r = client.post(
        "/v1/otp/request",
        content=b"{}",
        headers={"Content-Length": "abc", "Content-Type": "application/json"},
    )
    assert r.status_code in (400, 413)


def test_non_json_is_415(client):
    r = client.post(
        "/v1/otp/request",
        content=b"email=kabir@iiitd.ac.in",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    assert r.status_code == 415 and r.json()["code"] == "unsupported_media_type"
    r = client.post("/v1/otp/request", content=b'{"email":"kabir@iiitd.ac.in"}')
    assert r.status_code == 415


def test_charset_param_allowed(client):
    r = client.post(
        "/v1/otp/request",
        content=b'{"email":"kabir@iiitd.ac.in"}',
        headers={"Content-Type": "application/json; charset=utf-8"},
    )
    assert r.status_code == 202


@pytest.mark.parametrize(
    "body",
    [
        b'{"email":"kabir.secret@iiitd.ac.in","admin":true}',
        b"not json",
        b"[]",
        b'{"email":919876543210}',
        b"{}",
    ],
)
def test_bad_json_is_422(client, body):
    r = client.post("/v1/otp/request", content=body, headers={"Content-Type": "application/json"})
    assert r.status_code == 422 and r.json()["code"] == "validation_error"
    assert "919876543210" not in r.json()["detail"] and "secret" not in r.json()["detail"]


def test_trusted_host(client):
    r = client.get("/v1/time", headers={"Host": "evil.example"})
    assert r.status_code == 400


def test_docs_only_in_dev_and_test(make_client):
    assert make_client().get("/openapi.json").status_code == 200
    prod = make_client(**PROD)
    for path in ("/docs", "/redoc", "/openapi.json"):
        assert prod.get(path).status_code == 404
    assert make_client(env="demo").get("/docs").status_code == 404


def test_dev_mail_only_when_mock(make_client, db_path):
    on = make_client()
    on.post("/v1/otp/request", json={"email": "kabir@iiitd.ac.in"})
    msgs = on.get("/dev/mail").json()["messages"]
    assert msgs[0]["email"] == "kabir@iiitd.ac.in" and len(msgs[0]["code"]) == 6
    off = make_client(mock_mail=False)
    assert off.get("/dev/mail").status_code == 404


def test_dev_mail_refuses_non_loopback(make_client):
    lan = make_client(peer="192.168.1.20")
    assert lan.get("/dev/mail").status_code == 404
    proxied = make_client()
    assert proxied.get("/dev/mail", headers={"X-Forwarded-For": "192.168.1.20"}).status_code == 404


def test_no_mail_transport_when_mock_off(make_client, db_path):
    c = make_client(mock_mail=False)
    assert c.post("/v1/otp/request", json={"email": "kabir@iiitd.ac.in"}).status_code == 202
    conn = sqlite3.connect(db_path)
    assert conn.execute("SELECT count(*) FROM mock_mail").fetchone()[0] == 0


def test_internal_error_has_no_stack_trace(client, monkeypatch):
    import app.api.meta as meta

    def boom(request):
        raise RuntimeError("secret detail 9f3a1c20b7d84e55")

    monkeypatch.setattr(meta, "now_of", boom)
    r = client.get("/v1/time")
    assert r.status_code == 500 and r.json()["code"] == "internal_error"
    assert "Traceback" not in r.text and "secret" not in r.text


def test_health_reports_db_failure(client, db_path, monkeypatch):
    import app.api.meta as meta

    class Broken:
        def execute(self, *a):
            raise sqlite3.OperationalError("disk gone")

        def close(self):
            pass

    monkeypatch.setattr("app.deps.connect", lambda path: Broken())
    r = client.get("/v1/health")
    assert r.status_code == 500 and r.json()["code"] == "internal_error"
    assert meta  # imported for the patch target


# ---- startup self-check ----


def test_mock_mail_with_production_refuses_to_start(db_path):
    with pytest.raises(ConfigError, match="MOCK_MAIL"):
        create_app(make_settings(db_path, **{**PROD, "mock_mail": True}))


def test_mock_mail_production_from_env(db_path):
    env = {
        "ENV": "production",
        "DB_PATH": db_path,
        "MOCK_MAIL": "1",
        "OTP_HMAC_KEY": "k" * 32,
        "EMAIL_PEPPER": "p" * 32,
        "IP_HASH_SALT": "s" * 32,
        "ALLOWED_EMAIL_DOMAINS": "iiitd.ac.in",
        "SMTP_HOST": "smtp.example.org",
        "SMTP_USER": "u@example.org",
        "SMTP_PASSWORD": "pw",
    }
    with pytest.raises(ConfigError, match="MOCK_MAIL"):
        Settings.from_env(env)


def test_production_needs_smtp(db_path):
    with pytest.raises(ConfigError, match="SMTP"):
        create_app(make_settings(db_path, env="production", mock_mail=False))
    assert make_settings(db_path, **PROD).smtp_configured


@pytest.mark.parametrize(
    "over,match",
    [
        ({"otp_hmac_key": b"short"}, "OTP_HMAC_KEY"),
        ({"email_pepper": b""}, "EMAIL_PEPPER"),
        ({"ip_hash_salt": b"x" * 31}, "IP_HASH_SALT"),
        ({"email_pepper": b"k" * 32}, "differ"),
        ({"allowed_email_domains": ()}, "ALLOWED_EMAIL_DOMAINS"),
        ({"allowed_email_domains": ("*",)}, "ALLOWED_EMAIL_DOMAINS"),
        ({"allowed_email_domains": ("iiitd.ac.in, gmail.com",)}, "ALLOWED_EMAIL_DOMAINS"),
        ({"smtp_port": 0}, "SMTP_PORT"),
        ({"smtp_host": "smtp.gmail.com", "smtp_user": "u@example.org"}, "SMTP_PASSWORD"),
        ({"smtp_password": "pw"}, "SMTP_HOST"),
        ({"mail_from": "a@b.c\r\nBcc: x@y.z"}, "MAIL_FROM"),
        ({"env": "staging"}, "ENV"),
        ({"rate_limit_profile": "loose"}, "RATE_LIMIT_PROFILE"),
        ({"dhash_tau": 99}, "DHASH_TAU"),
        ({**PROD, "allowed_hosts": ("*",)}, "ALLOWED_HOSTS"),
    ],
)
def test_bad_settings_refuse_to_start(db_path, over, match):
    with pytest.raises(ConfigError, match=match):
        create_app(make_settings(db_path, **over))


def test_empty_db_path_refuses_to_start():
    with pytest.raises(ConfigError, match="DB_PATH"):
        create_app(make_settings(""))


def test_schema_mismatch_refuses_to_start(tmp_path):
    empty = str(tmp_path / "empty.db")
    with pytest.raises(ConfigError, match="schema version 0"):
        create_app(make_settings(empty))


def test_unopenable_db_refuses_to_start(tmp_path):
    with pytest.raises(ConfigError, match="cannot open"):
        create_app(make_settings(str(tmp_path / "missing" / "dir" / "x.db")))


def test_from_env_parsing(db_path):
    env = {
        "ENV": "demo",
        "DB_PATH": db_path,
        "MOCK_MAIL": "true",
        "OTP_HMAC_KEY": "k" * 32,
        "EMAIL_PEPPER": "p" * 32,
        "IP_HASH_SALT": "s" * 32,
        "ALLOWED_EMAIL_DOMAINS": " IIITD.ac.in , example.org",
        "SMTP_HOST": "smtp.gmail.com",
        "SMTP_USER": "pixelproof.demo@gmail.com",
        "SMTP_PASSWORD": "abcdabcdabcdabcd",
        "RATE_LIMIT_PROFILE": "demo",
        "ALLOWED_HOSTS": "10.0.0.5, pxp.local",
        "DHASH_TAU": "8",
    }
    s = Settings.from_env(env)
    assert s.mock_mail and s.ip_multiplier == 5 and s.allowed_hosts == ("10.0.0.5", "pxp.local")
    assert s.allowed_email_domains == ("iiitd.ac.in", "example.org")
    assert s.mail_from == "PixelProof <pixelproof.demo@gmail.com>" and s.smtp_port == 587
    assert "abcdabcdabcdabcd" not in repr(s)
    assert s.dhash_tau == 8 and not s.docs_enabled
    assert "k" * 32 not in repr(s)
    with pytest.raises(ConfigError, match="DHASH_TAU"):
        Settings.from_env({**env, "DHASH_TAU": "x"})


def test_module_level_app_from_env(db_path, monkeypatch):
    import app.main as main

    for k, v in {
        "ENV": "test",
        "DB_PATH": db_path,
        "MOCK_MAIL": "0",
        "ALLOWED_HOSTS": "testserver",
        "ALLOWED_EMAIL_DOMAINS": "iiitd.ac.in",
        "OTP_HMAC_KEY": "k" * 32,
        "EMAIL_PEPPER": "p" * 32,
        "IP_HASH_SALT": "s" * 32,
    }.items():
        monkeypatch.setenv(k, v)
    monkeypatch.setattr(main, "_app", None)
    app = main.app
    assert main.app is app
    assert TestClient(app).get("/v1/health").json() == {"status": "ok"}
    with pytest.raises(AttributeError):
        _ = main.nothing
    assert create_app_from_env  # exported for uvicorn --factory


def test_client_ip_from_forwarded_only_behind_loopback(make_client):
    # From loopback (Caddy), XFF decides the IP: each forwarded IP gets its own budget.
    proxied = make_client()
    for i in range(6):
        r = proxied.post("/v1/creators", json={}, headers={"X-Forwarded-For": f"10.0.0.{i}"})
        assert r.status_code == 401
    # From a LAN peer, XFF is ignored: spoofing it does not reset the budget.
    lan = make_client(peer="192.168.1.9")
    codes = [
        lan.post("/v1/creators", json={}, headers={"X-Forwarded-For": f"10.0.1.{i}"}).status_code
        for i in range(6)
    ]
    assert codes[:5] == [401] * 5 and codes[5] == 429


def test_garbage_forwarded_for_falls_back_to_peer(client):
    r = client.get("/v1/time", headers={"X-Forwarded-For": "not-an-ip"})
    assert r.status_code == 200


def test_migrate_is_idempotent(tmp_path):
    p = str(tmp_path / "m.db")
    assert migrate(p) == (0, 2)
    assert migrate(p) == (2, 2)

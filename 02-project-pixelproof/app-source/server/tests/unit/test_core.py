"""Unit tests for app/core: ids, canonical edge cases, OTP helpers, logging, limits."""

from __future__ import annotations

import base64
import json
import logging
import smtplib
import socket
import ssl
import threading
import time

import pytest

from app.core import canonical, ids
from app.core import logging as pxlog
from app.core.limits import ClockedMemoryStorage, RateLimited, RateLimits, _scaled
from app.core.otp import (
    MailOutbox,
    NullMailSender,
    SmtpMailSender,
    _SMTPv4,
    build_message,
    email_hash,
    email_hint,
    normalise_email,
)
from tests.helpers import FakeClock

# ---- ids ----


def test_crockford_groups_and_creator_code():
    assert ids.crockford_groups(b"\x00" * 5) == "00000000"
    assert ids.crockford_groups(b"\xff" * 5) == "ZZZZZZZZ"
    pk = base64.b64decode("11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo=")
    cands = ids.creator_code_candidates(pk)
    assert len(cands) == 8 and all(len(c) == 6 for c in cands)
    assert cands[0] == "47Z33Q"
    assert all(ch in ids.CROCKFORD for c in cands for ch in c)


def test_key_id_and_tokens():
    kid = ids.new_key_id()
    assert canonical.KEY_ID_RE.match(kid)
    tok = ids.new_token()
    assert len(tok) == 64 and tok == tok.lower()
    assert len(ids.new_otp_id()) == 22
    code = ids.new_otp_code()
    assert len(code) == 6 and code.isdigit()


@pytest.mark.parametrize(
    "s,n",
    [
        ("AAAA", 2),
        ("AB==", 1),
        ("AAF=", 2),
        ("not base64!", 1),
        ("AAB=", 1),
        ("AA", 1),
        ("AA=A", 1),
    ],
)
def test_b64decode_strict_rejects(s, n):
    with pytest.raises(ValueError):
        ids.b64decode_strict(s, n)


def test_b64_roundtrip_and_pubkey_validation():
    raw = bytes(range(32))
    assert ids.b64decode_strict(ids.b64encode(raw), 32) == raw
    assert not ids.ed25519_verify(b"\x00" * 31, b"\x00" * 64, "m")
    assert ids.is_valid_ed25519_public_key(
        base64.b64decode("11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo=")
    )
    assert not ids.is_valid_ed25519_public_key(b"\x00" * 31)


def test_iso_roundtrip():
    assert ids.iso(0) == "1970-01-01T00:00:00Z"
    assert ids.parse_iso("2026-10-18T10:42:07Z") == 1792320127
    assert ids.iso(ids.parse_iso("2026-10-18T10:42:07Z")) == "2026-10-18T10:42:07Z"
    for bad in ("2026-10-18 10:42:07Z", "2026-02-30T00:00:00Z", "2026-10-18T10:42:07.1Z", "x"):
        with pytest.raises(ValueError):
            ids.parse_iso(bad)


# ---- canonical ----


def test_photo_id_validity():
    assert canonical.is_valid_photo_id("9f3a1c20b7d84e55")
    for bad in ("0" * 16, "f" * 16, "9F3A1C20B7D84E55", "9f3a1c20b7d84e5", "9f3a1c20b7d84e55\n"):
        assert not canonical.is_valid_photo_id(bad)


def test_canonical_query_edge_cases():
    assert canonical.canonical_query("?b=2&a=1") == "a=1&b=2"
    assert canonical.canonical_query("&&a&b=") == "a=&b="
    assert canonical.canonical_query("k=%E2%9C%93") == "k=%E2%9C%93"
    assert canonical.canonical_query("k=✓") == "k=%E2%9C%93"
    assert canonical.canonical_query("a=1&a=0") == "a=0&a=1"
    for bad in ("a=%", "a=%zz", "a=%FF"):
        with pytest.raises(canonical.CanonicalError):
            canonical.canonical_query(bad)


def test_rec_without_phash_alg_but_with_phash_uses_dash():
    f = canonical.RecordFields(
        "9f3a1c20b7d84e55",
        "a" * 64,
        None,
        "a5f0c3d1e2b49687",
        1,
        1,
        1,
        "2026-10-18T10:42:07Z",
        "KEY_8F2K9Q1ZP3TA",
    )
    assert canonical.build_rec_message(f).split("\n")[3] == "-"


# ---- OTP helpers ----


DOMAINS = ("iiitd.ac.in",)


@pytest.mark.parametrize(
    "raw,email",
    [
        ("kabir.mehta@iiitd.ac.in", "kabir.mehta@iiitd.ac.in"),
        ("  Kabir.Mehta@IIITD.AC.IN\t", "kabir.mehta@iiitd.ac.in"),
        ("a_b-c.2024@iiitd.ac.in", "a_b-c.2024@iiitd.ac.in"),
        ("x@iiitd.ac.in", "x@iiitd.ac.in"),
    ],
)
def test_normalise_email(raw, email):
    assert normalise_email(raw, DOMAINS) == email


@pytest.mark.parametrize(
    "raw",
    [
        "",
        "@iiitd.ac.in",
        "kabir@",
        "kabir@gmail.com",
        "kabir@sub.iiitd.ac.in",
        "kabir@iiitd.ac.in.attacker.org",
        "kabir+x@iiitd.ac.in",
        "kab'ir@iiitd.ac.in",
        "kab/ir@iiitd.ac.in",
        "kabir@iiitd..ac.in",
        "kabir\r@iiitd.ac.in",
        "kabir@iiitd.ac.in\x00",
        "k\u0131rk@iiitd.ac.in",  # dotless i
        "k" * 65 + "@iiitd.ac.in",
        ("a." * 120) + "a@iiitd.ac.in",  # over 254 in total
    ],
)
def test_normalise_email_rejects(raw):
    with pytest.raises(ValueError):
        normalise_email(raw, DOMAINS)


def test_email_hash_is_peppered_and_hint_is_short():
    e = "kabir.mehta@iiitd.ac.in"
    assert email_hash(b"a" * 32, e) != email_hash(b"b" * 32, e)
    assert len(email_hash(b"a" * 32, e)) == 32
    assert email_hint(e) == "k***@iiitd.ac.in"


def test_message_refuses_header_injection():
    with pytest.raises(ValueError):
        build_message(
            "PixelProof <x@example.org>", "a@iiitd.ac.in\r\nBcc: v@x.org", "1", "register"
        )


def test_null_mail_sender_logs_without_code(caplog):
    caplog.set_level(logging.WARNING)
    msg = build_message("PixelProof <x@example.org>", "kabir@iiitd.ac.in", "123456", "register")
    NullMailSender().send("kabir@iiitd.ac.in", "123456", msg, 0)
    assert "123456" not in caplog.text and "kabir" not in caplog.text


class _FakeSMTP:
    """Stands in for smtplib.SMTP and records what the sender did."""

    def __init__(self, calls, starttls=True, fail=None):
        self.calls, self.starttls_ok, self.fail = calls, starttls, fail

    def __call__(self, host, port, timeout):
        self.calls.append(("connect", host, port, timeout))
        return self

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.calls.append(("quit",))

    def ehlo(self):
        self.calls.append(("ehlo",))

    def has_extn(self, name):
        return name == "starttls" and self.starttls_ok

    def starttls(self, context):
        self.calls.append(("starttls", context.verify_mode, context.check_hostname))

    def login(self, user, password):
        self.calls.append(("login", user))

    def send_message(self, msg):
        if self.fail:
            raise self.fail
        self.calls.append(("send", msg["To"]))


def _smtp(fake):
    s = SmtpMailSender("smtp.gmail.com", 587, "pixelproof.demo@gmail.com", "app-password")
    s.smtp_class = fake
    return s


def test_smtp_sender_requires_verified_starttls_before_login():
    calls: list = []
    msg = build_message("PixelProof <x@example.org>", "kabir@iiitd.ac.in", "123456", "register")
    _smtp(_FakeSMTP(calls)).send("kabir@iiitd.ac.in", "123456", msg, 0)
    names = [c[0] for c in calls]
    assert names == ["connect", "ehlo", "starttls", "ehlo", "login", "send", "quit"]
    assert calls[2][1:] == (ssl.CERT_REQUIRED, True)


def test_smtp_sender_refuses_a_server_without_starttls():
    calls: list = []
    msg = build_message("PixelProof <x@example.org>", "kabir@iiitd.ac.in", "123456", "register")
    with pytest.raises(smtplib.SMTPNotSupportedError):
        _smtp(_FakeSMTP(calls, starttls=False)).send("kabir@iiitd.ac.in", "123456", msg, 0)
    assert "login" not in [c[0] for c in calls]  # the password never went out in clear


def test_smtp_sender_repr_has_no_password():
    assert "app-password" not in repr(_smtp(_FakeSMTP([])))


def test_smtp_connects_over_ipv4_only(monkeypatch):
    families = []

    def fake_getaddrinfo(host, port, family=0, *a, **k):
        families.append(family)
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("192.0.2.1", port))]

    monkeypatch.setattr(socket, "getaddrinfo", fake_getaddrinfo)
    monkeypatch.setattr(socket, "create_connection", lambda addr, *a, **k: ("sock", addr))
    s = _SMTPv4.__new__(_SMTPv4)
    s.source_address = None
    assert s._get_socket("smtp.gmail.com", 587, 5) == ("sock", ("192.0.2.1", 587))
    assert families == [socket.AF_INET]


class _Recorder:
    def __init__(self, gate=None, fail_first=False):
        self.sent, self.gate, self.fail_first = [], gate, fail_first

    def send(self, to, code, message, now):
        if self.gate is not None:
            self.gate.wait(5)
        if self.fail_first and not self.sent:
            self.sent.append(None)
            raise smtplib.SMTPServerDisconnected("boom kabir@iiitd.ac.in")
        self.sent.append((to, code))


def test_outbox_worker_delivers_in_order_and_survives_failures(caplog):
    caplog.set_level(logging.WARNING)
    rec = _Recorder(fail_first=True)
    box = MailOutbox(rec, "PixelProof <x@example.org>")
    for i in range(3):
        assert box.submit(f"u{i}@iiitd.ac.in", f"00000{i}", "register", 0)
    box.join()
    assert rec.sent == [None, ("u1@iiitd.ac.in", "000001"), ("u2@iiitd.ac.in", "000002")]
    assert "mail delivery failed: connection" in caplog.text
    assert "kabir" not in caplog.text and "00000" not in caplog.text
    box.stop()


def test_outbox_reports_full_instead_of_blocking():
    gate = threading.Event()
    box = MailOutbox(_Recorder(gate=gate), "PixelProof <x@example.org>", maxsize=1)
    assert box.submit("a@iiitd.ac.in", "1", "register", 0)  # taken by the worker
    deadline = time.monotonic() + 5
    while box._queue.unfinished_tasks and box._queue.qsize() and time.monotonic() < deadline:
        time.sleep(0.01)
    results = [box.submit(f"b{i}@iiitd.ac.in", "1", "register", 0) for i in range(3)]
    assert results[-1] is False
    gate.set()
    box.join()
    box.stop()


# ---- logging ----


@pytest.mark.parametrize(
    "secret",
    [
        "9f3a1c20b7d84e55",
        "+919876543210",
        "+91 98765 43210",
        "kabir.mehta@iiitd.ac.in",
        "Kabir.Mehta2024@IIITD.AC.IN",
        "482913",
        "a3f1c2d4e5b60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90",
        "11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo=",
        "AAECAwQFBgcICQoLDA0ODw",
    ],
)
def test_redact_removes_secrets(secret):
    out = pxlog.redact(f"lookup {secret} done")
    assert secret not in out and pxlog.REDACTED in out


def test_redact_authorization_and_headers():
    out = pxlog.redact("Authorization: Bearer abc.def x-px-signature=zzz")
    assert "abc.def" not in out and "zzz" not in out


def test_redact_keeps_plain_text():
    assert pxlog.redact("request done status ok") == "request done status ok"


def test_json_formatter_and_filter():
    rec = logging.LogRecord(
        "pxp.t", logging.INFO, __file__, 1, "photo %s", ("9f3a1c20b7d84e55",), None
    )
    assert pxlog.RedactionFilter().filter(rec)
    rec.request_id = "rid"
    out = json.loads(pxlog.JsonFormatter().format(rec))
    assert (
        out["msg"] == "photo [redacted]" and out["request_id"] == "rid" and out["level"] == "INFO"
    )


def test_json_formatter_exception_is_redacted():
    try:
        raise ValueError("bad 9f3a1c20b7d84e55")
    except ValueError:
        import sys

        rec = logging.LogRecord("pxp.t", logging.ERROR, __file__, 1, "boom", None, sys.exc_info())
    out = json.loads(pxlog.JsonFormatter().format(rec))
    assert out["exc_type"] == "ValueError" and "9f3a1c20b7d84e55" not in out["exc"]


def test_broken_format_string_does_not_raise():
    rec = logging.LogRecord("pxp.t", logging.INFO, __file__, 1, "x %s %s", ("only-one",), None)
    pxlog.RedactionFilter().filter(rec)
    assert rec.args is None


def test_configure_logging_installs_one_handler():
    pxlog.configure_logging()
    pxlog.configure_logging()
    root = logging.getLogger()
    assert sum(1 for h in root.handlers if getattr(h, "_pxp", False)) == 1
    assert logging.getLogger("uvicorn.access").disabled
    for h in [h for h in root.handlers if getattr(h, "_pxp", False)]:
        root.removeHandler(h)


def test_ip_hash_rotates_daily():
    a = pxlog.ip_hash(b"s" * 32, "10.0.0.1", 1792320120)
    assert a == pxlog.ip_hash(b"s" * 32, "10.0.0.1", 1792320120 + 60)
    assert a != pxlog.ip_hash(b"s" * 32, "10.0.0.1", 1792320120 + 86400)
    assert "10.0.0.1" not in a and len(a) == 32


# ---- limits ----


def test_clocked_storage_moving_window():
    clock = FakeClock(1000)
    st = ClockedMemoryStorage(clock=clock)
    assert st.acquire_entry("k", 2, 10)
    assert st.acquire_entry("k", 2, 10)
    assert not st.acquire_entry("k", 2, 10)
    assert not st.acquire_entry("k", 2, 10, amount=3)
    assert st.get_moving_window("k", 2, 10) == (1000, 2)
    clock.advance(10.5)
    assert st.get_moving_window("k", 2, 10)[1] == 0
    assert st.acquire_entry("k", 2, 10)
    # fixed-window API
    assert st.incr("c", 5) == 1 and st.incr("c", 5) == 2 and st.get("c") == 2
    assert st.get_expiry("c") == clock.now + 5 - 0
    clock.advance(6)
    assert st.get("c") == 0 and st.incr("c", 5) == 1
    st.clear("c")
    assert st.get("c") == 0
    assert st.check() and st.reset() >= 1
    assert st.base_exceptions is ValueError
    with pytest.raises(ValueError):
        ClockedMemoryStorage()


def test_rate_limits_retry_after_and_multiplier():
    clock = FakeClock(1000)
    rl = RateLimits(clock, ip_multiplier=1)
    for _ in range(5):
        rl.hit("onboard_ip", "1.2.3.4")
    with pytest.raises(RateLimited) as e:
        rl.hit("onboard_ip", "1.2.3.4")
    assert e.value.retry_after == 3600
    clock.advance(1800)
    with pytest.raises(RateLimited) as e:
        rl.hit("onboard_ip", "1.2.3.4")
    assert e.value.retry_after == 1800
    rl.hit("onboard_ip", "5.6.7.8")  # other IPs unaffected

    demo = RateLimits(clock, ip_multiplier=5)
    for _ in range(25):
        demo.hit("onboard_ip", "1.2.3.4")
    with pytest.raises(RateLimited):
        demo.hit("onboard_ip", "1.2.3.4")
    # Key-keyed limits are never multiplied.
    assert _scaled("60/minute", 5).amount == 300
    for _ in range(60):
        demo.hit("records_post_key", "KEY_X")
    with pytest.raises(RateLimited):
        demo.hit("records_post_key", "KEY_X")


def test_miss_block():
    clock = FakeClock(1000)
    rl = RateLimits(clock)
    for _ in range(19):
        rl.record_miss("ip")
    rl.check_miss_block("ip")
    rl.record_miss("ip")
    with pytest.raises(RateLimited) as e:
        rl.check_miss_block("ip")
    assert e.value.retry_after == 300
    clock.advance(301)
    rl.check_miss_block("ip")
    rl.check_miss_block("ip")


def test_global_alert_once_per_hour():
    clock = FakeClock(1000)
    rl = RateLimits(clock)
    assert rl.should_alert_global()
    assert not rl.should_alert_global()
    clock.advance(3600)
    assert rl.should_alert_global()


@pytest.mark.parametrize(
    "exc,kind",
    [
        (smtplib.SMTPAuthenticationError(535, b"5.7.8 bad"), "auth"),
        (smtplib.SMTPNotSupportedError("x"), "no-starttls"),
        (ssl.SSLError("x"), "tls"),
        (smtplib.SMTPRecipientsRefused({"a@b.c": (550, b"no")}), "refused"),
        (TimeoutError("x"), "connection"),
        (smtplib.SMTPServerDisconnected("x"), "connection"),
        (smtplib.SMTPDataError(550, b"5.4.5 Daily user sending limit exceeded"), "rejected"),
        (smtplib.SMTPResponseException(421, b"4.7.0 Try again later"), "rejected"),
        (smtplib.SMTPHeloError(501, b"x"), "rejected"),
        (ValueError("x"), "other"),
    ],
)
def test_failure_kind_survives_redaction(exc, kind):
    from app.core.otp import failure_kind

    assert pxlog.redact(f"mail delivery failed: {failure_kind(exc)}").split(": ", 1)[1].startswith(
        kind
    )


def test_failure_kind_names_the_smtp_reply_code():
    from app.core.otp import failure_kind

    kind = failure_kind(smtplib.SMTPDataError(550, b"5.4.5 quota kabir@iiitd.ac.in"))
    assert kind == "rejected by the server (SMTP 550)"
    assert "kabir" not in kind and pxlog.redact(kind) == kind

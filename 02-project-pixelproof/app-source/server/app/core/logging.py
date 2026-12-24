"""JSON logs with a redaction filter.

The server must never log Photo IDs, email addresses, OTP codes, tokens or
signatures. Redaction runs in a LogRecord factory, so it also covers records from
third-party loggers (httpx, uvicorn) before any handler, including pytest's caplog,
sees them.
"""

from __future__ import annotations

import json
import logging
import re
import sys
from datetime import UTC, datetime

from app.core.ids import hmac_sha256

REDACTED = "[redacted]"

_PATTERNS: tuple[re.Pattern[str], ...] = (
    # Authorization / Bearer values, whatever follows them.
    re.compile(r"(?i)\b(bearer|basic)\s+\S+"),
    re.compile(r"(?i)authorization\s*[:=]\s*\S+"),
    # X-PX-* header values when someone logs headers.
    re.compile(r"(?i)(x-px-[a-z-]+)\s*[:=]\s*\S+"),
    # Email addresses (before the digit rules, which would leave the rest).
    re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+"),
    # Phone numbers: +, then 7+ digits possibly split by spaces or dashes.
    re.compile(r"\+?\d[\d\s().-]{6,}\d"),
    # Hex runs of Photo-ID length or longer (Photo IDs, tokens, hashes, dHash).
    re.compile(r"(?<![0-9A-Za-z])[0-9a-fA-F]{16,}(?![0-9A-Za-z])"),
    # Base64 / base64url blobs: keys, signatures, nonces, cursors.
    re.compile(r"(?<![0-9A-Za-z+/_-])[A-Za-z0-9+/_-]{20,}={0,2}"),
    # OTP codes (exactly six digits).
    re.compile(r"(?<!\d)\d{6}(?!\d)"),
)


def redact(text: str) -> str:
    for pat in _PATTERNS:
        text = pat.sub(REDACTED, text)
    return text


def _redact_record(record: logging.LogRecord) -> None:
    if getattr(record, "_pxp_redacted", False):
        return
    try:
        message = record.getMessage()
    except Exception:  # a broken format string must not crash logging
        message = str(record.msg)
    record.msg = redact(message)
    record.args = None
    record._pxp_redacted = True


class RedactionFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        _redact_record(record)
        return True


# Structured fields a log call may pass through `extra=`; values are emitted as is
# because the code only ever passes non-personal data here.
_EXTRA_FIELDS = (
    "request_id",
    "method",
    "route",
    "status",
    "duration_ms",
    "ip_hash",
    "event",
    "code",
)


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        _redact_record(record)
        out: dict[str, object] = {
            "ts": datetime.fromtimestamp(record.created, tz=UTC).strftime("%Y-%m-%dT%H:%M:%S.%f")[
                :-3
            ]
            + "Z",
            "level": record.levelname,
            "logger": record.name,
            "msg": record.msg,
        }
        for name in _EXTRA_FIELDS:
            if hasattr(record, name):
                out[name] = getattr(record, name)
        if record.exc_info:
            out["exc_type"] = record.exc_info[0].__name__ if record.exc_info[0] else None
            out["exc"] = redact(self.formatException(record.exc_info))
        return json.dumps(out, ensure_ascii=False)


_factory_installed = False


def install_record_factory() -> None:
    global _factory_installed
    if _factory_installed:
        return
    base = logging.getLogRecordFactory()

    def factory(*args: object, **kwargs: object) -> logging.LogRecord:
        record = base(*args, **kwargs)
        _redact_record(record)
        return record

    logging.setLogRecordFactory(factory)
    _factory_installed = True


def configure_logging(level: int = logging.INFO) -> None:
    install_record_factory()
    root = logging.getLogger()
    for h in list(root.handlers):
        if getattr(h, "_pxp", False):
            root.removeHandler(h)
    handler = logging.StreamHandler(sys.stderr)
    handler.setFormatter(JsonFormatter())
    handler.addFilter(RedactionFilter())
    handler._pxp = True  # type: ignore[attr-defined]
    root.addHandler(handler)
    root.setLevel(level)
    # Access logs carry full paths (Photo IDs); uvicorn runs with them off, and
    # this keeps them off if someone forgets the flag.
    logging.getLogger("uvicorn.access").disabled = True


def ip_hash(salt: bytes, ip: str, now: float) -> str:
    """HMAC(salt + UTC date, ip): links requests within a day, never across days."""
    day = datetime.fromtimestamp(now, tz=UTC).strftime("%Y-%m-%d").encode()
    return hmac_sha256(salt + day, ip.encode()).hex()[:32]

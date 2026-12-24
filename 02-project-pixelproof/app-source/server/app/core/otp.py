"""OTP onboarding by email (docs/PRD.md section 12).

Per-address limits live in the database so a restart cannot reset them. Responses
for new and known addresses are identical; the purpose (register or recovery) is
only revealed after the code has been proven.

Mail goes out through `MailOutbox` after the challenge is committed: SMTP takes
seconds, and sending inside the write transaction would let anyone stall every
write on the server by requesting codes. It also keeps the response time
independent of whether the address already has an account. The plain code exists
only in memory until it is handed to the mail server; the database keeps an HMAC.
"""

from __future__ import annotations

import hashlib
import hmac
import logging
import queue
import re
import smtplib
import socket
import sqlite3
import ssl
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from email.message import EmailMessage
from typing import Protocol

from app.core.ids import hmac_sha256, new_otp_code, new_otp_id, new_token
from app.db.conn import connect, transaction

log = logging.getLogger("pxp.otp")

EMAIL_MAX = 254
LOCAL_MAX = 64
# Lower-case ASCII only. No "+tag" sub-addressing (one mailbox would get many
# accounts), no quoted local parts, no leading, trailing or doubled dots.
_LOCAL_RE = re.compile(r"^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*\Z")
DOMAIN_RE = re.compile(r"^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\Z")

CODE_TTL = 600
RESEND_GAP = 30
SENDS_PER_HOUR = 3
MAX_FAILURES = 5
LOCK_SECONDS = 900
TOKEN_TTL = 900

OUTBOX_SIZE = 100
SMTP_TIMEOUT = 10.0
# Total codes mailed, kept under the sending mailbox's provider quota (Gmail:
# about 500 a day) so an attacker cannot get it suspended and block sign-ups.
GLOBAL_SENDS_PER_HOUR = 200
GLOBAL_SENDS_PER_DAY = 400


class OtpError(Exception):
    def __init__(
        self, code: str, retry_after: int | None = None, *, global_cap: bool = False
    ) -> None:
        super().__init__(code)
        self.code = code
        self.retry_after = retry_after
        self.global_cap = global_cap


def normalise_email(raw: str, allowed_domains: tuple[str, ...]) -> str:
    # The ASCII check comes before lower(): str.lower() maps some non-ASCII
    # letters (e.g. the Kelvin sign) onto ASCII ones, which would let look-alike
    # spellings of one address hash differently or collide.
    email = raw.strip()
    if not email.isascii():
        raise ValueError("email must be plain ASCII")
    email = email.lower()
    if len(email) > EMAIL_MAX or email.count("@") != 1:
        raise ValueError("not an email address")
    local, domain = email.split("@")
    if not 1 <= len(local) <= LOCAL_MAX or not _LOCAL_RE.match(local):
        raise ValueError("not an email address")
    if not DOMAIN_RE.match(domain) or domain not in allowed_domains:
        raise ValueError("email domain is not allowed")
    return email


def email_hash(pepper: bytes, email: str) -> bytes:
    return hmac_sha256(pepper, email.encode("ascii"))


def email_hint(email: str) -> str:
    """What the owner sees in their profile: first letter and the domain."""
    local, domain = email.split("@")
    return f"{local[0]}***@{domain}"


def code_mac(key: bytes, otp_id: str, code: str) -> bytes:
    return hmac_sha256(key, (otp_id + code).encode("ascii"))


def token_hash(token: str) -> bytes:
    return hashlib.sha256(token.encode("ascii")).digest()


# ---- mail ----------------------------------------------------------------


def build_message(mail_from: str, to: str, code: str, purpose: str) -> EmailMessage:
    """Plain text with no links, so a phishing copy has nothing to imitate."""
    action = (
        "recover your PixelProof account on a new phone. The signing key on your "
        "old phone will stop working"
        if purpose == "recovery"
        else "finish setting up PixelProof"
    )
    msg = EmailMessage()
    # EmailMessage refuses CR/LF in header values: a second guard against header
    # injection after normalise_email().
    msg["From"] = mail_from
    msg["To"] = to
    msg["Subject"] = "Your PixelProof code"
    msg["Auto-Submitted"] = "auto-generated"
    msg.set_content(
        f"Your PixelProof code is {code}\n\n"
        f"Enter it in the PixelProof app to {action}. It expires in "
        f"{CODE_TTL // 60} minutes and works once.\n\n"
        "PixelProof never asks for this code by email, chat or phone call. If you "
        "did not ask for it, ignore this email: nothing happens without the code.\n"
    )
    return msg


class MailSender(Protocol):
    def send(self, to: str, code: str, message: EmailMessage, now: int) -> None: ...


class MockMailSender:
    """Demo inbox: writes to mock_mail, read by `pxp-admin mail-tail` and
    `GET /dev/mail`. Refused with ENV=production (app/config.py)."""

    def __init__(self, db_path: str) -> None:
        self.db_path = db_path

    def send(self, to: str, code: str, message: EmailMessage, now: int) -> None:
        conn = connect(self.db_path)
        try:
            conn.execute(
                "INSERT INTO mock_mail (email, code, body, created_at) VALUES (?, ?, ?, ?)",
                (to, code, message.get_content(), now),
            )
        finally:
            conn.close()


class NullMailSender:
    """Used when neither MOCK_MAIL nor SMTP is configured (dev and test only)."""

    def send(self, to: str, code: str, message: EmailMessage, now: int) -> None:
        log.warning("no mail transport configured; code not delivered")


class _SMTPv4(smtplib.SMTP):
    """The demo VM has no IPv6 route although smtp.gmail.com resolves to IPv6
    first, so every send would wait for a timeout before falling back."""

    def _get_socket(self, host: str, port: int, timeout: float) -> socket.socket:
        last: OSError | None = None
        for *_, addr in socket.getaddrinfo(host, port, socket.AF_INET, socket.SOCK_STREAM):
            try:
                return socket.create_connection(addr, timeout, self.source_address)
            except OSError as exc:
                last = exc
        raise last or OSError("no IPv4 address")


class SmtpMailSender:
    """SMTP submission with mandatory STARTTLS (certificate and host name are
    verified) and login, e.g. a Gmail account with an app password."""

    smtp_class: Callable[..., smtplib.SMTP] = _SMTPv4

    def __init__(self, host: str, port: int, user: str, password: str) -> None:
        self.host = host
        self.port = port
        self.user = user
        self._password = password
        self._context = ssl.create_default_context()

    def __repr__(self) -> str:
        return f"SmtpMailSender({self.host}:{self.port})"

    def send(self, to: str, code: str, message: EmailMessage, now: int) -> None:
        with self.smtp_class(self.host, self.port, timeout=SMTP_TIMEOUT) as smtp:
            smtp.ehlo()
            if not smtp.has_extn("starttls"):
                # Never send a code or the password over a plain connection.
                raise smtplib.SMTPNotSupportedError("server does not offer STARTTLS")
            smtp.starttls(context=self._context)
            smtp.ehlo()
            smtp.login(self.user, self._password)
            smtp.send_message(message)


def failure_kind(exc: BaseException) -> str:
    """Short, log-safe reason an operator can act on."""
    if isinstance(exc, smtplib.SMTPAuthenticationError):
        return "auth (check SMTP_USER and the app password)"
    if isinstance(exc, smtplib.SMTPNotSupportedError):
        return "no-starttls"
    if isinstance(exc, ssl.SSLError):
        return "tls"
    if isinstance(exc, smtplib.SMTPRecipientsRefused | smtplib.SMTPSenderRefused):
        return "refused"
    # SMTPException subclasses OSError, so the SMTP cases come first.
    if isinstance(exc, smtplib.SMTPServerDisconnected | smtplib.SMTPConnectError):
        return "connection"
    if isinstance(exc, smtplib.SMTPResponseException):
        # e.g. 421/451 throttling, 550 5.4.5 daily sending quota exceeded
        return f"rejected by the server (SMTP {int(exc.smtp_code)})"
    if isinstance(exc, smtplib.SMTPException):
        return "smtp"
    if isinstance(exc, OSError):
        return "connection"
    return "other"


@dataclass(frozen=True)
class _Job:
    to: str
    code: str
    message: EmailMessage
    now: int


class MailOutbox:
    """Bounded in-memory queue with one worker thread.

    `threaded=False` delivers inside submit(); used with ENV=test so tests see
    the mock inbox immediately. Codes are never written to disk here: a restart
    drops queued mail, and the user simply asks for a new code.
    """

    def __init__(self, sender: MailSender, mail_from: str, *, threaded: bool = True,
                 maxsize: int = OUTBOX_SIZE) -> None:
        self.sender = sender
        self.mail_from = mail_from
        self.threaded = threaded
        self._queue: queue.Queue[_Job | None] = queue.Queue(maxsize=maxsize)
        self._thread: threading.Thread | None = None
        self._lock = threading.Lock()

    def has_room(self) -> bool:
        return not self.threaded or not self._queue.full()

    def submit(self, to: str, code: str, purpose: str, now: int) -> bool:
        """False when the queue is full (the caller must void the challenge)."""
        job = _Job(to, code, build_message(self.mail_from, to, code, purpose), now)
        if not self.threaded:
            self._deliver(job)
            return True
        self._ensure_worker()
        try:
            self._queue.put_nowait(job)
        except queue.Full:
            return False
        return True

    def _ensure_worker(self) -> None:
        with self._lock:
            if self._thread is None or not self._thread.is_alive():
                self._thread = threading.Thread(target=self._run, name="pxp-mail", daemon=True)
                self._thread.start()

    def _run(self) -> None:
        while True:
            job = self._queue.get()
            try:
                if job is None:
                    return
                self._deliver(job)
            finally:
                self._queue.task_done()

    def _deliver(self, job: _Job) -> None:
        try:
            self.sender.send(job.to, job.code, job.message, job.now)
        except Exception as exc:  # one bad send must not stop the worker
            # A category only: SMTP errors can echo the address or the server's
            # reply, and long class names would be redacted anyway.
            log.warning("mail delivery failed: %s", failure_kind(exc))

    def join(self) -> None:
        """Wait until everything queued so far was handed to the sender (tests)."""
        self._queue.join()

    def stop(self, timeout: float = 20.0) -> None:
        """Best effort at shutdown: hands queued codes to the mail server for up to
        `timeout` seconds; anything left is dropped and those users ask again."""
        with self._lock:
            thread = self._thread
        if thread is None or not thread.is_alive():
            return
        deadline = time.monotonic() + timeout
        try:
            self._queue.put(None, timeout=timeout)
        except queue.Full:
            return
        thread.join(max(0.0, deadline - time.monotonic()))


# ---- challenges ------------------------------------------------------------


def _lock_until(conn: sqlite3.Connection, eh: bytes) -> int:
    row = conn.execute(
        "SELECT locked_until FROM email_locks WHERE email_hash = ?", (eh,)
    ).fetchone()
    return int(row["locked_until"]) if row else 0


@dataclass(frozen=True)
class OtpIssued:
    otp_id: str
    resend_after_s: int
    expires_in_s: int


def request_code(
    conn: sqlite3.Connection,
    *,
    email: str,
    pepper: bytes,
    otp_key: bytes,
    outbox: MailOutbox,
    now: int,
    ip_hash: str | None,
) -> OtpIssued:
    eh = email_hash(pepper, email)
    # Checked before anything is written, so a full queue normally leaves the
    # user's previous code valid. If the queue fills in the moment between this
    # check and submit() below, the earlier code is already voided; the unsent
    # challenge is then deleted, so at least no limit is spent on it.
    if not outbox.has_room():
        raise OtpError("mail_unavailable", RESEND_GAP)
    with transaction(conn):
        locked_until = _lock_until(conn, eh)
        if locked_until > now:
            raise OtpError("otp_locked", locked_until - now)
        rows = conn.execute(
            "SELECT last_sent_at FROM otp_challenges WHERE email_hash = ? AND last_sent_at > ?"
            " ORDER BY last_sent_at DESC",
            (eh, now - 3600),
        ).fetchall()
        if rows and now - int(rows[0]["last_sent_at"]) < RESEND_GAP:
            raise OtpError("rate_limited", RESEND_GAP - (now - int(rows[0]["last_sent_at"])))
        if len(rows) >= SENDS_PER_HOUR:
            oldest = int(rows[SENDS_PER_HOUR - 1]["last_sent_at"])
            raise OtpError("rate_limited", oldest + 3600 - now)
        # Global caps count codes actually issued (challenge rows), in the database:
        # requests refused above cost nothing, and a restart resets nothing.
        for window, cap in ((3600, GLOBAL_SENDS_PER_HOUR), (86400, GLOBAL_SENDS_PER_DAY)):
            row = conn.execute(
                "SELECT count(*) AS n, min(created_at) AS first FROM otp_challenges"
                " WHERE created_at > ?",
                (now - window,),
            ).fetchone()
            if int(row["n"]) >= cap:
                retry = max(1, int(row["first"]) + window - now)
                raise OtpError("rate_limited", retry, global_cap=True)
        purpose = "recovery" if _creator_for_email(conn, eh) else "register"
        # A new code makes earlier ones unusable.
        conn.execute(
            "UPDATE otp_challenges SET expires_at = ? WHERE email_hash = ? AND consumed_at IS NULL"
            " AND expires_at > ?",
            (now, eh, now),
        )
        otp_id = new_otp_id()
        code = new_otp_code()
        conn.execute(
            "INSERT INTO otp_challenges (otp_id, email_hash, email_hint, purpose, code_mac,"
            " created_at, expires_at, attempts, send_count, last_sent_at, consumed_at, ip_hash)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, NULL, ?)",
            (
                otp_id,
                eh,
                email_hint(email),
                purpose,
                code_mac(otp_key, otp_id, code),
                now,
                now + CODE_TTL,
                len(rows) + 1,
                now,
                ip_hash,
            ),
        )
    # After COMMIT: no database lock is held while the mail is queued or sent.
    if not outbox.submit(email, code, purpose, now):
        # The queue filled up after has_room(): this code was never sent, so it must
        # neither verify nor count against the address's or the global limits.
        with transaction(conn):
            conn.execute("DELETE FROM otp_challenges WHERE otp_id = ?", (otp_id,))
        raise OtpError("mail_unavailable", RESEND_GAP)
    return OtpIssued(otp_id, RESEND_GAP, CODE_TTL)


def _creator_for_email(conn: sqlite3.Connection, eh: bytes) -> str | None:
    row = conn.execute(
        "SELECT creator_id FROM creators WHERE email_hash = ? AND status = 'active'", (eh,)
    ).fetchone()
    return row["creator_id"] if row else None


@dataclass(frozen=True)
class OtpVerified:
    token: str
    purpose: str
    expires_in_s: int
    locked: bool = False


def _record_failure(conn: sqlite3.Connection, eh: bytes, now: int) -> bool:
    """Count one failure for the address; returns True when this one locks it."""
    row = conn.execute("SELECT failures FROM email_locks WHERE email_hash = ?", (eh,)).fetchone()
    failures = (int(row["failures"]) if row else 0) + 1
    locked = failures >= MAX_FAILURES
    conn.execute(
        "INSERT INTO email_locks (email_hash, failures, locked_until, updated_at)"
        " VALUES (?, ?, ?, ?) ON CONFLICT (email_hash) DO UPDATE SET"
        " failures = excluded.failures, locked_until = excluded.locked_until,"
        " updated_at = excluded.updated_at",
        (eh, 0 if locked else failures, now + LOCK_SECONDS if locked else 0, now),
    )
    return locked


def verify_code(
    conn: sqlite3.Connection,
    *,
    otp_id: str,
    code: str,
    otp_key: bytes,
    now: int,
) -> OtpVerified:
    """Raises OtpError('otp_invalid' | 'otp_locked'). A failure that triggers the
    lock is reported as otp_locked with `locked=True` so the caller can audit it."""
    failure: OtpError | None = None
    with transaction(conn):
        ch = conn.execute(
            "SELECT otp_id, email_hash, email_hint, code_mac, expires_at, consumed_at"
            " FROM otp_challenges WHERE otp_id = ?",
            (otp_id,),
        ).fetchone()
        if ch is None:
            # Burn the same MAC work as a real check so timing does not reveal it.
            hmac.compare_digest(code_mac(otp_key, otp_id, code), b"\0" * 32)
            raise OtpError("otp_invalid")
        eh = bytes(ch["email_hash"])
        locked_until = _lock_until(conn, eh)
        if locked_until > now:
            raise OtpError("otp_locked", locked_until - now)
        good = hmac.compare_digest(code_mac(otp_key, otp_id, code), bytes(ch["code_mac"]))
        usable = ch["consumed_at"] is None and int(ch["expires_at"]) > now
        conn.execute(
            "UPDATE otp_challenges SET attempts = attempts + 1 WHERE otp_id = ?", (otp_id,)
        )
        if not usable:
            # Expired, superseded or used challenges do not count towards the lock:
            # otherwise one old otp_id would let anyone keep an address locked out.
            failure = OtpError("otp_invalid")
        elif not good:
            # The failure count must be committed, so the error is raised after the block.
            if _record_failure(conn, eh, now):
                failure = OtpError("otp_locked", LOCK_SECONDS)
                failure.locked_now = True  # type: ignore[attr-defined]
            else:
                failure = OtpError("otp_invalid")
    if failure is not None:
        raise failure
    with transaction(conn):
        cur = conn.execute(
            "UPDATE otp_challenges SET consumed_at = ? WHERE otp_id = ? AND consumed_at IS NULL",
            (now, otp_id),
        )
        if cur.rowcount != 1:
            raise OtpError("otp_invalid")
        conn.execute(
            "UPDATE email_locks SET failures = 0, updated_at = ? WHERE email_hash = ?", (now, eh)
        )
        purpose = "recovery" if _creator_for_email(conn, eh) else "register"
        token = new_token()
        conn.execute(
            "INSERT INTO onboarding_tokens (token_hash, otp_id, email_hash, email_hint, purpose,"
            " created_at, expires_at, consumed_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)",
            (token_hash(token), otp_id, eh, ch["email_hint"], purpose, now, now + TOKEN_TTL),
        )
    return OtpVerified(token, purpose, TOKEN_TTL)


@dataclass(frozen=True)
class TokenGrant:
    email_hash: bytes
    email_hint: str
    purpose: str


def consume_token(conn: sqlite3.Connection, token: str, purpose: str, now: int) -> TokenGrant:
    """Single use. Must run inside the caller's transaction so a failed registration
    rolls the consumption back. Raises OtpError('invalid_token')."""
    th = token_hash(token)
    row = conn.execute(
        "SELECT email_hash, email_hint, purpose, expires_at, consumed_at"
        " FROM onboarding_tokens WHERE token_hash = ?",
        (th,),
    ).fetchone()
    if (
        row is None
        or row["consumed_at"] is not None
        or int(row["expires_at"]) <= now
        or not hmac.compare_digest(row["purpose"], purpose)
    ):
        raise OtpError("invalid_token")
    cur = conn.execute(
        "UPDATE onboarding_tokens SET consumed_at = ? WHERE token_hash = ? AND consumed_at IS NULL",
        (now, th),
    )
    if cur.rowcount != 1:
        raise OtpError("invalid_token")
    return TokenGrant(bytes(row["email_hash"]), row["email_hint"], row["purpose"])

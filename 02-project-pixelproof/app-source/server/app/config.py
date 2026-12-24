"""Settings from the environment, validated once at startup."""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass, field

from app.core.otp import DOMAIN_RE

ENVS = ("development", "test", "demo", "production")
PROFILES = ("normal", "demo")
MIN_SECRET_BYTES = 32


class ConfigError(RuntimeError):
    """Raised when the process must refuse to start."""


def _flag(value: str | None) -> bool:
    return (value or "").strip().lower() in ("1", "true", "yes", "on")


@dataclass(frozen=True)
class Settings:
    env: str
    db_path: str
    otp_hmac_key: bytes = field(repr=False)
    email_pepper: bytes = field(repr=False)
    ip_hash_salt: bytes = field(repr=False)
    allowed_email_domains: tuple[str, ...] = ()
    mock_mail: bool = False
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = field(default="", repr=False)
    mail_from: str = ""
    rate_limit_profile: str = "normal"
    allowed_hosts: tuple[str, ...] = ("localhost", "127.0.0.1")
    dhash_tau: int = 11

    @classmethod
    def from_env(cls, environ: Mapping[str, str] | None = None) -> Settings:
        e = os.environ if environ is None else environ
        hosts = tuple(h.strip() for h in e.get("ALLOWED_HOSTS", "").split(",") if h.strip())
        domains = tuple(
            d.strip().lower() for d in e.get("ALLOWED_EMAIL_DOMAINS", "").split(",") if d.strip()
        )
        try:
            tau = int(e.get("DHASH_TAU", "11"))
            smtp_port = int(e.get("SMTP_PORT", "587"))
        except ValueError as exc:
            raise ConfigError("DHASH_TAU and SMTP_PORT must be integers") from exc
        smtp_user = e.get("SMTP_USER", "").strip()
        s = cls(
            env=e.get("ENV", "").strip(),
            db_path=e.get("DB_PATH", "").strip(),
            otp_hmac_key=e.get("OTP_HMAC_KEY", "").encode(),
            email_pepper=e.get("EMAIL_PEPPER", "").encode(),
            ip_hash_salt=e.get("IP_HASH_SALT", "").encode(),
            allowed_email_domains=domains,
            mock_mail=_flag(e.get("MOCK_MAIL")),
            smtp_host=e.get("SMTP_HOST", "").strip(),
            smtp_port=smtp_port,
            smtp_user=smtp_user,
            smtp_password=e.get("SMTP_PASSWORD", "").strip(),
            mail_from=e.get("MAIL_FROM", "").strip()
            or (f"PixelProof <{smtp_user}>" if smtp_user else ""),
            rate_limit_profile=e.get("RATE_LIMIT_PROFILE", "normal").strip() or "normal",
            allowed_hosts=hosts or ("localhost", "127.0.0.1"),
            dhash_tau=tau,
        )
        s.validate()
        return s

    def validate(self) -> None:
        if self.env not in ENVS:
            raise ConfigError(f"ENV must be one of {', '.join(ENVS)}")
        if not self.db_path:
            raise ConfigError("DB_PATH is required")
        for name, value in (
            ("OTP_HMAC_KEY", self.otp_hmac_key),
            ("EMAIL_PEPPER", self.email_pepper),
            ("IP_HASH_SALT", self.ip_hash_salt),
        ):
            if len(value) < MIN_SECRET_BYTES:
                raise ConfigError(f"{name} must be at least {MIN_SECRET_BYTES} bytes")
        if len({self.otp_hmac_key, self.email_pepper, self.ip_hash_salt}) != 3:
            raise ConfigError("OTP_HMAC_KEY, EMAIL_PEPPER and IP_HASH_SALT must differ")
        # An empty list never means "any domain": that would turn OTP requests
        # into a mail relay to arbitrary addresses.
        if not self.allowed_email_domains:
            raise ConfigError("ALLOWED_EMAIL_DOMAINS is required, e.g. iiitd.ac.in")
        for domain in self.allowed_email_domains:
            if not DOMAIN_RE.match(domain):
                raise ConfigError("ALLOWED_EMAIL_DOMAINS must be plain domain names")
        if self.mock_mail and self.env == "production":
            raise ConfigError("MOCK_MAIL=1 is not allowed with ENV=production")
        if self.env == "production" and not self.smtp_configured:
            raise ConfigError("ENV=production needs SMTP_HOST, SMTP_USER and SMTP_PASSWORD")
        # Half a configuration would otherwise fall back to no transport at all:
        # every request answers 202 and no code ever arrives.
        smtp_parts = (self.smtp_host, self.smtp_user, self.smtp_password)
        if any(smtp_parts) and not all(smtp_parts):
            raise ConfigError("set all of SMTP_HOST, SMTP_USER and SMTP_PASSWORD, or none")
        if not 1 <= self.smtp_port <= 65535:
            raise ConfigError("SMTP_PORT must be a TCP port")
        if any(c in self.mail_from for c in "\r\n"):
            raise ConfigError("MAIL_FROM must be a single line")
        if self.rate_limit_profile not in PROFILES:
            raise ConfigError("RATE_LIMIT_PROFILE must be normal or demo")
        if not 0 <= self.dhash_tau <= 32:
            raise ConfigError("DHASH_TAU must be between 0 and 32")
        if "*" in self.allowed_hosts and self.env == "production":
            raise ConfigError("ALLOWED_HOSTS must not contain * in production")

    @property
    def smtp_configured(self) -> bool:
        return bool(self.smtp_host and self.smtp_user and self.smtp_password)

    @property
    def docs_enabled(self) -> bool:
        return self.env in ("development", "test")

    @property
    def ip_multiplier(self) -> int:
        return 5 if self.rate_limit_profile == "demo" else 1

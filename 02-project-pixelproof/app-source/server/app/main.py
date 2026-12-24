"""App factory. `uvicorn app.main:app` builds the app from the environment on
first access to `app.main.app`, so importing this module has no side effects."""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Depends, FastAPI
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app.api import creators, dev_mail, keys, meta, otp, records
from app.config import ConfigError, Settings
from app.core.limits import RateLimits
from app.core.logging import configure_logging
from app.core.otp import (
    MailOutbox,
    MailSender,
    MockMailSender,
    NullMailSender,
    SmtpMailSender,
)
from app.db.conn import SCHEMA_VERSION, check_pragmas, connect, schema_version
from app.deps import global_ip_limit
from app.errors import install_handlers
from app.middleware import PxpMiddleware

log = logging.getLogger("pxp.main")


def self_check(settings: Settings) -> None:
    """Refuse to start on unsafe configuration or an unexpected schema."""
    settings.validate()
    try:
        conn = connect(settings.db_path)
    except Exception as exc:
        raise ConfigError(f"cannot open database: {type(exc).__name__}") from exc
    try:
        problems = check_pragmas(conn)
        if problems:
            raise ConfigError("database pragmas not applied: " + ", ".join(problems))
        version = schema_version(conn)
        if version != SCHEMA_VERSION:
            raise ConfigError(
                f"schema version {version}, expected {SCHEMA_VERSION}; run `pxp-admin migrate`"
            )
    finally:
        conn.close()


def default_mail_sender(settings: Settings) -> MailSender:
    if settings.mock_mail:
        return MockMailSender(settings.db_path)
    if settings.smtp_configured:
        return SmtpMailSender(
            settings.smtp_host, settings.smtp_port, settings.smtp_user, settings.smtp_password
        )
    return NullMailSender()  # dev/test only: validate() refuses this in production


def create_app(
    settings: Settings,
    *,
    clock: Callable[[], float] = time.time,
    mail_sender: MailSender | None = None,
    mail_outbox: MailOutbox | None = None,
) -> FastAPI:
    self_check(settings)
    docs = settings.docs_enabled
    # Tests deliver inline so the mock inbox is filled before the response.
    outbox = mail_outbox or MailOutbox(
        mail_sender or default_mail_sender(settings),
        settings.mail_from or "PixelProof <noreply@pixelproof.invalid>",
        threaded=settings.env != "test",
    )

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        yield
        # Best effort (up to 20 s), in a thread so the event loop is not blocked.
        await asyncio.to_thread(outbox.stop)

    app = FastAPI(
        lifespan=lifespan,
        title="PixelProof registry",
        version="1",
        docs_url="/docs" if docs else None,
        redoc_url="/redoc" if docs else None,
        openapi_url="/openapi.json" if docs else None,
        # `/v1/records/<id>/` would get a 307 whose Location carries the Photo ID
        # and skips the error shape and rate limits; it is a plain 404 instead.
        redirect_slashes=False,
    )
    app.state.settings = settings
    app.state.clock = clock
    app.state.limits = RateLimits(clock, settings.ip_multiplier)
    app.state.mail_outbox = outbox

    install_handlers(app)
    everything = [Depends(global_ip_limit)]
    for module in (otp, creators, keys, records, meta):
        app.include_router(module.router, dependencies=everything)
    if settings.mock_mail:
        app.include_router(dev_mail.router)

    # add_middleware wraps outward: PxpMiddleware ends up outermost.
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=list(settings.allowed_hosts))
    app.add_middleware(PxpMiddleware)
    log.info("started", extra={"event": "startup"})
    return app


def create_app_from_env() -> FastAPI:
    configure_logging()
    return create_app(Settings.from_env())


_app: FastAPI | None = None


def __getattr__(name: str) -> Any:
    global _app
    if name == "app":
        if _app is None:
            _app = create_app_from_env()
        return _app
    raise AttributeError(name)

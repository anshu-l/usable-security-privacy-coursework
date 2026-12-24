"""Outermost ASGI middleware: request IDs, body cap, standard headers, last-resort
error handling and one redaction-safe log line per request."""

from __future__ import annotations

import json
import logging
import time

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.ids import new_request_id
from app.errors import error_body

log = logging.getLogger("pxp.http")

MAX_BODY = 16 * 1024
BODY_SCOPE_KEY = "pxp.body"

_STD_HEADERS = [
    (b"cache-control", b"no-store"),
    (b"x-content-type-options", b"nosniff"),
    (b"referrer-policy", b"no-referrer"),
    (b"x-frame-options", b"DENY"),
]


class PxpMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request_id = new_request_id()
        scope["pxp.request_id"] = request_id
        started = time.monotonic()
        status_holder = {"status": 0, "sent": False}

        async def send_wrapped(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = [
                    (k, v)
                    for k, v in message.get("headers", [])
                    if k.lower() not in (b"server", b"cache-control", b"x-request-id")
                ]
                headers.append((b"x-request-id", request_id.encode()))
                headers.extend(_STD_HEADERS)
                message = {**message, "headers": headers}
                status_holder["status"] = message["status"]
                status_holder["sent"] = True
            await send(message)

        async def respond_error(code: str, retry_after: int | None = None) -> None:
            body = error_body(code, None, request_id)
            headers = [(b"content-type", b"application/problem+json")]
            if retry_after is not None:
                headers.append((b"retry-after", str(retry_after).encode()))
            await send_wrapped(
                {"type": "http.response.start", "status": body["status"], "headers": headers}
            )
            await send_wrapped({"type": "http.response.body", "body": json.dumps(body).encode()})

        try:
            # Buffer the (small) body once: it enforces the cap, lets the signature
            # check hash the exact bytes, and lets sync handlers read it.
            body = b""
            too_large = False
            declared = _content_length(scope)
            if declared is not None and declared > MAX_BODY:
                too_large = True
            else:
                more = True
                while more:
                    message = await receive()
                    if message["type"] == "http.disconnect":
                        return
                    body += message.get("body", b"")
                    more = message.get("more_body", False)
                    if len(body) > MAX_BODY:
                        too_large = True
                        break
            if too_large:
                await respond_error("payload_too_large")
                return
            scope[BODY_SCOPE_KEY] = body
            replayed = False

            async def replay() -> Message:
                nonlocal replayed
                if not replayed:
                    replayed = True
                    return {"type": "http.request", "body": body, "more_body": False}
                return await receive()

            await self.app(scope, replay, send_wrapped)
        except Exception:
            log.exception("unhandled error", extra={"request_id": request_id})
            if not status_holder["sent"]:
                await respond_error("internal_error")
        finally:
            route = scope.get("route")
            log.info(
                "request",
                extra={
                    "request_id": request_id,
                    "method": scope.get("method"),
                    # The route template, never the raw path: paths carry Photo IDs.
                    "route": getattr(route, "path", "-"),
                    "status": status_holder["status"],
                    "duration_ms": round((time.monotonic() - started) * 1000, 1),
                },
            )


def _content_length(scope: Scope) -> int | None:
    for k, v in scope.get("headers", []):
        if k == b"content-length":
            try:
                return int(v)
            except ValueError:
                return MAX_BODY + 1
    return None

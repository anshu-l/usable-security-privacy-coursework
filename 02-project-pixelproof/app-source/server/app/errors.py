"""One RFC 9457-style error shape for every failure (docs/PRD.md section 11)."""

from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger("pxp.errors")

ERROR_TYPE_BASE = "https://pixelproof.local/errors/"

# code -> (HTTP status, title). Mirrors ErrorCode in packages/proto/src/api.ts.
ERRORS: dict[str, tuple[int, str]] = {
    "validation_error": (422, "Request is not valid"),
    "otp_invalid": (400, "Code is not valid"),
    "otp_locked": (429, "Too many wrong codes"),
    "invalid_token": (401, "Onboarding token is not valid"),
    "invalid_signature": (401, "Signature is not valid"),
    "stale_timestamp": (401, "Request time is too far from server time"),
    "replayed_nonce": (401, "Request was already used"),
    "unknown_key": (401, "Key is not registered"),
    "key_revoked": (403, "Key is revoked"),
    "photo_exists": (409, "Photo ID already registered"),
    "hash_exists": (409, "File already registered"),
    "already_protected": (409, "A very similar photo is already registered"),
    "not_found": (404, "Not found"),
    "payload_too_large": (413, "Request body is too large"),
    "unsupported_media_type": (415, "Request body must be JSON"),
    "rate_limited": (429, "Too many requests"),
    "mail_unavailable": (503, "Email could not be sent right now"),
    "internal_error": (500, "Internal error"),
}

DEFAULT_DETAIL: dict[str, str] = {
    "not_found": "The requested resource does not exist.",
    "otp_invalid": "The code is wrong, expired or already used.",
    "invalid_token": "The onboarding token is missing, expired, used or for another purpose.",
    "internal_error": "Something went wrong. Try again later.",
    "mail_unavailable": "Too many emails are waiting to be sent. Try again in a minute.",
}


class ApiError(Exception):
    def __init__(
        self,
        code: str,
        detail: str | None = None,
        *,
        retry_after: int | None = None,
    ) -> None:
        if code not in ERRORS:
            raise ValueError(f"unknown error code {code}")
        super().__init__(code)
        self.code = code
        self.status, self.title = ERRORS[code]
        self.detail = detail or DEFAULT_DETAIL.get(code, self.title + ".")
        self.retry_after = retry_after


def error_body(code: str, detail: str | None, request_id: str) -> dict[str, Any]:
    status, title = ERRORS[code]
    return {
        "type": ERROR_TYPE_BASE + code,
        "title": title,
        "status": status,
        "code": code,
        "detail": detail or DEFAULT_DETAIL.get(code, title + "."),
        "request_id": request_id,
    }


def request_id_of(request: Request) -> str:
    return str(request.scope.get("pxp.request_id", ""))


def error_response(
    code: str,
    detail: str | None,
    request_id: str,
    retry_after: int | None = None,
) -> JSONResponse:
    headers = {"Retry-After": str(max(1, int(retry_after)))} if retry_after is not None else None
    body = error_body(code, detail, request_id)
    return JSONResponse(
        body,
        status_code=body["status"],
        headers=headers,
        media_type="application/problem+json",
    )


def _validation_detail(exc: RequestValidationError) -> str:
    # Never echo the submitted value: it may be an email address or a code.
    parts = []
    for err in exc.errors()[:5]:
        loc = ".".join(str(x) for x in err.get("loc", ()) if x != "body")
        parts.append(f"{loc or 'body'}: {err.get('msg', 'invalid')}")
    return "; ".join(parts) or "Request is not valid."


def install_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api_error(request: Request, exc: ApiError) -> JSONResponse:
        return error_response(exc.code, exc.detail, request_id_of(request), exc.retry_after)

    @app.exception_handler(RequestValidationError)
    async def _validation(request: Request, exc: RequestValidationError) -> JSONResponse:
        return error_response("validation_error", _validation_detail(exc), request_id_of(request))

    @app.exception_handler(StarletteHTTPException)
    async def _http(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        # Unknown routes and wrong methods look like any other missing resource.
        code = {413: "payload_too_large", 415: "unsupported_media_type"}.get(
            exc.status_code, "not_found"
        )
        return error_response(code, None, request_id_of(request))

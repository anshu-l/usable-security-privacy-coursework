"""POST /v1/otp/request and /v1/otp/verify."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse

from app.core.otp import OtpError, normalise_email, request_code, verify_code
from app.deps import Db, audit, client_ip_hash, ip_limit, now_of, parse_json
from app.errors import ApiError
from app.models import OtpRequestBody, OtpRequestResponse, OtpVerifyBody, OtpVerifyResponse

router = APIRouter(prefix="/v1/otp", tags=["otp"])


@router.post(
    "/request",
    status_code=202,
    response_model=OtpRequestResponse,
    dependencies=[Depends(ip_limit("otp_request_ip"))],
)
def otp_request(request: Request, conn: Db) -> JSONResponse:
    body = parse_json(request, OtpRequestBody)
    s = request.app.state.settings
    try:
        email = normalise_email(body.email, s.allowed_email_domains)
    except ValueError as exc:
        # The allowed domains are configuration, not input, so naming them is safe.
        allowed = " or ".join("@" + d for d in s.allowed_email_domains)
        raise ApiError("validation_error", f"email: must be an {allowed} address") from exc
    now = now_of(request)
    try:
        issued = request_code(
            conn,
            email=email,
            pepper=s.email_pepper,
            otp_key=s.otp_hmac_key,
            outbox=request.app.state.mail_outbox,
            now=now,
            ip_hash=client_ip_hash(request),
        )
    except OtpError as exc:
        if exc.global_cap and request.app.state.limits.should_alert_global():
            audit(conn, request, "rate_limit_global", detail="otp_request")
        raise ApiError(exc.code, retry_after=exc.retry_after) from exc
    return JSONResponse(
        OtpRequestResponse(
            otp_id=issued.otp_id,
            resend_after_s=issued.resend_after_s,
            expires_in_s=issued.expires_in_s,
        ).model_dump(),
        status_code=202,
    )


@router.post(
    "/verify",
    response_model=OtpVerifyResponse,
    dependencies=[Depends(ip_limit("otp_verify_ip"))],
)
def otp_verify(request: Request, conn: Db) -> OtpVerifyResponse:
    body = parse_json(request, OtpVerifyBody)
    s = request.app.state.settings
    now = now_of(request)
    try:
        result = verify_code(
            conn, otp_id=body.otp_id, code=body.code, otp_key=s.otp_hmac_key, now=now
        )
    except OtpError as exc:
        if getattr(exc, "locked_now", False):
            audit(conn, request, "otp_locked")
        raise ApiError(exc.code, retry_after=exc.retry_after) from exc
    return OtpVerifyResponse(
        onboarding_token=result.token, purpose=result.purpose, expires_in_s=result.expires_in_s
    )

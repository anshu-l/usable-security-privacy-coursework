"""GET /dev/mail: demo inbox. Mounted only when MOCK_MAIL=1 (never in production),
and Caddy limits it to loopback. The app also refuses non-loopback callers."""

from __future__ import annotations

from fastapi import APIRouter, Query, Request

from app.core.ids import iso
from app.deps import Db, client_ip
from app.errors import ApiError

router = APIRouter(prefix="/dev", tags=["dev"], include_in_schema=False)

_LOOPBACK = {"127.0.0.1", "::1"}


@router.get("/mail")
def dev_mail(request: Request, conn: Db, limit: int = Query(10, ge=1, le=50)) -> dict:
    if client_ip(request) not in _LOOPBACK:
        raise ApiError("not_found")
    rows = conn.execute(
        "SELECT email, code, body, created_at FROM mock_mail ORDER BY id DESC LIMIT ?", (limit,)
    ).fetchall()
    return {
        "messages": [
            {
                "email": r["email"],
                "code": r["code"],
                "body": r["body"],
                "sent_at": iso(r["created_at"]),
            }
            for r in rows
        ]
    }

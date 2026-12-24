"""GET /v1/time and GET /v1/health."""

from __future__ import annotations

import logging
import sqlite3

from fastapi import APIRouter, Request

from app.core.ids import iso
from app.deps import Db, now_of
from app.errors import ApiError
from app.models import HealthResponse, TimeResponse

log = logging.getLogger("pxp.meta")
router = APIRouter(prefix="/v1", tags=["meta"])


@router.get("/time", response_model=TimeResponse)
def get_time(request: Request) -> TimeResponse:
    now = now_of(request)
    return TimeResponse(now=iso(now), unix=now)


@router.get("/health", response_model=HealthResponse)
def health(conn: Db) -> HealthResponse:
    try:
        conn.execute("SELECT count(*) FROM creators").fetchone()
    except sqlite3.Error as exc:
        log.error("health check failed: %s", type(exc).__name__)
        raise ApiError("internal_error") from exc
    return HealthResponse(status="ok")

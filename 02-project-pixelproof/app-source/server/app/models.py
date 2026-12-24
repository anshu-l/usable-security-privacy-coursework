"""Request and response bodies. Field names mirror packages/proto/src/api.ts exactly."""

from __future__ import annotations

import unicodedata
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.canonical import is_valid_photo_id
from app.core.ids import b64decode_strict, parse_iso

DisplayMode = Literal["named", "hidden"]
KeyStatus = Literal["active", "revoked"]
OtpPurpose = Literal["register", "recovery"]

PublicKeyB64 = Annotated[str, Field(min_length=44, max_length=44, pattern=r"^[A-Za-z0-9+/]{43}=$")]
SignatureB64 = Annotated[str, Field(min_length=88, max_length=88, pattern=r"^[A-Za-z0-9+/]{86}==$")]
Sha256Hex = Annotated[str, Field(min_length=64, max_length=64, pattern=r"^[0-9a-f]{64}$")]
PhotoIdHex = Annotated[str, Field(min_length=16, max_length=16, pattern=r"^[0-9a-f]{16}$")]
IsoTime = Annotated[
    str,
    Field(
        min_length=20,
        max_length=20,
        pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$",
    ),
]


class Strict(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", frozen=True)


class Out(BaseModel):
    model_config = ConfigDict(extra="forbid")


# Letters/symbols that render as nothing: Hangul fillers and the braille blank.
# They would let a creator show receivers an empty-looking name.
_BLANK_LOOKING = frozenset("\u115f\u1160\u3164\uffa0\u2800")
# Real scripts stack at most 3 marks on a base (Tibetan, Hebrew points); longer
# runs only serve to draw over neighbouring UI ("Zalgo" text).
MAX_MARK_RUN = 4


def clean_display_name(name: str) -> str:
    name = unicodedata.normalize("NFC", name).strip()
    if not 1 <= len(name) <= 40:
        raise ValueError("display_name must be 1 to 40 characters")
    visible = False
    mark_run = 0
    for i, ch in enumerate(name):
        cat = unicodedata.category(ch)
        # Cc control, Cf format (bidi overrides), Cs/Co/Cn, and line/paragraph separators.
        if cat[0] == "C" or cat in ("Zl", "Zp"):
            raise ValueError("display_name must not contain control characters")
        if ch in _BLANK_LOOKING:
            raise ValueError("display_name must not contain blank filler characters")
        if cat[0] == "M":
            mark_run += 1
            if i == 0 or mark_run > MAX_MARK_RUN:
                raise ValueError("display_name has misplaced or stacked combining marks")
        else:
            mark_run = 0
            visible = visible or cat[0] in "LNPS"
    if not visible:
        raise ValueError("display_name must contain a visible character")
    return name


class DisplayFields(Strict):
    display_mode: DisplayMode
    display_name: Annotated[str, Field(max_length=200)] | None

    @field_validator("display_name")
    @classmethod
    def _name(cls, v: str | None) -> str | None:
        return None if v is None else clean_display_name(v)

    @model_validator(mode="after")
    def _name_iff_named(self) -> Self:
        if (self.display_mode == "named") != (self.display_name is not None):
            raise ValueError("display_name is required when named and must be null when hidden")
        return self


def _check_public_key(v: str) -> str:
    b64decode_strict(v, 32)
    return v


def _check_signature(v: str) -> str:
    b64decode_strict(v, 64)
    return v


# ---- OTP ----


class OtpRequestBody(Strict):
    # Shape and domain are checked by app.core.otp.normalise_email.
    email: Annotated[str, Field(min_length=3, max_length=254)]


class OtpRequestResponse(Out):
    otp_id: str
    resend_after_s: int
    expires_in_s: int


class OtpVerifyBody(Strict):
    otp_id: Annotated[str, Field(min_length=22, max_length=22, pattern=r"^[A-Za-z0-9_-]{22}$")]
    code: Annotated[str, Field(min_length=6, max_length=6, pattern=r"^[0-9]{6}$")]


class OtpVerifyResponse(Out):
    onboarding_token: str
    purpose: OtpPurpose
    expires_in_s: int


# ---- Creators and keys ----


class CreateCreatorBody(DisplayFields):
    alg: Literal["ed25519"]
    public_key: PublicKeyB64
    pop_signature: SignatureB64

    _pk = field_validator("public_key")(_check_public_key)
    _sig = field_validator("pop_signature")(_check_signature)


class CreateCreatorResponse(Out):
    key_id: str
    creator_code: str


class ReplaceKeyBody(Strict):
    alg: Literal["ed25519"]
    public_key: PublicKeyB64
    pop_signature: SignatureB64

    _pk = field_validator("public_key")(_check_public_key)
    _sig = field_validator("pop_signature")(_check_signature)


class ReplaceKeyResponse(Out):
    key_id: str
    creator_code: str
    revoked_key_ids: list[str]


class CreatorKeyInfo(Out):
    key_id: str
    alg: Literal["ed25519"]
    status: KeyStatus
    created_at: str


class CreatorMe(Out):
    display_mode: DisplayMode
    display_name: str | None
    creator_code: str
    email_hint: str
    key: CreatorKeyInfo
    record_count: int


class PatchCreatorBody(DisplayFields):
    pass


# ---- Records ----


class RecordBody(Strict):
    photo_id: PhotoIdHex
    image_sha256: Sha256Hex
    phash_alg: Literal["dhash64"] | None
    phash: Annotated[str, Field(min_length=16, max_length=16, pattern=r"^[0-9a-f]{16}$")] | None
    width: Annotated[int, Field(ge=1, le=20000)]
    height: Annotated[int, Field(ge=1, le=20000)]
    wm_version: Annotated[int, Field(ge=1, le=255)]
    signed_at: IsoTime
    signature: SignatureB64

    _sig = field_validator("signature")(_check_signature)

    @field_validator("photo_id")
    @classmethod
    def _photo_id(cls, v: str) -> str:
        if not is_valid_photo_id(v):
            raise ValueError("photo_id must not be all zeros or all ones")
        return v

    @field_validator("signed_at")
    @classmethod
    def _signed_at(cls, v: str) -> str:
        parse_iso(v)
        return v

    @model_validator(mode="after")
    def _phash_pair(self) -> Self:
        if (self.phash_alg is None) != (self.phash is None):
            raise ValueError("phash_alg and phash must both be set or both be null")
        return self


class RecordCreated(Out):
    photo_id: str
    received_at: str


class PublicKeyInfo(Out):
    key_id: str
    alg: Literal["ed25519"]
    public_key: str
    status: KeyStatus
    revoked_at: str | None


class CreatorPublic(Out):
    display_mode: DisplayMode
    display_name: str | None
    creator_code: str


class RecordPublic(Out):
    photo_id: str
    image_sha256: str
    phash_alg: Literal["dhash64"] | None
    phash: str | None
    width: int
    height: int
    wm_version: int
    signed_at: str
    signature: str
    received_at: str
    key: PublicKeyInfo
    creator: CreatorPublic


class OwnRecordSummary(Out):
    photo_id: str
    image_sha256: str
    width: int
    height: int
    received_at: str
    status: Literal["active", "unpublished"]


class OwnRecordsPage(Out):
    items: list[OwnRecordSummary]
    next_cursor: str | None


class KeyPublicResponse(PublicKeyInfo):
    creator: CreatorPublic


class TimeResponse(Out):
    now: str
    unix: int


class HealthResponse(Out):
    status: Literal["ok"]

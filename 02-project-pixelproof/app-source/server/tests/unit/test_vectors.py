"""spec/vectors must reproduce exactly (spec/CONTRACTS.md)."""

from __future__ import annotations

import base64

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

from app.core.canonical import (
    EMPTY_SHA256,
    RecordFields,
    build_rec_message,
    build_reg_message,
    build_req_message,
    canonical_query,
    sha256_hex,
)
from app.core.ids import ed25519_verify
from tests.helpers import CANONICAL, CRYPTO, SEED


def test_seed_gives_vector_public_key():
    pk = (
        Ed25519PrivateKey.from_private_bytes(SEED)
        .public_key()
        .public_bytes(Encoding.Raw, PublicFormat.Raw)
    )
    assert pk.hex() == CRYPTO["public_key_hex"]
    assert base64.b64encode(pk).decode() == CRYPTO["public_key_b64"]


def test_reg_vector():
    v = CANONICAL["reg"]
    assert sha256_hex(v["token"].encode()) == v["token_sha256"]
    assert build_reg_message(v["token_sha256"], v["public_key_b64"]) == v["expected"]


@pytest.mark.parametrize("v", CANONICAL["req"], ids=lambda v: v["method"] + v["path"])
def test_req_vectors(v):
    msg = build_req_message(
        v["method"],
        v["path"],
        v["query"],
        v["timestamp"],
        v["nonce"],
        sha256_hex(v["body"].encode()),
    )
    assert msg == v["expected"]


@pytest.mark.parametrize("v", CANONICAL["query"], ids=lambda v: v["input"] or "empty")
def test_query_vectors(v):
    assert canonical_query(v["input"]) == v["expected"]


@pytest.mark.parametrize("v", CANONICAL["rec"], ids=lambda v: v["fields"]["photo_id"])
def test_rec_vectors(v):
    assert build_rec_message(RecordFields(**v["fields"])) == v["expected"]


def test_empty_sha256():
    assert CANONICAL["empty_sha256"] == EMPTY_SHA256


@pytest.mark.parametrize("case", CRYPTO["cases"], ids=lambda c: c["name"])
def test_signature_vectors(case):
    pk = bytes.fromhex(CRYPTO["public_key_hex"])
    sig = base64.b64decode(case["signature_b64"])
    assert ed25519_verify(pk, sig, case["message"])
    # Ed25519 is deterministic: signing with the seed reproduces the vector.
    assert Ed25519PrivateKey.from_private_bytes(SEED).sign(case["message"].encode()) == sig
    assert not ed25519_verify(pk, sig, case["message"] + "x")


def test_crypto_messages_match_canonical_builders():
    by_name = {c["name"]: c for c in CRYPTO["cases"]}
    assert by_name["reg"]["message"] == CANONICAL["reg"]["expected"]
    assert by_name["rec"]["message"] == CANONICAL["rec"][0]["expected"]
    assert by_name["rec_no_phash"]["message"] == CANONICAL["rec"][1]["expected"]
    patch = by_name["req_patch_me"]
    assert sha256_hex(patch["body"].encode()) == patch["message"].split("\n")[-1]

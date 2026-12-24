# PixelProof cross-component contracts (v1)

This file is normative. The app (`app/`), the server (`server/`), the shared
packages (`packages/proto`, `packages/wm-core`) and the harness must all agree
with it byte for byte. `spec/vectors/*.json` pin the examples; Jest/node tests
and pytest both load them. If you need to change anything here, change the
vectors in the same commit.

Full product context: `docs/PRD.md` (sections 8 to 12 are the relevant ones).

## 1. Encodings

| Thing | Encoding |
| --- | --- |
| Photo ID | 64 bits, 16 lowercase hex chars, regex `^[0-9a-f]{16}$`; all-zero and all-one IDs are invalid |
| SHA-256 values | 64 lowercase hex chars |
| dHash | `dhash64`, 16 lowercase hex chars (section 5) |
| Public keys | Ed25519 raw 32 bytes, **standard base64 with padding** (44 chars) |
| Signatures | Ed25519 raw 64 bytes, standard base64 with padding (88 chars) |
| Key IDs | `KEY_` + 12 chars from Crockford base32 alphabet `0123456789ABCDEFGHJKMNPQRSTVWXYZ` |
| Creator code | 6 chars, same alphabet (section 7) |
| Times in JSON | ISO-8601 UTC, second precision, `Z` suffix: `2026-10-18T10:42:07Z` |
| Nonce | 16 random bytes, base64url **without** padding (22 chars) |
| Request timestamp header | Unix seconds, decimal integer string |

All canonical messages are UTF-8, lines joined by `\n` (0x0A), **no trailing newline**.

## 2. Canonical messages

### 2.1 Registration (proof of possession)

```
PXP1-REG
<sha256 hex of the onboarding token string, as sent in the Authorization header>
<public_key base64>
```

The onboarding token is the opaque string the server returned (64 lowercase hex
chars = 32 random bytes). The phone hashes the token's ASCII bytes with SHA-256.

### 2.1b Voluntary key replacement (signed by the current key)

`POST /v1/keys/replace` signed by the old key has no onboarding token, so the
proof of possession for the NEW key uses the request nonce instead:

```
PXP1-REG
<sha256 hex of the X-PX-Nonce header value (ASCII bytes)>
<new public_key base64>
```

Recovery (Bearer recovery token) uses 2.1 unchanged.

### 2.2 Request signing

```
PXP1-REQ
<METHOD uppercase>
<path, exactly as sent, without query string, e.g. /v1/records>
<canonical query or empty string>
<timestamp, same string as X-PX-Timestamp>
<nonce, same string as X-PX-Nonce>
<sha256 hex of the raw body bytes; sha256 of empty input when there is no body>
```

Canonical query: parse the query into (key, value) pairs, percent-decode, then
re-encode each key and value with RFC 3986 unreserved-plus rules equal to JS
`encodeURIComponent` (Python: `urllib.parse.quote(s, safe="-_.!~*'()")`), sort
pairs by key then value (byte order), join as `k=v` with `&`. No query → empty line.

Headers: `X-PX-Key-Id`, `X-PX-Timestamp`, `X-PX-Nonce`, `X-PX-Signature`
(base64 signature over the message above).

### 2.3 Photo record

```
PXP1-REC
<photo_id>
<image_sha256>
<phash_alg>:<phash_hex>        or "-" when there is no perceptual hash
<width>x<height>               decimal integers
<wm_version>                   decimal integer
<signed_at>                    ISO-8601 UTC "YYYY-MM-DDThh:mm:ssZ"
<key_id>
```

## 3. Ed25519

Pure Ed25519 (RFC 8032), no prehash, no context. The private key is a 32-byte
seed. App: `@noble/curves/ed25519`. Server: `cryptography`
(`Ed25519PublicKey.from_public_bytes(...).verify(sig, msg)`). Test seed: RFC 8032
test 1 seed `9d61b19d...7f60` (see `spec/vectors/crypto.json`).

## 4. Watermark payload (wm_version 1)

* Codeword (100 bits, MSB first): `version` (4 bits, value 1) ‖ `photo_id` (64 bits)
  ‖ `crc32` (32 bits) where `crc32` = CRC-32/ISO-HDLC (zlib `crc32`, init
  0xFFFFFFFF, reflected, xorout 0xFFFFFFFF) over the 9 bytes formed by the
  68 bits `version‖photo_id` left-aligned and zero-padded to 72 bits.
* Whitening: XOR the 100 bits with the first 100 bits of the PRNG stream
  seeded `WHITEN_SEED` (defined in `packages/wm-core/src/constants.ts`).
* All other DSP details (permutation, repetition, schemes A and B, strength
  ladders) are owned by `packages/wm-core` and documented in its README. They
  only need to agree with themselves, because the same TypeScript code runs on
  the phone and in the harness.

## 5. dHash (`dhash64`)

1. Decode, apply EXIF orientation, convert to sRGB 8-bit.
2. Luminance `Y = 0.299 R + 0.587 G + 0.114 B` (floating point).
3. Area-average resize to 9 × 8 (width 9, height 8).
4. For row r in 0..7, column c in 0..7: bit = 1 if `Y[r][c] > Y[r][c+1]` else 0.
5. Bits in row-major order, first bit = most significant bit of the 64-bit value.
6. Hex: 16 lowercase chars. Distance = Hamming distance of the 64-bit values.

## 6. HTTP API

See `docs/PRD.md` section 11 for the endpoint list and error codes. JSON field
names and shapes are pinned in `packages/proto/src/api.ts` (TypeScript) and
mirrored by Pydantic models in `server/app/models.py`. Error body:

```json
{"type":"https://pixelproof.local/errors/<code>","title":"...","status":429,
 "code":"rate_limited","detail":"...","request_id":"..."}
```

## 7. Creator code

`creator_code` = first 6 Crockford-base32 chars of SHA-256(first public key raw
32 bytes), using the 5-bit groups of the digest MSB-first. Assigned by the
server at registration, stable across key replacement.

## 8. Server behaviours the app must expect

* `signed_at` more than 10 minutes from server time -> `422 validation_error`.
* Registering an already-registered public key -> `422 validation_error`.
* `hidden` creators must send `display_name: null`; `named` must send a name.
* `GET /dev/mail` returns `{"messages":[{"email","code","body","sent_at"}]}` (`MOCK_MAIL=1` only, loopback only).
* `POST /v1/otp/request` takes `{"email": ...}`. An address outside the server's
  `ALLOWED_EMAIL_DOMAINS` (demo: `iiitd.ac.in`, exact domain, no subdomains), with
  a `+tag`, non-ASCII characters, a quoted local part or a leading, trailing or
  doubled dot -> `422 validation_error`. Upper case and surrounding spaces are
  accepted and normalised. The response is `202` for new and known addresses
  alike; the code arrives by email a moment later.
* A full mail outbox -> `503 mail_unavailable` with `Retry-After`; that request's
  code is void, so ask again.
* `GET /v1/creators/me` returns `email_hint` (`k***@iiitd.ac.in`), never the address.

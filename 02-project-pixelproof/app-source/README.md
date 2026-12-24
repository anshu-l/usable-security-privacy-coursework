# PixelProof

**Who protected this photo, and has it changed?**

PixelProof is an image provenance verifier, not an AI detector. A creator
protects a photo on their Android phone with an invisible watermark (a random
64-bit Photo ID) and an Ed25519 seal. Anyone can later check the photo on
their own phone and learn who protected it and whether the file changed. The
app never uploads photos and never labels a photo "fake".

Usable Security & Privacy course project, Group 16.

## Documents

| Document | What |
| --- | --- |
| [`docs/PRD.md`](docs/PRD.md) | Refined PRD v2 with the phase-wise build plan (full text, Markdown) |
| [`docs/PixelProof_PRD_v2.pdf`](docs/PixelProof_PRD_v2.pdf) | The same PRD as a PDF, with the architecture and timeline diagrams |
| [`spec/CONTRACTS.md`](spec/CONTRACTS.md) | Normative byte-level formats shared by the app and the server |
| [`CLAUDE.md`](CLAUDE.md) | Repo rules and ownership map |

## Architecture in one paragraph

All pixel work and all signing happen on phones. The course VM runs Caddy in
front of a FastAPI + SQLite **registry** that stores public keys and signed
photo records and never receives an image. Only three things leave a phone:
the public key, the signed photo record, and a Photo ID for lookup. The
receiver's phone re-checks every signature itself and picks one of five
result states (PRD section 9).

## Repository layout

```
packages/proto/     canonical messages, API types, vector generator (TS)
packages/wm-core/   watermark DSP, dHash, JPEG/EXIF parsing (TS, no deps)
app/                Expo Router Android app
server/             FastAPI registry, SQL migrations, pxp-admin CLI
harness/            watermark attack suite (Node runner + Python attacks + pytest)
deploy/             Caddyfile, systemd unit, VM runbook
spec/               CONTRACTS.md + golden vectors
docs/               PRD (Markdown + PDF)
```

## Status

See [`docs/STATUS.md`](docs/STATUS.md) for what is built, what is tested and
what still needs physical phones, the course VM or the TA.

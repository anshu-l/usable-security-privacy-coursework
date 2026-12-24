# C2PA trust lists

These files decide **whose Content Credentials the checker trusts**. They come from the official C2PA Conformance Program and are bundled into the app (never downloaded at runtime).

| File | What it contains |
|---|---|
| `c2pa-trust-list.pem.txt` (official name `C2PA-TRUST-LIST.pem`) | Root certificates of certificate authorities approved to issue C2PA **claim-signing** certificates (e.g. the Trufo root that signs OpenAI's ChatGPT images). |
| `c2pa-tsa-trust-list.pem.txt` (official name `C2PA-TSA-TRUST-LIST.pem`) | Root certificates of approved **time-stamp** authorities. |
| `trust-lists.json` | Where the files came from, when, and their SHA-256 fingerprints (checked by `tests/unit/provenance.test.ts`). |

Source: <https://github.com/c2pa-org/conformance-public/tree/main/trust-list>

## Updating (every few months, or when a new AI tool's credentials show as "not on the list")

1. Download both files again from the source above and save them here as `c2pa-trust-list.pem.txt` and `c2pa-tsa-trust-list.pem.txt`.
   (They are public certificates. The `.txt` ending is needed because the build tool refuses `.pem` files by default, to protect private keys; we keep that protection switched on.)
2. Update `retrieved`, the `sha256`, `bytes` and `certificates` values in `trust-lists.json` (`shasum -a 256 *.pem`).
3. Read the diff of the `.pem` files (`git diff`): new roots should be recognisable certificate authorities from the conformance program.
4. Run `npm run check`, rebuild, and record the update in `docs/CHANGELOG.md`.

A red team can't add themselves to this list: it is part of the built app, and changing it requires changing the code.

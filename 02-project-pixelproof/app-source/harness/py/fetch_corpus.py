"""Build the harness corpus in harness/data/corpus/ (gitignored).

Sources:
  * Kodak-24 (kodim01..24.png, 768x512, free for research use) from r0k.us.
  * Photos from picsum.photos (Unsplash License: free to use), fetched at a
    long edge of 3000 px (about 6 MP) to stand in for phone shots.
  * Procedural photo-like images (gen_procedural) for cases the public sets
    lack: smooth sky, text-heavy, dark/noisy night, portrait orientation and
    a 12 MP 4000x3000 frame.

Then writes data/split.json: a deterministic 50/50 tuning / held-out split
(by SHA-256 of the file name).

Run: harness/.venv/bin/python -I harness/py/fetch_corpus.py [--picsum 160]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from procedural import gen_procedural  # noqa: E402

DATA = HERE.parent / "data"
CORPUS = DATA / "corpus"
UA = {"User-Agent": "pixelproof-harness/1.0 (course project)"}


def fetch(url: str, dest: Path, tries: int = 3) -> bool:
    if dest.exists() and dest.stat().st_size > 1000:
        return True
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=60) as r:
                data = r.read()
            if len(data) < 1000:
                raise ValueError("short response")
            dest.write_bytes(data)
            return True
        except Exception as e:  # network is best effort
            print(f"  retry {i + 1} {url}: {e}", flush=True)
            time.sleep(1 + i)
    return False


def kodak() -> int:
    n = 0
    for i in range(1, 25):
        if fetch(f"https://r0k.us/graphics/kodak/kodak/kodim{i:02d}.png", CORPUS / f"kodak_{i:02d}.png"):
            n += 1
    return n


def picsum(count: int) -> int:
    items: list[dict] = []
    for page in range(1, 6):
        try:
            req = urllib.request.Request(f"https://picsum.photos/v2/list?page={page}&limit=100", headers=UA)
            with urllib.request.urlopen(req, timeout=60) as r:
                items += json.loads(r.read())
        except Exception as e:
            print("picsum list failed:", e)
            break
    # Deterministic, spread across the catalogue.
    items.sort(key=lambda it: int(it["id"]))
    step = max(1, len(items) // max(1, count))
    chosen = items[::step][:count]
    n = 0
    for it in chosen:
        w, h = int(it["width"]), int(it["height"])
        s = 3000 / max(w, h)
        tw, th = max(1, round(w * s)), max(1, round(h * s))
        if min(tw, th) < 600:
            continue
        if fetch(f"https://picsum.photos/id/{it['id']}/{tw}/{th}.jpg", CORPUS / f"picsum_{int(it['id']):04d}.jpg"):
            n += 1
            if n % 20 == 0:
                print(f"  picsum {n}", flush=True)
    return n


def write_split() -> dict:
    files = sorted(p.name for p in CORPUS.iterdir() if p.suffix.lower() in (".png", ".jpg", ".jpeg"))
    ranked = sorted(files, key=lambda f: hashlib.sha256(f.encode()).hexdigest())
    # Stratify by source so both halves see Kodak, picsum and procedural images.
    tuning, held = [], []
    for prefix in ("kodak_", "picsum_", "proc_"):
        group = [f for f in ranked if f.startswith(prefix)]
        tuning += group[0::2]
        held += group[1::2]
    split = {"tuning": sorted(tuning), "heldout": sorted(held)}
    (DATA / "split.json").write_text(json.dumps(split, indent=1))
    return split


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--picsum", type=int, default=160)
    ap.add_argument("--procedural", type=int, default=24)
    args = ap.parse_args()
    CORPUS.mkdir(parents=True, exist_ok=True)
    print("kodak:", kodak(), flush=True)
    print("picsum:", picsum(args.picsum), flush=True)
    print("procedural:", gen_procedural(CORPUS, args.procedural), flush=True)
    s = write_split()
    print(f"split: tuning={len(s['tuning'])} heldout={len(s['heldout'])}")


if __name__ == "__main__":
    main()

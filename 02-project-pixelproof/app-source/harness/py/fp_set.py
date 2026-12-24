"""Synthesise the unmarked false-positive set (data/fp/, gitignored).

No licensed public set of >= 5,000 photos could be downloaded quickly, so the
set is SYNTHETIC: about 70% are random variants of the (unmarked) corpus
photos -- crop 35-100%, rescale to a long edge of 512-2000 px, optional flip
or 90-degree rotation, brightness/contrast jitter, JPEG q40-95 or PNG/WebP --
and about 30% are procedural textures (see procedural.py) at random sizes.
Variants of one photo are correlated, so this is weaker evidence than 5,000
independent photos; the report says so.

  .venv/bin/python -I py/fp_set.py --count 5200 --out data/fp
"""

from __future__ import annotations

import argparse
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance, ImageOps

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from procedural import KINDS, make  # noqa: E402

CORPUS = HERE.parent / "data" / "corpus"


def variant(job: tuple[int, str, str]) -> str:
    i, src, out = job
    rng = np.random.default_rng(900_000 + i)
    dest_stem = Path(out) / f"fp_{i:05d}"
    if any(Path(str(dest_stem) + e).exists() for e in (".jpg", ".png", ".webp")):
        return "skip"
    if src:
        with Image.open(src) as im:
            im = ImageOps.exif_transpose(im).convert("RGB")
            w, h = im.size
            f = rng.uniform(0.35, 1.0)
            cw, ch = max(64, int(w * f)), max(64, int(h * rng.uniform(max(0.35, f - 0.2), min(1.0, f + 0.2))))
            x0, y0 = int(rng.integers(0, w - cw + 1)), int(rng.integers(0, h - ch + 1))
            im = im.crop((x0, y0, x0 + cw, y0 + ch))
            if rng.random() < 0.3:
                im = ImageOps.mirror(im)
            if rng.random() < 0.15:
                im = im.rotate(90, expand=True)
            if rng.random() < 0.3:
                im = ImageEnhance.Brightness(im).enhance(rng.uniform(0.8, 1.2))
                im = ImageEnhance.Contrast(im).enhance(rng.uniform(0.8, 1.2))
    else:
        kind = KINDS[int(rng.integers(0, len(KINDS)))]
        w = int(rng.integers(512, 1400))
        h = int(w * rng.uniform(0.6, 1.6))
        im = make(int(rng.integers(0, 2**31)), w, h, kind)
    edge = int(rng.integers(512, 2001))
    s = edge / max(im.size)
    if s < 1:
        im = im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)
    r = rng.random()
    if r < 0.8:
        im.save(str(dest_stem) + ".jpg", "JPEG", quality=int(rng.integers(40, 96)))
    elif r < 0.9:
        im.save(str(dest_stem) + ".png", "PNG", compress_level=1)
    else:
        im.save(str(dest_stem) + ".webp", "WEBP", quality=int(rng.integers(50, 95)))
    return "ok"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--count", type=int, default=5200)
    ap.add_argument("--out", default=str(HERE.parent / "data" / "fp"))
    ap.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 2) - 2))
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    corpus = sorted(str(p) for p in CORPUS.iterdir() if p.suffix.lower() in (".png", ".jpg"))
    n_photo = int(a.count * 0.7)
    jobs = [(i, corpus[i % len(corpus)] if i < n_photo else "", str(out)) for i in range(a.count)]
    with ProcessPoolExecutor(a.workers) as ex:
        for k, _ in enumerate(ex.map(variant, jobs, chunksize=8)):
            if (k + 1) % 1000 == 0:
                print(f"fp set {k + 1}/{a.count}", flush=True)
    print(f"fp set ready: {a.count} images in {out} ({n_photo} corpus variants, {a.count - n_photo} procedural)")


if __name__ == "__main__":
    main()

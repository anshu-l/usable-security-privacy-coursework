"""Procedural photo-like images (seeded, deterministic).

Used to fill corpus gaps (smooth sky, text, dark noisy scenes, portrait
orientation, 12 MP frames) and as part of the synthetic false-positive set.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


def pink_noise(rng: np.random.Generator, h: int, w: int, beta: float = 2.0) -> np.ndarray:
    """1/f^beta field, normalised to zero mean / unit std."""
    fy = np.fft.fftfreq(h)[:, None]
    fx = np.fft.rfftfreq(w)[None, :]
    f = np.sqrt(fx * fx + fy * fy)
    f[0, 0] = 1.0
    spec = (rng.normal(size=(h, fx.shape[1])) + 1j * rng.normal(size=(h, fx.shape[1]))) / f ** (beta / 2)
    spec[0, 0] = 0
    x = np.fft.irfft2(spec, s=(h, w))
    return (x - x.mean()) / (x.std() + 1e-9)


def _colorize(field: np.ndarray, rng: np.random.Generator, lo=30, hi=220) -> np.ndarray:
    h, w = field.shape
    out = np.empty((h, w, 3))
    for c in range(3):
        base = rng.uniform(lo, hi)
        out[..., c] = base + rng.uniform(25, 60) * field + rng.uniform(-20, 20) * pink_noise(rng, h, w, 1.5)
    return out


def landscape(rng, w, h):
    f = pink_noise(rng, h, w, rng.uniform(1.8, 2.6))
    img = _colorize(f, rng)
    horizon = int(h * rng.uniform(0.3, 0.6))
    yy = np.linspace(0, 1, horizon)[:, None]
    sky = np.stack([120 + 80 * yy, 160 + 60 * yy, 230 - 20 * yy], -1) * np.ones((1, w, 1))
    img[:horizon] = sky + rng.normal(0, 1.0, sky.shape)
    return img


def smooth_sky(rng, w, h):
    yy = np.linspace(0, 1, h)[:, None, None]
    xx = np.linspace(0, 1, w)[None, :, None]
    top = rng.uniform([40, 90, 170], [90, 140, 230])
    bot = rng.uniform([170, 180, 200], [230, 220, 250])
    img = top * (1 - yy) + bot * yy + 6 * xx
    clouds = np.clip(pink_noise(rng, h, w, 3.0), 0, None)[..., None] * 25
    return img + clouds + rng.normal(0, 0.8, (h, w, 3))


def text_heavy(rng, w, h):
    bg = int(rng.uniform(200, 250))
    im = Image.new("RGB", (w, h), (bg, bg, bg - 5))
    d = ImageDraw.Draw(im)
    words = "the quick brown fox jumps over lazy dog provenance photo pixel proof 2026 lorem ipsum".split()
    y = 20
    size = max(12, h // 60)
    while y < h - size:
        x = 20
        line = " ".join(rng.choice(words, size=40))
        d.text((x, y), line, fill=(int(rng.uniform(0, 60)),) * 3, font_size=size)
        y += int(size * 1.6)
    arr = np.asarray(im, dtype=np.float64)
    return arr + rng.normal(0, 2.0, arr.shape)


def night(rng, w, h):
    f = pink_noise(rng, h, w, 2.2)
    img = 25 + 18 * f[..., None] * np.array([1.0, 0.9, 1.2])
    for _ in range(int(rng.integers(5, 25))):
        cy, cx = rng.integers(0, h), rng.integers(0, w)
        r = rng.uniform(5, 40) * max(w, h) / 1000
        yy, xx = np.ogrid[:h, :w]
        glow = np.exp(-(((yy - cy) ** 2 + (xx - cx) ** 2) / (2 * r * r)))
        img = img + glow[..., None] * rng.uniform([150, 120, 60], [255, 220, 160])
    return img + rng.normal(0, 6.0, img.shape)


def shapes(rng, w, h):
    img = _colorize(pink_noise(rng, h, w, 2.4), rng, 60, 200)
    im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(im)
    for _ in range(int(rng.integers(8, 30))):
        x0, y0 = rng.integers(0, w), rng.integers(0, h)
        x1, y1 = x0 + rng.integers(20, w // 3), y0 + rng.integers(20, h // 3)
        col = tuple(int(v) for v in rng.integers(0, 255, 3))
        (d.ellipse if rng.random() < 0.5 else d.rectangle)([x0, y0, x1, y1], fill=col)
    im = im.filter(ImageFilter.GaussianBlur(rng.uniform(0.3, 1.5)))
    arr = np.asarray(im, dtype=np.float64)
    return arr + rng.normal(0, 3.0, arr.shape)


KINDS = [landscape, smooth_sky, text_heavy, night, shapes]
SIZES = [(2000, 1500), (1500, 2000), (1600, 1200), (2400, 1350), (4000, 3000), (1024, 768), (800, 600)]


def make(seed: int, w: int | None = None, h: int | None = None, kind=None) -> Image.Image:
    rng = np.random.default_rng(seed)
    if w is None or h is None:
        w, h = SIZES[seed % len(SIZES)]
    kind = kind or KINDS[seed % len(KINDS)]
    arr = kind(rng, w, h)
    return Image.fromarray(np.clip(np.round(arr), 0, 255).astype(np.uint8))


def gen_procedural(out: Path, count: int) -> int:
    for i in range(count):
        p = out / f"proc_{i:03d}.png"
        if not p.exists():
            make(1000 + i).save(p, optimize=False, compress_level=1)
    return count

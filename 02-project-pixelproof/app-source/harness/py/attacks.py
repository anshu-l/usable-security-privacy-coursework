"""Attack generator (PRD 14). Pillow + NumPy only.

  python -I py/attacks.py --in out/marked/B --out out/attacked/B [--only whatsapp,jpeg70] [--workers 6]

Writes <out>/<attack>/<stem>.<ext>. Attacks that are not about the file
format save as JPEG q95 (a near-lossless container that keeps disk use sane);
format attacks save PNG / WebP; the JPEG attacks save at their own quality.

WhatsApp parameters are a PLACEHOLDER until the S3 field test: long edge
1600 px (Lanczos) + JPEG q60 with 4:2:0 chroma subsampling.
"""

from __future__ import annotations

import argparse
import io
import os
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Callable

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageOps

WHATSAPP_LONG_EDGE = 1600
WHATSAPP_QUALITY = 60  # placeholder until the field test
WHATSAPP_HD_LONG_EDGE = 4096
INSTAGRAM_WIDTH = 1080
INSTAGRAM_QUALITY = 75


def jpeg(img: Image.Image, q: int) -> Image.Image:
    buf = io.BytesIO()
    img.convert("RGB").save(buf, "JPEG", quality=q)
    buf.seek(0)
    return Image.open(buf).convert("RGB")


def long_edge(img: Image.Image, edge: int) -> Image.Image:
    w, h = img.size
    if max(w, h) <= edge:
        return img
    s = edge / max(w, h)
    return img.resize((max(1, round(w * s)), max(1, round(h * s))), Image.LANCZOS)


def scale(img: Image.Image, s: float) -> Image.Image:
    w, h = img.size
    return img.resize((max(1, round(w * s)), max(1, round(h * s))), Image.LANCZOS)


def whatsapp(img: Image.Image) -> Image.Image:
    return jpeg(long_edge(img, WHATSAPP_LONG_EDGE), WHATSAPP_QUALITY)


def noise(sigma: float, seed: int) -> Callable[[Image.Image], Image.Image]:
    def f(img: Image.Image) -> Image.Image:
        a = np.asarray(img.convert("RGB"), dtype=np.float32)
        rng = np.random.default_rng(seed)
        a = a + rng.normal(0, sigma, a.shape).astype(np.float32)
        return Image.fromarray(np.clip(np.round(a), 0, 255).astype(np.uint8))

    return f


def center_crop(frac: float) -> Callable[[Image.Image], Image.Image]:
    def f(img: Image.Image) -> Image.Image:
        w, h = img.size
        dw, dh = round(w * frac / 2), round(h * frac / 2)
        return img.crop((dw, dh, w - dw, h - dh))

    return f


def screenshot(img: Image.Image) -> Image.Image:
    sw, sh = 1080, 2400
    w, h = img.size
    s = min(sw / w, sh / h)
    fitted = img.resize((max(1, round(w * s)), max(1, round(h * s))), Image.LANCZOS)
    canvas = Image.new("RGB", (sw, sh), (16, 16, 16))
    canvas.paste(fitted, ((sw - fitted.width) // 2, (sh - fitted.height) // 2))
    return canvas


def gamma(g: float) -> Callable[[Image.Image], Image.Image]:
    lut = [min(255, max(0, round(255 * (i / 255) ** g))) for i in range(256)]
    return lambda im: im.point(lut * 3)


def curve(points: list[tuple[int, int]]) -> list[int]:
    """Piecewise-linear tone curve through (in, out) points, as a 256-entry LUT."""
    xs, ys = zip(*points)
    return [int(round(v)) for v in np.clip(np.interp(np.arange(256), xs, ys), 0, 255)]


def per_channel(r: list[int], g: list[int], b: list[int]) -> Callable[[Image.Image], Image.Image]:
    return lambda im: im.point(r + g + b)


S_CURVE = curve([(0, 0), (64, 50), (128, 128), (192, 206), (255, 255)])


def insta_clarendon(im: Image.Image) -> Image.Image:
    """Contrast S-curve, cooler shadows, +20% saturation (Clarendon-like)."""
    lut_b = curve([(0, 12), (64, 62), (128, 130), (192, 204), (255, 255)])
    return ImageEnhance.Color(per_channel(S_CURVE, S_CURVE, lut_b)(im)).enhance(1.2)


def insta_warm(im: Image.Image) -> Image.Image:
    """Warm cast with lifted blacks (Valencia-like): red up, blue down."""
    r = curve([(0, 20), (128, 145), (255, 255)])
    g = curve([(0, 12), (128, 130), (255, 250)])
    b = curve([(0, 10), (128, 112), (255, 225)])
    return per_channel(r, g, b)(im)


def insta_fade(im: Image.Image) -> Image.Image:
    """Faded film look: blacks lifted to 40, whites capped at 235, -20% saturation."""
    lut = curve([(0, 40), (255, 235)])
    return ImageEnhance.Color(im.point(lut * 3)).enhance(0.8)


# Screen of a 1080x2400 phone for the screenshot simulations.
SCREEN_W, SCREEN_H = 1080, 2400


def _fit(img: Image.Image, bw: int, bh: int) -> Image.Image:
    w, h = img.size
    s = min(bw / w, bh / h)
    return img.resize((max(1, round(w * s)), max(1, round(h * s))), Image.LANCZOS)


def _glyphs(d: ImageDraw.ImageDraw, y0: int, y1: int, color, seed: int, x0: int = 40, x1: int = SCREEN_W - 40) -> None:
    """Text/icon-like blocks between y0 and y1 (no fonts needed)."""
    rng = np.random.default_rng(seed)
    x = x0
    while x < x1 - 30:
        w = int(rng.integers(8, 40))
        d.rectangle((x, y0 + int(rng.integers(0, 6)), x + w, y1 - int(rng.integers(0, 6))), fill=color)
        x += w + int(rng.integers(6, 60))


def screenshot_ui(img: Image.Image) -> Image.Image:
    """Gallery viewer: black screen, status bar with white glyphs, photo fitted between
    the top bar and a bottom action bar with icons; PNG like Android screenshots."""
    canvas = Image.new("RGB", (SCREEN_W, SCREEN_H), (0, 0, 0))
    d = ImageDraw.Draw(canvas)
    _glyphs(d, 24, 64, (255, 255, 255), 1)                       # status bar
    _glyphs(d, 110, 170, (230, 230, 230), 2, 40, 300)            # back arrow / title
    _glyphs(d, SCREEN_H - 170, SCREEN_H - 110, (230, 230, 230), 3)  # share/edit/delete icons
    top, bottom = 200, SCREEN_H - 200
    fitted = _fit(img, SCREEN_W, bottom - top)
    canvas.paste(fitted, ((SCREEN_W - fitted.width) // 2, top + (bottom - top - fitted.height) // 2))
    return canvas


def _rounded(img: Image.Image, radius: int, bg) -> Image.Image:
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, img.width - 1, img.height - 1), radius, fill=255)
    out = Image.new("RGB", img.size, bg)
    out.paste(img, (0, 0), mask)
    return out


def screenshot_chat(img: Image.Image) -> Image.Image:
    """Chat app: light background, photo in a 760 px wide bubble with rounded
    corners and a time stamp drawn over its bottom-right corner, chat text above
    and below; saved as JPEG q90 like some phones do."""
    bg = (236, 229, 221)
    canvas = Image.new("RGB", (SCREEN_W, SCREEN_H), bg)
    d = ImageDraw.Draw(canvas)
    d.rectangle((0, 0, SCREEN_W, 200), fill=(7, 94, 84))
    _glyphs(d, 24, 64, (255, 255, 255), 4)
    _glyphs(d, 110, 170, (255, 255, 255), 5, 40, 500)
    for k, y in enumerate((260, 380)):
        d.rounded_rectangle((40, y, 700, y + 90), 20, fill=(255, 255, 255))
        _glyphs(d, y + 25, y + 65, (60, 60, 60), 10 + k, 70, 660)
    fitted = _fit(img, 760, 1300)
    x0, y0 = SCREEN_W - 40 - fitted.width - 12, 520
    d.rounded_rectangle((x0 - 12, y0 - 12, x0 + fitted.width + 12, y0 + fitted.height + 12), 28, fill=(220, 248, 198))
    canvas.paste(_rounded(fitted, 24, (220, 248, 198)), (x0, y0))
    _glyphs(d, y0 + fitted.height - 50, y0 + fitted.height - 20, (255, 255, 255), 6, x0 + fitted.width - 130, x0 + fitted.width - 20)
    d.rectangle((0, SCREEN_H - 160, SCREEN_W, SCREEN_H), fill=(240, 240, 240))
    _glyphs(d, SCREEN_H - 120, SCREEN_H - 60, (120, 120, 120), 7)
    return canvas


def screenshot_whatsapp(img: Image.Image) -> Image.Image:
    """A gallery screenshot that is then sent on WhatsApp (resize + q60 applied by the saver)."""
    return long_edge(screenshot_ui(img), WHATSAPP_LONG_EDGE)


# name -> (transform, output format, quality or None)
ATTACKS: dict[str, tuple[Callable[[Image.Image], Image.Image], str, int | None]] = {
    "none": (lambda im: im, "copy", None),
    **{f"jpeg{q}": ((lambda q: lambda im: im)(q), "JPEG", q) for q in (90, 80, 70, 60, 50)},
    **{f"resize{e}": ((lambda e: lambda im: long_edge(im, e))(e), "JPEG", 95) for e in (2048, 1600, 1280, 1024)},
    "scale0.75": (lambda im: scale(im, 0.75), "JPEG", 95),
    "scale0.5": (lambda im: scale(im, 0.5), "JPEG", 95),
    "whatsapp": (lambda im: long_edge(im, WHATSAPP_LONG_EDGE), "JPEG", WHATSAPP_QUALITY),
    "whatsapp_hd": (lambda im: long_edge(im, WHATSAPP_HD_LONG_EDGE), "JPEG", WHATSAPP_QUALITY),
    "instagram": (
        lambda im: im.resize((INSTAGRAM_WIDTH, max(1, round(im.height * INSTAGRAM_WIDTH / im.width))), Image.LANCZOS)
        if im.width > INSTAGRAM_WIDTH else im,
        "JPEG", INSTAGRAM_QUALITY,
    ),
    "double_whatsapp": (lambda im: long_edge(whatsapp(im), WHATSAPP_LONG_EDGE), "JPEG", WHATSAPP_QUALITY),
    "png": (lambda im: im, "PNG", None),
    "webp80": (lambda im: im, "WEBP", 80),
    "noise2": (noise(2, 2), "JPEG", 95),
    "noise5": (noise(5, 5), "JPEG", 95),
    "noise10": (noise(10, 10), "JPEG", 95),
    "blur0.5": (lambda im: im.filter(ImageFilter.GaussianBlur(0.5)), "JPEG", 95),
    "blur1.0": (lambda im: im.filter(ImageFilter.GaussianBlur(1.0)), "JPEG", 95),
    "bright+10": (lambda im: ImageEnhance.Brightness(im).enhance(1.10), "JPEG", 95),
    "bright-10": (lambda im: ImageEnhance.Brightness(im).enhance(0.90), "JPEG", 95),
    "contrast+10": (lambda im: ImageEnhance.Contrast(im).enhance(1.10), "JPEG", 95),
    "contrast-10": (lambda im: ImageEnhance.Contrast(im).enhance(0.90), "JPEG", 95),
    # Stronger photometric edits (reported): Pillow Brightness = gain, Contrast =
    # gain about the grey mean, gamma per channel, auto-levels, Instagram-like curves.
    **{f"bright{k:+d}": ((lambda f: lambda im: ImageEnhance.Brightness(im).enhance(f))(1 + k / 100), "JPEG", 95)
       for k in (20, -20, 30, -30)},
    **{f"contrast{k:+d}": ((lambda f: lambda im: ImageEnhance.Contrast(im).enhance(f))(1 + k / 100), "JPEG", 95)
       for k in (20, -20, 30, -30)},
    "gamma0.8": (gamma(0.8), "JPEG", 95),
    "gamma1.2": (gamma(1.2), "JPEG", 95),
    "autocontrast": (lambda im: ImageOps.autocontrast(im, cutoff=1), "JPEG", 95),
    "equalize": (ImageOps.equalize, "JPEG", 95),
    "saturation+30": (lambda im: ImageEnhance.Color(im).enhance(1.3), "JPEG", 95),
    "saturation-30": (lambda im: ImageEnhance.Color(im).enhance(0.7), "JPEG", 95),
    "grayscale": (lambda im: im.convert("L").convert("RGB"), "JPEG", 95),
    "insta_clarendon": (insta_clarendon, "JPEG", 95),
    "insta_warm": (insta_warm, "JPEG", 95),
    "insta_fade": (insta_fade, "JPEG", 95),
    "screenshot": (screenshot, "PNG", None),
    "screenshot_ui": (screenshot_ui, "PNG", None),
    "screenshot_chat": (screenshot_chat, "JPEG", 90),
    "screenshot_whatsapp": (screenshot_whatsapp, "JPEG", WHATSAPP_QUALITY),
    "crop5": (center_crop(0.05), "JPEG", 95),
    "crop10": (center_crop(0.10), "JPEG", 95),
    "rotate1": (lambda im: im.rotate(1, Image.BICUBIC), "JPEG", 95),
    "rotate5": (lambda im: im.rotate(5, Image.BICUBIC), "JPEG", 95),
    "flip": (ImageOps.mirror, "JPEG", 95),
}

EXT = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}


def apply_one(job: tuple[str, str, str]) -> str:
    src, out_root, name = job
    fn, fmt, q = ATTACKS[name]
    d = Path(out_root) / name
    d.mkdir(parents=True, exist_ok=True)
    stem = Path(src).stem
    if fmt == "copy":
        (d / Path(src).name).write_bytes(Path(src).read_bytes())
        return name
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
        out = fn(im)
        dest = d / (stem + EXT[fmt])
        if fmt == "JPEG":
            out.save(dest, "JPEG", quality=q)
        elif fmt == "WEBP":
            out.save(dest, "WEBP", quality=q)
        else:
            out.save(dest, "PNG", compress_level=1)
    return name


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="inp", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--only", default="")
    ap.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 2) - 2))
    a = ap.parse_args()
    names = [n for n in a.only.split(",") if n] or list(ATTACKS)
    unknown = [n for n in names if n not in ATTACKS]
    if unknown:
        raise SystemExit(f"unknown attacks: {unknown}")
    srcs = sorted(str(p) for p in Path(a.inp).iterdir() if p.suffix.lower() in (".jpg", ".jpeg", ".png"))
    jobs = [(s, a.out, n) for s in srcs for n in names]
    with ProcessPoolExecutor(a.workers) as ex:
        for i, _ in enumerate(ex.map(apply_one, jobs, chunksize=4)):
            if (i + 1) % 500 == 0:
                print(f"attacks {i + 1}/{len(jobs)}", flush=True)
    print(f"attacks done: {len(srcs)} files x {len(names)} attacks -> {a.out}")


if __name__ == "__main__":
    main()

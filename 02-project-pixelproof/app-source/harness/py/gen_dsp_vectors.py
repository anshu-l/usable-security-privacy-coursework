"""Generate spec/vectors/dsp/*.json from SciPy, PyWavelets, zlib and an
independent Python port of the wm-core PRNG / area-average / dHash.

Run:  harness/.venv/bin/python harness/py/gen_dsp_vectors.py

The 512x512 and 256x256 test planes are defined by an integer formula (see
`plane_formula`) so the vectors stay small; the TS tests rebuild the planes.
"""

from __future__ import annotations

import base64
import json
import zlib
from pathlib import Path

import numpy as np
import pywt
from scipy.fft import dctn, dct

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "spec" / "vectors" / "dsp"

M32 = 0xFFFFFFFF


# ----------------------------------------------------------------- planes

def plane_formula(n: int, salt: int) -> np.ndarray:
    """Photo-like integer plane: smooth gradients + texture, exact in JS doubles."""
    r = np.arange(n, dtype=np.int64)[:, None]
    c = np.arange(n, dtype=np.int64)[None, :]
    smooth = (r * 3 + c * 5 + salt) % 512
    smooth = np.where(smooth > 255, 511 - smooth, smooth)  # triangle wave 0..255
    tex = (r * 7919 + c * 104729 + (r * c) % 65521 + salt * 31) % 61
    v = (smooth * 3 + tex * 2) // 4  # 0..(191+30)
    return v.astype(np.float64)


PLANE_DOC = (
    "v[r][c] = floor((s*3 + t*2)/4) with s0=(3r+5c+salt) mod 512, s = s0>255 ? 511-s0 : s0, "
    "t = (7919r + 104729c + ((r*c) mod 65521) + 31*salt) mod 61"
)


def pick(arr: np.ndarray, n: int, seed: int) -> list[dict]:
    rng = np.random.default_rng(seed)
    h, w = arr.shape
    out = []
    for _ in range(n):
        i, j = int(rng.integers(0, h)), int(rng.integers(0, w))
        out.append({"r": i, "c": j, "v": float(arr[i, j])})
    # Also pin corners and the DC term.
    for i, j in [(0, 0), (0, w - 1), (h - 1, 0), (h - 1, w - 1), (1, 0), (0, 1)]:
        out.append({"r": i, "c": j, "v": float(arr[i, j])})
    return out


def stats(arr: np.ndarray) -> dict:
    h, w = arr.shape
    idx = (np.arange(h)[:, None] * w + np.arange(w)[None, :]) % 97 + 1
    return {
        "sum": float(arr.sum()),
        "sumsq": float((arr * arr).sum()),
        "weighted": float((arr * idx).sum()),
    }


def transforms() -> dict:
    p512 = plane_formula(512, 0)
    d512 = dctn(p512, norm="ortho")
    block = d512[:256, :256]
    p256 = plane_formula(256, 17)
    cA, (cH, cV, cD) = pywt.dwt2(block, "db4", mode="periodization")
    cA2, (cH2, cV2, cD2) = pywt.dwt2(p256, "db4", mode="periodization")
    rec = pywt.idwt2((cA2, (cH2, cV2, cD2)), "db4", mode="periodization")
    assert np.allclose(rec, p256)

    small = np.array([[((r * 13 + c * 29) % 17) - 8.0 for c in range(8)] for r in range(8)])
    sA, (sH, sV, sD) = pywt.dwt2(small, "db4", mode="periodization")
    x16 = np.array([((i * 37) % 11) - 5.0 for i in range(16)])
    a16, d16 = pywt.dwt(x16, "db4", mode="periodization")

    return {
        "doc": "Reference outputs of scipy.fft.dctn(norm='ortho') and pywt.dwt2('db4', mode='periodization').",
        "plane_formula": PLANE_DOC,
        "dct512": {
            "salt": 0,
            "block256_stats": stats(block),
            "block256_samples": pick(block, 64, 1),
            "full_stats": stats(d512),
        },
        "dwt_of_dct_block": {
            "cA": {"stats": stats(cA), "samples": pick(cA, 16, 2)},
            "cH": {"stats": stats(cH), "samples": pick(cH, 32, 3)},
            "cV": {"stats": stats(cV), "samples": pick(cV, 32, 4)},
            "cD": {"stats": stats(cD), "samples": pick(cD, 16, 5)},
        },
        "dwt256": {
            "salt": 17,
            "cA": {"stats": stats(cA2), "samples": pick(cA2, 16, 6)},
            "cH": {"stats": stats(cH2), "samples": pick(cH2, 16, 7)},
            "cV": {"stats": stats(cV2), "samples": pick(cV2, 16, 8)},
            "cD": {"stats": stats(cD2), "samples": pick(cD2, 16, 9)},
        },
        "dwt8x8": {
            "input": small.tolist(),
            "cA": sA.tolist(), "cH": sH.tolist(), "cV": sV.tolist(), "cD": sD.tolist(),
        },
        "dwt1d16": {"input": x16.tolist(), "cA": a16.tolist(), "cD": d16.tolist()},
        "dct1d16": {"input": x16.tolist(), "output": dct(x16, norm="ortho").tolist()},
        "dct2d16": {
            "input": plane_formula(16, 5).tolist(),
            "output": dctn(plane_formula(16, 5), norm="ortho").tolist(),
        },
    }


# ----------------------------------------------------------------- PRNG / payload

def splitmix32(seed: int):
    state = seed & M32

    def nxt() -> int:
        nonlocal state
        state = (state + 0x9E3779B9) & M32
        z = state
        z = ((z ^ (z >> 16)) * 0x85EBCA6B) & M32
        z = ((z ^ (z >> 13)) * 0xC2B2AE35) & M32
        return (z ^ (z >> 16)) & M32

    return nxt


class Xoshiro128ss:
    def __init__(self, seed: int):
        sm = splitmix32(seed)
        self.s = [sm(), sm(), sm(), sm()]
        if not any(self.s):
            self.s[0] = 1

    @staticmethod
    def rotl(x: int, k: int) -> int:
        return ((x << k) | (x >> (32 - k))) & M32

    def next_u32(self) -> int:
        s = self.s
        result = (self.rotl((s[1] * 5) & M32, 7) * 9) & M32
        t = (s[1] << 9) & M32
        s[2] ^= s[0]
        s[3] ^= s[1]
        s[1] ^= s[2]
        s[0] ^= s[3]
        s[2] ^= t
        s[3] = self.rotl(s[3], 11)
        return result

    def below(self, n: int) -> int:
        limit = 2**32 - (2**32 % n)
        while True:
            r = self.next_u32()
            if r < limit:
                return r % n


def prng_bits(seed: int, count: int) -> list[int]:
    g = Xoshiro128ss(seed)
    out, word = [], 0
    for i in range(count):
        if i % 32 == 0:
            word = g.next_u32()
        out.append((word >> (31 - (i % 32))) & 1)
    return out


def permutation(seed: int, n: int) -> list[int]:
    g = Xoshiro128ss(seed)
    p = list(range(n))
    for i in range(n - 1, 0, -1):
        j = g.below(i + 1)
        p[i], p[j] = p[j], p[i]
    return p


WHITEN_SEED = 0x50585731
PERM_SEED = 0x50585031
DITHER_SEED = 0x50584431


def codeword(photo_id: str, version: int = 1) -> list[int]:
    head = (version << 64) | int(photo_id, 16)  # 68 bits
    crc = zlib.crc32((head << 4).to_bytes(9, "big"))
    word = (head << 32) | crc
    return [(word >> (99 - i)) & 1 for i in range(100)]


def payload() -> dict:
    w = prng_bits(WHITEN_SEED, 100)
    g = Xoshiro128ss(0x12345678)
    first = [g.next_u32() for _ in range(8)]
    perm = permutation(PERM_SEED, 32768)
    gd = Xoshiro128ss(DITHER_SEED)
    dither = [gd.next_u32() / 2**32 - 0.5 for _ in range(16)]
    ids = ["0123456789abcdef", "8000000000000001", "deadbeefcafef00d", "fffffffffffffffe"]
    cases = []
    for pid in ids:
        cw = codeword(pid)
        head = (1 << 64) | int(pid, 16)
        cases.append({
            "photo_id": pid,
            "crc32_hex": f"{zlib.crc32((head << 4).to_bytes(9, 'big')):08x}",
            "codeword": "".join(map(str, cw)),
            "whitened": "".join(str(a ^ b) for a, b in zip(cw, w)),
        })
    return {
        "doc": "PRNG = xoshiro128** seeded by splitmix32 (see packages/wm-core/src/prng.ts); CRC = zlib.crc32.",
        "xoshiro_seed_0x12345678_first8": first,
        "whiten_seed": WHITEN_SEED,
        "whitening_bits": "".join(map(str, w)),
        "perm_seed": PERM_SEED,
        "perm_first32": perm[:32],
        "perm_sum_first6400": int(sum(perm[:6400])),
        "perm_weighted_first6400": int(sum((i + 1) * v for i, v in enumerate(perm[:6400])) % 1_000_000_007),
        "dither_seed": DITHER_SEED,
        "dither_first16": dither,
        "cases": cases,
    }


# ----------------------------------------------------------------- dHash

def area_weights(n_in: int, n_out: int) -> np.ndarray:
    s = n_in / n_out
    m = np.zeros((n_out, n_in))
    for o in range(n_out):
        a, b = o * s, (o + 1) * s
        for i in range(int(np.floor(a)), min(n_in - 1, int(np.ceil(b)) - 1) + 1):
            w = min(b, i + 1) - max(a, i)
            if w > 0:
                m[o, i] = w / s
    return m


def dhash(rgba: np.ndarray) -> tuple[str, float]:
    rgb = rgba[..., :3].astype(np.float64)
    y = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
    h, w = y.shape
    small = area_weights(h, 8) @ y @ area_weights(w, 9).T
    bits = (small[:, :8] > small[:, 1:]).astype(int).flatten()
    margin = float(np.min(np.abs(small[:, :8] - small[:, 1:])))
    val = 0
    for b in bits:
        val = (val << 1) | int(b)
    return f"{val:016x}", margin


def dhash_vectors() -> dict:
    rng = np.random.default_rng(2026)
    cases = []
    sizes = [(9, 8), (18, 16), (37, 23), (61, 45), (100, 75), (13, 64)]
    for w, h in sizes:
        for attempt in range(50):
            yy, xx = np.mgrid[0:h, 0:w]
            base = 128 + 80 * np.sin(xx / (w / 3.1) + attempt) * np.cos(yy / (h / 2.3))
            img = np.stack([base + rng.normal(0, 25, (h, w)) for _ in range(3)], -1)
            img = np.clip(np.round(img), 0, 255).astype(np.uint8)
            rgba = np.concatenate([img, np.full((h, w, 1), 255, np.uint8)], -1)
            hx, margin = dhash(rgba)
            if margin > 1e-3:
                break
        cases.append({"width": w, "height": h, "rgba_b64": base64.b64encode(rgba.tobytes()).decode(), "dhash": hx})
    return {"doc": "dhash64 per CONTRACTS section 5 (area-average to 9x8 on Rec.601 luma).", "cases": cases}


def gain_vector() -> dict:
    """Slots of a marked photo after a global gain: c = step * (n + u + b/2), where
    step = gain * delta, u = the dither stream of DITHER_SEED, b = whitened codeword bit
    of slot s // 64. Expected: lattice-fit scores S(step) = mean cos(4 pi (c/step - u))
    at a few steps, and the refined peak of the TS gain search (same grid, same refinement)."""
    pid, delta, g = "0123456789abcdef", 14.0, 0.83
    step = delta * g
    n_mult, n_mod, n_off = 37, 61, 30
    perm_unused = None  # slot s uses its own dither u_s; the permutation only maps slot -> coefficient
    gd = Xoshiro128ss(DITHER_SEED)
    u = [gd.next_u32() / 2**32 - 0.5 for _ in range(6400)]
    cw = codeword(pid)
    w = prng_bits(WHITEN_SEED, 100)
    wc = [a ^ b for a, b in zip(cw, w)]
    c = np.array([step * (((s * n_mult) % n_mod) - n_off + u[s] + wc[s // 64] / 2) for s in range(6400)])
    uu = np.array(u)

    def score(st: float) -> float:
        return float(np.mean(np.cos(4 * np.pi * (c / st - uu))))

    steps = [step, step * 1.002, step * 1.01, delta, 12.0, 16.0, 20.0]
    # Reference refinement exactly as watermark.ts gainCandidates (coarse stride-2 grid, ±GAIN_SUPPRESS*4 fine steps).
    lo, hi, grid = np.log(7.0), np.log(34.0), 0.01
    n = round((hi - lo) / grid) + 1
    coarse = [float(np.mean(np.cos(4 * np.pi * (c[::2] / np.exp(lo + k * grid) - uu[::2])))) for k in range(n)]
    best = int(np.argmax(coarse))
    bs, bk = -1e9, 0
    for f in range(-12, 13):
        st = float(np.exp(lo + best * grid + f * (grid / 4)))
        sc = score(st)
        if sc > bs:
            bs, bk = sc, f
    refined = float(np.exp(lo + best * grid + bk * (grid / 4)))
    return {
        "doc": "Gain-search vector: slots c_s = step*(n_s + u_s + b_s/2), n_s = ((s*n_mult) mod n_mod) - n_off.",
        "photo_id": pid, "delta": delta, "gain": g, "effective_step": step,
        "n_mult": n_mult, "n_mod": n_mod, "n_off": n_off,
        "scores": [{"step": st, "score": score(st)} for st in steps],
        "expected_refined_peak": refined,
    }


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, data in [("transforms.json", transforms()), ("payload.json", payload()), ("dhash.json", dhash_vectors()), ("gain.json", gain_vector())]:
        (OUT / name).write_text(json.dumps(data, indent=1) + "\n")
        print("wrote", OUT / name)


if __name__ == "__main__":
    main()

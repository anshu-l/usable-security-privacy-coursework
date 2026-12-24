"""Aggregate harness outputs into out/report.csv, out/report.html, out/summary.json.

  .venv/bin/python -I py/report.py

Used by tests/test_gates.py (the pytest judge), which asserts the G2 gates.
"""

from __future__ import annotations

import csv
import html
import json
import re
import statistics
from pathlib import Path

HARNESS = Path(__file__).resolve().parents[1]
OUT = HARNESS / "out"
CONSTANTS = HARNESS.parent / "packages" / "wm-core" / "src" / "constants.ts"

# Attack -> treatment (PRD 14). "gate" rows must reach GATE_RECOVERY.
TREATMENT = {
    "none": "gate", "jpeg90": "gate", "jpeg80": "gate", "jpeg70": "gate", "jpeg60": "report", "jpeg50": "report",
    "resize2048": "gate", "resize1600": "gate", "resize1280": "gate", "resize1024": "report",
    "scale0.75": "report", "scale0.5": "report",
    "whatsapp": "G2", "whatsapp_hd": "report", "instagram": "report", "double_whatsapp": "report",
    "png": "report", "webp80": "report",
    "noise2": "report", "noise5": "report", "noise10": "report", "blur0.5": "report", "blur1.0": "report",
    "bright+10": "report", "bright-10": "report", "contrast+10": "report", "contrast-10": "report",
    "bright+20": "report", "bright-20": "report", "bright+30": "report", "bright-30": "report",
    "contrast+20": "report", "contrast-20": "report", "contrast+30": "report", "contrast-30": "report",
    "gamma0.8": "report", "gamma1.2": "report", "autocontrast": "report", "equalize": "report",
    "saturation+30": "report", "saturation-30": "report", "grayscale": "report",
    "insta_clarendon": "report", "insta_warm": "report", "insta_fade": "report",
    "screenshot": "report", "screenshot_ui": "report", "screenshot_chat": "report", "screenshot_whatsapp": "report",
    "crop5": "expected-fail", "crop10": "expected-fail",
    "rotate1": "expected-fail", "rotate5": "expected-fail", "flip": "expected-fail",
}
GATE_RECOVERY = 0.90
PSNR_FLOOR = 40.0
SSIM_FLOOR = 0.98
DHASH_TARGET = 0.99


def load(path: Path):
    return json.loads(path.read_text()) if path.exists() else None


def constant(name: str) -> str | None:
    m = re.search(rf"export const {name}[^=]*=\s*([^;]+);", CONSTANTS.read_text())
    return m.group(1).strip() if m else None


def default_scheme() -> str:
    v = constant("DEFAULT_SCHEME") or "'B'"
    return v.strip("'\"")


def pct(x: list[float], q: float) -> float | None:
    if not x:
        return None
    s = sorted(x)
    return s[min(len(s) - 1, max(0, int(round(q * (len(s) - 1)))))]


def scheme_stats(scheme: str) -> dict | None:
    man = load(OUT / "marked" / scheme / "manifest.json")
    res = load(OUT / "results" / scheme / "results.json")
    if not man or not res:
        return None
    recs = man["records"]
    ok = [r for r in recs if r["ok"]]
    stem = lambda f: f.rsplit(".", 1)[0]  # noqa: E731
    dh = {stem(r["file"]): r["dhash"] for r in ok}
    attacks: dict[str, dict] = {}
    rows = res["rows"]
    for at in sorted({r["attack"] for r in rows}, key=lambda a: list(TREATMENT).index(a) if a in TREATMENT else 99):
        sub = [r for r in rows if r["attack"] == at]
        bers = [r["berExpected"] for r in sub if r["berExpected"] is not None]
        dists = []
        for r in sub:
            ref = dh.get(stem(r["file"]))
            if ref and r["dhash"]:
                dists.append(bin(int(ref, 16) ^ int(r["dhash"], 16)).count("1"))
        attacks[at] = {
            "treatment": TREATMENT.get(at, "report"),
            "images": len(recs),
            "attacked_files": len(sub),
            "recovered": sum(r["idCorrect"] for r in sub),
            # Denominator = every held-out image: a "hard to protect" photo counts as a miss.
            "recovery": sum(r["idCorrect"] for r in sub) / max(1, len(recs)),
            "wrong_ids": sum(r["wrongId"] for r in sub),
            "ber_median": statistics.median(bers) if bers else None,
            "ber_p90": pct(bers, 0.9),
            "detect_ms_median": statistics.median(r["ms"] for r in sub) if sub else None,
            "dhash_dists": dists,
        }
    psnrs = [r["psnrCost"] for r in ok]
    ssims = [r["ssimCost"] for r in ok]
    rungs: dict[str, int] = {}
    for r in ok:
        rungs[str(r["rung"])] = rungs.get(str(r["rung"]), 0) + 1
    return {
        "scheme": scheme,
        "images": len(recs),
        "protected": len(ok),
        "failures": {k: sum(1 for r in recs if not r["ok"] and r.get("reason") == k) for k in ("too-small", "not-detectable", "quality-floor")},
        "psnr_min": min(psnrs) if psnrs else None,
        "psnr_p5": pct(psnrs, 0.05),
        "psnr_median": statistics.median(psnrs) if psnrs else None,
        "ssim_min": min(ssims) if ssims else None,
        "ssim_p5": pct(ssims, 0.05),
        "ssim_median": statistics.median(ssims) if ssims else None,
        "psnr_ok": sum(p >= PSNR_FLOOR for p in psnrs),
        "ssim_ok": sum(s >= SSIM_FLOOR for s in ssims),
        "rungs": rungs,
        "rounds_mean": statistics.mean(r["rounds"] for r in ok) if ok else None,
        "embed_ms_median": statistics.median(r["ms"] for r in recs),
        "attacks": attacks,
    }


def fp_stats() -> dict | None:
    res = load(OUT / "results" / "fp" / "results.json")
    if not res:
        return None
    out = {}
    for s in ("A", "B"):
        sub = [r for r in res["rows"] if r["scheme"] == s]
        out[s] = {
            "images": len(sub),
            "detections": sum(r["found"] for r in sub),
            "crc_passes": sum(len(r["crcPassRungs"]) for r in sub),
            "wrong_ids": sum(r["wrongId"] for r in sub),
        }
    return out


def dhash_tau(stats: dict) -> dict:
    """Smallest tau with >= 99% of WhatsApp-like copies within distance (all schemes pooled)."""
    dists = []
    for st in stats.values():
        if st and "whatsapp" in st["attacks"]:
            dists += st["attacks"]["whatsapp"]["dhash_dists"]
    if not dists:
        return {"tau": None}
    hist = {d: dists.count(d) for d in sorted(set(dists))}
    tau = next(t for t in range(65) if sum(d <= t for d in dists) / len(dists) >= DHASH_TARGET)
    return {"tau": tau, "n": len(dists), "within_tau": sum(d <= tau for d in dists) / len(dists), "histogram": hist,
            "max": max(dists), "median": statistics.median(dists)}


def decide(stats: dict) -> dict:
    """PRD 8: higher held-out WhatsApp-like recovery among schemes meeting the quality floor; tie -> A."""
    cands = {}
    for s, st in stats.items():
        if not st:
            continue
        meets = st["psnr_ok"] == st["protected"] and st["ssim_ok"] == st["protected"] and st["protected"] > 0
        cands[s] = {"whatsapp": st["attacks"].get("whatsapp", {}).get("recovery", 0.0), "meets_floor": meets}
    eligible = {s: c for s, c in cands.items() if c["meets_floor"]} or cands
    best = max(eligible.values(), key=lambda c: c["whatsapp"])["whatsapp"] if eligible else 0
    winners = sorted(s for s, c in eligible.items() if c["whatsapp"] == best)
    pick = "A" if "A" in winners else (winners[0] if winners else None)
    return {"candidates": cands, "pick": pick, "default_scheme_in_code": default_scheme()}


def build() -> dict:
    stats = {s: scheme_stats(s) for s in ("A", "B")}
    summary = {
        "schemes": stats,
        "fp": fp_stats(),
        "dhash": dhash_tau(stats),
        "decision": decide(stats),
        "timing": load(OUT / "timing.json"),
        "calibration": load(OUT / "calib" / "summary.json"),
        "gates": {"recovery": GATE_RECOVERY, "psnr": PSNR_FLOOR, "ssim": SSIM_FLOOR},
    }
    return summary


def write(summary: dict) -> None:
    OUT.mkdir(exist_ok=True)
    slim = json.loads(json.dumps(summary))
    for st in slim["schemes"].values():
        if st:
            for a in st["attacks"].values():
                a.pop("dhash_dists", None)
    (OUT / "summary.json").write_text(json.dumps(slim, indent=1))
    with open(OUT / "report.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["scheme", "attack", "treatment", "images", "recovered", "recovery", "wrong_ids", "ber_median", "ber_p90"])
        for s, st in slim["schemes"].items():
            if not st:
                continue
            for at, a in st["attacks"].items():
                w.writerow([s, at, a["treatment"], a["images"], a["recovered"], f"{a['recovery']:.4f}", a["wrong_ids"],
                            "" if a["ber_median"] is None else f"{a['ber_median']:.4f}",
                            "" if a["ber_p90"] is None else f"{a['ber_p90']:.4f}"])
    (OUT / "report.html").write_text(render_html(slim))


def fmt(v, d=3):
    if v is None:
        return "–"
    if isinstance(v, float):
        return f"{v:.{d}f}"
    return html.escape(str(v))


def render_html(s: dict) -> str:
    parts = ["<!doctype html><meta charset=utf-8><title>PixelProof harness report</title>",
             "<style>body{font:14px system-ui;margin:24px;max-width:1100px}table{border-collapse:collapse;margin:12px 0}"
             "td,th{border:1px solid #ccc;padding:4px 8px;text-align:right}th{background:#f3f3f3}td:first-child{text-align:left}"
             ".pass{background:#e6f4ea}.miss{background:#fff4d6}</style>",
             "<h1>PixelProof watermark harness</h1>",
             f"<p>Decision (PRD 8 rule): <b>{fmt(s['decision']['pick'])}</b>; DEFAULT_SCHEME in code: "
             f"<b>{fmt(s['decision']['default_scheme_in_code'])}</b>. dHash τ (99% of WhatsApp-like copies): "
             f"<b>{fmt(s['dhash'].get('tau'))}</b>.</p>"]
    schemes = [k for k, v in s["schemes"].items() if v]
    if schemes:
        attacks = list(s["schemes"][schemes[0]]["attacks"])
        parts.append("<h2>Recovery per attack (held-out)</h2><table><tr><th>attack</th><th>treatment</th>"
                     + "".join(f"<th>{x} recovery</th><th>{x} wrong</th><th>{x} BER med</th>" for x in schemes) + "</tr>")
        for at in attacks:
            row = f"<tr><td>{html.escape(at)}</td><td>{TREATMENT.get(at, 'report')}</td>"
            for x in schemes:
                a = s["schemes"][x]["attacks"].get(at)
                if not a:
                    row += "<td>–</td><td>–</td><td>–</td>"
                    continue
                gated = a["treatment"] in ("gate", "G2")
                cls = ("pass" if a["recovery"] >= GATE_RECOVERY else "miss") if gated else ""
                row += f"<td class={cls}>{a['recovery'] * 100:.1f}% ({a['recovered']}/{a['images']})</td><td>{a['wrong_ids']}</td><td>{fmt(a['ber_median'])}</td>"
            parts.append(row + "</tr>")
        parts.append("</table><h2>Quality (mark's own cost) and protect loop</h2><table><tr><th>scheme</th><th>protected</th>"
                     "<th>failures</th><th>PSNR min / p5 / med</th><th>SSIM min / p5 / med</th><th>rungs</th><th>rounds mean</th><th>embed ms med</th></tr>")
        for x in schemes:
            st = s["schemes"][x]
            parts.append(f"<tr><td>{x}</td><td>{st['protected']}/{st['images']}</td><td>{fmt(st['failures'])}</td>"
                         f"<td>{fmt(st['psnr_min'], 2)} / {fmt(st['psnr_p5'], 2)} / {fmt(st['psnr_median'], 2)}</td>"
                         f"<td>{fmt(st['ssim_min'], 4)} / {fmt(st['ssim_p5'], 4)} / {fmt(st['ssim_median'], 4)}</td>"
                         f"<td>{fmt(st['rungs'])}</td><td>{fmt(st['rounds_mean'], 2)}</td><td>{fmt(st['embed_ms_median'], 0)}</td></tr>")
        parts.append("</table>")
    if s.get("fp"):
        parts.append("<h2>False positives (synthetic unmarked set)</h2><table><tr><th>scheme</th><th>images</th><th>detections</th><th>CRC passes</th><th>wrong IDs</th></tr>")
        for x, v in s["fp"].items():
            parts.append(f"<tr><td>{x}</td><td>{v['images']}</td><td>{v['detections']}</td><td>{v['crc_passes']}</td><td>{v['wrong_ids']}</td></tr>")
        parts.append("</table>")
    parts.append(f"<h2>dHash</h2><pre>{html.escape(json.dumps(s['dhash'], indent=1))}</pre>")
    parts.append(f"<h2>Timing</h2><pre>{html.escape(json.dumps(s['timing'], indent=1))}</pre>")
    if s.get("calibration"):
        parts.append("<h2>Calibration (tuning set, fixed rungs)</h2><table><tr>" + "".join(
            f"<th>{k}</th>" for k in ("scheme", "rung", "psnr_med", "psnr_min", "ssim_min", "whatsapp", "jpeg70", "resize1280")) + "</tr>")
        for r in s["calibration"]:
            parts.append("<tr>" + "".join(f"<td>{fmt(r[k])}</td>" for k in ("scheme", "rung", "psnr_med", "psnr_min", "ssim_min", "whatsapp", "jpeg70", "resize1280")) + "</tr>")
        parts.append("</table>")
    return "\n".join(parts)


if __name__ == "__main__":
    summ = build()
    write(summ)
    print(json.dumps({k: summ[k] for k in ("decision", "fp", "dhash")}, indent=1))
    for sname, st in summ["schemes"].items():
        if st:
            print(sname, {a: round(v["recovery"], 3) for a, v in st["attacks"].items()})

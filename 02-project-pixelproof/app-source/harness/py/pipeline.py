"""Orchestrates the harness: Node runner (wm-core) <-> Python attacks.

  .venv/bin/python -I py/pipeline.py calib  [--schemes A,B] [--ladderA ..] [--ladderB ..] [--rungs 0-7]
  .venv/bin/python -I py/pipeline.py eval   [--schemes A,B] [--split heldout]
  .venv/bin/python -I py/pipeline.py fp     [--count 5200]
  .venv/bin/python -I py/pipeline.py timing

All outputs land in harness/out/ (gitignored).
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import statistics
import subprocess
import sys
from pathlib import Path

HARNESS = Path(__file__).resolve().parents[1]
OUT = HARNESS / "out"
PY = sys.executable
JOBS = str(max(1, (os.cpu_count() or 2) - 2))
TSX = [str(HARNESS / "node_modules" / ".bin" / "tsx"), str(HARNESS / "src" / "runner.ts")]

CALIB_ATTACKS = "whatsapp,jpeg70,resize1280"


def run(cmd: list[str]) -> None:
    print("+", " ".join(cmd), flush=True)
    subprocess.run(cmd, check=True, cwd=HARNESS)


def node(*args: str) -> None:
    run(TSX + list(args))


def attacks(src: Path, dst: Path, only: str = "") -> None:
    cmd = [PY, "-I", str(HARNESS / "py" / "attacks.py"), "--in", str(src), "--out", str(dst)]
    if only:
        cmd += ["--only", only]
    run(cmd)


def ladder_args(a: argparse.Namespace) -> list[str]:
    out = []
    if a.ladderA:
        out += ["--ladderA", a.ladderA]
    if a.ladderB:
        out += ["--ladderB", a.ladderB]
    return out


def summarize_calib(root: Path) -> list[dict]:
    rows = []
    for sdir in sorted(p for p in (root / "results").iterdir() if p.is_dir()):
        for rdir in sorted((p for p in sdir.iterdir() if p.is_dir()), key=lambda p: int(p.name[4:])):
            man = json.loads((root / "marked" / sdir.name / rdir.name / "manifest.json").read_text())
            res = json.loads((rdir / "results.json").read_text())["rows"]
            recs = [r for r in man["records"] if r["ok"]]
            row = {
                "scheme": sdir.name, "rung": int(rdir.name[4:]), "n": len(man["records"]),
                "psnr_med": statistics.median(r["psnrCost"] for r in recs),
                "psnr_min": min(r["psnrCost"] for r in recs),
                "ssim_med": statistics.median(r["ssimCost"] for r in recs),
                "ssim_min": min(r["ssimCost"] for r in recs),
                "psnr_ok_frac": sum(r["psnrCost"] >= 40 for r in recs) / len(recs),
            }
            for at in CALIB_ATTACKS.split(","):
                sub = [r for r in res if r["attack"] == at]
                row[at] = sum(r["idCorrect"] for r in sub) / max(1, len(man["records"]))
                bers = [r["berExpected"] for r in sub if r["berExpected"] is not None]
                row[at + "_ber_med"] = statistics.median(bers) if bers else None
                row[at + "_wrong"] = sum(r["wrongId"] for r in sub)
            rows.append(row)
    return rows


def cmd_calib(a: argparse.Namespace) -> None:
    root = OUT / "calib"
    lo, hi = (int(x) for x in a.rungs.split("-"))
    for s in a.schemes.split(","):
        for rung in range(lo, hi + 1):
            marked = root / "marked" / s / f"rung{rung}"
            attacked = root / "attacked" / s / f"rung{rung}"
            results = root / "results" / s / f"rung{rung}"
            node("embed", "--scheme", s, "--split", "tuning", "--rung", str(rung), "--out", str(marked), "--jobs", JOBS, *ladder_args(a))
            attacks(marked, attacked, CALIB_ATTACKS)
            node("detect", "--scheme", s, "--root", str(attacked), "--manifest", str(marked / "manifest.json"),
                 "--out", str(results), "--jobs", JOBS, *ladder_args(a))
            shutil.rmtree(attacked, ignore_errors=True)
            for f in marked.glob("*.jpg"):
                f.unlink()
    rows = summarize_calib(root)
    (root / "summary.json").write_text(json.dumps(rows, indent=1))
    print_table(rows)


def print_table(rows: list[dict]) -> None:
    keys = ["scheme", "rung", "psnr_med", "psnr_min", "psnr_ok_frac", "ssim_med", "ssim_min", "whatsapp", "whatsapp_ber_med",
            "jpeg70", "resize1280", "whatsapp_wrong"]
    print("\t".join(keys))
    for r in rows:
        print("\t".join(f"{r[k]:.4f}" if isinstance(r[k], float) else str(r[k]) for k in keys))


def cmd_eval(a: argparse.Namespace) -> None:
    for s in a.schemes.split(","):
        marked = OUT / "marked" / s
        attacked = OUT / "attacked" / s
        results = OUT / "results" / s
        if not a.skip_embed:
            shutil.rmtree(marked, ignore_errors=True)
            node("embed", "--scheme", s, "--split", a.split, "--protect", "--out", str(marked), "--jobs", JOBS)
        shutil.rmtree(attacked, ignore_errors=True)
        attacks(marked, attacked)
        node("detect", "--scheme", s, "--root", str(attacked), "--manifest", str(marked / "manifest.json"),
             "--out", str(results), "--jobs", JOBS)
        if not a.keep:
            shutil.rmtree(attacked, ignore_errors=True)


# Every non-geometric attack (geometric ones are 0% at every rung).
MATRIX_ATTACKS = ("none,jpeg90,jpeg80,jpeg70,jpeg60,jpeg50,resize2048,resize1600,resize1280,resize1024,scale0.75,scale0.5,"
                  "whatsapp,whatsapp_hd,instagram,double_whatsapp,png,webp80,noise2,noise5,noise10,blur0.5,blur1.0,"
                  "bright+10,bright-10,contrast+10,contrast-10")


def cmd_matrix(a: argparse.Namespace) -> None:
    """Every image at every rung, with protect()'s verify outcome per rung, so
    acceptance policies (VERIFY_MAX_BER, margins, fallback rules) can be
    replayed offline exactly (embed is deterministic)."""
    for split in a.splits.split(","):
        for s in a.schemes.split(","):
            for rung in range(int(a.rungs)):
                root = OUT / "matrix" / split / s / f"rung{rung}"
                marked, attacked, results = root / "marked", root / "attacked", root / "results"
                if not (marked / "manifest.json").exists():
                    node("embed", "--scheme", s, "--split", split, "--rung", str(rung), "--verify", "--out", str(marked), "--jobs", JOBS)
                if a.embed_only:
                    continue
                attacks(marked, attacked, a.attacks or MATRIX_ATTACKS)
                node("detect", "--scheme", s, "--root", str(attacked), "--manifest", str(marked / "manifest.json"),
                     "--out", str(results), "--jobs", JOBS)
                shutil.rmtree(attacked, ignore_errors=True)


def cmd_fp(a: argparse.Namespace) -> None:
    fp_dir = HARNESS / "data" / "fp"
    run([PY, "-I", str(HARNESS / "py" / "fp_set.py"), "--count", str(a.count), "--out", str(fp_dir)])
    node("fp", "--in", str(fp_dir), "--out", str(OUT / "results" / "fp"), "--jobs", JOBS)


def cmd_timing(_: argparse.Namespace) -> None:
    node("timing", "--out", str(OUT / "timing.json"))


def main() -> None:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("calib")
    c.add_argument("--schemes", default="A,B")
    c.add_argument("--rungs", default="0-7")
    c.add_argument("--ladderA", default="")
    c.add_argument("--ladderB", default="")
    c.add_argument("--summary-only", action="store_true")
    e = sub.add_parser("eval")
    e.add_argument("--schemes", default="A,B")
    e.add_argument("--split", default="heldout")
    e.add_argument("--skip-embed", action="store_true")
    e.add_argument("--keep", action="store_true")
    f = sub.add_parser("fp")
    f.add_argument("--count", type=int, default=5200)
    sub.add_parser("timing")
    m = sub.add_parser("matrix")
    m.add_argument("--splits", default="tuning,heldout")
    m.add_argument("--schemes", default="B")
    m.add_argument("--rungs", default="4")
    m.add_argument("--attacks", default="")
    m.add_argument("--embed-only", action="store_true")
    a = ap.parse_args()
    if a.cmd == "calib" and a.summary_only:
        rows = summarize_calib(OUT / "calib")
        (OUT / "calib" / "summary.json").write_text(json.dumps(rows, indent=1))
        print_table(rows)
        return
    {"calib": cmd_calib, "eval": cmd_eval, "fp": cmd_fp, "timing": cmd_timing, "matrix": cmd_matrix}[a.cmd](a)


if __name__ == "__main__":
    main()

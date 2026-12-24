"""pytest judge for the watermark harness (PRD 14, gate G2).

Reads harness/out/ produced by `py/pipeline.py eval|fp|timing`, writes
out/report.csv, out/report.html and out/summary.json, then asserts the gates
for the shipped scheme (DEFAULT_SCHEME in packages/wm-core/src/constants.ts).
Run: .venv/bin/python -m pytest tests -q
"""

from __future__ import annotations

import pytest

import report

SUMMARY = report.build()
report.write(SUMMARY)
SHIPPED = report.default_scheme()
ST = SUMMARY["schemes"].get(SHIPPED)

pytestmark = pytest.mark.skipif(ST is None, reason="no harness results in out/ - run py/pipeline.py eval first")


def test_g2_whatsapp_recovery_heldout():
    rec = ST["attacks"]["whatsapp"]["recovery"]
    assert rec >= report.GATE_RECOVERY, f"{SHIPPED}: WhatsApp-like recovery {rec:.3f} < {report.GATE_RECOVERY}"


@pytest.mark.parametrize("attack", [a for a, t in report.TREATMENT.items() if t == "gate"])
def test_gated_attacks(attack):
    a = ST["attacks"][attack]
    assert a["recovery"] >= report.GATE_RECOVERY, f"{SHIPPED} {attack}: {a['recovery']:.3f}"


def test_no_wrong_ids_under_any_attack():
    for s, st in SUMMARY["schemes"].items():
        if st:
            bad = {a: v["wrong_ids"] for a, v in st["attacks"].items() if v["wrong_ids"]}
            assert not bad, f"scheme {s} wrong IDs: {bad}"


def test_false_positives_zero_on_5000_unmarked():
    fp = SUMMARY["fp"]
    assert fp is not None, "run py/pipeline.py fp"
    for s, v in fp.items():
        assert v["images"] >= 5000, f"{s}: only {v['images']} unmarked images"
        assert v["detections"] == 0 and v["crc_passes"] == 0 and v["wrong_ids"] == 0, f"{s}: {v}"


def test_quality_floor_psnr():
    assert ST["psnr_ok"] == ST["protected"], f"{SHIPPED}: PSNR min {ST['psnr_min']:.2f}"


def test_quality_floor_ssim():
    assert ST["ssim_ok"] == ST["protected"], f"{SHIPPED}: {ST['protected'] - ST['ssim_ok']} images below SSIM 0.98 (min {ST['ssim_min']:.4f})"


def test_shipped_scheme_follows_prd_rule():
    assert SUMMARY["decision"]["pick"] == SHIPPED, SUMMARY["decision"]

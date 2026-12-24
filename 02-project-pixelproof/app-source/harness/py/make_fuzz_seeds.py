"""Real-format seeds for src/fuzz-meta.ts: JPEG / PNG / WebP with EXIF (Make, Model,
Orientation, GPS) written by Pillow from a corpus photo into out/exp/fuzz/.

  .venv/bin/python -I py/make_fuzz_seeds.py
"""

from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
out = HERE.parent / "out" / "exp" / "fuzz"
out.mkdir(parents=True, exist_ok=True)
src = next(sorted((HERE.parent / "data" / "corpus").glob("kodak_01.*")).__iter__())
im = Image.open(src).convert("RGB").resize((600, 400))
ex = Image.Exif()
ex[0x010F], ex[0x0110], ex[0x0112] = "Google", "Pixel 8", 6
gps = ex.get_ifd(0x8825)
gps[1], gps[2], gps[3], gps[4] = "N", (12.0, 30.0, 15.0), "E", (77.0, 1.0, 2.0)
im.save(out / "a.jpg", quality=85, exif=ex)
im.save(out / "b.png", exif=ex)
im.save(out / "c.webp", quality=80, exif=ex)
print("seeds in", out)

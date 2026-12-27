"""Rebuild the reduced Swiss Alps elevation grid used by Expedition.

Run: uv run --with pillow python scripts/build-alpine-relief.py
"""

from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
import struct
from urllib.request import urlopen

from PIL import Image


def tile(key):
    x, y = key
    with urlopen(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/{x}/{y}.png", timeout=15) as result:
        image = Image.open(BytesIO(result.read())).convert("RGB")
    height = Image.new("F", image.size)
    height.putdata([r * 256 + g + b / 256 - 32768 for r, g, b in image.getdata()])
    return x, y, height


def main():
    region = Image.new("F", (768, 768))
    with ThreadPoolExecutor(max_workers=4) as pool:
        for x, y, height in pool.map(tile, [(x, y) for y in range(1445, 1448) for x in range(2137, 2140)]):
            region.paste(height, ((x - 2137) * 256, (y - 1445) * 256))
    grid = region.resize((129, 129), Image.Resampling.BILINEAR)
    values = [max(0, min(65535, round(value))) for value in grid.getdata()]
    output = Path(__file__).resolve().parents[1] / "public/game/alpine-relief.bin"
    output.write_bytes(struct.pack(f"<{len(values)}H", *values))
    print(f"{output.name}: {output.stat().st_size} bytes, elevation {min(values)}–{max(values)} m")


if __name__ == "__main__":
    main()

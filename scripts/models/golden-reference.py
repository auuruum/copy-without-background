# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = [
#   "rembg==2.0.91",
#   "onnxruntime==1.23.2",
#   "numpy>=2,<3",
#   "pillow>=11",
# ]
# ///
"""Generate the golden-test fixtures and their rembg reference masks.

Usage:
    uv run scripts/models/golden-reference.py

Fixtures are drawn procedurally here (seeded, so no third-party image licenses) and
written to tests/golden/fixtures/. Reference masks come from the rembg reference
implementation with the fp32 ISNet model (`only_mask=True`, no post-processing) and are
written to tests/golden/reference/. Only `figure` gets sensor-like noise; noise
doesn't compress, and the committed fixtures should stay small. Both are committed; the TypeScript golden test
compares its own pipeline against them.
"""

from __future__ import annotations

import math
import os
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "tests/golden/fixtures"
REFERENCE = ROOT / "tests/golden/reference"


def gradient(w: int, h: int, top: tuple[int, int, int], bottom: tuple[int, int, int]) -> Image.Image:
    t = np.linspace(0, 1, h)[:, None, None]
    arr = np.array(top) * (1 - t) + np.array(bottom) * t
    return Image.fromarray(np.broadcast_to(arr, (h, w, 3)).astype(np.uint8))


def noisy(img: Image.Image, rng: np.random.Generator, amount: float) -> Image.Image:
    arr = np.asarray(img).astype(np.float32)
    arr += rng.normal(0, amount, arr.shape)
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))


def shaded_ellipse(img: Image.Image, box: tuple[int, int, int, int], color: tuple[int, int, int]) -> None:
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    yy, xx = np.mgrid[0:h, 0:w]
    nx, ny = (xx - w / 2) / (w / 2), (yy - h / 2) / (h / 2)
    inside = nx**2 + ny**2 <= 1
    light = np.clip(1.15 - 0.6 * np.hypot(nx + 0.35, ny + 0.35), 0.25, 1.1)
    rgb = np.clip(np.array(color)[None, None, :] * light[..., None], 0, 255).astype(np.uint8)
    patch = Image.fromarray(rgb)
    mask = Image.fromarray((inside * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1))
    img.paste(patch, (x0, y0), mask)


def ball(rng: np.random.Generator) -> Image.Image:
    img = gradient(640, 480, (225, 232, 240), (150, 160, 175))
    shadow = Image.new("L", img.size, 0)
    ImageDraw.Draw(shadow).ellipse((210, 380, 470, 430), fill=120)
    img.paste((60, 60, 70), (0, 0), shadow.filter(ImageFilter.GaussianBlur(12)))
    shaded_ellipse(img, (200, 120, 460, 380), (220, 60, 50))
    return img


def mug(rng: np.random.Generator) -> Image.Image:
    img = gradient(480, 720, (245, 222, 200), (230, 200, 170))
    d = ImageDraw.Draw(img)
    d.ellipse((290, 300, 420, 470), outline=(40, 90, 160), width=22)
    d.rounded_rectangle((100, 250, 340, 560), radius=30, fill=(40, 90, 160))
    d.ellipse((100, 230, 340, 280), fill=(30, 70, 130))
    d.rectangle((130, 300, 150, 520), fill=(80, 130, 200))
    return img


def star(rng: np.random.Generator) -> Image.Image:
    img = Image.new("RGB", (1000, 750), (240, 240, 240))
    d = ImageDraw.Draw(img)
    for i in range(-750, 1000, 40):
        d.line((i, 0, i + 750, 750), fill=(200, 215, 230), width=14)
    cx, cy, r1, r2 = 500, 380, 300, 125
    pts = [
        (cx + (r1 if k % 2 == 0 else r2) * math.sin(k * math.pi / 5), cy - (r1 if k % 2 == 0 else r2) * math.cos(k * math.pi / 5))
        for k in range(10)
    ]
    d.polygon(pts, fill=(250, 190, 30), outline=(150, 100, 0), width=6)
    return img


def figure(rng: np.random.Generator) -> Image.Image:
    img = gradient(333, 500, (120, 180, 235), (210, 235, 250))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((96, 210, 238, 470), radius=45, fill=(70, 140, 80))
    d.ellipse((121, 90, 211, 190), fill=(230, 185, 150))
    d.pieslice((116, 80, 216, 170), 180, 360, fill=(70, 45, 30))
    d.rectangle((150, 185, 182, 215), fill=(220, 175, 140))
    return noisy(img, rng, 4)


def table(rng: np.random.Generator) -> Image.Image:
    img = gradient(1600, 900, (236, 236, 230), (236, 236, 230))
    d = ImageDraw.Draw(img)
    d.rectangle((0, 560, 1600, 900), fill=(150, 110, 75))
    d.polygon([(360, 330), (560, 260), (760, 330), (560, 400)], fill=(200, 70, 90))
    d.polygon([(360, 330), (560, 400), (560, 640), (360, 570)], fill=(160, 50, 70))
    d.polygon([(560, 400), (760, 330), (760, 570), (560, 640)], fill=(120, 35, 55))
    shaded_ellipse(img, (1000, 300, 1250, 620), (60, 170, 150))
    return img


def main() -> None:
    FIXTURES.mkdir(parents=True, exist_ok=True)
    REFERENCE.mkdir(parents=True, exist_ok=True)
    os.environ.setdefault("U2NET_HOME", str(ROOT / ".cache/models"))  # reuses the verified fp32 model
    from rembg import new_session, remove

    session = new_session("isnet-general-use")
    for i, make in enumerate([ball, mug, star, figure, table]):
        img = make(np.random.default_rng(i))
        name = f"{make.__name__}-{img.width}x{img.height}"
        img.save(FIXTURES / f"{name}.png", optimize=True)
        mask = remove(img, session=session, only_mask=True)
        mask.save(REFERENCE / f"{name}.png", optimize=True)
        print(f"{name}: mask mean {np.asarray(mask).mean() / 255:.3f}")


if __name__ == "__main__":
    main()

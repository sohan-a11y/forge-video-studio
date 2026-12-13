#!/usr/bin/env python3
"""
Agent 6 — Automated Visual QA Contact Sheet Generator
Extracts 9 critical frames across all 6 documentary acts from out/geo-city-reel.mp4
and builds an annotated 3x3 contact sheet (out/qa-contact-sheet.png) for visual audit.
"""

import subprocess
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "out"
VIDEO = OUT / "geo-city-reel.mp4"
SHEET = OUT / "qa-contact-sheet.png"

STAMPS = [
    (1.2, "01 · TITLE & SKYLINE"),
    (3.8, "02 · PHOTO CARD #1"),
    (7.5, "03 · GSI VALLEY DEM"),
    (11.8, "04 · GINZA +12m VIADUCT"),
    (14.5, "05 · PHOTO CARD #2"),
    (17.8, "06 · X-RAY SUBTERRANEAN"),
    (19.8, "07 · PHOTO CARD #3 (-35m)"),
    (23.5, "08 · 5-TIER STACK PULLBACK"),
    (26.8, "09 · DATA CREDITS"),
]


def main():
    if not VIDEO.exists():
        raise FileNotFoundError(f"Missing video: {VIDEO}")

    tile_w, tile_h = 360, 640
    sheet = Image.new("RGB", (tile_w * 3, tile_h * 3), (6, 10, 18))
    draw = ImageDraw.Draw(sheet)

    for idx, (sec, label) in enumerate(STAMPS):
        tmp = OUT / f"_qa_{idx}.png"
        subprocess.run([
            "ffmpeg", "-y", "-ss", str(sec), "-i", str(VIDEO),
            "-frames:v", "1", "-vf", f"scale={tile_w}:{tile_h}",
            str(tmp),
        ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        im = Image.open(tmp).convert("RGB")
        col = idx % 3
        row = idx // 3
        ox, oy = col * tile_w, row * tile_h
        sheet.paste(im, (ox, oy))
        draw.rectangle([(ox, oy), (ox + tile_w, oy + 28)], fill=(4, 8, 16))
        draw.text((ox + 10, oy + 8), f"{label} ({sec:.1f}s)", fill=(251, 191, 36))
        draw.rectangle([(ox, oy), (ox + tile_w - 1, oy + tile_h - 1)], outline=(56, 189, 248), width=1)
        tmp.unlink(missing_ok=True)

    sheet.save(SHEET, "PNG")
    print(f"[QA] Saved 3x3 Visual QA Contact Sheet -> {SHEET} ({SHEET.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()

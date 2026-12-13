#!/usr/bin/env python3
"""Generates neural voiceovers (edge-tts with espeak-ng fallback), mixes subtle ambient pads,
and generates a crisp editorial cross-section graphic for GeoCityReel."""
import asyncio
import os
import subprocess
from PIL import Image, ImageDraw

os.makedirs("public/audio", exist_ok=True)
os.makedirs("public/photos", exist_ok=True)

ANIME_SCRIPT = (
    "Real 3D anime rendering starts with a rigged VRM character. "
    "MToon cel-shading and spring bones stay rock solid on every cut. "
    "Rhubarb lip-sync drives exact anime mouth shapes from voice audio. "
    "Stepped twelve frames per second animation locks authentic hand-drawn timing. "
    "Rendered offline in Remotion, zero flicker and pure code control."
)

GEO_SCRIPT = (
    "Shibuya sits inside a natural basin ringed by steep Tokyo plateaus. "
    "Glowing Three J S corridors trace high speed underground rail lines cutting through bedrock. "
    "Rendered frame by frame in Remotion with synced neural voiceover."
)

async def synth_edge(text: str, voice: str, mp3_path: str):
    import edge_tts
    comm = edge_tts.Communicate(text, voice=voice, rate="+8%")
    await comm.save(mp3_path)

def make_voice_wav(text: str, voice: str, speech_wav: str, mixed_wav: str, freq_hz: int):
    mp3_tmp = speech_wav.replace(".wav", ".mp3")
    try:
        asyncio.run(synth_edge(text, voice, mp3_tmp))
        subprocess.run(
            ["ffmpeg", "-y", "-i", mp3_tmp, "-ar", "24000", "-ac", "1", speech_wav],
            check=True,
        )
    except Exception as exc:
        print(f"edge-tts failed ({exc}), falling back to espeak-ng")
        subprocess.run(["espeak-ng", "-w", speech_wav, "-s", "165", text], check=True)

    # Mix subtle atmospheric synth pad under crisp speech, padded/trimmed to 15.0s
    pad_expr = (
        f"0.055*sin(2*PI*{freq_hz}*t)+0.035*sin(2*PI*{freq_hz*1.5}*t)"
        f"+0.025*sin(2*PI*{freq_hz*2}*t)"
    )
    subprocess.run(
        [
            "ffmpeg", "-y",
            "-i", speech_wav,
            "-f", "lavfi", "-t", "15",
            "-i", f"aevalsrc={pad_expr}:s=24000",
            "-filter_complex",
            "[0:a]apad=whole_dur=15,volume=1.15[v];"
            "[1:a]lowpass=f=650,afade=t=in:st=0:d=1.2,afade=t=out:st=13.5:d=1.5[bg];"
            "[v][bg]amix=inputs=2:duration=first:dropout_transition=2,alimiter=limit=0.95[out]",
            "-map", "[out]", "-ar", "24000", "-ac", "1", "-t", "15",
            mixed_wav,
        ],
        check=True,
    )

def make_editorial_card(out_png: str):
    w, h = 860, 480
    img = Image.new("RGB", (w, h), (9, 15, 29))
    draw = ImageDraw.Draw(img)

    # Subtle grid
    for x in range(0, w, 40):
        draw.line([(x, 0), (x, h)], fill=(18, 30, 54), width=1)
    for y in range(0, h, 40):
        draw.line([(0, y), (w, y)], fill=(18, 30, 54), width=1)

    # Valley elevation curve (Shibuya basin profile)
    valley_pts = [
        (0, 155), (120, 165), (240, 210), (360, 275),
        (430, 290), (510, 272), (630, 200), (740, 160), (860, 150)
    ]
    poly = valley_pts + [(w, h), (0, h)]
    draw.polygon(poly, fill=(16, 28, 48))
    draw.line(valley_pts, fill=(56, 189, 248), width=5)

    # Stylized skyscraper silhouettes along rim & valley
    towers = [
        (60, 80, 42), (120, 95, 36), (345, 195, 34), (395, 175, 44),
        (455, 205, 32), (670, 90, 46), (735, 70, 38)
    ]
    for tx, ty, tw in towers:
        draw.rectangle([tx, ty, tx + tw, 290], fill=(30, 46, 74), outline=(71, 85, 105), width=2)

    # 4 Underground subway tunnel tiers
    tunnels = [
        (330, (56, 189, 248), "B2F  GINZA / SURFACE"),
        (372, (245, 158, 11), "B3F  HANZOMON LINE"),
        (414, (192, 132, 252), "B5F  FUKUTOSHIN DEEP TUNNEL (-35m)"),
    ]
    for ty, col, label in tunnels:
        draw.line([(60, ty), (800, ty)], fill=col, width=7)
        draw.ellipse([416, ty - 11, 438, ty + 11], fill=(248, 250, 252), outline=col, width=4)
        draw.text((76, ty - 24), label, fill=col)

    draw.text((34, 24), "TOKYO SHIBUYA BASIN  ·  ELEVATION & SUBWAY CUTAWAY", fill=(226, 232, 240))
    img.save(out_png)

if __name__ == "__main__":
    make_voice_wav(
        ANIME_SCRIPT, "en-US-AriaNeural",
        "public/audio/narration_speech.wav", "public/audio/narration.wav", 110
    )
    make_voice_wav(
        GEO_SCRIPT, "en-US-AndrewNeural",
        "public/audio/geo_speech.wav", "public/audio/geo-narration.wav", 82
    )
    make_editorial_card("public/photos/city-card-1.png")
    print("Generated speech, mixed audio, and editorial photo card.")

#!/usr/bin/env python3
"""
Agent 3 — Documentary Voiceover, Exact Word-Level Timestamps & Procedural Vox-Style Score
Generates:
  - public/audio/geo_doc_master.mp3 (28.0s broadcast-mastered narration + musical score + foley)
  - src/scenes/geo-subtitles.json   (word-level synced caption cues for Remotion)
"""

import asyncio
import json
import math
import subprocess
import wave
from pathlib import Path

import edge_tts
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
AUDIO_DIR = ROOT / "public" / "audio"
SCENES_DIR = ROOT / "src" / "scenes"
AUDIO_DIR.mkdir(parents=True, exist_ok=True)
SCENES_DIR.mkdir(parents=True, exist_ok=True)

FPS = 24
TOTAL_SECONDS = 28.0
SR = 48000

# Timed documentary narration beats (aligned cleanly to the 6 visual acts)
NARRATION_SEGMENTS = [
    (
        0.55,
        "Shibuya is one of the busiest transit hubs on Earth. Yet its oldest subway doesn't run underground—it flies right through the third floor of a skyscraper.",
    ),
    (
        6.10,
        "The secret is carved into the terrain. Shibuya literally means bitter valley, sitting twenty meters below two steep Tokyo plateaus.",
    ),
    (
        11.40,
        "When engineers built the Ginza Line in nineteen thirty-eight, tunneling down was too steep. So they kept the tracks level—bursting straight out of the hillside into the sky.",
    ),
    (
        17.10,
        "Decades later, newer lines had nowhere left to go but down. Beneath the valley floor, the Hanzomon and Fukutoshin lines plunge thirty-five meters underground.",
    ),
    (
        22.50,
        "From elevated steel viaducts to deep concrete caverns, Shibuya is a vertical city sculpted by geography.",
    ),
]

VOICES = [
    "en-US-AndrewMultilingualNeural",
    "en-GB-RyanNeural",
    "en-US-ChristopherNeural",
    "en-US-GuyNeural",
]


async def synth_segment(text: str, out_mp3: Path):
    last_err = None
    for voice in VOICES:
        try:
            comm = edge_tts.Communicate(text, voice=voice, rate="+4%", pitch="-1Hz")
            words = []
            audio_chunks = bytearray()
            async for chunk in comm.stream():
                if chunk["type"] == "audio":
                    audio_chunks.extend(chunk["data"])
                elif chunk["type"] == "WordBoundary":
                    start_s = chunk["offset"] / 10_000_000.0
                    dur_s = chunk["duration"] / 10_000_000.0
                    words.append({
                        "word": chunk["text"],
                        "start": start_s,
                        "end": start_s + max(0.08, dur_s),
                    })
            if len(audio_chunks) > 500:
                out_mp3.write_bytes(bytes(audio_chunks))
                return words, voice
        except Exception as exc:
            last_err = exc
            print(f"[TTS] Voice {voice} failed: {exc}")
    raise RuntimeError(f"All Edge TTS voices failed: {last_err}")


def probe_duration(path: Path) -> float:
    out = subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1", str(path),
    ]).decode("utf-8").strip()
    return float(out)


def decode_wav_mono(path: Path) -> np.ndarray:
    raw = subprocess.check_output([
        "ffmpeg", "-y", "-i", str(path), "-ac", "1", "-ar", str(SR),
        "-f", "f32le", "-",
    ], stderr=subprocess.DEVNULL)
    return np.frombuffer(raw, dtype=np.float32)


def group_word_cues(all_words):
    """Group exact word boundaries into crisp 3-5 word documentary subtitle lines."""
    cues = []
    buf = []
    for w in all_words:
        buf.append(w)
        ends_sentence = w["word"].rstrip().endswith((".", ",", "—", "!", "?"))
        if len(buf) >= 4 or (len(buf) >= 3 and ends_sentence):
            cues.append({
                "startFrame": max(0, int(round(buf[0]["start"] * FPS))),
                "endFrame": min(int(TOTAL_SECONDS * FPS) - 1, int(round((buf[-1]["end"] + 0.14) * FPS))),
                "text": " ".join(x["word"] for x in buf),
                "words": [
                    {
                        "text": x["word"],
                        "startFrame": int(round(x["start"] * FPS)),
                        "endFrame": int(round(x["end"] * FPS)),
                    }
                    for x in buf
                ],
            })
            buf = []
    if buf:
        cues.append({
            "startFrame": max(0, int(round(buf[0]["start"] * FPS))),
            "endFrame": min(int(TOTAL_SECONDS * FPS) - 1, int(round((buf[-1]["end"] + 0.18) * FPS))),
            "text": " ".join(x["word"] for x in buf),
            "words": [
                {
                    "text": x["word"],
                    "startFrame": int(round(x["start"] * FPS)),
                    "endFrame": int(round(x["end"] * FPS)),
                }
                for x in buf
            ],
        })
    # Ensure non-overlapping clean transitions
    for i in range(len(cues) - 1):
        if cues[i]["endFrame"] >= cues[i + 1]["startFrame"]:
            cues[i]["endFrame"] = max(cues[i]["startFrame"] + 2, cues[i + 1]["startFrame"] - 1)
    return cues


def synth_documentary_score(total_sec: float) -> np.ndarray:
    """
    Synthesize a rich Vox/Johnny-Harris-style investigative documentary score (stereo float32):
      - Warm minor-9th atmospheric synth pad (Cm9 -> Abmaj7 -> Ebmaj7 -> G7sus4)
      - Muted wooden marimba/kalimba 108 BPM eighth-note ostinato
      - Deep cinema sub-bass pulses on act downbeats
      - Filtered air whooshes on camera act transitions + crisp elevation pings
    """
    n = int(total_sec * SR)
    t = np.arange(n, dtype=np.float64) / SR
    left = np.zeros(n, dtype=np.float64)
    right = np.zeros(n, dtype=np.float64)

    # 1. Warm atmospheric chord pad (4 chords x 7 seconds = 28s)
    chords = [
        (0.0, 7.0, [130.81, 155.56, 196.00, 233.08, 293.66]),   # Cm9
        (7.0, 14.0, [103.83, 155.56, 196.00, 246.94, 311.13]),  # Abmaj7
        (14.0, 21.0, [116.54, 155.56, 196.00, 233.08, 293.66]), # Eb/Bb
        (21.0, 28.0, [98.00, 146.83, 196.00, 233.08, 261.63]),  # G7sus4 -> resolve
    ]
    for c_start, c_end, freqs in chords:
        i0 = int(c_start * SR)
        i1 = min(n, int(c_end * SR))
        lt = np.arange(i1 - i0, dtype=np.float64) / SR
        dur = c_end - c_start
        # Smooth crossfade envelope
        env = np.minimum(1.0, lt / 1.4) * np.minimum(1.0, (dur - lt) / 1.6)
        env = np.clip(env, 0.0, 1.0)
        pad_l = np.zeros_like(lt)
        pad_r = np.zeros_like(lt)
        for idx, f in enumerate(freqs):
            # Subtle stereo detune + warm 2nd harmonic
            det = 0.0022 * (1 if idx % 2 == 0 else -1)
            w_l = np.sin(2 * np.pi * f * (1 + det) * lt) + 0.18 * np.sin(4 * np.pi * f * lt)
            w_r = np.sin(2 * np.pi * f * (1 - det) * lt) + 0.18 * np.sin(4 * np.pi * f * lt)
            gain = 0.055 if idx < 3 else 0.032
            pad_l += w_l * gain
            pad_r += w_r * gain
        left[i0:i1] += pad_l * env
        right[i0:i1] += pad_r * env

    # 2. Muted wooden marimba/plucked investigative pulse (108 BPM eighth notes)
    bpm = 108.0
    step_sec = 60.0 / bpm / 2.0  # 0.2778s
    # Pentatonic C minor arpeggio pattern
    pattern = [261.63, 311.13, 392.00, 466.16, 392.00, 311.13, 349.23, 392.00]
    k = 0
    while True:
        onset = 0.5 + k * step_sec
        if onset >= total_sec - 1.8:
            break
        f = pattern[k % len(pattern)]
        # Drop octave slightly during deep subterranean Act 4 (16s-22s)
        if 16.0 <= onset <= 21.8:
            f *= 0.5
        dur_note = 0.36
        i0 = int(onset * SR)
        i1 = min(n, i0 + int(dur_note * SR))
        lt = np.arange(i1 - i0, dtype=np.float64) / SR
        # Percussive wood mallet transient + warm fundamental
        env = np.exp(-lt * 11.5) * (1.0 - np.exp(-lt * 220.0))
        sig = (np.sin(2 * np.pi * f * lt) + 0.22 * np.sin(2 * np.pi * f * 3.98 * lt) * np.exp(-lt * 28.0)) * env
        vel = 0.095 if (k % 4 == 0) else 0.052
        pan = 0.35 if (k % 2 == 0) else 0.65
        left[i0:i1] += sig * vel * (1.0 - pan * 0.4)
        right[i0:i1] += sig * vel * (0.6 + pan * 0.4)
        k += 1

    # 3. Deep cinema sub-bass hits + filtered transition whooshes at act cuts
    rng = np.random.default_rng(42)
    act_cuts = [0.2, 5.2, 10.5, 16.0, 21.8]
    for cut_t in act_cuts:
        # Sub boom
        i0 = int(cut_t * SR)
        i1 = min(n, i0 + int(1.6 * SR))
        lt = np.arange(i1 - i0, dtype=np.float64) / SR
        freq_sweep = 65.0 * np.exp(-lt * 1.4) + 38.0
        phase = 2 * np.pi * np.cumsum(freq_sweep) / SR
        sub = np.sin(phase) * np.exp(-lt * 2.4) * (1.0 - np.exp(-lt * 90.0)) * 0.22
        left[i0:i1] += sub
        right[i0:i1] += sub

        # Air whoosh (band-smoothed noise swell)
        if cut_t > 1.0:
            w0 = max(0, int((cut_t - 0.38) * SR))
            w1 = min(n, int((cut_t + 0.38) * SR))
            wlen = w1 - w0
            noise = rng.standard_normal(wlen)
            # Moving-average smooth for warm cinematic air rush
            kernel = np.ones(45) / 45.0
            smooth = np.convolve(noise, kernel, mode="same")
            wt = np.linspace(-1.0, 1.0, wlen)
            wenv = np.exp(-wt * wt * 5.2) * 0.14
            left[w0:w1] += smooth * wenv * 0.9
            right[w0:w1] += smooth * wenv * 1.1

    # 4. Crystalline elevation telemetry pings when landmarks highlight
    pings = [(1.8, 880.0), (6.5, 659.25), (11.8, 1046.5), (17.2, 523.25), (22.8, 783.99)]
    for pt, pf in pings:
        i0 = int(pt * SR)
        i1 = min(n, i0 + int(0.85 * SR))
        lt = np.arange(i1 - i0, dtype=np.float64) / SR
        ping = (np.sin(2 * np.pi * pf * lt) + 0.3 * np.sin(2 * np.pi * pf * 2.0 * lt)) * np.exp(-lt * 5.8) * (1.0 - np.exp(-lt * 300.0)) * 0.045
        left[i0:i1] += ping * 0.85
        right[i0:i1] += ping * 1.15

    # Gentle fade in / fade out
    fi = int(0.6 * SR)
    fo = int(1.6 * SR)
    left[:fi] *= np.linspace(0, 1, fi)
    right[:fi] *= np.linspace(0, 1, fi)
    left[-fo:] *= np.linspace(1, 0, fo)
    right[-fo:] *= np.linspace(1, 0, fo)

    return np.stack([left, right], axis=1).astype(np.float32)


def write_wav_stereo(path: Path, data: np.ndarray):
    clipped = np.clip(data, -0.98, 0.98)
    pcm = (clipped * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())


async def main():
    n_total = int(TOTAL_SECONDS * SR)
    voice_track = np.zeros(n_total, dtype=np.float32)
    all_words = []
    cursor = 0.0

    for idx, (target_start, text) in enumerate(NARRATION_SEGMENTS):
        seg_mp3 = AUDIO_DIR / f"_seg_{idx}.mp3"
        words, voice_used = await synth_segment(text, seg_mp3)
        samples = decode_wav_mono(seg_mp3)
        dur = len(samples) / SR
        actual_start = max(target_start, cursor + 0.18)
        if actual_start + dur > TOTAL_SECONDS - 1.2:
            # Keep safely inside 28s
            actual_start = max(cursor + 0.08, TOTAL_SECONDS - 1.2 - dur)
        i0 = int(actual_start * SR)
        i1 = min(n_total, i0 + len(samples))
        voice_track[i0:i1] += samples[: i1 - i0]

        for w in words:
            all_words.append({
                "word": w["word"],
                "start": actual_start + w["start"],
                "end": actual_start + w["end"],
            })
        cursor = actual_start + dur
        print(f"[TTS] Seg {idx} ({voice_used}): {actual_start:.2f}s -> {cursor:.2f}s ({len(words)} words)")
        seg_mp3.unlink(missing_ok=True)

    # Fallback if WordBoundary events were empty for any reason
    if not all_words:
        for target_start, text in NARRATION_SEGMENTS:
            toks = text.split()
            for j, tok in enumerate(toks):
                st = target_start + j * 0.24
                all_words.append({"word": tok, "start": st, "end": st + 0.22})

    cues = group_word_cues(all_words)
    sub_path = SCENES_DIR / "geo-subtitles.json"
    with open(sub_path, "w", encoding="utf-8") as f:
        json.dump(cues, f, indent=2)
    print(f"[SUBS] Wrote {len(cues)} word-synced caption cues -> {sub_path}")

    # Synthesize score & apply smooth ducking where voice is active
    score = synth_documentary_score(TOTAL_SECONDS)
    # Envelope follower on voice track for smooth sidechain ducking
    env_win = int(0.18 * SR)
    voice_env = np.convolve(np.abs(voice_track), np.ones(env_win) / env_win, mode="same")
    duck = 1.0 - 0.52 * np.clip(voice_env * 8.0, 0.0, 1.0)
    score_ducked = score * duck[:, None]

    # Save raw stems for FFmpeg broadcast mastering
    voice_wav = AUDIO_DIR / "_voice.wav"
    score_wav = AUDIO_DIR / "_score.wav"
    write_wav_stereo(voice_wav, np.stack([voice_track, voice_track], axis=1))
    write_wav_stereo(score_wav, score_ducked)

    out_mp3 = AUDIO_DIR / "geo_doc_master.mp3"
    subprocess.run([
        "ffmpeg", "-y",
        "-i", str(voice_wav),
        "-i", str(score_wav),
        "-filter_complex",
        "[0:a]highpass=f=85,equalizer=f=3200:t=q:w=1.2:g=2.5,acompressor=threshold=-18dB:ratio=3:attack=8:release=120,volume=1.35[v];"
        "[1:a]lowpass=f=9500,volume=0.88[m];"
        "[v][m]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[out]",
        "-map", "[out]",
        "-c:a", "libmp3lame", "-b:a", "192k",
        str(out_mp3),
    ], check=True)

    voice_wav.unlink(missing_ok=True)
    score_wav.unlink(missing_ok=True)
    print(f"[AUDIO] Mastered 28.0s broadcast documentary track -> {out_mp3} ({probe_duration(out_mp3):.2f}s)")


if __name__ == "__main__":
    asyncio.run(main())

from __future__ import annotations

import asyncio
import json
import math
import shutil
import struct
import subprocess
import wave
from pathlib import Path

import edge_tts


ROOT = Path(__file__).resolve().parents[1]
VIDEO_ID = "baby-garden-luna"
OUT_DIR = ROOT / "out" / VIDEO_ID
PUBLIC_DIR = ROOT / "video-project" / "public" / "generated" / VIDEO_ID
VOICE = "en-US-JennyNeural"
GAP_SEC = 0.34
SAMPLE_RATE = 48_000

SEGMENTS = [
    "Hello, little friends! I'm Luna, a gentle bunny. Come explore my quiet garden with me.",
    "Here is a shiny red apple. It is round and bright. Can you find something red too?",
    "The warm yellow sun peeks over the hill. One sunflower turns to say hello. Let's count: one, two, three.",
    "By the blue pond, a butterfly floats by. Its wings flutter softly beneath the sky.",
    "Little green leaves stretch up and wave. With a little sun and water, tiny seeds grow.",
    "Red, yellow, blue, and green. We found four colors together. Take a slow, soft breath. Goodnight, garden. See you soon, little explorer.",
]


def run(command: list[str]) -> str:
    result = subprocess.run(command, check=True, capture_output=True, text=True)
    return result.stdout.strip()


def probe_duration(path: Path) -> float:
    return float(run([
        "ffprobe", "-v", "error", "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1", str(path),
    ]))


async def synthesize(index: int, text: str) -> tuple[Path, list[dict[str, float | str]]]:
    target = OUT_DIR / f"voice-{index + 1}.mp3"
    words: list[dict[str, float | str]] = []
    speaker = edge_tts.Communicate(text, VOICE, rate="-8%", pitch="+1Hz", boundary="WordBoundary")
    with target.open("wb") as audio:
        async for packet in speaker.stream():
            if packet["type"] == "audio":
                audio.write(packet["data"])
            elif packet["type"] == "WordBoundary":
                start = packet["offset"] / 10_000_000
                duration = packet["duration"] / 10_000_000
                words.append({"word": packet["text"], "startSec": round(start, 3), "endSec": round(start + duration, 3)})
    return target, words


def write_music(path: Path, duration: float) -> None:
    """A quiet, original C-major toy-piano and warm-pad bed; no sampled material."""
    frames = int(SAMPLE_RATE * duration)
    bpm = 76
    beat = 60 / bpm
    melody = [261.63, 329.63, 392.00, 329.63, 293.66, 349.23, 440.00, 349.23,
              261.63, 392.00, 493.88, 392.00, 220.00, 329.63, 392.00, 329.63]
    chord_roots = [130.81, 174.61, 196.00, 146.83]

    with wave.open(str(path), "wb") as out:
        out.setnchannels(2)
        out.setsampwidth(2)
        out.setframerate(SAMPLE_RATE)
        block = bytearray()
        for n in range(frames):
            t = n / SAMPLE_RATE
            beat_index = int(t / beat)
            local = t - beat_index * beat
            freq = melody[beat_index % len(melody)]
            pluck_env = math.exp(-local * 3.7) * min(1.0, local / 0.012)
            pluck = (math.sin(2 * math.pi * freq * local) + 0.28 * math.sin(4 * math.pi * freq * local)) * pluck_env * 0.072

            chord = chord_roots[(beat_index // 4) % len(chord_roots)]
            pad_env = min(1.0, local / 0.35) * min(1.0, max(0.0, (4 * beat - local) / 0.35))
            pad = (math.sin(2 * math.pi * chord * t) + 0.48 * math.sin(2 * math.pi * chord * 1.5 * t)) * pad_env * 0.033
            shimmer = math.sin(2 * math.pi * (freq * 2) * t) * pluck_env * 0.008
            sample = max(-0.85, min(0.85, pluck + pad + shimmer))
            value = int(sample * 32767)
            block.extend(struct.pack("<hh", value, value))
            if len(block) >= 96_000:
                out.writeframesraw(block)
                block.clear()
        if block:
            out.writeframesraw(block)


async def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    PUBLIC_DIR.mkdir(parents=True, exist_ok=True)
    raw_clips: list[Path] = []
    word_groups: list[list[dict[str, float | str]]] = []
    for index, segment in enumerate(SEGMENTS):
        clip, words = await synthesize(index, segment)
        raw_clips.append(clip)
        word_groups.append(words)

    silence = OUT_DIR / "pause.wav"
    run(["ffmpeg", "-y", "-f", "lavfi", "-i", f"anullsrc=r={SAMPLE_RATE}:cl=stereo", "-t", str(GAP_SEC), "-c:a", "pcm_s16le", str(silence)])
    concat_items: list[Path] = []
    for index, clip in enumerate(raw_clips):
        normalized = OUT_DIR / f"voice-{index + 1}.wav"
        run(["ffmpeg", "-y", "-i", str(clip), "-af", "highpass=f=90,loudnorm=I=-16:TP=-2:LRA=8", "-ar", str(SAMPLE_RATE), "-ac", "2", "-c:a", "pcm_s16le", str(normalized)])
        concat_items.append(normalized)
        if index < len(raw_clips) - 1:
            concat_items.append(silence)

    concat_list = OUT_DIR / "narration-concat.txt"
    concat_list.write_text("\n".join(f"file '{item.as_posix()}'" for item in concat_items), encoding="utf-8")
    narration = PUBLIC_DIR / "narration.wav"
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(concat_list), "-c:a", "pcm_s16le", str(narration)])

    scene_ends: list[float] = []
    captions: list[dict[str, float | str]] = []
    cursor = 0.0
    for index, words in enumerate(word_groups):
        clip_duration = probe_duration(raw_clips[index])
        for word in words:
            captions.append({
                "word": word["word"],
                "startSec": round(cursor + float(word["startSec"]), 3),
                "endSec": round(cursor + float(word["endSec"]), 3),
            })
        cursor += clip_duration
        if index < len(word_groups) - 1:
            cursor += GAP_SEC
        scene_ends.append(round(cursor, 3))

    duration = probe_duration(narration) + 0.4
    music = PUBLIC_DIR / "gentle-garden-theme.wav"
    write_music(music, duration)
    props = {
        "durationSec": round(duration, 3),
        "sceneEnds": scene_ends,
        "captions": captions,
        "voiceFile": f"generated/{VIDEO_ID}/narration.wav",
        "musicFile": f"generated/{VIDEO_ID}/gentle-garden-theme.wav",
    }
    props_path = OUT_DIR / "remotion-props.json"
    props_path.write_text(json.dumps(props, ensure_ascii=False, indent=2), encoding="utf-8")
    (OUT_DIR / "script.txt").write_text("\n\n".join(SEGMENTS), encoding="utf-8")

    vtt = ["WEBVTT", ""]
    for index, word in enumerate(captions):
        start = float(word["startSec"])
        end = float(word["endSec"])
        vtt.extend([str(index + 1), f"{clock(start)} --> {clock(end)}", str(word["word"]), ""])
    (OUT_DIR / "captions.vtt").write_text("\n".join(vtt), encoding="utf-8")
    print(json.dumps({"durationSec": round(probe_duration(narration), 2), "sceneEnds": scene_ends, "words": len(captions), "propsPath": str(props_path), "narration": str(narration), "music": str(music)}))


def clock(seconds: float) -> str:
    millis = round(seconds * 1000)
    hours, millis = divmod(millis, 3_600_000)
    minutes, millis = divmod(millis, 60_000)
    secs, millis = divmod(millis, 1000)
    return f"{hours:02}:{minutes:02}:{secs:02}.{millis:03}"


if __name__ == "__main__":
    asyncio.run(main())

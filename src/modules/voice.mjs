import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { auditLog } from "../core/audit.mjs";
import { ROOT_DIR } from "../core/env.mjs";

const execFileAsync = promisify(execFile);

// Edge-tts voice name -> ElevenLabs premade voice with a similar character.
const ELEVEN_VOICE_MAP = {
  "en-US-AndrewMultilingualNeural": "pNInz6obpgDQGcFmaJgB", // Adam — deep documentary narrator
  "en-US-GuyNeural": "TX3LPaxmHKxFdv7VOQHJ", // Jeremy
  "en-GB-RyanNeural": "ErXwobaYiN019PkySvjV", // Antoni
  "en-US-AvaNeural": "EXAVITQu4vr4xnSDxMaL", // Sarah
};

/**
 * ElevenLabs narration with true per-character timestamps (grouped into words).
 * Returns null on any failure so the caller can fall back to edge-tts.
 */
async function elevenLabsNarration(text, voiceName) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return null;
  const voiceId = process.env.ELEVENLABS_VOICE_ID || ELEVEN_VOICE_MAP[voiceName] || ELEVEN_VOICE_MAP["en-US-AndrewMultilingualNeural"];
  try {
    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/with-timestamps?output_format=mp3_44100_128`,
      {
        method: "POST",
        headers: { "xi-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          model_id: process.env.ELEVENLABS_MODEL || "eleven_multilingual_v2",
          voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0.15 },
        }),
        signal: AbortSignal.timeout(120_000),
      }
    );
    if (!res.ok) return null;
    const json = await res.json();
    const audio = Buffer.from(json?.audio_base64 || "", "base64");
    const alignment = json?.alignment;
    if (!audio.length || !Array.isArray(alignment?.characters)) return null;
    const words = [];
    let current = "";
    let start = null;
    let end = null;
    const flush = () => {
      if (current.trim()) words.push({ word: current.trim(), startSec: Number(start.toFixed(3)), endSec: Number(end.toFixed(3)) });
      current = "";
      start = null;
      end = null;
    };
    alignment.characters.forEach((ch, i) => {
      const s = alignment.character_start_times_seconds?.[i] ?? 0;
      const e = alignment.character_end_times_seconds?.[i] ?? s;
      if (/\s/.test(ch)) {
        flush();
      } else {
        if (start === null) start = s;
        end = e;
        current += ch;
      }
    });
    flush();
    if (!words.length) return null;
    return { audio, words };
  } catch {
    return null;
  }
}

/**
 * Generate narration WAV + word timestamps. Primary: ElevenLabs (when configured).
 * Fallback: edge-tts with retries. Last resort in dry-run: silent degraded track.
 */
export async function generateVoice(scriptObj, { dryRun = false } = {}) {
  const workDir = path.join(ROOT_DIR, "work", scriptObj.videoId);
  fs.mkdirSync(workDir, { recursive: true });

  const rawMp3 = path.join(workDir, "voice_raw.mp3");
  const masterWav = path.join(workDir, "voice_master.wav");
  const wordsJson = path.join(workDir, "words.json");

  const voiceName = process.env.TTS_VOICE || "en-US-AndrewMultilingualNeural";
  // The free edge-tts service intermittently drops connections (rate limiting).
  // Retry with backoff — a single failed roll must not cost the whole run.
  const pyScript = `
import asyncio, json, sys, time, edge_tts
TEXT = ${JSON.stringify(scriptObj.fullNarration)}
VOICE = ${JSON.stringify(voiceName)}
RAW = ${JSON.stringify(rawMp3)}
WORDS = ${JSON.stringify(wordsJson)}
async def run():
    for attempt in range(3):
        try:
            c = edge_tts.Communicate(TEXT, VOICE, boundary="WordBoundary")
            words = []
            with open(RAW, "wb") as f:
                async for ch in c.stream():
                    if ch["type"] == "audio":
                        f.write(ch["data"])
                    elif ch["type"] == "WordBoundary":
                        s = ch["offset"] / 10_000_000
                        d = ch["duration"] / 10_000_000
                        words.append({"word": ch["text"], "startSec": round(s, 3), "endSec": round(s + d, 3)})
            if words:
                open(WORDS, "w", encoding="utf-8").write(json.dumps(words, indent=2))
                return 0
        except Exception:
            pass
        time.sleep(4 * (attempt + 1))
    return 1
sys.exit(asyncio.run(run()))
`;
  try {
    const eleven = await elevenLabsNarration(scriptObj.fullNarration, voiceName);
    if (eleven) {
      fs.writeFileSync(rawMp3, eleven.audio);
      fs.writeFileSync(wordsJson, JSON.stringify(eleven.words, null, 2));
      auditLog(scriptObj.videoId, "voice", "elevenlabs_ok", { wordCount: eleven.words.length, bytes: eleven.audio.length });
    } else {
      await execFileAsync("python", ["-c", pyScript], { timeout: 180_000 });
    }
    await execFileAsync("ffmpeg", [
      "-y",
      "-i",
      rawMp3,
      "-af",
      "silenceremove=start_periods=1:start_silence=0.05:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_silence=0.05:start_threshold=-45dB,areverse,highpass=f=80,loudnorm=I=-14:TP=-1.0:LRA=8",
      masterWav,
    ]);
    const { stdout: durOut } = await execFileAsync("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      masterWav,
    ]);
    const durationSec = Number(durOut.trim()) || 20;
    const words = JSON.parse(fs.readFileSync(wordsJson, "utf8"));
    auditLog(scriptObj.videoId, "voice", "ok", { durationSec, wordCount: words.length });
    return { masterWav, wordsJson, words, durationSec, degraded: false };
  } catch (err) {
    if (!dryRun) throw err;
    const words = scriptObj.fullNarration.split(/\s+/).map((w, i) => ({
      word: w,
      startSec: Number((i * 0.4).toFixed(3)),
      endSec: Number(((i + 1) * 0.4).toFixed(3)),
    }));
    fs.writeFileSync(wordsJson, JSON.stringify(words, null, 2));
    // Synthesize a silent narration track so the render and QA still have a real
    // audio file to work with and the preview completes instead of failing.
    try {
      await execFileAsync("ffmpeg", [
        "-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
        "-t", String(Math.max(1, Math.ceil(words.length * 0.4))),
        "-c:a", "pcm_s16le", masterWav,
      ]);
    } catch {
      // Leave missing; QA is told the voice is degraded.
    }
    auditLog(scriptObj.videoId, "voice", "dry_run_fallback", { wordCount: words.length, silentPreview: true });
    return { masterWav, wordsJson, words, durationSec: words.length * 0.4, degraded: true };
  }
}

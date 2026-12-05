import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { auditLog } from "../core/audit.mjs";
import { ROOT_DIR } from "../core/env.mjs";

const execFileAsync = promisify(execFile);

/**
 * Generate narration WAV + word timestamps via edge-tts, then master to -14 LUFS with FFmpeg.
 */
export async function generateVoice(scriptObj, { dryRun = false } = {}) {
  const workDir = path.join(ROOT_DIR, "work", scriptObj.videoId);
  fs.mkdirSync(workDir, { recursive: true });

  const rawMp3 = path.join(workDir, "voice_raw.mp3");
  const masterWav = path.join(workDir, "voice_master.wav");
  const wordsJson = path.join(workDir, "words.json");

  const voiceName = process.env.TTS_VOICE || "en-US-AndrewMultilingualNeural";
  const pyScript = `
import asyncio, json, edge_tts
TEXT = ${JSON.stringify(scriptObj.fullNarration)}
async def run():
    c = edge_tts.Communicate(TEXT, ${JSON.stringify(voiceName)}, boundary="WordBoundary")
    words = []
    with open(${JSON.stringify(rawMp3)}, "wb") as f:
        async for ch in c.stream():
            if ch["type"] == "audio":
                f.write(ch["data"])
            elif ch["type"] == "WordBoundary":
                s = ch["offset"] / 10_000_000
                d = ch["duration"] / 10_000_000
                words.append({"word": ch["text"], "startSec": round(s, 3), "endSec": round(s + d, 3)})
    open(${JSON.stringify(wordsJson)}, "w", encoding="utf-8").write(json.dumps(words, indent=2))
asyncio.run(run())
`;
  try {
    await execFileAsync("python", ["-c", pyScript]);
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
    return { masterWav, wordsJson, words, durationSec };
  } catch (err) {
    if (!dryRun) throw err;
    const words = scriptObj.fullNarration.split(/\s+/).map((w, i) => ({
      word: w,
      startSec: Number((i * 0.4).toFixed(3)),
      endSec: Number(((i + 1) * 0.4).toFixed(3)),
    }));
    fs.writeFileSync(wordsJson, JSON.stringify(words, null, 2));
    auditLog(scriptObj.videoId, "voice", "dry_run_fallback", { wordCount: words.length });
    return { masterWav, wordsJson, words, durationSec: words.length * 0.4 };
  }
}

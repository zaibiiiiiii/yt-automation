import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { auditLog } from "../core/audit.mjs";
import { ROOT_DIR } from "../core/env.mjs";
import { synthesize } from "./tts/index.mjs";

const execFileAsync = promisify(execFile);

/**
 * Generate narration + word timestamps via the configured TTS provider (see tts/index.mjs), then master to -14 LUFS with FFmpeg.
 * Last resort in dry-run: silent degraded track so the preview still completes.
 */
export async function generateVoice(scriptObj, { dryRun = false } = {}) {
  const workDir = path.join(ROOT_DIR, "work", scriptObj.videoId);
  fs.mkdirSync(workDir, { recursive: true });

  let ttsProvider = "unknown";
  const rawMp3 = path.join(workDir, "voice_raw.mp3");
  const masterWav = path.join(workDir, "voice_master.wav");
  const wordsJson = path.join(workDir, "words.json");

  const voiceName = process.env.TTS_VOICE || undefined;
  try {
    const { provider, words: spoken } = await synthesize({ text: scriptObj.fullNarration, outMp3: rawMp3, voice: voiceName });
    fs.writeFileSync(wordsJson, JSON.stringify(spoken, null, 2));
    ttsProvider = provider;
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
    auditLog(scriptObj.videoId, "voice", "ok", { provider: ttsProvider, durationSec, wordCount: words.length });
    return { masterWav, wordsJson, words, durationSec, provider: ttsProvider, degraded: false };
  } catch (err) {
    if (!dryRun) throw err;
    const configuredKey = process.env.ELEVENLABS_API_KEY || process.env.OPENAI_API_KEY || "";
    let safeError = String(err?.message || err);
    if (configuredKey) safeError = safeError.replaceAll(configuredKey, "[redacted]");
    safeError = safeError.replace(/sk_[A-Za-z0-9_-]{12,}/g, "[redacted]").slice(0, 320);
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
    auditLog(scriptObj.videoId, "voice", "dry_run_fallback", { provider: process.env.TTS_PROVIDER || "edge", error: safeError, wordCount: words.length, silentPreview: true });
    return { masterWav, wordsJson, words, durationSec: words.length * 0.4, degraded: true };
  }
}

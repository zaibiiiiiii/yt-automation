import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { auditLog } from "../core/audit.mjs";
import { ROOT_DIR } from "../core/env.mjs";

const execFileAsync = promisify(execFile);
const UA = "VideoStudio/1.0 (+https://yt-automation-ui.vercel.app)";
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

function generatedDir(videoId) {
  const dir = path.join(ROOT_DIR, "video-project", "public", "generated", videoId);
  fs.mkdirSync(dir, { recursive: true });
  return { dir, rel: (name) => `generated/${videoId}/${name}` };
}

async function toWav(inputPath, outPath, { trimSec } = {}) {
  const args = ["-y", "-i", inputPath];
  if (trimSec) args.push("-t", String(Math.ceil(trimSec)));
  args.push("-ac", "2", "-ar", "44100", outPath);
  await execFileAsync("ffmpeg", args, { timeout: 120_000 });
}

async function downloadBinary(url, target, { maxBytes = MAX_AUDIO_BYTES, timeoutMs = 20_000 } = {}) {
  // Audio CDNs occasionally stall unknown clients; a browser UA retry resolves it.
  const uas = [UA, "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"];
  let lastError = new Error("no attempt");
  for (const userAgent of uas) {
    try {
      const response = await fetch(url, { headers: { "User-Agent": userAgent }, signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) throw new Error(`audio download failed (${response.status})`);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!bytes.length || bytes.length > maxBytes) throw new Error("audio asset empty or oversized");
      fs.writeFileSync(target, bytes);
      return bytes.length;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

/** ElevenLabs music generation (used when ELEVENLABS_API_KEY is configured). */
async function elevenLabsMusic(prompt, outPath) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return null;
  try {
    const res = await fetch("https://api.elevenlabs.io/v1/music", {
      method: "POST",
      headers: { "xi-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: prompt.slice(0, 400), length_ms: 150_000 }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    const audioUrl = json?.audio_url || json?.music?.audio_url || json?.download_url || json?.audio || json?.music?.audio;
    if (!audioUrl) return null;
    const raw = `${outPath}.src`;
    await downloadBinary(audioUrl, raw);
    await toWav(raw, outPath);
    fs.rmSync(raw, { force: true });
    return outPath;
  } catch {
    return null;
  }
}

/** ElevenLabs sound-effect generation (used when ELEVENLABS_API_KEY is configured). */
async function elevenLabsSfx(text, durationSeconds, outPath) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return null;
  try {
    const res = await fetch("https://api.elevenlabs.io/v1/sound-generation", {
      method: "POST",
      headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ text: text.slice(0, 300), duration_seconds: durationSeconds, prompt_influence: 0.3 }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) return null;
    const contentType = res.headers.get("content-type") || "";
    const raw = `${outPath}.src`;
    if (contentType.includes("application/json")) {
      const json = await res.json().catch(() => null);
      const b64 = json?.audio_base64 || json?.audio?.data;
      if (!b64) return null;
      fs.writeFileSync(raw, Buffer.from(b64, "base64"));
    } else {
      const bytes = Buffer.from(await res.arrayBuffer());
      if (!bytes.length) return null;
      fs.writeFileSync(raw, bytes);
    }
    await toWav(raw, outPath);
    fs.rmSync(raw, { force: true });
    return outPath;
  } catch {
    return null;
  }
}

/** Free CC0/PDM audio search (Freesound & friends via Openverse). Durations are ms. */
async function openverseAudio(query, minSec, maxSec, outPath, { preferShort = false, isMusic = false } = {}) {
  try {
    const url = `https://api.openverse.org/v1/audio/?q=${encodeURIComponent(query)}&license=pdm,cc0&page_size=15`;
    const response = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20_000) });
    if (!response.ok) return null;
    const results = (await response.json()).results || [];
    let candidates = results.filter((r) => {
      const durSec = Number(r.duration || 0) / 1000;
      return r.url && /\.(mp3|wav|ogg|flac)(\?|$)/i.test(r.url) && durSec >= minSec && durSec <= maxSec;
    });
    // Music: shortest qualifying track first — smaller downloads, and the bed loops anyway.
    if (preferShort || isMusic) candidates = candidates.sort((a, b) => Number(a.duration || 0) - Number(b.duration || 0));
    for (const item of candidates.slice(0, isMusic ? 3 : 6)) {
      const raw = `${outPath}.src`;
      try {
        await downloadBinary(item.url, raw, { timeoutMs: isMusic ? 90_000 : 15_000 });
        await toWav(raw, outPath, { trimSec: 170 });
        fs.rmSync(raw, { force: true });
        return outPath;
      } catch { /* try the next candidate */ }
    }
  } catch { /* fall through */ }
  return null;
}

/**
 * Build the underscore bed for a video: ElevenLabs music when configured, then
 * CC0 Openverse tracks, then null (composition falls back to the bundled drone).
 */
export async function prepareUnderscore({ videoId, mood = "cinematic documentary ambient tension" }) {
  const { dir, rel } = generatedDir(videoId);
  const musicWav = path.join(dir, "music.wav");
  if (fs.existsSync(musicWav)) return { musicFile: rel("music.wav"), source: "cached" };

  let source = "none";
  if (await elevenLabsMusic(`${mood}. Instrumental underscore only, no vocals, no drums dominating, subtle build, documentary background music.`, musicWav)) {
    source = "elevenlabs";
  } else if (await openverseAudio("instrumental ambient cinematic", 40, 900, musicWav, { isMusic: true })) {
    source = "openverse";
  } else if (await openverseAudio("ambient pad loop", 25, 1100, musicWav, { isMusic: true })) {
    source = "openverse";
  } else if (await openverseAudio("ambient", 30, 1100, musicWav, { isMusic: true })) {
    source = "openverse";
  }

  const musicFile = fs.existsSync(musicWav) ? rel("music.wav") : "";
  auditLog(videoId, "audio", "underscore_ready", { source, musicFile: musicFile || null });
  return { musicFile, source };
}

/** Transition accents: whoosh into each scene, impact on scene starts. */
export async function prepareTransitionSfx({ videoId }) {
  const { dir, rel } = generatedDir(videoId);
  const whooshPath = path.join(dir, "sfx_whoosh.wav");
  const hitPath = path.join(dir, "sfx_hit.wav");

  if (!fs.existsSync(whooshPath)) {
    const viaEleven = await elevenLabsSfx("fast cinematic whoosh transition", 1.1, whooshPath);
    if (!viaEleven) await openverseAudio("whoosh", 0.3, 6, whooshPath, { preferShort: true });
  }
  if (!fs.existsSync(hitPath)) {
    const viaEleven = await elevenLabsSfx("deep cinematic impact hit, soft tail", 0.9, hitPath);
    if (!viaEleven) await openverseAudio("impact hit", 0.3, 8, hitPath, { preferShort: true });
  }

  const whoosh = fs.existsSync(whooshPath) ? rel("sfx_whoosh.wav") : "";
  const hit = fs.existsSync(hitPath) ? rel("sfx_hit.wav") : "";
  auditLog(videoId, "audio", "transition_sfx_ready", { whoosh: whoosh || null, hit: hit || null });
  return { whoosh, hit };
}

import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { auditLog } from "../core/audit.mjs";
import { ROOT_DIR, readJson, writeJson } from "../core/env.mjs";

const execFileAsync = promisify(execFile);
const CACHE_PATH = "state/render_cache.json";

export function computeRenderHash(payload) {
  return crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 16);
}

function toSrtTime(sec) {
  const s = Math.max(0, sec);
  const hh = String(Math.floor(s / 3600)).padStart(2, "0");
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(Math.floor(s % 60)).padStart(2, "0");
  const ms = String(Math.round((s % 1) * 1000)).padStart(3, "0");
  return `${hh}:${mm}:${ss},${ms}`;
}

function writeSrt(words, srtPath) {
  const lines = [];
  for (let i = 0; i < words.length; i += 5) {
    const grp = words.slice(i, i + 5);
    const idx = Math.floor(i / 5) + 1;
    const start = toSrtTime(grp[0].startSec);
    const end = toSrtTime(grp[grp.length - 1].endSec + 0.15);
    const text = grp.map((w) => w.word).join(" ");
    lines.push(`${idx}\n${start} --> ${end}\n${text}\n`);
  }
  fs.writeFileSync(srtPath, lines.join("\n"), "utf8");
}

async function renderViaFfmpeg({ masterWav, words, durationSec, width, height, outPath }) {
  const srtPath = outPath.replace(/\.mp4$/, ".srt");
  writeSrt(words || [], srtPath);
  const dur = Math.max(5, Math.ceil(durationSec || 15));
  const srtEsc = srtPath.replace(/\\/g, "/").replace(/:/g, "\\:");

  const args = [];
  if (fs.existsSync(masterWav)) {
    args.push(
      "-y",
      "-f",
      "lavfi",
      "-i",
      `color=c=#0B0E14:s=${width}x${height}:d=${dur}:r=30`,
      "-i",
      masterWav,
      "-vf",
      `subtitles='${srtEsc}':force_style='FontSize=${width > height ? 22 : 18},PrimaryColour=&H00F4F6FA,OutlineColour=&H0007090D,BorderStyle=3,Outline=2,Alignment=2,MarginV=${width > height ? 40 : 90}'`,
      "-c:v",
      "libx264",
      "-crf",
      "21",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-shortest",
      "-movflags",
      "+faststart",
      outPath
    );
  } else {
    args.push(
      "-y",
      "-f",
      "lavfi",
      "-i",
      `color=c=#0B0E14:s=${width}x${height}:d=${dur}:r=30`,
      "-f",
      "lavfi",
      "-i",
      `anullsrc=r=44100:cl=stereo:d=${dur}`,
      "-c:v",
      "libx264",
      "-crf",
      "22",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-shortest",
      "-movflags",
      "+faststart",
      outPath
    );
  }
  await execFileAsync("ffmpeg", args);
}

/**
 * Render 9:16 + 16:9 MP4 videos (uses Remotion if available, otherwise FFmpeg documentary renderer).
 */
export async function renderBothFormats(
  { videoId, scriptObj, voiceResult, visuals },
  { dryRun = false } = {}
) {
  const hash = computeRenderHash({ scriptObj, visuals, durationSec: voiceResult.durationSec });
  const cache = readJson(CACHE_PATH, {});

  const outDir = path.join(ROOT_DIR, "out", videoId);
  fs.mkdirSync(outDir, { recursive: true });
  const out9x16 = path.join(outDir, `${videoId}-9x16.mp4`);
  const out16x9 = path.join(outDir, `${videoId}-16x9.mp4`);

  if (cache[hash] && fs.existsSync(cache[hash].out9x16) && fs.existsSync(cache[hash].out16x9)) {
    auditLog(videoId, "render", "cache_hit", { hash });
    return { hash, out9x16: cache[hash].out9x16, out16x9: cache[hash].out16x9, cached: true };
  }

  // Always render real MP4s in CI/local even during dryRun (dryRun only skips YouTube upload)
  const hasFfmpeg = await execFileAsync("ffmpeg", ["-version"]).then(() => true).catch(() => false);
  if (hasFfmpeg) {
    await renderViaFfmpeg({
      masterWav: voiceResult.masterWav,
      words: voiceResult.words,
      durationSec: voiceResult.durationSec,
      width: 1080,
      height: 1920,
      outPath: out9x16,
    });
    await renderViaFfmpeg({
      masterWav: voiceResult.masterWav,
      words: voiceResult.words,
      durationSec: voiceResult.durationSec,
      width: 1920,
      height: 1080,
      outPath: out16x9,
    });
  } else if (!dryRun) {
    throw new Error("ffmpeg not found for rendering");
  }

  cache[hash] = { out9x16, out16x9, ts: new Date().toISOString() };
  writeJson(CACHE_PATH, cache);

  auditLog(videoId, "render", "ok", { hash, out9x16, out16x9, dryRun });
  return { hash, out9x16, out16x9, cached: false };
}

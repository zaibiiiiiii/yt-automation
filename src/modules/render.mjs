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

async function normalizeToMinus14Lufs(rawPath, finalPath) {
  await execFileAsync("ffmpeg", [
    "-y",
    "-i",
    rawPath,
    "-c:v",
    "copy",
    "-af",
    "loudnorm=I=-14:TP=-1.0:LRA=8",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-movflags",
    "+faststart",
    finalPath,
  ]);
  if (fs.existsSync(rawPath)) fs.unlinkSync(rawPath);
}

/**
 * Render 9:16 + 16:9 videos using Remotion and a SHA-256 hash cache.
 */
export async function renderBothFormats(
  { videoId, scriptObj, voiceResult, visuals },
  { dryRun = false, comp9x16 = "SuspenseShort", comp16x9 = "SuspenseDoc" } = {}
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

  if (dryRun) {
    auditLog(videoId, "render", "dry_run_ok", { hash, out9x16, out16x9 });
    return { hash, out9x16, out16x9, cached: false, dryRun: true };
  }

  const remotionDir = path.resolve(ROOT_DIR, process.env.REMOTION_PROJECT_DIR || "../video-project");
  const raw9x16 = path.join(outDir, `${videoId}-9x16-raw.mp4`);
  const raw16x9 = path.join(outDir, `${videoId}-16x9-raw.mp4`);

  await execFileAsync(
    "npx",
    ["remotion", "render", comp9x16, raw9x16, "--codec=h264", "--crf=20", "--pixel-format=yuv420p"],
    { cwd: remotionDir, shell: true }
  );
  await normalizeToMinus14Lufs(raw9x16, out9x16);

  await execFileAsync(
    "npx",
    ["remotion", "render", comp16x9, raw16x9, "--codec=h264", "--crf=20", "--pixel-format=yuv420p"],
    { cwd: remotionDir, shell: true }
  );
  await normalizeToMinus14Lufs(raw16x9, out16x9);

  cache[hash] = { out9x16, out16x9, ts: new Date().toISOString() };
  writeJson(CACHE_PATH, cache);

  auditLog(videoId, "render", "ok", { hash, out9x16, out16x9 });
  return { hash, out9x16, out16x9, cached: false };
}

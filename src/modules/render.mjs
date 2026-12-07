import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { auditLog } from "../core/audit.mjs";
import { ROOT_DIR, readJson, writeJson } from "../core/env.mjs";
import { getNicheProfile } from "../core/niche.mjs";
import { ensureSoundEffects, fallbackBed, pickMusic } from "./music.mjs";

const execFileAsync = promisify(execFile);
const CACHE_PATH = "state/render_cache.json";
const RENDER_PROFILE_VERSION = "h264-yuv420p-aac-v4";
export function computeRenderHash(payload) {
  return crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 16);
}

function prepareProjectAssets(videoId, visuals, voiceResult, music) {
  const projectDir = path.resolve(ROOT_DIR, process.env.REMOTION_PROJECT_DIR || "video-project");
  const generatedDir = path.join(projectDir, "public", "generated", videoId);
  fs.mkdirSync(generatedDir, { recursive: true });
  const scenes = (visuals || []).map((visual) => {
    let file = "";
    if (visual.file && fs.existsSync(visual.file)) {
      const filename = `${visual.id}${path.extname(visual.file)}`;
      fs.copyFileSync(visual.file, path.join(generatedDir, filename));
      file = `generated/${videoId}/${filename}`;
    }
    return { ...visual, file };
  });
  let voiceFile = "";
  if (voiceResult.masterWav && fs.existsSync(voiceResult.masterWav)) {
    voiceFile = `generated/${videoId}/narration.wav`;
    fs.copyFileSync(voiceResult.masterWav, path.join(projectDir, "public", voiceFile));
  }
  let musicFile = "";
  if (music?.absolutePath && fs.existsSync(music.absolutePath)) {
    musicFile = `generated/${videoId}/music${path.extname(music.absolutePath)}`;
    fs.copyFileSync(music.absolutePath, path.join(projectDir, "public", musicFile));
  }
  return { projectDir, scenes, voiceFile, musicFile };
}

/**
 * Align scene boundaries to real narration word timestamps. The narration is
 * "<hook> <scene1> <scene2> ..."; the hook is absorbed into the first scene.
 * Returns null when word timings are unusable so the caller can fall back.
 */
export function alignScenesToWords(scenes, words, hook, durationSec) {
  const countWords = (text) => String(text || "").trim().split(/\s+/).filter(Boolean).length;
  if (!scenes.length || !Array.isArray(words) || words.length < scenes.length) return null;
  if (scenes.some((scene) => !countWords(scene.narration))) return null;
  const hookCount = countWords(hook);
  const sceneCounts = scenes.map((scene) => countWords(scene.narration));
  const scriptTotal = hookCount + sceneCounts.reduce((a, b) => a + b, 0);
  const scale = words.length / scriptTotal; // TTS tokenisation differs from whitespace splitting
  const starts = [0];
  let consumed = hookCount;
  for (let i = 1; i < scenes.length; i++) {
    consumed += sceneCounts[i - 1];
    const wordIndex = Math.min(words.length - 1, Math.round(consumed * scale));
    starts.push(Math.max(starts[i - 1] + 0.8, words[wordIndex].startSec - 0.08));
  }
  if (starts[starts.length - 1] >= durationSec - 0.5) return null;
  return scenes.map((scene, i) => ({
    ...scene,
    startSec: Number(starts[i].toFixed(3)),
    endSec: Number((i === scenes.length - 1 ? durationSec : starts[i + 1]).toFixed(3)),
  }));
}

function timeStoryboard(scenes, durationSec, { words = [], hook = "" } = {}) {
  const aligned = alignScenesToWords(scenes, words, hook, durationSec);
  if (aligned) return aligned;
  const list = scenes.length ? scenes : [{ id: "scene_1", visualQuery: "Original animated documentary graphics", kind: "graphic" }];
  const weightTotal = list.reduce((total, scene) => total + Math.max(24, String(scene.narration || scene.visualQuery || "").length), 0);
  let cursor = 0;
  return list.map((scene, index) => {
    const weight = Math.max(24, String(scene.narration || scene.visualQuery || "").length);
    const endSec = index === list.length - 1 ? durationSec : cursor + durationSec * weight / weightTotal;
    const timed = { ...scene, startSec: Number(cursor.toFixed(3)), endSec: Number(endSec.toFixed(3)) };
    cursor = endSec;
    return timed;
  });
}

async function renderComposition({ projectDir, composition, outPath, propsPath, width, height, durationFrames }) {
  const remotionCli = path.join(projectDir, "node_modules", "@remotion", "cli", "remotion-cli.js");
  if (!fs.existsSync(remotionCli)) throw new Error(`Remotion CLI was not found at ${remotionCli}`);
  const args = ["render", "src/index.ts", composition, outPath, "--props", propsPath, "--width", String(width), "--height", String(height), "--duration", String(durationFrames), "--codec", "h264", "--crf", "18", "--pixel-format", "yuv420p", "--log", "error"];
  await execFileAsync(process.execPath, [remotionCli, ...args], { cwd: projectDir, maxBuffer: 8 * 1024 * 1024, timeout: 30 * 60 * 1000 });
  const normalizedPath = outPath.replace(/\.mp4$/i, ".normalized.mp4");
  await execFileAsync("ffmpeg", [
    "-y", "-i", outPath, "-map", "0:v:0", "-map", "0:a:0",
    "-vf", "scale=out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p",
    "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
    "-af", "loudnorm=I=-14:TP=-1.0:LRA=8", "-c:a", "aac", "-b:a", "192k",
    "-movflags", "+faststart", normalizedPath,
  ], { maxBuffer: 8 * 1024 * 1024, timeout: 30 * 60 * 1000 });
  fs.copyFileSync(normalizedPath, outPath);
  fs.unlinkSync(normalizedPath);
}

export async function renderBothFormats({ videoId, scriptObj, voiceResult, visuals, format = "both", musicFile: preparedMusic = "", sfx = {} }) {
  const durationSec = Math.max(10, Math.ceil(voiceResult.durationSec || 30));
  const scenes = timeStoryboard(scriptObj.scenes, durationSec, { words: voiceResult.words, hook: scriptObj.hook });
  const words = voiceResult.words || [];
  const outDir = path.join(ROOT_DIR, "out", videoId);
  fs.mkdirSync(outDir, { recursive: true });
  const music = pickMusic({ mood: getNicheProfile().musicMood, seed: videoId })
    || fallbackBed({ mood: getNicheProfile().musicMood, seed: videoId, durationSec, dest: path.join(outDir, "bed.wav") });
  const publicMusic = music ? { file: music.file, mood: music.mood, license: music.license, attribution: music.attribution || "" } : undefined;
  const payload = { renderProfile: RENDER_PROFILE_VERSION, scriptObj, visuals, words, durationSec, format, music: publicMusic };
  const hash = computeRenderHash(payload);
  const cache = readJson(CACHE_PATH, {});
  const out9x16 = path.join(outDir, `${videoId}-9x16.mp4`);
  const out16x9 = path.join(outDir, `${videoId}-16x9.mp4`);
  const wanted = format === "9x16" || format === "16x9" ? [format] : ["9x16", "16x9"];
  const allCached = wanted.every((aspect) => fs.existsSync(aspect === "9x16" ? out9x16 : out16x9)) && cache[hash];
  if (allCached) {
    auditLog(videoId, "render", "cache_hit", { hash, format });
    return { hash, out9x16: fs.existsSync(out9x16) ? out9x16 : undefined, out16x9: fs.existsSync(out16x9) ? out16x9 : undefined, cached: true, music: publicMusic, scenes };
  }

  const { projectDir, scenes: copiedScenes, voiceFile, musicFile: copiedMusic } = prepareProjectAssets(videoId, visuals, voiceResult, music);
  ensureSoundEffects(projectDir);
  const musicFile = preparedMusic || process.env.MUSIC_FILE || copiedMusic || undefined;
  const propsPath = path.join(outDir, "remotion-props.json");
  const durationFrames = Math.max(300, Math.ceil(durationSec * 30));
  const scriptById = new Map((scriptObj.scenes || []).map((scene) => [scene.id, scene]));
  const narratedScenes = copiedScenes.map((scene) => ({ ...scene, narration: scriptById.get(scene.id)?.narration || scene.narration || "", diagram: scriptById.get(scene.id)?.diagram || null }));
  for (const aspect of wanted) {
    const vertical = aspect === "9x16";
    const props = { title: scriptObj.title, hook: scriptObj.hook, scenes: timeStoryboard(narratedScenes, durationSec, { words, hook: scriptObj.hook }), words, voiceFile, vertical, brandLabel: process.env.BRAND_LABEL || getNicheProfile().brandLabel || "", musicFile, sfxWhoosh: sfx.whoosh || "", sfxHit: sfx.hit || "" };
    fs.writeFileSync(propsPath, JSON.stringify(props));
    await renderComposition({ projectDir, composition: vertical ? "AutoVideoVertical" : "AutoVideoWide", outPath: vertical ? out9x16 : out16x9, propsPath, width: vertical ? 1080 : 1920, height: vertical ? 1920 : 1080, durationFrames });
  }
  cache[hash] = { out9x16: fs.existsSync(out9x16) ? out9x16 : null, out16x9: fs.existsSync(out16x9) ? out16x9 : null, ts: new Date().toISOString() };
  writeJson(CACHE_PATH, cache);
  auditLog(videoId, "render", "remotion_render_ready", { hash, out9x16: fs.existsSync(out9x16) ? out9x16 : null, out16x9: fs.existsSync(out16x9) ? out16x9 : null, scenes: scenes.length, durationSec, format });
  return { hash, out9x16: fs.existsSync(out9x16) ? out9x16 : undefined, out16x9: fs.existsSync(out16x9) ? out16x9 : undefined, cached: false, music: publicMusic, scenes };
}

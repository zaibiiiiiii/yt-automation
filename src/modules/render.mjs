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

async function renderCinematicFfmpeg({
  masterWav,
  words,
  visuals,
  durationSec,
  width,
  height,
  outPath,
}) {
  const srtPath = outPath.replace(/\.mp4$/, ".srt");
  writeSrt(words || [], srtPath);
  const dur = Math.max(6, Math.ceil(durationSec || 15));
  const srtEsc = srtPath.replace(/\\/g, "/").replace(/:/g, "\\:");

  const validImages = (visuals || []).filter((v) => v.file && fs.existsSync(v.file));
  const clipFiles = [];
  const tmpDir = path.dirname(outPath);

  if (validImages.length > 0) {
    const segDur = Math.max(3, dur / validImages.length);
    const segFrames = Math.ceil(segDur * 30);

    // Build animated Ken Burns clip per image
    for (let i = 0; i < validImages.length; i++) {
      const clipPath = path.join(tmpDir, `clip_${width}_${i}.mp4`);
      const zoomExpr =
        i % 2 === 0
          ? `min(zoom+0.0012,1.18)`
          : `if(lte(zoom,1.0),1.16,max(1.0,zoom-0.0012))`;
      await execFileAsync("ffmpeg", [
        "-y",
        "-loop",
        "1",
        "-i",
        validImages[i].file,
        "-vf",
        `scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase,crop=${width * 2}:${height * 2},zoompan=z='${zoomExpr}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${segFrames}:s=${width}x${height}:fps=30,eq=contrast=1.10:brightness=-0.06:saturation=0.90,vignette=PI/4`,
        "-t",
        String(segDur.toFixed(2)),
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        clipPath,
      ]);
      clipFiles.push(clipPath);
    }

    const concatList = path.join(tmpDir, `concat_${width}.txt`);
    fs.writeFileSync(
      concatList,
      clipFiles.map((f) => `file '${f.replace(/\\/g, "/")}'`).join("\n"),
      "utf8"
    );

    const videoTrack = path.join(tmpDir, `vtrack_${width}.mp4`);
    await execFileAsync("ffmpeg", [
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      concatList,
      "-t",
      String(dur),
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      videoTrack,
    ]);

    const hasVoice = fs.existsSync(masterWav);
    const args = ["-y", "-i", videoTrack];
    if (hasVoice) {
      args.push(
        "-i",
        masterWav,
        "-f",
        "lavfi",
        "-i",
        `sine=f=55:d=${dur}`,
        "-filter_complex",
        `[0:v]subtitles='${srtEsc}':force_style='FontSize=${
          width > height ? 22 : 18
        },PrimaryColour=&H00F4F6FA,OutlineColour=&H0007090D,BorderStyle=3,Outline=2,Alignment=2,MarginV=${
          width > height ? 40 : 95
        }'[v];[2:a]volume=0.14[drone];[1:a][drone]amix=inputs=2:duration=first,loudnorm=I=-14:TP=-1.0:LRA=8[a]`,
        "-map",
        "[v]",
        "-map",
        "[a]"
      );
    } else {
      args.push(
        "-f",
        "lavfi",
        "-i",
        `anullsrc=r=44100:cl=stereo:d=${dur}`,
        "-vf",
        `subtitles='${srtEsc}':force_style='FontSize=${width > height ? 22 : 18},Alignment=2'`
      );
    }
    args.push("-c:v", "libx264", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", outPath);
    await execFileAsync("ffmpeg", args);

    for (const f of [...clipFiles, concatList, videoTrack]) {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
    return;
  }

  // Fallback if no images downloaded
  await execFileAsync("ffmpeg", [
    "-y",
    "-f",
    "lavfi",
    "-i",
    `color=c=#0B0E14:s=${width}x${height}:d=${dur}:r=30`,
    "-i",
    masterWav,
    "-vf",
    `subtitles='${srtEsc}':force_style='FontSize=${width > height ? 22 : 18},Alignment=2'`,
    "-c:v",
    "libx264",
    "-crf",
    "21",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-shortest",
    "-movflags",
    "+faststart",
    outPath,
  ]);
}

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

  const hasFfmpeg = await execFileAsync("ffmpeg", ["-version"]).then(() => true).catch(() => false);
  if (hasFfmpeg) {
    await renderCinematicFfmpeg({
      masterWav: voiceResult.masterWav,
      words: voiceResult.words,
      visuals,
      durationSec: voiceResult.durationSec,
      width: 1080,
      height: 1920,
      outPath: out9x16,
    });
    await renderCinematicFfmpeg({
      masterWav: voiceResult.masterWav,
      words: voiceResult.words,
      visuals,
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

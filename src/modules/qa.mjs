import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { auditLog } from "../core/audit.mjs";
import { getSettings } from "../core/env.mjs";
import { recordQaResult } from "../core/guardrails.mjs";

const execFileAsync = promisify(execFile);

function extractNumbers(text) {
  return (String(text || "").match(/\b\d+(?:[.,]\d+)?\b/g) || []).sort();
}

/**
 * Verify loudness (-15..-13 LUFS), no silence > 0.6s, no black frames > 0.25s,
 * captions present, and numbers match between script and captions.
 */
export async function runQaChecks({ videoId, videoPath, scriptObj, words }, { dryRun = false } = {}) {
  const settings = getSettings();
  const qaCfg = settings.qa || {};
  const failures = [];

  // 1. Captions present & numbers check (runs in both dryRun and live)
  if (!Array.isArray(words) || words.length === 0) {
    failures.push("No caption words generated");
  } else {
    const captionText = words.map((w) => w.word).join(" ");
    const scriptNums = new Set(extractNumbers(scriptObj.fullNarration));
    const captionNums = new Set(extractNumbers(captionText));
    for (const num of scriptNums) {
      if (!captionNums.has(num)) {
        failures.push(`Number "${num}" in script missing from captions`);
      }
    }
  }

  let lufs = -14.0;
  let maxSilence = 0;
  let blackFrames = 0;

  if (!dryRun) {
    // 2. Loudness (-15..-13 LUFS)
    const { stderr: lnErr } = await execFileAsync("ffmpeg", [
      "-i",
      videoPath,
      "-af",
      "loudnorm=I=-14:TP=-1.0:LRA=8:print_format=json",
      "-f",
      "null",
      "-",
    ]);
    const m = lnErr.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/);
    if (m) {
      const stats = JSON.parse(m[0]);
      lufs = Number(stats.input_i);
      if (lufs < (qaCfg.minLufs ?? -15) || lufs > (qaCfg.maxLufs ?? -13)) {
        failures.push(`Loudness ${lufs} LUFS outside [${qaCfg.minLufs}, ${qaCfg.maxLufs}]`);
      }
    } else {
      failures.push("Could not measure LUFS loudness");
    }

    // 3. Silence > 0.6s
    const { stderr: silErr } = await execFileAsync("ffmpeg", [
      "-i",
      videoPath,
      "-af",
      `silencedetect=n=-45dB:d=${qaCfg.maxSilenceSec ?? 0.6}`,
      "-f",
      "null",
      "-",
    ]);
    const silMatches = [...silErr.matchAll(/silence_duration:\s*([\d.]+)/g)];
    if (silMatches.length > 0) {
      maxSilence = Math.max(...silMatches.map((x) => Number(x[1])));
      failures.push(`Silence gap detected (${maxSilence}s > ${qaCfg.maxSilenceSec ?? 0.6}s)`);
    }

    // 4. Black frames > 0.25s
    const { stderr: blkErr } = await execFileAsync("ffmpeg", [
      "-i",
      videoPath,
      "-vf",
      `blackdetect=d=${qaCfg.maxBlackFrameSec ?? 0.25}:pix_th=0.10`,
      "-f",
      "null",
      "-",
    ]);
    const blkMatches = [...blkErr.matchAll(/black_duration:\s*([\d.]+)/g)];
    blackFrames = blkMatches.length;
    if (blackFrames > 0) {
      failures.push(`Detected ${blackFrames} black-frame segment(s)`);
    }
  }

  const passed = failures.length === 0;
  recordQaResult(passed);
  auditLog(videoId, "qa", passed ? "passed" : "failed", {
    lufs,
    maxSilence,
    blackFrames,
    failures,
    dryRun,
  });

  if (!passed) {
    throw new Error(`QA failed for ${videoId}: ${failures.join("; ")}`);
  }
  return { passed, lufs, maxSilence, blackFrames };
}

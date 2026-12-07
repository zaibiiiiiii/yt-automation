import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { auditLog } from "../core/audit.mjs";
import { getSettings } from "../core/env.mjs";
import { recordQaResult } from "../core/guardrails.mjs";

const execFileAsync = promisify(execFile);

async function probeDuration(file) {
  const { stdout } = await execFileAsync("ffprobe", [
    "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", file,
  ]);
  const duration = Number(stdout.trim());
  if (!Number.isFinite(duration) || duration <= 0) throw new Error(`Could not read media duration for ${file}`);
  return duration;
}

function extractNumbers(text) {
  return (String(text || "").match(/\b\d+(?:[.,]\d+)?\b/g) || []).sort();
}

function ffmpegStderr(args) {
  return execFileAsync("ffmpeg", args, { maxBuffer: 16 * 1024 * 1024 }).then((r) => r.stderr);
}

/**
 * Verify, for EVERY rendered file: loudness, black frames. Silence is measured on the
 * voice master (the final mix has a music bed that hides gaps). Captions: word timings
 * must cover the script, and script numbers must appear in the spoken/caption words.
 */
export async function runQaChecks({ videoId, videoPath, videoPaths, voiceWav, scriptObj, words, voiceDegraded = false }, { dryRun = false } = {}) {
  const settings = getSettings();
  const qaCfg = settings.qa || {};
  const failures = [];
  const targets = [...new Set((videoPaths && videoPaths.length ? videoPaths : [videoPath]).filter(Boolean))];
  // A dry-run preview whose narration service was unavailable renders silent; loudness
  // and silence gates cannot apply to it. Everything else is still enforced.
  const skipAudioGates = dryRun && voiceDegraded;

  if (!Array.isArray(words) || words.length === 0) {
    failures.push("No caption words generated");
  } else {
    const scriptWordCount = String(scriptObj.fullNarration || "").trim().split(/\s+/).filter(Boolean).length;
    if (scriptWordCount && words.length < scriptWordCount * 0.85) {
      failures.push(`Caption words (${words.length}) cover less than 85% of script words (${scriptWordCount})`);
    }
    const captionText = words.map((w) => w.word).join(" ");
    const spoken = new Set(extractNumbers(captionText));
    for (const num of new Set(extractNumbers(scriptObj.fullNarration))) {
      if (!spoken.has(num)) failures.push(`Number "${num}" in script missing from captions`);
    }
  }

  const perFile = {};
  let maxSilence = 0;

  let expectedDuration = null;
  if (voiceWav) {
    if (!fs.existsSync(voiceWav) && !skipAudioGates) {
      failures.push("Voice master file is missing");
    } else if (fs.existsSync(voiceWav)) {
      expectedDuration = Math.max(10, Math.ceil(await probeDuration(voiceWav)));
      if (!skipAudioGates) {
        const silErr = await ffmpegStderr(["-i", voiceWav, "-af", `silencedetect=n=-45dB:d=${qaCfg.maxSilenceSec ?? 1.1}`, "-f", "null", "-"]);
        const silMatches = [...silErr.matchAll(/silence_duration:\s*([\d.]+)/g)];
        if (silMatches.length > 0) {
          maxSilence = Math.max(...silMatches.map((x) => Number(x[1])));
          failures.push(`Silence gap in narration (${maxSilence}s > ${qaCfg.maxSilenceSec ?? 1.1}s)`);
        }
      }
    }
  }
  for (const file of targets) {
    const label = path.basename(file);
    if (!fs.existsSync(file)) {
      failures.push(`${label}: rendered file is missing`);
      continue;
    }
    const duration = await probeDuration(file);
    if (expectedDuration !== null && Math.abs(duration - expectedDuration) > 1.5) {
      failures.push(`${label}: duration ${duration.toFixed(2)}s does not match expected ${expectedDuration}s`);
    }
    let lufs = null;
    let blackFrames = 0;
    if (!skipAudioGates) {
      const lnErr = await ffmpegStderr(["-i", file, "-af", "loudnorm=I=-14:TP=-1.0:LRA=8:print_format=json", "-f", "null", "-"]);
      const m = lnErr.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/);
      if (m) {
        lufs = Number(JSON.parse(m[0]).input_i);
        if (lufs < (qaCfg.minLufs ?? -15) || lufs > (qaCfg.maxLufs ?? -13)) {
          failures.push(`${label}: loudness ${lufs} LUFS outside [${qaCfg.minLufs}, ${qaCfg.maxLufs}]`);
        }
      } else {
        failures.push(`${label}: could not measure LUFS loudness`);
      }
    }
    const blkErr = await ffmpegStderr(["-i", file, "-vf", `blackdetect=d=${qaCfg.maxBlackFrameSec ?? 0.25}:pix_th=0.10`, "-f", "null", "-"]);
    blackFrames = [...blkErr.matchAll(/black_duration:\s*([\d.]+)/g)].length;
    if (blackFrames > 0) failures.push(`${label}: ${blackFrames} black-frame segment(s)`);
    perFile[label] = skipAudioGates
      ? { duration, lufs: null, blackFrames, note: "audio gates skipped (silent preview)" }
      : { duration, lufs, blackFrames };
  }

  const passed = failures.length === 0;
  recordQaResult(passed);
  auditLog(videoId, "qa", passed ? "passed" : "failed", { perFile, maxSilence, failures, dryRun, checked: targets.length });

  if (!passed) throw new Error(`QA failed for ${videoId}: ${failures.join("; ")}`);
  return { passed, perFile, maxSilence };
}

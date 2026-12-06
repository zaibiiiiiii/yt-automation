import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { auditLog } from "../core/audit.mjs";
import { ROOT_DIR, getSettings, readJson } from "../core/env.mjs";
import { canUploadToday, checkKillSwitch, recordUploadQuota } from "../core/guardrails.mjs";
import { ytFetch } from "../core/youtubeAuth.mjs";
import { recordPublishedTopic } from "./scorer.mjs";

const execFileAsync = promisify(execFile);

export function computeNextPublishAt() {
  const settings = getSettings();
  const weights = readJson("state/analytics_weights.json", {});
  const bestHours = weights.source === "youtube-analytics" && weights.bestHoursUtc?.length
    ? weights.bestHoursUtc
    : settings.defaultBestHoursUtc || [14, 17, 20];

  const now = new Date();
  const currentHour = now.getUTCHours();
  const nextHour = bestHours.find((h) => h > currentHour);

  const target = new Date(now);
  target.setUTCMinutes(0, 0, 0);
  if (nextHour !== undefined) {
    target.setUTCHours(nextHour);
  } else {
    target.setUTCDate(target.getUTCDate() + 1);
    target.setUTCHours(bestHours[0]);
  }
  return target.toISOString();
}

export function buildDescription(scriptObj, visuals) {
  const sourceLines = (scriptObj.sources || []).map(
    (s, i) => `[${i + 1}] ${s.name}: ${s.url}`
  );
  const creditLines = (visuals || []).filter((v) => v.source).map(
    (v) => `- ${v.id} (${v.license}; ${v.creator || "creator not listed"}): ${v.source}`
  );
  const usesPexels = (visuals || []).some((visual) => visual.license === "Pexels License");
  return [
    scriptObj.hook,
    "",
    "Sources:",
    ...sourceLines,
    "",
    "Visual Credits:",
    ...(creditLines.length ? creditLines : ["Original animated motion graphics; no stock media used."]),
    ...(usesPexels ? ["Stock footage provided by Pexels: https://www.pexels.com"] : []),
    "",
    "Disclosure: Narration and editing include synthetic/AI-assisted media.",
  ].join("\n");
}

async function extractThumbnail(videoPath, thumbPath) {
  await execFileAsync("ffmpeg", [
    "-y",
    "-ss",
    "00:00:01.000",
    "-i",
    videoPath,
    "-vframes",
    "1",
    "-q:v",
    "2",
    thumbPath,
  ]);
}

/**
 * Upload video to YouTube Data API v3 with synthetic disclosure, publishAt, thumbnail, and credits.
 */
export async function uploadVideo(
  { videoId, topic, scriptObj, visuals, videoPath },
  { dryRun = false } = {}
) {
  const ks = checkKillSwitch();
  if (ks.tripped) {
    auditLog(videoId, "upload", "blocked_by_kill_switch", { reason: ks.reason });
    throw new Error(`Upload blocked by kill switch: ${ks.reason}`);
  }

  const quotaCheck = canUploadToday();
  if (!quotaCheck.allowed) {
    auditLog(videoId, "upload", "blocked_by_quota", { reason: quotaCheck.reason });
    throw new Error(`Upload blocked by quota: ${quotaCheck.reason}`);
  }

  const publishAt = computeNextPublishAt();
  const description = buildDescription(scriptObj, visuals);
  const metadata = {
    snippet: {
      title: scriptObj.title.slice(0, 100),
      description,
      categoryId: "27", // Education
    },
    status: {
      privacyStatus: "private",
      publishAt,
      selfDeclaredMadeForKids: false,
      containsSyntheticMedia: true,
    },
  };

  const thumbPath = path.join(ROOT_DIR, "out", videoId, `${videoId}-thumb.jpg`);

  if (dryRun) {
    auditLog(videoId, "upload", "dry_run_ok", { publishAt, metadata });
    return { youtubeVideoId: `dry_${videoId}`, publishAt, dryRun: true };
  }

  await extractThumbnail(videoPath, thumbPath);

  const boundary = `----yt_boundary_${Date.now()}`;
  const videoBytes = fs.readFileSync(videoPath);
  const headerPart = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
      metadata
    )}\r\n--${boundary}\r\nContent-Type: video/mp4\r\n\r\n`
  );
  const endPart = Buffer.from(`\r\n--${boundary}--`);
  const multipartBody = Buffer.concat([headerPart, videoBytes, endPart]);

  const uploadRes = await ytFetch(
    "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status",
    {
      method: "POST",
      headers: {
        "Content-Type": `multipart/related; boundary=${boundary}`,
        "Content-Length": String(multipartBody.length),
      },
      body: multipartBody,
    }
  );
  const uploaded = await uploadRes.json();
  const ytId = uploaded.id;

  // Set custom thumbnail
  if (fs.existsSync(thumbPath)) {
    const thumbBytes = fs.readFileSync(thumbPath);
    await ytFetch(
      `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(ytId)}`,
      {
        method: "POST",
        headers: { "Content-Type": "image/jpeg" },
        body: thumbBytes,
      }
    );
  }

  recordUploadQuota(getSettings().uploadQuotaCost ?? 1600);
  recordPublishedTopic(topic);
  auditLog(videoId, "upload", "ok", { youtubeVideoId: ytId, publishAt });
  return { youtubeVideoId: ytId, publishAt };
}

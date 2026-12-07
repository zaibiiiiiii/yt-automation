import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { auditLog } from "../core/audit.mjs";
import { ROOT_DIR, getSettings, readJson, writeJson } from "../core/env.mjs";
import { getNicheProfile } from "../core/niche.mjs";
import { canUploadToday, checkKillSwitch, recordUploadQuota } from "../core/guardrails.mjs";
import { ytFetch } from "../core/youtubeAuth.mjs";
import { recordPublishedTopic } from "./scorer.mjs";

const execFileAsync = promisify(execFile);

const META_PATH = "state/published_meta.json";

/**
 * Next free publish slot at one of the best UTC hours. A slot is taken if another upload
 * is already scheduled in the same hour, so two daily uploads never collide.
 */
export function computeNextPublishAt({ now = new Date(), bestHours, taken } = {}) {
  const settings = getSettings();
  const weights = readJson("state/analytics_weights.json", {});
  const hours = bestHours || (weights.source === "youtube-analytics" && weights.bestHoursUtc?.length
    ? weights.bestHoursUtc
    : settings.defaultBestHoursUtc || [14, 17, 20]);
  const takenSet = new Set((taken || (readJson(META_PATH, { videos: [] }).videos || []).map((v) => v.publishAt).filter(Boolean))
    .map((iso) => new Date(iso).toISOString().slice(0, 13)));
  const earliest = now.getTime() + 30 * 60 * 1000;
  const sorted = [...hours].sort((x, y) => x - y);
  for (let day = 0; day < 21; day++) {
    for (const hour of sorted) {
      const slot = new Date(now);
      slot.setUTCDate(slot.getUTCDate() + day);
      slot.setUTCHours(hour, 0, 0, 0);
      if (slot.getTime() >= earliest && !takenSet.has(slot.toISOString().slice(0, 13))) return slot.toISOString();
    }
  }
  throw new Error("No free publish slot in the next 21 days");
}

export function recordPublishedMeta(entry) {
  const meta = readJson(META_PATH, { videos: [] });
  meta.videos = [...(meta.videos || []).filter((v) => v.youtubeVideoId !== entry.youtubeVideoId), entry].slice(-300);
  writeJson(META_PATH, meta);
}

export function formatChapterStamp(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** YouTube only shows chapters when the first mark is 0:00 and at least three marks are 10s apart. */
export function chapterLines(scenes) {
  const points = [];
  for (const scene of Array.isArray(scenes) ? scenes : []) {
    const t = Math.floor(Number(scene?.startSec));
    if (!Number.isFinite(t)) continue;
    if (points.length && t < points[points.length - 1].t + 10) continue;
    const label = String(scene.overlayText || scene.narration || scene.visualQuery || "").replace(/\s+/g, " ").trim().split(/\s+/).slice(0, 6).join(" ");
    if (label) points.push({ t, label });
  }
  if (!points.length) return [];
  if (points[0].t !== 0) points.unshift({ t: 0, label: points[0].label });
  const spaced = [points[0]];
  for (const point of points.slice(1)) if (point.t >= spaced[spaced.length - 1].t + 10) spaced.push(point);
  if (spaced.length < 3) return [];
  return spaced.map((point) => `${formatChapterStamp(point.t)} ${point.label}`);
}

export function buildDescription(scriptObj, visuals, music, chapters = []) {
  const sourceLines = (scriptObj.sources || []).map(
    (s, i) => `[${i + 1}] ${s.name}: ${s.url}`
  );
  const creditLines = (visuals || []).filter((v) => v.source).map(
    (v) => `- ${v.id} (${v.license}; ${v.creator || "creator not listed"}): ${v.source}`
  );
  const usesPexels = (visuals || []).some((visual) => visual.license === "Pexels License");
  const sourceBlock = sourceLines.length ? ["Sources:", ...sourceLines, ""] : [];
  return [
    scriptObj.hook || scriptObj.title,
    "",
    ...(chapters.length ? [...chapters, ""] : []),
    ...(scriptObj.isFiction ? ["This is a work of fiction.", ""] : []),
    ...sourceBlock,
    "Visual Credits:",
    ...(creditLines.length ? creditLines : ["Original animated motion graphics; no stock media used."]),
    ...(music?.attribution ? [`Music: ${music.attribution}`] : []),
    ...(usesPexels ? ["Stock footage provided by Pexels: https://www.pexels.com"] : []),
    "",
    "Disclosure: Narration and editing include synthetic/AI-assisted media.",
  ].join("\n");
}

async function extractThumbnail(videoPath, thumbPath) {
  await execFileAsync("ffmpeg", [
    "-y", "-ss", "1", "-i", videoPath,
    "-vf", "thumbnail=50,scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720",
    "-frames:v", "1", "-q:v", "2", thumbPath,
  ]);
}

/**
 * Upload video to YouTube Data API v3 with synthetic disclosure, publishAt, thumbnail, and credits.
 */
export async function uploadVideo(
  { videoId, topic, scriptObj, visuals, videoPath, music, chapters = [] },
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
  const description = buildDescription(scriptObj, visuals, music, chapters);
  const metadata = {
    snippet: {
      title: scriptObj.title.slice(0, 100),
      description,
      categoryId: "27", // Education
    },
    status: {
      privacyStatus: "private",
      publishAt,
      selfDeclaredMadeForKids: Boolean(getNicheProfile().madeForKids),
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

  recordPublishedMeta({
    videoId, youtubeVideoId: ytId, publishAt, title: scriptObj.title, hook: scriptObj.hook || "",
    niche: getNicheProfile().id, contentMode: scriptObj.contentMode || "research",
    sceneCount: (scriptObj.scenes || []).length, uploadedAt: new Date().toISOString(),
  });
  recordUploadQuota(getSettings().uploadQuotaCost ?? 1600);
  recordPublishedTopic(topic);
  auditLog(videoId, "upload", "ok", { youtubeVideoId: ytId, publishAt });
  return { youtubeVideoId: ytId, publishAt };
}

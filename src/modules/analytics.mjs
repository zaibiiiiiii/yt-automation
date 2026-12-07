import { auditLog } from "../core/audit.mjs";
import { readJson, writeJson } from "../core/env.mjs";
import { recordRetentionMetric } from "../core/guardrails.mjs";
import { ytFetch } from "../core/youtubeAuth.mjs";

const WEIGHTS_PATH = "state/analytics_weights.json";
const META_PATH = "state/published_meta.json";
const MIN_SAMPLE = 5; // below this, learned weights would be noise, so defaults stay in force
const STOP = new Set(["the", "and", "for", "that", "with", "this", "from", "what", "why", "how", "are", "was", "has", "have", "not", "you", "its", "into", "new"]);

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const tokens = (text) => [...new Set(String(text || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 3 && !STOP.has(w)))];

/**
 * Pure: join per-video analytics rows with what we published and derive weights.
 * rows: [{ youtubeVideoId, views, avgViewPct }]; meta: published_meta.videos.
 * Returns null while there are fewer than MIN_SAMPLE videos with real views.
 */
export function computeWeights(rows, metaVideos, { minSample = MIN_SAMPLE } = {}) {
  const byId = new Map((metaVideos || []).map((v) => [v.youtubeVideoId, v]));
  const joined = (rows || [])
    .map((r) => ({ ...r, meta: byId.get(r.youtubeVideoId) }))
    .filter((r) => r.meta && r.views > 0 && Number.isFinite(r.avgViewPct) && r.avgViewPct > 0);
  if (joined.length < minSample) return null;

  const overall = mean(joined.map((r) => r.avgViewPct));
  const totalViews = joined.reduce((s, r) => s + r.views, 0);
  const avgRetentionPct = Number((joined.reduce((s, r) => s + r.avgViewPct * r.views, 0) / totalViews).toFixed(2));
  const avgViewDurationSec = Number(
    (joined.reduce((sum, row) => sum + (Number(row.avgViewDurationSec) || 0) * row.views, 0) / totalViews).toFixed(2)
  );
  const subscribersGained = joined.reduce((sum, row) => sum + (Number(row.subscribersGained) || 0), 0);

  // keyword boosts: words that recur in titles of videos that retain better/worse than average
  const byToken = new Map();
  for (const r of joined) for (const t of tokens(r.meta.title)) byToken.set(t, [...(byToken.get(t) || []), r.avgViewPct]);
  const keywordBoosts = {};
  for (const [token, vals] of byToken) if (vals.length >= 2) keywordBoosts[token] = Number(clamp(mean(vals) / overall, 0.8, 1.3).toFixed(3));

  // hook feature deltas (retention points vs. videos without the feature)
  const features = {
    hasNumber: (h) => /\d/.test(h),
    isQuestion: (h) => h.includes("?"),
    isShort: (h) => h.split(/\s+/).filter(Boolean).length <= 10,
  };
  const hookFeatures = {};
  for (const [name, test] of Object.entries(features)) {
    const withF = joined.filter((r) => r.meta.hook && test(r.meta.hook)).map((r) => r.avgViewPct);
    const without = joined.filter((r) => r.meta.hook && !test(r.meta.hook)).map((r) => r.avgViewPct);
    if (withF.length >= 2 && without.length >= 2) hookFeatures[name] = Number((mean(withF) - mean(without)).toFixed(2));
  }

  // best publish hours (UTC) by average views, only hours with 2+ videos
  const byHour = new Map();
  for (const r of joined) {
    if (!r.meta.publishAt) continue;
    const h = new Date(r.meta.publishAt).getUTCHours();
    byHour.set(h, [...(byHour.get(h) || []), r.views]);
  }
  const bestHoursUtc = [...byHour.entries()].filter(([, v]) => v.length >= 2).sort((a, b) => mean(b[1]) - mean(a[1])).slice(0, 3).map(([h]) => h).sort((a, b) => a - b);

  return { avgRetentionPct, avgViewDurationSec, subscribersGained, keywordBoosts, hookFeatures, bestHoursUtc, sample: joined.length };
}

async function loadVideoMetadata(rows, savedVideos) {
  const byId = new Map((savedVideos || []).filter((video) => video.youtubeVideoId).map((video) => [video.youtubeVideoId, video]));
  const missingIds = [...new Set(rows.map((row) => row.youtubeVideoId).filter((id) => id && !byId.has(id)))];
  for (let offset = 0; offset < missingIds.length; offset += 50) {
    const ids = missingIds.slice(offset, offset + 50);
    const url = `https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${ids.map(encodeURIComponent).join(",")}`;
    const json = await (await ytFetch(url)).json();
    for (const video of json.items || []) {
      if (!video.id) continue;
      byId.set(video.id, {
        youtubeVideoId: video.id,
        title: video.snippet?.title || "",
        publishAt: video.snippet?.publishedAt || "",
        hook: "",
      });
    }
  }
  return [...byId.values()];
}

/** Pull per-video analytics, enrich titles from the channel, and learn weights. */
export async function runAnalyticsFeedback({ dryRun = false } = {}) {
  const empty = { source: null, avgRetentionPct: null, bestHoursUtc: [] };
  if (dryRun || !process.env.YT_REFRESH_TOKEN) {
    auditLog("analytics", "feedback", "skipped_no_live_analytics", { dryRun, connected: Boolean(process.env.YT_REFRESH_TOKEN) });
    return empty;
  }
  let rows = [];
  try {
    const end = new Date().toISOString().slice(0, 10);
    const start = new Date(Date.now() - 90 * 86400_000).toISOString().slice(0, 10);
    const url = `https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==MINE&startDate=${start}&endDate=${end}&metrics=views,averageViewPercentage,averageViewDuration,subscribersGained&dimensions=video&sort=-views&maxResults=50`;
    const json = await (await ytFetch(url)).json();
    rows = (json.rows || []).map((r) => ({
      youtubeVideoId: r[0],
      views: Number(r[1] || 0),
      avgViewPct: Number(r[2]),
      avgViewDurationSec: Number(r[3] || 0),
      subscribersGained: Number(r[4] || 0),
    }));
  } catch (error) {
    auditLog("analytics", "feedback", "live_analytics_unavailable", { error: error instanceof Error ? error.message : String(error) });
    return empty;
  }
  let metaVideos;
  try {
    metaVideos = await loadVideoMetadata(rows, readJson(META_PATH, { videos: [] }).videos);
  } catch (error) {
    auditLog("analytics", "feedback", "video_metadata_unavailable", { error: error instanceof Error ? error.message : String(error) });
    metaVideos = readJson(META_PATH, { videos: [] }).videos;
  }
  const learned = computeWeights(rows, metaVideos);
  if (!learned) {
    auditLog("analytics", "feedback", "not_enough_data", { videosWithViews: rows.filter((r) => r.views > 0).length, needed: MIN_SAMPLE });
    return empty;
  }
  recordRetentionMetric(learned.avgRetentionPct);
  const weights = { source: "youtube-analytics", updatedAt: new Date().toISOString(), ...learned };
  writeJson(WEIGHTS_PATH, weights);
  auditLog("analytics", "feedback", "ok", {
    sample: learned.sample,
    avgRetentionPct: learned.avgRetentionPct,
    avgViewDurationSec: learned.avgViewDurationSec,
    subscribersGained: learned.subscribersGained,
    bestHoursUtc: learned.bestHoursUtc,
  });
  return weights;
}

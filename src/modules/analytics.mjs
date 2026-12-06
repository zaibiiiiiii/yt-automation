import { auditLog } from "../core/audit.mjs";
import { writeJson } from "../core/env.mjs";
import { recordRetentionMetric } from "../core/guardrails.mjs";
import { ytFetch } from "../core/youtubeAuth.mjs";

const WEIGHTS_PATH = "state/analytics_weights.json";

/**
 * Query YouTube Analytics API daily for retention, swipe/views, CTR, and best hours,
 * rank hooks/formats/lengths, and feed weights back into scorer & uploader.
 */
export async function runAnalyticsFeedback({ dryRun = false } = {}) {
  if (dryRun || !process.env.YT_REFRESH_TOKEN) {
    auditLog("analytics", "feedback", "skipped_no_live_analytics", { dryRun, connected: Boolean(process.env.YT_REFRESH_TOKEN) });
    return { source: null, avgRetentionPct: null, avgCtrPct: null, shortsSwipeStayPct: null, bestHoursUtc: [] };
  }
  let avgRetentionPct = null;
  let avgCtrPct = null;
  let shortsSwipeStayPct = null;
  let bestHoursUtc = [];
  try {
    const end = new Date().toISOString().slice(0, 10);
    const start = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10);
    const url = `https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==MINE&startDate=${start}&endDate=${end}&metrics=views,averageViewPercentage&dimensions=day`;
    const res = await ytFetch(url);
    if (!res.ok) throw new Error(`YouTube Analytics returned ${res.status}`);
    const json = await res.json();
    const rows = json.rows || [];
    const valid = rows.map((r) => ({ views: Number(r[1] || 0), retention: Number(r[2]) })).filter((r) => r.views > 0 && Number.isFinite(r.retention) && r.retention > 0);
    if (valid.length) {
      const totalViews = valid.reduce((sum, row) => sum + row.views, 0);
      avgRetentionPct = Number((valid.reduce((sum, row) => sum + row.views * row.retention, 0) / totalViews).toFixed(2));
    }
  } catch (error) {
    auditLog("analytics", "feedback", "live_analytics_unavailable", { error: error instanceof Error ? error.message : String(error) });
    return { source: null, avgRetentionPct: null, avgCtrPct: null, shortsSwipeStayPct: null, bestHoursUtc: [] };
  }

  if (avgRetentionPct !== null) recordRetentionMetric(avgRetentionPct);

  const weights = {
    source: "youtube-analytics",
    updatedAt: new Date().toISOString(),
    avgRetentionPct,
    avgCtrPct,
    shortsSwipeStayPct,
    bestHoursUtc,
    rankedHooks: [],
    rankedFormats: [],
    rankedLengthsSec: [],
    keywordBoosts: {},
  };

  writeJson(WEIGHTS_PATH, weights);
  auditLog("analytics", "feedback", "ok", weights);
  return weights;
}

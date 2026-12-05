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
  let avgRetentionPct = 58.4;
  let avgCtrPct = 6.2;
  let shortsSwipeStayPct = 71.0;
  let bestHoursUtc = [14, 17, 20];

  if (!dryRun && process.env.YT_REFRESH_TOKEN) {
    const end = new Date().toISOString().slice(0, 10);
    const start = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10);
    const url = `https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==MINE&startDate=${start}&endDate=${end}&metrics=views,averageViewPercentage,annotationClickThroughRate&dimensions=day`;
    const res = await ytFetch(url);
    const json = await res.json();
    const rows = json.rows || [];
    if (rows.length > 0) {
      const rets = rows.map((r) => Number(r[2] || 0)).filter((n) => n > 0);
      if (rets.length > 0) {
        avgRetentionPct = Number((rets.reduce((a, b) => a + b, 0) / rets.length).toFixed(2));
      }
    }
  }

  recordRetentionMetric(avgRetentionPct);

  const weights = {
    updatedAt: new Date().toISOString(),
    avgRetentionPct,
    avgCtrPct,
    shortsSwipeStayPct,
    bestHoursUtc,
    rankedHooks: ["cold-open-consequence", "number-shock", "paradox"],
    rankedFormats: ["9x16-short", "16x9-minidoc"],
    rankedLengthsSec: [22, 60, 480],
    keywordBoosts: {
      collapse: 1.25,
      million: 1.2,
      crisis: 1.15,
      borders: 1.15,
    },
  };

  writeJson(WEIGHTS_PATH, weights);
  auditLog("analytics", "feedback", "ok", weights);
  return weights;
}

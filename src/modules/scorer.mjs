import { getSettings, readJson, writeJson } from "../core/env.mjs";

const HISTORY_PATH = "state/history.json";
const WEIGHTS_PATH = "state/analytics_weights.json";

function normalizeTitle(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenSet(title) {
  return new Set(normalizeTitle(title).split(" ").filter((w) => w.length > 2));
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

/**
 * Score = trendVelocity * nicheFit * competitionGap * sourceCount (+ analytics feedback weight)
 * Applies blocklist, deduplication, and 14-day topic cooldown buffer.
 */
export function scoreAndSelectTopics(candidates, { limit = 3 } = {}) {
  const settings = getSettings();
  const blocklist = readJson("config/blocklist.json", { blockedTerms: [], blockedDomains: [] });
  const history = readJson(HISTORY_PATH, { published: [], attempted: [] });
  const weights = readJson(WEIGHTS_PATH, { hookBoosts: {}, formatBoosts: {}, keywordBoosts: {} });

  const bufferMs = (settings.bufferDays ?? 14) * 24 * 60 * 60 * 1000;
  const now = Date.now();
  const recentTopics = [...(history.published || []), ...(history.attempted || [])].filter(
    (h) => now - new Date(h.ts).getTime() < bufferMs
  );

  // 1. Blocklist + 14-day buffer filter
  const filtered = candidates.filter((c) => {
    const lowerTitle = String(c.title || "").toLowerCase();
    const lowerUrl = String(c.url || "").toLowerCase();
    if (blocklist.blockedTerms.some((t) => lowerTitle.includes(t.toLowerCase()))) return false;
    if (blocklist.blockedDomains.some((d) => lowerUrl.includes(d.toLowerCase()))) return false;

    const cTokens = tokenSet(c.title);
    for (const prev of recentTopics) {
      if (prev.url === c.url || jaccard(cTokens, tokenSet(prev.title)) >= 0.55) {
        return false;
      }
    }
    return true;
  });

  // 2. Group near-duplicate candidates across sources to compute sourceCount
  const clusters = [];
  for (const item of filtered) {
    const itemTokens = tokenSet(item.title);
    const match = clusters.find((cl) => jaccard(itemTokens, cl.tokens) >= 0.55);
    if (match) {
      match.sources.add(item.source);
      match.items.push(item);
      if (item.engagement > match.primary.engagement) match.primary = item;
    } else {
      clusters.push({
        tokens: itemTokens,
        sources: new Set([item.source]),
        items: [item],
        primary: item,
      });
    }
  }

  // 3. Score each cluster
  const nicheWords = (settings.nicheKeywords || []).map((k) => k.toLowerCase());
  const scored = clusters.map((cl) => {
    const item = cl.primary;
    const ageHours = Math.max(1, (now - new Date(item.publishedAt).getTime()) / 3_600_000);
    const trendVelocity = Math.min(10, Math.max(0.5, (item.engagement + 20) / (ageHours * 10)));

    const lower = item.title.toLowerCase();
    const nicheMatches = nicheWords.filter((kw) => lower.includes(kw)).length;
    const nicheFit = 1 + nicheMatches * 0.8;

    // Higher competitionGap if not already saturated on YouTube mostPopular
    const onYtPopular = cl.sources.has("youtube_most_popular");
    const competitionGap = onYtPopular ? 0.6 : 1.5;

    const sourceCount = cl.sources.size;

    let analyticsMultiplier = 1.0;
    for (const [kw, boost] of Object.entries(weights.source === "youtube-analytics" ? weights.keywordBoosts || {} : {})) {
      if (lower.includes(kw.toLowerCase())) analyticsMultiplier *= boost;
    }

    const score = Number(
      (trendVelocity * nicheFit * competitionGap * sourceCount * analyticsMultiplier).toFixed(3)
    );

    return {
      ...item,
      sources: [...cl.sources],
      sourceItems: cl.items
        .filter((source, index, all) => all.findIndex((item) => item.url === source.url) === index)
        .slice(0, 5),
      sourceCount,
      score,
      metrics: { trendVelocity, nicheFit, competitionGap, sourceCount, analyticsMultiplier },
    };
  });

  scored.sort((a, b) => b.score - a.score);
  // Select from the strongest candidates with controlled variety instead of repeating
  // the single top-scoring trend on every run.
  const pool = scored.slice(0, Math.min(scored.length, Math.max(limit * 4, 8)));
  const selected = [];
  while (pool.length && selected.length < limit) {
    const weights = pool.map((item, index) => Math.max(1, pool.length - index));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let pick = Math.random() * total;
    let index = 0;
    while (index < weights.length - 1 && (pick -= weights[index]) > 0) index++;
    selected.push(pool.splice(index, 1)[0]);
  }
  return selected;
}

export function recordTopicAttempt(topic) {
  const history = readJson(HISTORY_PATH, { published: [], attempted: [] });
  const attempted = history.attempted || [];
  if (!attempted.some((entry) => entry.id === topic.id)) {
    attempted.push({ id: topic.id, title: topic.title, url: topic.url, ts: new Date().toISOString() });
  }
  const cutoff = Date.now() - 45 * 24 * 60 * 60 * 1000;
  history.attempted = attempted.filter((entry) => new Date(entry.ts).getTime() >= cutoff).slice(-300);
  writeJson(HISTORY_PATH, history);
}

export function recordPublishedTopic(topic) {
  const history = readJson(HISTORY_PATH, { published: [], attempted: [] });
  history.published.push({
    id: topic.id,
    title: topic.title,
    url: topic.url,
    ts: new Date().toISOString(),
  });
  writeJson(HISTORY_PATH, history);
}

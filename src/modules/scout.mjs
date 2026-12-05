import { getSettings } from "../core/env.mjs";
import { ytFetch } from "../core/youtubeAuth.mjs";

function parseXmlItems(xml, sourceName) {
  const items = [];
  const itemRegex = /<(?:item|entry)[\s\S]*?<\/(?:item|entry)>/gi;
  const matches = xml.match(itemRegex) || [];
  for (const block of matches.slice(0, 15)) {
    const title = (block.match(/<title[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i)?.[1] || "").trim();
    const link =
      block.match(/<link[^>]*href=["']([^"']+)["']/i)?.[1] ||
      block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] ||
      "";
    const pubDate =
      block.match(/<(?:pubDate|updated|published)[^>]*>([\s\S]*?)<\/(?:pubDate|updated|published)>/i)?.[1] || "";
    if (title && link) {
      items.push({
        id: `${sourceName}:${Buffer.from(link).toString("base64url").slice(0, 16)}`,
        title: title.replace(/<[^>]+>/g, "").trim(),
        url: link.trim(),
        source: sourceName,
        publishedAt: pubDate ? new Date(pubDate).toISOString() : new Date().toISOString(),
        engagement: 50,
      });
    }
  }
  return items;
}

async function fetchHackerNews() {
  const topRes = await fetch("https://hacker-news.firebaseio.com/v0/topstories.json");
  if (!topRes.ok) return [];
  const ids = (await topRes.json()).slice(0, 15);
  const stories = await Promise.all(
    ids.map(async (id) => {
      const r = await fetch(`https://hacker-news.firebaseio.com/v0/item/${id}.json`);
      return r.ok ? r.json() : null;
    })
  );
  return stories
    .filter((s) => s && s.title && s.url)
    .map((s) => ({
      id: `hn:${s.id}`,
      title: s.title,
      url: s.url,
      source: "hackernews",
      publishedAt: new Date((s.time || Date.now() / 1000) * 1000).toISOString(),
      engagement: (s.score || 0) + (s.descendants || 0) * 2,
    }));
}

async function fetchReddit(subreddits) {
  const out = [];
  for (const sub of subreddits) {
    try {
      const res = await fetch(`https://www.reddit.com/r/${sub}/hot.json?limit=10`, {
        headers: { "User-Agent": "yt-automation/1.0" },
      });
      if (!res.ok) continue;
      const json = await res.json();
      for (const child of json?.data?.children || []) {
        const d = child.data;
        if (!d?.title) continue;
        out.push({
          id: `reddit:${d.id}`,
          title: d.title,
          url: `https://www.reddit.com${d.permalink}`,
          source: `reddit:${sub}`,
          publishedAt: new Date((d.created_utc || Date.now() / 1000) * 1000).toISOString(),
          engagement: (d.score || 0) + (d.num_comments || 0) * 3,
        });
      }
    } catch {
      // Non-fatal source failure
    }
  }
  return out;
}

async function fetchRssFeeds(urls, sourceTag = "rss") {
  const out = [];
  for (const url of urls) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": "yt-automation/1.0" } });
      if (!res.ok) continue;
      const xml = await res.text();
      out.push(...parseXmlItems(xml, sourceTag));
    } catch {
      // Non-fatal
    }
  }
  return out;
}

async function fetchGitHubTrending() {
  try {
    const res = await fetch("https://github.com/trending", {
      headers: { "User-Agent": "yt-automation/1.0" },
    });
    if (!res.ok) return [];
    const html = await res.text();
    const repoMatches = [...html.matchAll(/<h2[^>]*>[\s\S]*?<a[^>]*href="(\/[^/]+\/[^/"]+)"/gi)];
    return repoMatches.slice(0, 10).map((m) => {
      const repoPath = m[1].trim();
      return {
        id: `github:${repoPath.slice(1)}`,
        title: `Trending Repository: ${repoPath.slice(1)}`,
        url: `https://github.com${repoPath}`,
        source: "github_trending",
        publishedAt: new Date().toISOString(),
        engagement: 120,
      };
    });
  } catch {
    return [];
  }
}

async function fetchGoogleTrends(region = "US") {
  return fetchRssFeeds(
    [`https://trends.google.com/trending/rss?geo=${encodeURIComponent(region)}`],
    "google_trends"
  );
}

async function fetchYouTubeMostPopular(region = "US") {
  if (!process.env.YT_REFRESH_TOKEN) return [];
  try {
    const url = `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&chart=mostPopular&regionCode=${encodeURIComponent(
      region
    )}&maxResults=10`;
    const res = await ytFetch(url);
    const json = await res.json();
    return (json.items || []).map((v) => ({
      id: `yt:${v.id}`,
      title: v.snippet?.title || "",
      url: `https://www.youtube.com/watch?v=${v.id}`,
      source: "youtube_most_popular",
      publishedAt: v.snippet?.publishedAt || new Date().toISOString(),
      engagement: Number(v.statistics?.viewCount || 0) / 1000,
    }));
  } catch {
    return [];
  }
}

/**
 * Run all topic scouts and return normalized candidate list.
 */
export async function scoutTopics({ dryRun = false } = {}) {
  if (dryRun) {
    return [
      {
        id: "hn:sample-1",
        title: "Why One Line of Forgotten Code Cost Knight Capital $440 Million in 45 Minutes",
        url: "https://news.ycombinator.com/item?id=sample1",
        source: "hackernews",
        publishedAt: new Date().toISOString(),
        engagement: 480,
      },
      {
        id: "rss:sample-2",
        title: "How Europe's 1914 Borders Triggered a Century of Geopolitical Shocks",
        url: "https://feeds.bbci.co.uk/news/world/sample2",
        source: "rss",
        publishedAt: new Date().toISOString(),
        engagement: 260,
      },
    ];
  }

  const settings = getSettings();
  const [hn, reddit, rss, gh, trends, yt] = await Promise.all([
    fetchHackerNews().catch(() => []),
    fetchReddit(settings.subreddits || []),
    fetchRssFeeds(settings.rssFeeds || [], "rss"),
    fetchGitHubTrending(),
    fetchGoogleTrends(settings.youtubeRegion || "US"),
    fetchYouTubeMostPopular(settings.youtubeRegion || "US"),
  ]);

  return [...hn, ...reddit, ...rss, ...gh, ...trends, ...yt];
}

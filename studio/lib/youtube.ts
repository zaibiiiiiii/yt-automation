export async function getYouTubeAccessTokenFromEnv(refreshTokenOverride?: string | null): Promise<string | null> {
  const clientId = process.env.YT_CLIENT_ID;
  const clientSecret = process.env.YT_CLIENT_SECRET;
  const refreshToken = refreshTokenOverride || process.env.YT_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) return null;

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    cache: "no-store",
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { access_token?: string };
  return json.access_token || null;
}

export interface ConnectedChannel {
  connected: boolean;
  id?: string;
  title?: string;
  customUrl?: string;
  thumbnail?: string;
  subscribers?: string;
  views?: string;
  videos?: string;
  oauthConfigured: boolean;
}

export async function getConnectedYouTubeChannel(refreshTokenOverride?: string | null): Promise<ConnectedChannel> {
  const oauthConfigured = Boolean(process.env.YT_CLIENT_ID && process.env.YT_CLIENT_SECRET);
  const token = await getYouTubeAccessTokenFromEnv(refreshTokenOverride);
  if (!token) {
    return { connected: false, oauthConfigured };
  }

  try {
    const res = await fetch(
      "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true",
      {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      }
    );
    if (!res.ok) return { connected: false, oauthConfigured };
    const data = (await res.json()) as {
      items?: Array<{
        id: string;
        snippet?: { title?: string; customUrl?: string; thumbnails?: { default?: { url?: string } } };
        statistics?: { subscriberCount?: string; viewCount?: string; videoCount?: string };
      }>;
    };
    const ch = data.items?.[0];
    if (!ch) return { connected: false, oauthConfigured };
    return {
      connected: true,
      oauthConfigured,
      id: ch.id,
      title: ch.snippet?.title,
      customUrl: ch.snippet?.customUrl,
      thumbnail: ch.snippet?.thumbnails?.default?.url,
      subscribers: ch.statistics?.subscriberCount,
      views: ch.statistics?.viewCount,
      videos: ch.statistics?.videoCount,
    };
  } catch {
    return { connected: false, oauthConfigured };
  }
}

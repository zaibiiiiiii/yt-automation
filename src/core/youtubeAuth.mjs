import { recordApiResult } from "./guardrails.mjs";

let cachedToken = null;
let cachedExpiresAt = 0;

/**
 * Exchange YT_REFRESH_TOKEN + YT_CLIENT_ID + YT_CLIENT_SECRET for a fresh OAuth2 access token.
 */
export async function getYouTubeAccessToken() {
  if (cachedToken && Date.now() < cachedExpiresAt - 60_000) {
    return cachedToken;
  }

  const clientId = process.env.YT_CLIENT_ID;
  const clientSecret = process.env.YT_CLIENT_SECRET;
  const refreshToken = process.env.YT_REFRESH_TOKEN;

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error("Missing YT_CLIENT_ID, YT_CLIENT_SECRET, or YT_REFRESH_TOKEN in environment");
  }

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
  });

  if (!res.ok) {
    recordApiResult(false);
    const errText = await res.text();
    throw new Error(`OAuth refresh failed (${res.status}): ${errText}`);
  }

  const json = await res.json();
  cachedToken = json.access_token;
  cachedExpiresAt = Date.now() + (json.expires_in || 3600) * 1000;
  recordApiResult(true);
  return cachedToken;
}

/**
 * Authenticated fetch wrapper for YouTube Data & Analytics APIs with automatic error-streak tracking.
 */
export async function ytFetch(url, options = {}) {
  const token = await getYouTubeAccessToken();
  const headers = {
    Authorization: `Bearer ${token}`,
    ...(options.headers || {}),
  };

  const res = await fetch(url, { ...options, headers });
  if (!res.ok) {
    recordApiResult(false);
    const errText = await res.text();
    throw new Error(`YouTube API error ${res.status} on ${url}: ${errText}`);
  }
  recordApiResult(true);
  return res;
}

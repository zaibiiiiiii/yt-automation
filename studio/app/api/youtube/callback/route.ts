import { NextRequest, NextResponse } from "next/server";
import { encryptAppSecret, YT_REFRESH_COOKIE } from "@/lib/auth";

const OAUTH_STATE_COOKIE = "yt_auto_oauth_state";

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const expectedState = req.cookies.get(OAUTH_STATE_COOKIE)?.value;
  const clientId = process.env.YT_CLIENT_ID;
  const clientSecret = process.env.YT_CLIENT_SECRET;

  if (!state || !expectedState || state !== expectedState) {
    const response = NextResponse.redirect(new URL("/?youtubeError=oauth_state", req.nextUrl.origin));
    response.cookies.set(OAUTH_STATE_COOKIE, "", { path: "/api/youtube/callback", maxAge: 0 });
    return response;
  }

  if (!code || !clientId || !clientSecret) {
    const response = NextResponse.redirect(new URL("/?youtubeError=oauth_config", req.nextUrl.origin));
    response.cookies.set(OAUTH_STATE_COOKIE, "", { path: "/api/youtube/callback", maxAge: 0 });
    return response;
  }

  const redirectUri = `${req.nextUrl.origin}/api/youtube/callback`;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  const data = (await res.json()) as { refresh_token?: string; error?: string; error_description?: string };
  if (!res.ok || !data.refresh_token) {
    const response = NextResponse.redirect(new URL("/?youtubeError=oauth_exchange", req.nextUrl.origin));
    response.cookies.set(OAUTH_STATE_COOKIE, "", { path: "/api/youtube/callback", maxAge: 0 });
    return response;
  }

  const encryptedRefreshToken = await encryptAppSecret(data.refresh_token);
  const response = NextResponse.redirect(new URL("/?youtubeConnected=1", req.nextUrl.origin));
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.cookies.set(YT_REFRESH_COOKIE, encryptedRefreshToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api",
    maxAge: 60 * 60 * 24 * 90,
  });
  response.cookies.set(OAUTH_STATE_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/youtube/callback",
    maxAge: 0,
  });
  return response;
}

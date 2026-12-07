import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";

const OAUTH_STATE_COOKIE = "yt_auto_oauth_state";

export async function GET(req: NextRequest) {
  const clientId = process.env.YT_CLIENT_ID;
  if (!clientId) {
    return NextResponse.json(
      { error: "Set YT_CLIENT_ID and YT_CLIENT_SECRET in Vercel Environment Variables first." },
      { status: 400 }
    );
  }

  const origin = req.nextUrl.origin;
  const redirectUri = `${origin}/api/youtube/callback`;
  const scope = [
    "https://www.googleapis.com/auth/youtube.upload",
    "https://www.googleapis.com/auth/youtube.readonly",
    "https://www.googleapis.com/auth/youtube.force-ssl",
    "https://www.googleapis.com/auth/yt-analytics.readonly",
  ].join(" ");

  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", scope);
  authUrl.searchParams.set("access_type", "offline");
  authUrl.searchParams.set("prompt", "consent");
  const state = randomBytes(32).toString("base64url");
  authUrl.searchParams.set("state", state);

  const response = NextResponse.redirect(authUrl.toString());
  response.cookies.set(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/youtube/callback",
    maxAge: 10 * 60,
  });
  return response;
}

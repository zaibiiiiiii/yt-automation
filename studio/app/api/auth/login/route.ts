import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, signSession, verifyCredentials } from "@/lib/auth";
import { hasSameOrigin } from "@/lib/request-security";
import { checkLoginAllowed, clearLoginFailures, clientKey, recordLoginFailure } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  try {
    if (!hasSameOrigin(req)) {
      return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
    }
    const key = clientKey(req.headers);
    const gate = checkLoginAllowed(key);
    if (!gate.allowed) {
      return NextResponse.json(
        { error: "Too many attempts. Try again later." },
        { status: 429, headers: { "Retry-After": String(gate.retryAfterSec) } }
      );
    }
    const body = (await req.json()) as { username?: string; password?: string };
    const username = String(body.username || "").trim();
    const password = String(body.password || "");

    if (!verifyCredentials(username, password)) {
      recordLoginFailure(key);
      return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
    }

    clearLoginFailures(key);
    const token = await signSession(username);
    const res = NextResponse.json({ ok: true, user: username });
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Login failed" },
      { status: 500 }
    );
  }
}

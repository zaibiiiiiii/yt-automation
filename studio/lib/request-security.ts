import { NextRequest } from "next/server";

/** Reject browser mutations whose Origin is not this application. */
export function hasSameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === req.nextUrl.origin;
  } catch {
    return false;
  }
}

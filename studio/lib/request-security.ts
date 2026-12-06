import type { NextRequest } from "next/server";

/** Reject browser mutations whose Origin is not this application. */
export function hasSameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  try {
    const host = req.headers.get("host");
    if (!host) return false;
    const forwardedProto = req.headers.get("x-forwarded-proto")?.split(",")[0].trim();
    const protocol = forwardedProto ? `${forwardedProto}:` : req.nextUrl.protocol;
    const requestOrigin = new URL(`${protocol}//${host}`).origin;
    if (origin) return new URL(origin).origin === requestOrigin;
    const referer = req.headers.get("referer");
    if (!referer) return false;
    const refererUrl = new URL(referer);
    return refererUrl.origin === requestOrigin;
  } catch {
    return false;
  }
}

import { NextRequest, NextResponse } from "next/server";
import { getDashboardStatus } from "@/lib/automationClient";
import { decryptAppSecret, YT_REFRESH_COOKIE } from "@/lib/auth";

export async function GET(req: NextRequest) {
  try {
    const refreshToken = await decryptAppSecret(req.cookies.get(YT_REFRESH_COOKIE)?.value);
    const status = await getDashboardStatus(refreshToken);
    return NextResponse.json(status);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load status" },
      { status: 500 }
    );
  }
}

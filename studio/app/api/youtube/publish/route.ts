import { NextRequest, NextResponse } from "next/server";
import { decryptAppSecret, encryptAppSecret, YT_REFRESH_COOKIE } from "@/lib/auth";
import { hasSameOrigin } from "@/lib/request-security";
import { getYouTubeAccessTokenFromEnv } from "@/lib/youtube";
import { getArtifactVideo } from "@/lib/githubVideoArtifact";
import {
  createResumableUploadSession,
  parseUploadMetadata,
  validateUploadSize,
  YT_UPLOAD_CHUNK_BYTES,
  YT_UPLOAD_SESSION_COOKIE,
} from "@/lib/youtubeUpload";

export async function POST(req: NextRequest) {
  if (!hasSameOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }

  try {
    const refreshToken = await decryptAppSecret(req.cookies.get(YT_REFRESH_COOKIE)?.value);
    const token = await getYouTubeAccessTokenFromEnv(refreshToken);
    if (!token) {
      return NextResponse.json({ error: "YouTube account is not connected" }, { status: 400 });
    }

    const body = (await req.json()) as Record<string, unknown>;
    const runId = Number(body.runId);
    const format = String(body.format || "9x16");
    if (!Number.isSafeInteger(runId) || runId <= 0 || !["9x16", "16x9"].includes(format)) {
      return NextResponse.json({ error: "Run ID or video format is invalid" }, { status: 400 });
    }

    const ghToken = process.env.GITHUB_TOKEN;
    const ghRepo = process.env.GITHUB_REPO;
    if (!ghToken || !ghRepo || !/^[\w.-]+\/[\w.-]+$/.test(ghRepo)) {
      return NextResponse.json({ error: "GitHub release access is not configured" }, { status: 400 });
    }

    const releaseResponse = await fetch(
      `https://api.github.com/repos/${ghRepo}/releases/tags/run-${runId}`,
      {
        headers: { Authorization: `Bearer ${ghToken}`, Accept: "application/vnd.github+json" },
        cache: "no-store",
      }
    );
    let assetSize: number | undefined;
    if (releaseResponse.ok) {
      const release = (await releaseResponse.json()) as {
        assets?: Array<{ name: string; size: number }>;
      };
      assetSize = release.assets?.find((item) => item.name.endsWith(`-${format}.mp4`))?.size;
    }
    if (!assetSize) {
      const artifactVideo = await getArtifactVideo(String(runId), format as "9x16" | "16x9", ghToken, ghRepo);
      assetSize = artifactVideo?.bytes.length;
    }
    if (!assetSize) {
      return NextResponse.json({ error: `No ${format} MP4 was saved for this run` }, { status: 404 });
    }

    const fileSize = validateUploadSize(assetSize);
    const metadata = parseUploadMetadata({
      title: body.title,
      description:
        body.description || "Disclosure: Narration and editing include synthetic/AI-assisted media.",
      tags: body.tags || [],
      privacyStatus: body.privacyStatus || "private",
      madeForKids: body.madeForKids,
      publishAt: body.publishAt || "",
      containsSyntheticMedia: true,
    });
    const uploadUrl = await createResumableUploadSession(token, fileSize, metadata);
    const encryptedSession = await encryptAppSecret(JSON.stringify({ uploadUrl, fileSize }));
    const response = NextResponse.json({
      ok: true,
      fileSize,
      chunkSize: YT_UPLOAD_CHUNK_BYTES,
    });
    response.cookies.set(YT_UPLOAD_SESSION_COOKIE, encryptedSession, {
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.NODE_ENV === "production",
      path: "/api/youtube/upload-file",
      maxAge: 60 * 60,
    });
    return response;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not start YouTube publish" },
      { status: 400 }
    );
  }
}

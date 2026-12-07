import { NextRequest, NextResponse } from "next/server";
import {
  decryptAppSecret,
  encryptAppSecret,
  YT_REFRESH_COOKIE,
} from "@/lib/auth";
import { hasSameOrigin } from "@/lib/request-security";
import { getYouTubeAccessTokenFromEnv } from "@/lib/youtube";
import {
  createResumableUploadSession,
  parseUploadMetadata,
  validateUploadSize,
  YT_UPLOAD_CHUNK_BYTES,
  YT_UPLOAD_SESSION_COOKIE,
} from "@/lib/youtubeUpload";

const MAX_RESUMABLE_CHUNK_BYTES = 256 * 1024;

function setSessionCookie(response: NextResponse, value: string, maxAge: number) {
  response.cookies.set(YT_UPLOAD_SESSION_COOKIE, value, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/api/youtube/upload-file",
    maxAge,
  });
}

export async function POST(req: NextRequest) {
  if (!hasSameOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }

  try {
    const refreshToken = await decryptAppSecret(req.cookies.get(YT_REFRESH_COOKIE)?.value);
    const token = await getYouTubeAccessTokenFromEnv(refreshToken);
    if (!token) {
      return NextResponse.json({ error: "YouTube account not connected yet." }, { status: 400 });
    }

    const body = (await req.json()) as Record<string, unknown>;
    const fileSize = validateUploadSize(body.fileSize);
    const metadata = parseUploadMetadata(body);
    const uploadUrl = await createResumableUploadSession(token, fileSize, metadata);
    const encryptedSession = await encryptAppSecret(JSON.stringify({ uploadUrl, fileSize }));
    const response = NextResponse.json({
      ok: true,
      nextOffset: 0,
      chunkSize: YT_UPLOAD_CHUNK_BYTES,
      fileSize,
    });
    setSessionCookie(response, encryptedSession, 60 * 60);
    return response;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not start YouTube upload" },
      { status: 400 }
    );
  }
}

export async function PUT(req: NextRequest) {
  if (!hasSameOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }

  try {
    const refreshToken = await decryptAppSecret(req.cookies.get(YT_REFRESH_COOKIE)?.value);
    const token = await getYouTubeAccessTokenFromEnv(refreshToken);
    if (!token) {
      return NextResponse.json({ error: "YouTube account not connected yet." }, { status: 400 });
    }

    const encryptedSession = req.cookies.get(YT_UPLOAD_SESSION_COOKIE)?.value;
    const sessionText = await decryptAppSecret(encryptedSession);
    if (!sessionText) {
      return NextResponse.json({ error: "Upload session expired. Start the upload again." }, { status: 409 });
    }
    const session = JSON.parse(sessionText) as { uploadUrl?: string; fileSize?: number };
    const fileSize = validateUploadSize(session.fileSize);
    const uploadUrl = new URL(String(session.uploadUrl || ""));
    if (
      uploadUrl.origin !== "https://www.googleapis.com" ||
      !uploadUrl.pathname.startsWith("/upload/youtube/v3/videos")
    ) {
      return NextResponse.json({ error: "Invalid upload session" }, { status: 409 });
    }

    const range = req.headers.get("content-range") || "";
    const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(range);
    if (!match) return NextResponse.json({ error: "A valid Content-Range header is required" }, { status: 400 });

    const start = Number(match[1]);
    const end = Number(match[2]);
    const total = Number(match[3]);
    const chunk = Buffer.from(await req.arrayBuffer());
    if (
      total !== fileSize ||
      start < 0 ||
      end < start ||
      end >= total ||
      end - start + 1 !== chunk.length ||
      chunk.length === 0 ||
      chunk.length > YT_UPLOAD_CHUNK_BYTES ||
      (end + 1 < total && (start % MAX_RESUMABLE_CHUNK_BYTES !== 0 || chunk.length % MAX_RESUMABLE_CHUNK_BYTES !== 0))
    ) {
      return NextResponse.json({ error: "Upload chunk range or size is invalid" }, { status: 400 });
    }

    const uploadResponse = await fetch(uploadUrl, {
      method: "PUT",
      redirect: "manual",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "video/mp4",
        "Content-Length": String(chunk.length),
        "Content-Range": range,
      },
      body: chunk,
      cache: "no-store",
    });

    if (uploadResponse.status === 308) {
      const receivedRange = uploadResponse.headers.get("range");
      const received = receivedRange ? /bytes=\d+-(\d+)/.exec(receivedRange) : null;
      const nextOffset = received ? Number(received[1]) + 1 : 0;
      return NextResponse.json({ ok: true, complete: false, nextOffset });
    }

    const result = (await uploadResponse.json().catch(() => null)) as
      | { id?: string; error?: { message?: string } }
      | null;
    if (!uploadResponse.ok || !result?.id) {
      return NextResponse.json(
        { error: result?.error?.message || `YouTube upload failed (${uploadResponse.status})` },
        { status: 502 }
      );
    }

    const response = NextResponse.json({
      ok: true,
      complete: true,
      youtubeVideoId: result.id,
      url: `https://www.youtube.com/watch?v=${result.id}`,
      nextOffset: fileSize,
    });
    setSessionCookie(response, "", 0);
    return response;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "YouTube upload failed" },
      { status: 400 }
    );
  }
}

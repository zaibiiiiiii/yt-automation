import { NextRequest, NextResponse } from "next/server";
import { getArtifactVideo } from "@/lib/githubVideoArtifact";

function rangeResponse(req: NextRequest, bytes: Buffer, filename: string, download: boolean) {
  let start = 0;
  let end = bytes.length - 1;
  let status = 200;
  const range = req.headers.get("range");
  if (range) {
    const match = range.match(/^bytes=(\d*)-(\d*)$/);
    if (!match || (!match[1] && !match[2])) {
      return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${bytes.length}` } });
    }
    if (!match[1]) {
      const suffix = Number(match[2]);
      start = Math.max(0, bytes.length - suffix);
    } else {
      start = Number(match[1]);
      if (match[2]) end = Number(match[2]);
    }
    if (start >= bytes.length || start > end) {
      return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${bytes.length}` } });
    }
    end = Math.min(end, bytes.length - 1);
    status = 206;
  }

  const chunk = bytes.subarray(start, end + 1);
  const headers = new Headers({
    "Content-Type": "video/mp4",
    "Content-Length": String(chunk.length),
    "Accept-Ranges": "bytes",
  });
  if (status === 206) headers.set("Content-Range", `bytes ${start}-${end}/${bytes.length}`);
  if (download) headers.set("Content-Disposition", `attachment; filename="${filename}"`);
  const body = new Uint8Array(chunk.length);
  body.set(chunk);
  return new NextResponse(body, { status, headers });
}

export async function GET(req: NextRequest) {
  const runId = req.nextUrl.searchParams.get("runId");
  const format = req.nextUrl.searchParams.get("format") || "9x16";
  const download = req.nextUrl.searchParams.get("download") === "1";

  const ghToken = process.env.GITHUB_TOKEN;
  const ghRepo = process.env.GITHUB_REPO;

  if (!runId || !/^\d+$/.test(runId) || !["9x16", "16x9"].includes(format)) {
    return NextResponse.json({ error: "Invalid runId or video format" }, { status: 400 });
  }
  if (!ghToken || !ghRepo) {
    return NextResponse.json(
      { error: "Video playback is unavailable because server-side GitHub access is not configured." },
      { status: 503 }
    );
  }

  try {
    const relRes = await fetch(
      `https://api.github.com/repos/${ghRepo}/releases/tags/run-${encodeURIComponent(runId)}`,
      {
        headers: {
          Authorization: `Bearer ${ghToken}`,
          Accept: "application/vnd.github+json",
        },
        cache: "no-store",
      }
    );

    if (relRes.ok) {
      const rel = (await relRes.json()) as {
        assets?: Array<{ id: number; name: string; url: string; size: number }>;
      };
      const target = rel.assets?.find((asset) => asset.name.endsWith(`-${format}.mp4`));
      if (target) {
        const reqHeaders: Record<string, string> = {
          Authorization: `Bearer ${ghToken}`,
          Accept: "application/octet-stream",
        };
        const range = req.headers.get("range");
        if (range) reqHeaders.Range = range;
        const vidRes = await fetch(target.url, { headers: reqHeaders });
        if (vidRes.ok || vidRes.status === 206) {
          const headers = new Headers({ "Content-Type": "video/mp4", "Accept-Ranges": "bytes" });
          const cl = vidRes.headers.get("content-length");
          const cr = vidRes.headers.get("content-range");
          if (cl) headers.set("Content-Length", cl);
          if (cr) headers.set("Content-Range", cr);
          if (download) headers.set("Content-Disposition", `attachment; filename="${target.name}"`);
          return new NextResponse(vidRes.body, { status: vidRes.status, headers });
        }
      }
    }

    const artifactVideo = await getArtifactVideo(runId, format as "9x16" | "16x9", ghToken, ghRepo);
    if (!artifactVideo) {
      return NextResponse.json({ error: `No ${format} MP4 was saved for this run.` }, { status: 404 });
    }
    return rangeResponse(req, artifactVideo.bytes, artifactVideo.name, download);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Stream error" },
      { status: 500 }
    );
  }
}

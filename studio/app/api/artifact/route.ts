import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const runId = req.nextUrl.searchParams.get("runId");
  const ghToken = process.env.GITHUB_TOKEN;
  const ghRepo = process.env.GITHUB_REPO;

  if (!runId || !/^\d+$/.test(runId) || !ghToken || !ghRepo) {
    return NextResponse.json({ error: "Missing runId or GitHub config" }, { status: 400 });
  }

  try {
    const listRes = await fetch(
      `https://api.github.com/repos/${ghRepo}/actions/runs/${encodeURIComponent(runId)}/artifacts`,
      {
        headers: {
          Authorization: `Bearer ${ghToken}`,
          Accept: "application/vnd.github+json",
        },
        cache: "no-store",
      }
    );
    if (!listRes.ok) {
      return NextResponse.json({ error: "Could not fetch artifacts" }, { status: 502 });
    }
    const data = (await listRes.json()) as {
      artifacts?: Array<{ id: number; name: string; expired: boolean; archive_download_url: string }>;
    };
    const artifact = data.artifacts?.find((item) => item.name === "rendered-videos" && !item.expired);
    if (!artifact) {
      return NextResponse.json({ error: "No video artifact ready yet for this run" }, { status: 404 });
    }

    const zipRes = await fetch(artifact.archive_download_url, {
      headers: {
        Authorization: `Bearer ${ghToken}`,
        Accept: "application/vnd.github+json",
      },
    });
    if (!zipRes.ok) {
      return NextResponse.json({ error: "Failed to download artifact" }, { status: 502 });
    }

    const bytes = await zipRes.arrayBuffer();
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="video-run-${runId}.zip"`,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Download failed" },
      { status: 500 }
    );
  }
}

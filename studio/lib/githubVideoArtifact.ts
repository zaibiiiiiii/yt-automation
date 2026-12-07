import { unzipSync } from "fflate";

type VideoFiles = { expiresAt: number; files: Map<string, { name: string; bytes: Buffer }> };
const cache = new Map<string, Promise<VideoFiles>>();
const CACHE_TTL_MS = 2 * 60 * 1000;
const MAX_ARCHIVE_BYTES = 300 * 1024 * 1024;

async function loadRunVideos(runId: string, ghToken: string, ghRepo: string): Promise<VideoFiles> {
  const cached = cache.get(runId);
  if (cached) {
    try {
      const value = await cached;
      if (value.expiresAt > Date.now()) return value;
    } catch {
      cache.delete(runId);
    }
  }

  const loading = (async () => {
    const listRes = await fetch(`https://api.github.com/repos/${ghRepo}/actions/runs/${runId}/artifacts?per_page=100`, {
      headers: { Authorization: `Bearer ${ghToken}`, Accept: "application/vnd.github+json" },
      cache: "no-store",
    });
    if (!listRes.ok) throw new Error("Could not list video artifacts for this run");
    const data = (await listRes.json()) as {
      artifacts?: Array<{ name: string; expired: boolean; archive_download_url: string }>;
    };
    const artifact = data.artifacts?.find((item) => item.name === "rendered-videos" && !item.expired);
    if (!artifact) throw new Error("No rendered video artifact exists for this run");

    const zipRes = await fetch(artifact.archive_download_url, {
      headers: { Authorization: `Bearer ${ghToken}`, Accept: "application/vnd.github+json" },
      cache: "no-store",
    });
    if (!zipRes.ok) throw new Error("Could not download the rendered video artifact");
    const archive = new Uint8Array(await zipRes.arrayBuffer());
    if (!archive.length || archive.byteLength > MAX_ARCHIVE_BYTES) throw new Error("Video artifact is empty or too large to preview");

    const files = new Map<string, { name: string; bytes: Buffer }>();
    for (const [entry, content] of Object.entries(unzipSync(archive))) {
      if (!entry.toLowerCase().endsWith(".mp4") || !content.byteLength) continue;
      const format = entry.match(/-(9x16|16x9)\.mp4$/i)?.[1]?.toLowerCase();
      if (format) files.set(format, { name: entry.split(/[\\/]/).pop() || `${runId}-${format}.mp4`, bytes: Buffer.from(content) });
    }
    if (!files.size) throw new Error("The rendered video artifact contains no MP4 files");
    return { expiresAt: Date.now() + CACHE_TTL_MS, files };
  })();

  cache.set(runId, loading);
  while (cache.size > 3) cache.delete(cache.keys().next().value as string);
  try {
    return await loading;
  } catch (error) {
    cache.delete(runId);
    throw error;
  }
}

export async function getArtifactVideo(runId: string, format: "9x16" | "16x9", ghToken: string, ghRepo: string) {
  const run = await loadRunVideos(runId, ghToken, ghRepo);
  return run.files.get(format) || null;
}

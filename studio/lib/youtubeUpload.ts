export const YT_UPLOAD_SESSION_COOKIE = "yt_auto_upload_session";
export const YT_UPLOAD_CHUNK_BYTES = 4 * 1024 * 1024;
const MAX_YOUTUBE_VIDEO_BYTES = 256 * 1024 * 1024 * 1024;

export type UploadPrivacy = "private" | "unlisted" | "public";

export interface YouTubeUploadMetadata {
  title: string;
  description: string;
  tags: string[];
  privacyStatus: UploadPrivacy;
  madeForKids: boolean;
  publishAt?: string;
  containsSyntheticMedia: boolean;
}

export function parseUploadMetadata(input: Record<string, unknown>): YouTubeUploadMetadata {
  const title = String(input.title || "").trim();
  const description = String(input.description || "");
  const rawTags = Array.isArray(input.tags)
    ? input.tags.map((tag) => String(tag))
    : String(input.tags || "").split(",");
  const tags = rawTags.map((tag) => tag.trim()).filter(Boolean);
  const privacyStatus = String(input.privacyStatus || "private");
  const publishAt = String(input.publishAt || "").trim();

  if (!title || title.length > 100) throw new Error("Title must be between 1 and 100 characters");
  if (description.length > 5000) throw new Error("Description must be 5,000 characters or fewer");
  if (!(["private", "unlisted", "public"] as string[]).includes(privacyStatus)) {
    throw new Error("Visibility must be private, unlisted, or public");
  }
  if (tags.some((tag) => tag.length > 100) || tags.join(",").length > 500) {
    throw new Error("Tags exceed YouTube's 500-character limit");
  }

  if (publishAt) {
    const scheduledTime = Date.parse(publishAt);
    if (!Number.isFinite(scheduledTime) || scheduledTime < Date.now() + 60_000) {
      throw new Error("Scheduled publish time must be at least one minute in the future");
    }
  }

  return {
    title,
    description,
    tags,
    privacyStatus: privacyStatus as UploadPrivacy,
    madeForKids: input.madeForKids === true,
    ...(publishAt ? { publishAt: new Date(publishAt).toISOString() } : {}),
    containsSyntheticMedia: input.containsSyntheticMedia === true || input.synthetic === true || input.synthetic === "true",
  };
}

export function validateUploadSize(size: unknown): number {
  const fileSize = Number(size);
  if (!Number.isSafeInteger(fileSize) || fileSize <= 0 || fileSize > MAX_YOUTUBE_VIDEO_BYTES) {
    throw new Error("Video file size must be between 1 byte and 256 GB");
  }
  return fileSize;
}

export async function createResumableUploadSession(
  accessToken: string,
  fileSize: number,
  metadata: YouTubeUploadMetadata
): Promise<string> {
  const status: Record<string, unknown> = {
    privacyStatus: metadata.publishAt ? "private" : metadata.privacyStatus,
    selfDeclaredMadeForKids: metadata.madeForKids,
    containsSyntheticMedia: metadata.containsSyntheticMedia,
  };
  if (metadata.publishAt) status.publishAt = metadata.publishAt;

  const response = await fetch(
    "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(fileSize),
        "X-Upload-Content-Type": "video/mp4",
      },
      body: JSON.stringify({
        snippet: {
          title: metadata.title,
          description: metadata.description,
          tags: metadata.tags,
          categoryId: "27",
        },
        status,
      }),
      cache: "no-store",
    }
  );

  if (!response.ok) {
    const data = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(data?.error?.message || `YouTube upload setup failed (${response.status})`);
  }

  const uploadUrl = response.headers.get("location");
  if (!uploadUrl) throw new Error("YouTube did not return an upload session");
  const parsed = new URL(uploadUrl);
  if (parsed.origin !== "https://www.googleapis.com" || !parsed.pathname.startsWith("/upload/youtube/v3/videos")) {
    throw new Error("YouTube returned an invalid upload session");
  }
  return uploadUrl;
}

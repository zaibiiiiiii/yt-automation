import { NextRequest, NextResponse } from "next/server";
import { getYouTubeAccessTokenFromEnv } from "@/lib/youtube";
import { decryptAppSecret, YT_REFRESH_COOKIE } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const refreshToken = await decryptAppSecret(req.cookies.get(YT_REFRESH_COOKIE)?.value);
  const token = await getYouTubeAccessTokenFromEnv(refreshToken);
  if (!token) {
    return NextResponse.json({ connected: false, videos: [] });
  }

  try {
    const chRes = await fetch(
      "https://www.googleapis.com/youtube/v3/channels?part=contentDetails&mine=true",
      { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }
    );
    if (!chRes.ok) return NextResponse.json({ connected: false, videos: [] });
    const chData = (await chRes.json()) as {
      items?: Array<{ contentDetails?: { relatedPlaylists?: { uploads?: string } } }>;
    };
    const uploadsId = chData.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
    if (!uploadsId) return NextResponse.json({ connected: true, videos: [] });

    const plRes = await fetch(
      `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&playlistId=${encodeURIComponent(
        uploadsId
      )}&maxResults=10`,
      { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }
    );
    if (!plRes.ok) return NextResponse.json({ connected: true, videos: [] });
    const plData = (await plRes.json()) as {
      items?: Array<{ snippet?: { resourceId?: { videoId?: string } } }>;
    };
    const ids = (plData.items || [])
      .map((i) => i.snippet?.resourceId?.videoId)
      .filter(Boolean) as string[];
    if (ids.length === 0) return NextResponse.json({ connected: true, videos: [] });

    const vidRes = await fetch(
      `https://www.googleapis.com/youtube/v3/videos?part=snippet,status,statistics&id=${encodeURIComponent(
        ids.join(",")
      )}`,
      { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }
    );
    const vidData = (await vidRes.json()) as {
      items?: Array<{
        id: string;
        snippet?: { title?: string; publishedAt?: string; thumbnails?: { medium?: { url?: string } } };
        status?: { privacyStatus?: string };
        statistics?: { viewCount?: string; likeCount?: string };
      }>;
    };

    const videos = (vidData.items || []).map((v) => ({
      id: v.id,
      title: v.snippet?.title || "Untitled",
      publishedAt: v.snippet?.publishedAt || "",
      thumbnail: v.snippet?.thumbnails?.medium?.url || "",
      privacyStatus: v.status?.privacyStatus || "private",
      views: v.statistics?.viewCount || "0",
      likes: v.statistics?.likeCount || "0",
    }));

    return NextResponse.json({ connected: true, videos });
  } catch {
    return NextResponse.json({ connected: false, videos: [] });
  }
}

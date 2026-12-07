import fs from "node:fs";
import path from "node:path";
import { auditLog } from "../core/audit.mjs";
import { ROOT_DIR } from "../core/env.mjs";
import { hasPollinationsKey, imageSeed, imageSize, isJpeg, isPng, pollinationsGenerateUrl, pollinationsHeaders, stillPrompt } from "./freeMedia.mjs";

const MAX_CLIP_BYTES = 35 * 1024 * 1024;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const VIDEO_LICENSE_RE = /^(Pexels License|CC0|CC BY(?:-SA)?(?:\s|$)|Public domain)/i;
const IMAGE_LICENSE_RE = /^(CC0|PDM|Public domain|CC BY(?:-SA)?(?:\s|$)|Generated still|Source preview)/i;
const USER_AGENT = "VideoStudio/1.0 (+https://yt-automation-ui.vercel.app)";

function safeQuery(value) {
  return String(value || "").replace(/[^a-zA-Z0-9\s-]/g, " ").split(/\s+/).filter((w) => w.length > 2).slice(0, 7).join(" ") || "documentary cinematic";
}

async function downloadAsset(url, target, maxBytes, acceptedTypes) {
  const response = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(20_000), redirect: "error" });
  if (!response.ok) throw new Error(`Asset download failed (${response.status})`);
  const type = (response.headers.get("content-type") || "").split(";")[0].trim();
  const size = Number(response.headers.get("content-length") || 0);
  if (!acceptedTypes.includes(type) || size > maxBytes) throw new Error("Unsupported media format or oversized asset");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > maxBytes) throw new Error("Media asset is empty or oversized");
  fs.writeFileSync(target, bytes);
  return { type, bytes: bytes.length };
}

async function searchPexels(query, outDir, sceneId, orientation = "landscape") {
  if (!process.env.PEXELS_API_KEY) return null;
  const targetRatio = orientation === "portrait" ? 0.5625 : 1.78;
  try {
    const response = await fetch(`https://api.pexels.com/v1/videos/search?query=${encodeURIComponent(safeQuery(query))}&orientation=${orientation}&size=medium&per_page=8`, {
      headers: { Authorization: process.env.PEXELS_API_KEY }, signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return null;
    const data = await response.json();
    const candidates = (data.videos || []).flatMap((video) => (video.video_files || []).map((file) => ({ video, file })))
      .filter(({ file }) => file.link && file.file_type === "video/mp4" && Math.min(file.width, file.height) >= 720 && Number(file.file_size || 0) <= MAX_CLIP_BYTES)
      .sort((a, b) => Math.abs((a.file.width / a.file.height) - targetRatio) - Math.abs((b.file.width / b.file.height) - targetRatio));
    for (const { video, file } of candidates.slice(0, 4)) {
      const filename = `${sceneId}.mp4`;
      const filepath = path.join(outDir, filename);
      try {
        await downloadAsset(file.link, filepath, MAX_CLIP_BYTES, ["video/mp4"]);
        return { kind: "video", file: filepath, license: "Pexels License", source: video.url, creator: video.user?.name || "Pexels contributor", attributionUrl: "https://www.pexels.com/license/" };
      } catch { /* Try a smaller rendition. */ }
    }
  } catch { /* Scene will use a still image or designed motion graphic. */ }
  return null;
}

async function searchWikimediaVideo(query, outDir, sceneId) {
  try {
    const params = new URLSearchParams({
      action: "query", generator: "search", gsrsearch: `filetype:video ${safeQuery(query)}`,
      gsrnamespace: "6", gsrlimit: "8", prop: "imageinfo", iiprop: "url|size|mime|extmetadata",
      format: "json", formatversion: "2", maxlag: "5",
    });
    const response = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, {
      headers: { "User-Agent": "VideoStudio/1.0 (https://yt-automation-ui.vercel.app; contact: video-studio-operator)", Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return null;
    const data = await response.json();
    const pages = data?.query?.pages || [];
    for (const page of pages) {
      const info = page.imageinfo?.[0];
      const meta = info?.extmetadata || {};
      const license = String(meta.LicenseShortName?.value || meta.UsageTerms?.value || "").replace(/<[^>]*>/g, "").trim();
      const allowedLicense = /^(CC0|CC BY(?:-SA)?(?:\s|$)|Public domain)/i.test(license);
      if (!info?.url || !/^video\/(mp4|webm)$/i.test(info.mime || "") || Number(info.size || 0) > MAX_CLIP_BYTES || !allowedLicense) continue;
      const assetUrl = new URL(info.url);
      if (assetUrl.hostname !== "upload.wikimedia.org" || !/\.(mp4|webm)$/i.test(assetUrl.pathname)) continue;
      const filePath = path.join(outDir, `${sceneId}${path.extname(assetUrl.pathname).toLowerCase()}`);
      try {
        await downloadAsset(assetUrl.toString(), filePath, MAX_CLIP_BYTES, [info.mime]);
        const artist = String(meta.Artist?.value || "Wikimedia Commons contributor").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
        return { kind: "video", file: filePath, license, source: info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, "_"))}`, creator: artist, attributionUrl: info.descriptionurl || "", licenseUrl: meta.LicenseUrl?.value || "" };
      } catch { /* Try another matching file. */ }
    }
  } catch { /* Animated graphics remain the final fallback. */ }
  return null;
}

async function searchWikimediaImage(query, outDir, sceneId) {
  try {
    const params = new URLSearchParams({
      action: "query", generator: "search", gsrsearch: safeQuery(query),
      gsrnamespace: "6", gsrlimit: "10", prop: "imageinfo",
      iiprop: "url|size|mime|extmetadata", iiurlwidth: "1800",
      format: "json", formatversion: "2", maxlag: "5",
    });
    const response = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return null;
    const pages = (await response.json())?.query?.pages || [];
    // JPEGs first: transparent PNGs from Commons often carry a baked-in checkerboard.
    pages.sort((a, b) => Number(/png$/i.test(a?.imageinfo?.[0]?.mime || a?.imageinfo?.[0]?.thumbmime || "")) - Number(/png$/i.test(b?.imageinfo?.[0]?.mime || b?.imageinfo?.[0]?.thumbmime || "")));
    for (const page of pages) {
      const info = page.imageinfo?.[0];
      const meta = info?.extmetadata || {};
      const license = String(meta.LicenseShortName?.value || meta.UsageTerms?.value || "").replace(/<[^>]*>/g, "").trim();
      if (!info?.url || !IMAGE_LICENSE_RE.test(license) || Number(info.thumbsize || info.size || 0) > MAX_IMAGE_BYTES) continue;
      const imageUrl = info.thumburl || info.url;
      const assetUrl = new URL(imageUrl);
      const mime = String(info.thumbmime || info.mime || "").toLowerCase();
      const extension = ({ "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" })[mime];
      if (assetUrl.hostname !== "upload.wikimedia.org" || !extension || !/^image\//i.test(mime)) continue;
      const filepath = path.join(outDir, `${sceneId}${extension}`);
      try {
        await downloadAsset(imageUrl, filepath, MAX_IMAGE_BYTES, [mime]);
        const creator = String(meta.Artist?.value || "Wikimedia Commons contributor").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
        const source = info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, "_"))}`;
        return { kind: "image", file: filepath, license, source, creator, attributionUrl: source, licenseUrl: meta.LicenseUrl?.value || "" };
      } catch { /* Try another openly licensed image. */ }
    }
  } catch { /* Openverse or designed motion graphics remain available as fallbacks. */ }
  return null;
}

async function searchGeneratedStill(query, outDir, sceneId, orientation = "landscape") {
  const size = imageSize(orientation === "portrait" ? "portrait" : "landscape");
  const url = pollinationsGenerateUrl(stillPrompt(safeQuery(query)), { seed: imageSeed(query), ...size });
  try {
    const response = await fetch(url, { headers: pollinationsHeaders(), signal: AbortSignal.timeout(60_000), redirect: "follow" });
    if (!response.ok) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > MAX_IMAGE_BYTES) return null;
    const ext = isPng(bytes) ? ".png" : isJpeg(bytes) ? ".jpg" : "";
    if (!ext) return null;
    const filepath = path.join(outDir, `${sceneId}${ext}`);
    fs.writeFileSync(filepath, bytes);
    const source = hasPollinationsKey() ? "https://gen.pollinations.ai" : "https://image.pollinations.ai";
    return { kind: "image", file: filepath, license: "Generated still", source, creator: "Pollinations", attributionUrl: "https://pollinations.ai", licenseUrl: "" };
  } catch {
    return null;
  }
}

async function searchOpenverse(query, outDir, sceneId) {
  try {
    const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(safeQuery(query))}&license=pdm,cc0&page_size=12`;
    const response = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) return null;
    const data = await response.json();
    const results = [...(data.results || [])].sort((a, b) => Number(/\.png($|\?)/i.test(a.url || "")) - Number(/\.png($|\?)/i.test(b.url || "")));
    for (const item of results) {
      if (!item.url || !["pdm", "cc0"].includes(String(item.license || "").toLowerCase())) continue;
      const extension = item.url.toLowerCase().includes(".png") ? "png" : "jpg";
      const filepath = path.join(outDir, `${sceneId}.${extension}`);
      try {
        await downloadAsset(item.url, filepath, MAX_IMAGE_BYTES, ["image/jpeg", "image/png"]);
        return { kind: "image", file: filepath, license: String(item.license).toUpperCase(), source: item.foreign_landing_url || item.url, creator: item.creator || "Unknown creator", attributionUrl: item.foreign_landing_url || item.url, licenseUrl: item.license_url || "" };
      } catch { /* Try the next matching image. */ }
    }
  } catch { /* Scene will use designed motion graphics. */ }
  return null;
}

/** Refuse a render when most scenes would be the empty placeholder card. */
export function unmatchedVisualFailure(manifest, scriptScenes = []) {
  const scenes = Array.isArray(manifest) ? manifest : [];
  if (scenes.length < 4) return null;
  const drawn = new Set((scriptScenes || []).filter((scene) => scene?.diagram?.steps?.length >= 2).map((scene) => scene.id));
  const unmatched = scenes.filter((scene) => (scene.kind === "graphic" || !scene.file) && !drawn.has(scene.id)).length;
  if (unmatched / scenes.length >= 0.5) return `${unmatched} of ${scenes.length} scenes have no licensed footage or image`;
  return null;
}

/**
 * Images from the Wikipedia articles that the research itself used — the most
 * topically accurate keyless image source available.
 */
async function searchWikipediaArticleImages(query, outDir, sceneId) {
  try {
    const searchParams = new URLSearchParams({ action: "query", list: "search", srsearch: safeQuery(query), srlimit: "3", format: "json", formatversion: "2" });
    const searchRes = await fetch(`https://en.wikipedia.org/w/api.php?${searchParams}`, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(12_000) });
    if (!searchRes.ok) return null;
    const titles = ((await searchRes.json())?.query?.search || []).map((m) => m.title).slice(0, 3);
    if (!titles.length) return null;

    const fileTitles = [];
    for (const title of titles) {
      const imgParams = new URLSearchParams({ action: "query", titles: title, prop: "images", imlimit: "12", format: "json", formatversion: "2" });
      const imgRes = await fetch(`https://en.wikipedia.org/w/api.php?${imgParams}`, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(12_000) });
      if (!imgRes.ok) continue;
      const pages = (await imgRes.json())?.query?.pages || [];
      for (const page of pages) {
        for (const img of page.images || []) {
          if (/^File:.+\.(jpe?g)$/i.test(img.title || "")) fileTitles.push(img.title);
        }
      }
    }
    if (!fileTitles.length) return null;

    const infoParams = new URLSearchParams({
      action: "query", titles: [...new Set(fileTitles)].slice(0, 14).join("|"),
      prop: "imageinfo", iiprop: "url|size|mime|extmetadata", format: "json", formatversion: "2",
    });
    const infoRes = await fetch(`https://en.wikipedia.org/w/api.php?${infoParams}`, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(12_000) });
    if (!infoRes.ok) return null;
    const pages = (await infoRes.json())?.query?.pages || [];
    const usable = pages
      .map((p) => ({ info: p.imageinfo?.[0], meta: p.imageinfo?.[0]?.extmetadata || {}, title: p.title }))
      .filter(({ info, meta }) => {
        const license = String(meta.LicenseShortName?.value || meta.UsageTerms?.value || "").replace(/<[^>]*>/g, "").trim();
        return info?.url && /^image\/jpeg$/i.test(info.mime || "") && Number(info.width || 0) >= 800 &&
          /^(CC0|CC BY(?:-SA)?(?:\s|$)|Public domain)/i.test(license);
      });
    for (const { info, meta } of usable) {
      const assetUrl = new URL(info.url);
      if (assetUrl.hostname !== "upload.wikimedia.org") continue;
      const filepath = path.join(outDir, `${sceneId}_wiki.jpg`);
      try {
        await downloadAsset(assetUrl.toString(), filepath, MAX_IMAGE_BYTES, ["image/jpeg"]);
        const license = String(meta.LicenseShortName?.value || meta.UsageTerms?.value || "").trim();
        const artist = String(meta.Artist?.value || "Wikipedia contributor").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
        return { kind: "image", file: filepath, license, source: info.descriptionurl || assetUrl.toString(), creator: artist, attributionUrl: info.descriptionurl || "", licenseUrl: meta.LicenseUrl?.value || "" };
      } catch { /* next image */ }
    }
  } catch { /* fall through */ }
  return null;
}

/**
 * Publisher thumbnail (og:image) of the exact page a scene is about — for tech/repo
 * topics this is the single most relatable visual: the real artifact itself.
 */
async function fetchPageThumbnail(pageUrl, outDir, sceneId) {
  try {
    const response = await fetch(pageUrl, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(10_000), redirect: "follow" });
    if (!response.ok) return null;
    const contentType = response.headers.get("content-type") || "";
    if (!/text\/html/i.test(contentType)) return null;
    const html = (await response.text()).slice(0, 400_000);
    const match =
      html.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image(?::secure_url)?["']/i) ||
      html.match(/<meta[^>]+name=["']twitter:image(?::src)?["'][^>]+content=["']([^"']+)["']/i);
    if (!match?.[1]) return null;
    const imageUrl = new URL(match[1], pageUrl);
    if (!/^https?:$/.test(imageUrl.protocol)) return null;
    const filepath = path.join(outDir, `${sceneId}_source${path.extname(imageUrl.pathname).toLowerCase() || ".jpg"}`);
    await downloadAsset(imageUrl.toString(), filepath, MAX_IMAGE_BYTES, ["image/jpeg", "image/png"]);
    return { kind: "image", file: filepath, license: "Source preview", source: pageUrl, creator: new URL(pageUrl).hostname, attributionUrl: pageUrl, licenseUrl: "" };
  } catch {
    return null;
  }
}

/** Long LLM queries often miss; retry with progressively simpler phrasing. */
function simplifyQuery(query) {
  const words = String(query || "").split(/\s+/).filter((w) => w.length > 4);
  if (words.length > 3) return words.slice(0, 3).join(" ");
  const shorter = String(query || "").split(/\s+/).filter((w) => w.length > 2).slice(0, 4).join(" ");
  return shorter || null;
}


export function validateVisualManifest(manifest, videoId) {
  if (!Array.isArray(manifest) || !manifest.length) throw new Error("Visuals manifest must contain storyboard scenes");
  for (const scene of manifest) {
    if (!scene.id || !scene.visualQuery) throw new Error(`Invalid visual scene in ${videoId}`);
    if (scene.kind === "video" && (!scene.file || !VIDEO_LICENSE_RE.test(String(scene.license || "")))) throw new Error(`Invalid video attribution for ${scene.id}`);
    if (scene.kind === "image" && (!scene.file || !IMAGE_LICENSE_RE.test(String(scene.license || "")))) throw new Error(`Invalid image license for ${scene.id}`);
    if (scene.file && !fs.existsSync(scene.file)) throw new Error(`Missing visual asset ${scene.file}`);
  }
  return manifest;
}

export async function loadOrCreateManifest(videoId, { topicQuery = "documentary", scenes = [], orientation = "landscape", topicUrl = "" } = {}) {
  const workDir = path.join(ROOT_DIR, "work", videoId);
  const manifestPath = path.join(workDir, "visuals.json");
  if (fs.existsSync(manifestPath)) return validateVisualManifest(JSON.parse(fs.readFileSync(manifestPath, "utf8")), videoId);
  fs.mkdirSync(workDir, { recursive: true });
  const storyboard = scenes.length ? scenes : [{ id: "scene_1", visualQuery: topicQuery, visualType: "graphic", overlayText: "" }];
  const manifest = [];
  const keyed = hasPollinationsKey();
  let generatedStills = 0;
  const generateLimit = keyed ? 6 : 1;
  for (const [index, scene] of storyboard.entries()) {
    const id = scene.id || `scene_${index + 1}`;
    const query = scene.visualQuery || topicQuery;
    let asset = await searchPexels(query, workDir, id, orientation);
    if (!asset && scene.visualType === "footage") asset = await searchWikimediaVideo(query, workDir, id);
    if (!asset) asset = await searchWikimediaImage(query, workDir, id);
    if (!asset) asset = await searchOpenverse(query, workDir, id);
    if (!asset) {
      const simpler = simplifyQuery(query);
      if (simpler && simpler !== query) asset = (await searchWikimediaImage(simpler, workDir, id)) || (await searchOpenverse(simpler, workDir, id));
    }
    if (!asset) asset = await searchWikipediaArticleImages(query, workDir, id);
    if (!asset && topicUrl && index < 2) asset = await fetchPageThumbnail(topicUrl, workDir, id);
    if (!asset && generatedStills < generateLimit) {
      asset = await searchGeneratedStill(query, workDir, id, orientation);
      if (asset) generatedStills += 1;
    }
    manifest.push({ id, visualQuery: query, overlayText: scene.overlayText || "", kind: asset?.kind || "graphic", file: asset?.file || "", license: asset?.license || "Original motion graphics", source: asset?.source || "", creator: asset?.creator || "", attributionUrl: asset?.attributionUrl || "", licenseUrl: asset?.licenseUrl || "" });
  }
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  const counts = manifest.reduce((result, scene) => ({ ...result, [scene.kind]: (result[scene.kind] || 0) + 1 }), {});
  auditLog(videoId, "visuals", "storyboard_assets_ready", { counts, pexelsConfigured: Boolean(process.env.PEXELS_API_KEY) });
  return validateVisualManifest(manifest, videoId);
}

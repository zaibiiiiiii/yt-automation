import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

function cleanPrompt(prompt) {
  return String(prompt || "cinematic documentary still").replace(/[^\w\s,.-]/g, " ").replace(/\s+/g, " ").trim().slice(0, 180) || "cinematic documentary still";
}

export function hasPollinationsKey() {
  return String(process.env.POLLINATIONS_API_KEY || "").startsWith("sk_");
}

export function stillPrompt(query) {
  return `${cleanPrompt(query)}, photorealistic cinematic still, natural light, no text, no labels, no watermark, no logo`;
}

export function imageSize(orientation = "landscape") {
  if (!hasPollinationsKey()) return { width: 768, height: 768 };
  return orientation === "portrait" ? { width: 768, height: 1280 } : { width: 1280, height: 720 };
}

/** Classic Pollinations image route: no key, one new image per IP about every 45 seconds. */
export function pollinationsImageUrl(prompt, seed = 1) {
  const url = new URL(`https://image.pollinations.ai/prompt/${encodeURIComponent(cleanPrompt(prompt))}`);
  url.searchParams.set("width", "768");
  url.searchParams.set("height", "768");
  url.searchParams.set("seed", String(Math.abs(Number(seed)) || 1));
  url.searchParams.set("nologo", "true");
  url.searchParams.set("safe", "true");
  return url.toString();
}

/** Keyed route. The secret stays in the Authorization header, never in this URL. */
export function pollinationsGenerateUrl(prompt, { seed = 1, width = 768, height = 768 } = {}) {
  if (!hasPollinationsKey()) return pollinationsImageUrl(prompt, seed);
  const url = new URL(`https://gen.pollinations.ai/image/${encodeURIComponent(cleanPrompt(prompt))}`);
  url.searchParams.set("model", "black-forest-labs/flux.1-schnell,tongyi-mai/z-image-turbo");
  url.searchParams.set("width", String(width));
  url.searchParams.set("height", String(height));
  url.searchParams.set("seed", String(Math.abs(Number(seed)) || 1));
  url.searchParams.set("nologo", "true");
  url.searchParams.set("safe", "true");
  return url.toString();
}

export function pollinationsHeaders() {
  const headers = { Accept: "image/jpeg,image/png", "User-Agent": "VideoStudio/1.0 (+https://yt-automation-ui.vercel.app)" };
  if (hasPollinationsKey()) headers.Authorization = `Bearer ${process.env.POLLINATIONS_API_KEY}`;
  return headers;
}

export function imageSeed(value) {
  return parseInt(crypto.createHash("sha1").update(String(value || "still")).digest("hex").slice(0, 8), 16);
}

/** Map-explainer type: short uppercase title, optional two-word punch, or a giant stat. */
export function overlayLines(text) {
  const words = String(text || "").replace(/[^\w\s²°%-]/g, " ").trim().split(/\s+/).filter(Boolean).slice(0, 6);
  if (!words.length) return { title: "", punch: "", stat: false };
  const joined = words.join(" ");
  if (/\d/.test(joined)) return { title: joined, punch: "", stat: true };
  if (words.length <= 3) return { title: joined.toUpperCase(), punch: "", stat: false };
  return { title: words.slice(0, -2).join(" ").toUpperCase(), punch: words.slice(-2).join(" ").toLowerCase(), stat: false };
}

/** Two short lines for a thumbnail. Drops punctuation so the type stays readable at phone size. */
export function thumbnailTitle(title) {
  const words = String(title || "").replace(/[^\w\s'-]/g, " ").trim().split(/\s+/).filter(Boolean).slice(0, 6);
  if (!words.length) return ["Watch this"];
  if (words.length <= 3) return [words.join(" ")];
  const mid = Math.ceil(words.length / 2);
  return [words.slice(0, mid).join(" "), words.slice(mid).join(" ")];
}

export function isJpeg(bytes) {
  return bytes?.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

export function isPng(bytes) {
  return bytes?.length > 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
}

function writeWav(filePath, samples, sampleRate = 48000) {
  const data = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) data.writeInt16LE(Math.max(-32767, Math.min(32767, samples[i] | 0)), i * 2);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, Buffer.concat([header, data]));
}

const MOOD_NOTES = {
  "gentle-piano": [261.63, 329.63, 392, 329.63],
  "tense-electronic": [110, 116.54, 130.81, 103.83],
  "dark-cinematic": [98, 110, 87.31, 103.83],
  "modern-electronic": [196, 246.94, 220, 174.61],
  "ambient-neutral": [174.61, 220, 261.63, 196],
};

/** Original bed. No sampled recordings. Remotion loops it under the voice. */
export function writeToneBed(filePath, { seconds = 16, mood = "ambient-neutral", sampleRate = 48000 } = {}) {
  const notes = MOOD_NOTES[mood] || MOOD_NOTES["ambient-neutral"];
  const frames = Math.floor(seconds * sampleRate);
  const beat = Math.floor(sampleRate * 0.7);
  const samples = new Array(frames);
  for (let i = 0; i < frames; i++) {
    const note = notes[Math.floor(i / beat) % notes.length];
    const local = (i % beat) / sampleRate;
    const env = Math.exp(-local * 2.4) * Math.min(1, local / 0.02);
    const pluck = Math.sin(2 * Math.PI * note * local) * env * 0.08;
    const pad = Math.sin(2 * Math.PI * (note / 2) * (i / sampleRate)) * 0.03;
    samples[i] = (pluck + pad) * 32767;
  }
  writeWav(filePath, samples, sampleRate);
  return filePath;
}

export function writeWhoosh(filePath, sampleRate = 48000) {
  const frames = Math.floor(sampleRate * 0.38);
  const samples = new Array(frames);
  for (let i = 0; i < frames; i++) {
    const t = i / frames;
    const env = Math.sin(Math.PI * t) * Math.exp(-t * 2);
    const noise = Math.sin(2 * Math.PI * (180 + t * 1400) * (i / sampleRate));
    samples[i] = noise * env * 0.35 * 32767;
  }
  writeWav(filePath, samples, sampleRate);
  return filePath;
}

export function writePop(filePath, sampleRate = 48000) {
  const frames = Math.floor(sampleRate * 0.12);
  const samples = new Array(frames);
  for (let i = 0; i < frames; i++) {
    const t = i / sampleRate;
    samples[i] = Math.sin(2 * Math.PI * 740 * t) * Math.exp(-t * 28) * 0.4 * 32767;
  }
  writeWav(filePath, samples, sampleRate);
  return filePath;
}

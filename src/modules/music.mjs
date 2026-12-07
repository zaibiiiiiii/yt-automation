import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ROOT_DIR, readJson } from "../core/env.mjs";
import { writePop, writeToneBed, writeWhoosh } from "./freeMedia.mjs";

/** Deterministically pick a licensed track matching `mood` (falls back to any track, then null). */
export function pickMusic({ mood, seed = "" } = {}) {
  const lib = readJson("music/library.json", { tracks: [] });
  const usable = (lib.tracks || []).filter((t) => t.file && t.license && fs.existsSync(path.join(ROOT_DIR, "music", t.file)));
  if (!usable.length) return null;
  const matching = usable.filter((t) => t.mood === mood);
  const pool = matching.length ? matching : usable;
  const index = parseInt(crypto.createHash("sha1").update(String(seed)).digest("hex").slice(0, 8), 16) % pool.length;
  const track = pool[index];
  return { ...track, absolutePath: path.join(ROOT_DIR, "music", track.file) };
}

/** Used when music/library.json has no licensed file. The bed is original, not a recording. */
export function fallbackBed({ mood, seed = "", durationSec = 16, dest }) {
  const filePath = dest || path.join(ROOT_DIR, "work", "beds", `${mood || "ambient"}-${String(seed).slice(0, 12) || "bed"}.wav`);
  writeToneBed(filePath, { seconds: Math.min(24, Math.max(12, Math.ceil(durationSec))), mood });
  return { file: path.basename(filePath), mood: mood || "ambient-neutral", license: "Original generated bed", attribution: "Original generated music bed; no sampled recording.", absolutePath: filePath };
}

export function ensureSoundEffects(projectDir) {
  const dir = path.join(projectDir, "public", "audio");
  fs.mkdirSync(dir, { recursive: true });
  const whoosh = path.join(dir, "whoosh.wav");
  const pop = path.join(dir, "pop.wav");
  if (!fs.existsSync(whoosh)) writeWhoosh(whoosh);
  if (!fs.existsSync(pop)) writePop(pop);
  return { whoosh, pop };
}

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ROOT_DIR, readJson } from "../core/env.mjs";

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

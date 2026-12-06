import { readJson } from "./env.mjs";

const FALLBACK = {
  id: "general", label: "General explainer", tone: "clear and confident", targetSeconds: [45, 75],
  sceneRange: [6, 9], hookStyles: [], avoid: [], musicMood: "ambient-neutral", brandLabel: "",
};

/** Load config/niches/<NICHE>.json (id restricted to [a-z0-9-]); falls back to a safe default. */
export function getNicheProfile(id = process.env.NICHE || "general") {
  const safe = String(id).toLowerCase().replace(/[^a-z0-9-]/g, "");
  return { ...FALLBACK, ...(readJson(`config/niches/${safe || "general"}.json`, null) || {}) };
}

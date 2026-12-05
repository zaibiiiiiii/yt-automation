import fs from "node:fs";
import path from "node:path";
import { auditLog } from "../core/audit.mjs";
import { ROOT_DIR } from "../core/env.mjs";

const ALLOWED_LICENSES = new Set(["PDM", "CC0", "CC-BY", "CC-BY-SA", "editorial-verified"]);

/**
 * Validate an images.json manifest against historical accuracy, licensing, and privacy rules:
 * - year <= sceneYear (when sceneYear is set)
 * - allowed open/verified license
 * - non-empty source URL/credit
 * - noModernIdentifiablePeople === true
 */
export function validateImagesManifest(manifest, videoId) {
  if (!Array.isArray(manifest) || manifest.length === 0) {
    throw new Error("images.json manifest must be a non-empty array");
  }

  const errors = [];
  for (let i = 0; i < manifest.length; i++) {
    const item = manifest[i];
    const label = item?.id || `index_${i}`;

    if (typeof item.sceneYear === "number" && typeof item.year === "number") {
      if (item.year > item.sceneYear) {
        errors.push(`${label}: image year (${item.year}) > sceneYear (${item.sceneYear})`);
      }
    } else if (typeof item.year !== "number") {
      errors.push(`${label}: missing numeric image year`);
    }

    if (!ALLOWED_LICENSES.has(item.license)) {
      errors.push(`${label}: disallowed or missing license "${item.license}"`);
    }

    if (!String(item.source || "").trim()) {
      errors.push(`${label}: missing source attribution`);
    }

    if (item.noModernIdentifiablePeople !== true) {
      errors.push(`${label}: noModernIdentifiablePeople must be true`);
    }
  }

  if (errors.length > 0) {
    auditLog(videoId, "visuals", "validation_failed", { errors });
    throw new Error(`Visuals validation failed:\n- ${errors.join("\n- ")}`);
  }

  auditLog(videoId, "visuals", "ok", { imageCount: manifest.length });
  return manifest;
}

export function loadOrCreateManifest(videoId, { dryRun = false } = {}) {
  const manifestPath = path.join(ROOT_DIR, "work", videoId, "images.json");
  if (fs.existsSync(manifestPath)) {
    const data = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    return validateImagesManifest(data, videoId);
  }

  if (dryRun) {
    const sample = [
      {
        id: "scene_1",
        file: "assets/scene1_trading_floor.jpg",
        year: 2012,
        sceneYear: 2012,
        license: "editorial-verified",
        source: "https://example.org/archival/scene1",
        noModernIdentifiablePeople: true,
      },
    ];
    fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
    fs.writeFileSync(manifestPath, JSON.stringify(sample, null, 2));
    return validateImagesManifest(sample, videoId);
  }

  throw new Error(`Missing images.json at ${manifestPath}`);
}

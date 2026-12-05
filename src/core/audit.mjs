import fs from "node:fs";
import path from "node:path";
import { ROOT_DIR } from "./env.mjs";

/**
 * Append a structured audit event for a specific videoId to logs/audit/<videoId>.jsonl.
 */
export function auditLog(videoId, stage, status, details = {}) {
  const safeId = String(videoId || "system").replace(/[^a-zA-Z0-9_-]/g, "_");
  const logPath = path.join(ROOT_DIR, "logs", "audit", `${safeId}.jsonl`);
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  const entry = {
    ts: new Date().toISOString(),
    videoId: safeId,
    stage,
    status,
    details,
  };
  fs.appendFileSync(logPath, JSON.stringify(entry) + "\n", "utf8");
  return entry;
}

export function readAuditLog(videoId) {
  const safeId = String(videoId || "system").replace(/[^a-zA-Z0-9_-]/g, "_");
  const logPath = path.join(ROOT_DIR, "logs", "audit", `${safeId}.jsonl`);
  if (!fs.existsSync(logPath)) return [];
  return fs
    .readFileSync(logPath, "utf8")
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

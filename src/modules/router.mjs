import fs from "node:fs";
import path from "node:path";
import { auditLog } from "../core/audit.mjs";
import { ROOT_DIR, readJson } from "../core/env.mjs";

/**
 * Route topic: if sensitive keywords match, hold in queue/<videoId>/ until approved.flag exists.
 */
export function routeForApproval({ videoId, scriptObj, renderResult, visuals }) {
  const cfg = readJson("config/sensitive_topics.json", { sensitiveKeywords: [] });
  const text = `${scriptObj.title} ${scriptObj.fullNarration}`.toLowerCase();
  const matched = (cfg.sensitiveKeywords || []).filter((kw) =>
    text.includes(kw.toLowerCase())
  );

  if (matched.length === 0) {
    auditLog(videoId, "router", "auto_approved", { sensitiveMatches: [] });
    return { approved: true, requiresManualApproval: false, matched: [] };
  }

  const queueDir = path.join(ROOT_DIR, "queue", videoId);
  fs.mkdirSync(queueDir, { recursive: true });
  const flagPath = path.join(queueDir, "approved.flag");

  if (fs.existsSync(flagPath)) {
    auditLog(videoId, "router", "manual_approved", { matched, flagPath });
    return { approved: true, requiresManualApproval: true, matched };
  }

  fs.writeFileSync(
    path.join(queueDir, "review.json"),
    JSON.stringify({ videoId, title: scriptObj.title, matched, renderResult, visuals }, null, 2)
  );
  auditLog(videoId, "router", "held_for_approval", { matched, flagPath });
  return { approved: false, requiresManualApproval: true, matched, flagPath };
}

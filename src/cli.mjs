import crypto from "node:crypto";
import { auditLog } from "./core/audit.mjs";
import { loadDotEnv } from "./core/env.mjs";
import { canUploadToday, checkKillSwitch } from "./core/guardrails.mjs";
import { runAnalyticsFeedback } from "./modules/analytics.mjs";
import { moderateComments } from "./modules/moderate.mjs";
import { runQaChecks } from "./modules/qa.mjs";
import { renderBothFormats } from "./modules/render.mjs";
import { routeForApproval } from "./modules/router.mjs";
import { recordTopicAttempt, scoreAndSelectTopics } from "./modules/scorer.mjs";
import { scoutTopics } from "./modules/scout.mjs";
import { generateSourcedScript } from "./modules/script.mjs";
import { uploadVideo } from "./modules/upload.mjs";
import { loadOrCreateManifest } from "./modules/visuals.mjs";
import { generateVoice } from "./modules/voice.mjs";

loadDotEnv();

function parseArgs(argv) {
  const modeArg = argv.find((a) => a.startsWith("--mode="));
  return {
    mode: modeArg ? modeArg.split("=")[1] : "full",
    dryRun: argv.includes("--dry-run") || process.env.DRY_RUN === "true",
  };
}

async function runProduce({ dryRun }) {
  const ks = checkKillSwitch();
  if (ks.tripped) {
    console.error(`[KILL SWITCH] Halted before produce: ${ks.reason}`);
    process.exitCode = 1;
    return;
  }

  const quotaCheck = canUploadToday();
  if (!quotaCheck.allowed) {
    console.log(`[QUOTA] Skipping produce: ${quotaCheck.reason}`);
    return;
  }

  const customPrompt = (process.env.CUSTOM_PROMPT || "").trim();
  let topic;
  if (customPrompt) {
    topic = {
      id: `prompt:${crypto.createHash("sha1").update(customPrompt).digest("hex").slice(0, 12)}`,
      title: customPrompt.slice(0, 95),
      url: "https://yt-automation-ui.vercel.app",
      source: "web_ui_prompt",
      sources: ["web_ui_prompt"],
      customPrompt,
    };
  } else {
    const candidates = await scoutTopics({ dryRun });
    const selected = scoreAndSelectTopics(candidates, { limit: 1 });
    if (selected.length === 0) {
      console.log("[SCORER] No eligible researched topics passed the 14-day cooldown.");
      return;
    }
    topic = selected[0];
  }
  if (!customPrompt) recordTopicAttempt(topic);
  const runKey = process.env.GITHUB_RUN_ID || crypto.randomUUID();
  const videoId = `vid_${crypto.createHash("sha1").update(`${topic.id}:${runKey}`).digest("hex").slice(0, 10)}`;
  auditLog(videoId, "pipeline", "started", { topic, dryRun });

  const scriptObj = await generateSourcedScript(topic, videoId);
  const voiceResult = await generateVoice(scriptObj, { dryRun });
  const visuals = await loadOrCreateManifest(videoId, { topicQuery: topic.title, scenes: scriptObj.scenes });
  const renderResult = await renderBothFormats(
    { videoId, scriptObj, voiceResult, visuals, format: process.env.VIDEO_FORMAT || "both" },
    { dryRun }
  );

  await runQaChecks(
    {
      videoId,
      videoPath: renderResult.out9x16 || renderResult.out16x9,
      scriptObj,
      words: voiceResult.words,
    },
    { dryRun }
  );

  const route = routeForApproval({ videoId, scriptObj, renderResult, visuals });
  if (!route.approved) {
    console.log(`[ROUTER] Held "${topic.title}" for manual approval: ${route.flagPath}`);
    return;
  }

  const uploadRes = await uploadVideo(
    {
      videoId,
      topic,
      scriptObj,
      visuals,
      videoPath: renderResult.out9x16 || renderResult.out16x9,
    },
    { dryRun }
  );

  console.log(`[DONE] ${videoId} -> YouTube ID: ${uploadRes.youtubeVideoId} (publishAt: ${uploadRes.publishAt})`);
}

async function main() {
  const { mode, dryRun } = parseArgs(process.argv.slice(2));
  console.log(`[YT-AUTOMATION] mode=${mode} dryRun=${dryRun}`);

  if (mode === "analytics" || mode === "full") {
    const weights = await runAnalyticsFeedback({ dryRun });
    console.log(`[ANALYTICS] avgRetention=${weights.avgRetentionPct}%`);
  }
  if (mode === "produce" || mode === "full") {
    await runProduce({ dryRun });
  }
  if (mode === "moderate" || mode === "full") {
    const mod = await moderateComments({ dryRun });
    console.log(`[MODERATE] held=${mod.held} replied=${mod.replied} skipped=${mod.skipped}`);
  }
}

main().catch((err) => {
  console.error("[FATAL]", err);
  process.exitCode = 1;
});

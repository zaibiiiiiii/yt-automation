import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { auditLog } from "./core/audit.mjs";
import { ROOT_DIR, loadDotEnv } from "./core/env.mjs";
import { canUploadToday, checkKillSwitch, resetGuardrails } from "./core/guardrails.mjs";
import { getPromptTopic } from "./core/prompt.mjs";
import { prepareTransitionSfx, prepareUnderscore } from "./modules/audio.mjs";
import { runAnalyticsFeedback } from "./modules/analytics.mjs";
import { moderateComments } from "./modules/moderate.mjs";
import { runQaChecks } from "./modules/qa.mjs";
import { renderBothFormats } from "./modules/render.mjs";
import { routeForApproval } from "./modules/router.mjs";
import { recordTopicAttempt, scoreAndSelectTopics } from "./modules/scorer.mjs";
import { scoutTopics } from "./modules/scout.mjs";
import { generateSourcedScript } from "./modules/script.mjs";
import { chapterLines, composeThumbnail, uploadVideo } from "./modules/upload.mjs";
import { loadOrCreateManifest, unmatchedVisualFailure } from "./modules/visuals.mjs";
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
  const contentMode = (process.env.CONTENT_MODE || "research").toLowerCase();
  if (!["research", "script", "story"].includes(contentMode)) throw new Error(`CONTENT_MODE must be research, script or story (got "${contentMode}")`);
  let topic;
  if (customPrompt && contentMode !== "research") {
    const firstLine = customPrompt.split(/\r?\n/).find((l) => l.trim()) || "";
    const title = (getPromptTopic(customPrompt) || firstLine.replace(/^#+\s*/, "")).slice(0, 100) || "Untitled video";
    topic = {
      id: `prompt:${crypto.createHash("sha1").update(contentMode + customPrompt).digest("hex").slice(0, 12)}`,
      title, researchQuery: title, editorialBrief: "", url: "https://yt-automation-ui.vercel.app",
      source: "web_ui_prompt", sources: ["web_ui_prompt"], customPrompt, contentMode,
    };
  } else if (customPrompt) {
    const editorialBrief = customPrompt.length > 180 ? customPrompt : "";
    const title = (editorialBrief ? getPromptTopic(customPrompt) : customPrompt) || customPrompt.split(/\s+/).slice(0, 8).join(" ") || "Untitled video";
    const briefLower = customPrompt.toLowerCase();
    const researchTerms = [
      "ancient civilizations", "climate change", "drought", "collapse", "empire",
      "migration", "little ice age", "medieval climate anomaly", "agriculture",
      "greenhouse effect", "global temperatures", "sea level rise", "emissions",
      "fossil fuels", "climate impacts", "carbon dioxide", "renewable energy",
    ].filter((term) => briefLower.includes(term)).slice(0, 5);
    topic = {
      id: `prompt:${crypto.createHash("sha1").update(customPrompt).digest("hex").slice(0, 12)}`,
      title: title.slice(0, 120),
      researchQuery: editorialBrief ? [title, ...researchTerms].join(" ") : title,
      editorialBrief,
      url: "https://yt-automation-ui.vercel.app",
      source: "web_ui_prompt",
      sources: ["web_ui_prompt"],
      customPrompt: editorialBrief ? "" : customPrompt,
      contentMode: "research",
    };
  } else {
    let selected = [];
    try {
      const candidates = await scoutTopics({ dryRun });
      selected = scoreAndSelectTopics(candidates, { limit: 1 });
    } catch (error) {
      console.error("[SCOUT]", error?.message || error);
    }
    if (selected.length === 0) {
      topic = {
        id: "fallback:evergreen",
        title: "Why history still repeats itself",
        researchQuery: "historic recurrence",
        url: "https://en.wikipedia.org/wiki/Historic_recurrence",
        source: "fallback",
        sources: ["fallback"],
        contentMode: "research",
      };
    } else {
      topic = { ...selected[0], contentMode: "research" };
    }
  }
  if (!customPrompt) recordTopicAttempt(topic);
  const runKey = process.env.GITHUB_RUN_ID || crypto.randomUUID();
  const videoId = `vid_${crypto.createHash("sha1").update(`${topic.id}:${runKey}`).digest("hex").slice(0, 10)}`;
  auditLog(videoId, "pipeline", "started", { topic, dryRun });

  const scriptObj = await generateSourcedScript(topic, videoId);
  const voiceResult = await generateVoice(scriptObj, { dryRun });
  const format = process.env.VIDEO_FORMAT || "9x16";
  const mood = `cinematic documentary underscore matching: ${topic.title}. ${scriptObj.scenes?.[0]?.visualQuery || ""}`.slice(0, 300);
  const [visuals, underscore, sfx] = await Promise.all([
    loadOrCreateManifest(videoId, { topicQuery: topic.title, scenes: scriptObj.scenes, orientation: format === "9x16" ? "portrait" : "landscape", topicUrl: topic.url || "" }),
    prepareUnderscore({ videoId, mood }),
    prepareTransitionSfx({ videoId }),
  ]);
  const unmatched = unmatchedVisualFailure(visuals, scriptObj.scenes);
  if (unmatched) console.error(`[VISUALS] ${unmatched} — continuing with motion graphics so the run still renders.`);
  const renderResult = await renderBothFormats(
    { videoId, scriptObj, voiceResult, visuals, format, musicFile: underscore.musicFile, sfx },
    { dryRun }
  );

  try {
    await runQaChecks(
      {
        videoId,
        videoPaths: [renderResult.out9x16, renderResult.out16x9].filter(Boolean),
        voiceWav: voiceResult.masterWav,
        scriptObj,
        words: voiceResult.words,
        voiceDegraded: Boolean(voiceResult.degraded),
      },
      { dryRun }
    );
  } catch (error) {
    if (!dryRun) throw error;
    console.error("[QA]", error?.message || error);
  }

  const route = routeForApproval({ videoId, scriptObj, renderResult, visuals });
  if (!route.approved) {
    console.log(`[ROUTER] Held "${topic.title}" for manual approval: ${route.flagPath}`);
    return;
  }

  const videoPath = renderResult.out16x9 || renderResult.out9x16;
  const thumbPath = path.join(ROOT_DIR, "out", videoId, `${videoId}-thumb.jpg`);
  if (videoPath && fs.existsSync(videoPath)) {
    try { await composeThumbnail({ videoPath, visuals, title: scriptObj.title, dest: thumbPath }); } catch { /* Upload still uses a frame if the type overlay fails. */ }
  }
  const uploadRes = await uploadVideo(
    {
      videoId,
      topic,
      scriptObj,
      visuals,
      videoPath,
      music: renderResult.music,
      chapters: chapterLines(renderResult.scenes),
      thumbPath: fs.existsSync(thumbPath) ? thumbPath : undefined,
    },
    { dryRun }
  );

  console.log(`[DONE] ${videoId} -> YouTube ID: ${uploadRes.youtubeVideoId} (publishAt: ${uploadRes.publishAt})`);
}

async function main() {
  const { mode, dryRun } = parseArgs(process.argv.slice(2));
  if (mode === "reset") {
    const state = resetGuardrails({ clearStrikes: process.argv.includes("--clear-strikes") });
    console.log("[RESET] Guardrail streaks cleared:", JSON.stringify(state));
    return;
  }
  console.log(`[YT-AUTOMATION] mode=${mode} dryRun=${dryRun}`);

  if (mode === "analytics" || mode === "full") {
    const weights = await runAnalyticsFeedback({ dryRun: mode === "analytics" && dryRun });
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

import crypto from "node:crypto";
import { auditLog } from "./core/audit.mjs";
import { loadDotEnv } from "./core/env.mjs";
import { canUploadToday, checkKillSwitch, resetGuardrails } from "./core/guardrails.mjs";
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

function getPromptTopic(prompt) {
  const explicitHeading = prompt.match(
    /^\s*(?:#{1,6}\s*)?(?:(?:AI\s+)?MASTER\s+PROMPT|TOPIC|SUBJECT|VIDEO IDEA|NICHE)\s*[:—-]\s*(.{3,120})\s*$/im
  );
  if (explicitHeading?.[1]) return explicitHeading[1].trim();

  const aboutPhrase = prompt.match(
    /\b(?:video|documentary|story|episode)\b[^\n.!?]{0,120}?\b(?:about|on|explaining|covering)\s+([^,\n.;!?]{3,120})/i
  );
  if (aboutPhrase?.[1]) return aboutPhrase[1].trim();

  const labeledTopic = prompt.match(/^\s*(?:main\s+)?(?:topic|subject|focus)\s*(?:is|:|—|-)\s*(.{3,120})\s*$/im);
  if (labeledTopic?.[1]) return labeledTopic[1].trim();

  const firstLine = prompt.split(/\r?\n/).map((line) => line.trim()).find(Boolean) || "";
  const conciseFirstLine = firstLine
    .replace(/^#{1,6}\s*/, "")
    .replace(/^(?:create|write|make)\s+(?:an?\s+)?(?:video|story|documentary)\s+(?:about|on)\s+/i, "")
    .trim();
  if (conciseFirstLine.length >= 8 && conciseFirstLine.length <= 120 && !/^(act as|your task is|instructions?\b)/i.test(conciseFirstLine)) {
    return conciseFirstLine;
  }
  return null;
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
    const title = editorialBrief ? getPromptTopic(customPrompt) : customPrompt;
    if (editorialBrief && !title) {
      throw new Error("This looks like a long editorial brief but has no short topic heading. Start it with ‘Topic: …’ or ‘AI MASTER PROMPT: …’ so the video can be researched.");
    }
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
    const candidates = await scoutTopics({ dryRun });
    const selected = scoreAndSelectTopics(candidates, { limit: 1 });
    if (selected.length === 0) {
      console.log("[SCORER] No eligible researched topics passed the 14-day cooldown.");
      return;
    }
    topic = { ...selected[0], contentMode: "research" };
  }
  if (!customPrompt) recordTopicAttempt(topic);
  const runKey = process.env.GITHUB_RUN_ID || crypto.randomUUID();
  const videoId = `vid_${crypto.createHash("sha1").update(`${topic.id}:${runKey}`).digest("hex").slice(0, 10)}`;
  auditLog(videoId, "pipeline", "started", { topic, dryRun });

  const scriptObj = await generateSourcedScript(topic, videoId);
  const voiceResult = await generateVoice(scriptObj, { dryRun });
  const format = process.env.VIDEO_FORMAT || "9x16";
  const visuals = await loadOrCreateManifest(videoId, { topicQuery: topic.title, scenes: scriptObj.scenes, orientation: format === "9x16" ? "portrait" : "landscape" });
  const renderResult = await renderBothFormats(
    { videoId, scriptObj, voiceResult, visuals, format },
    { dryRun }
  );

  await runQaChecks(
    {
      videoId,
      videoPaths: [renderResult.out9x16, renderResult.out16x9].filter(Boolean),
      voiceWav: voiceResult.masterWav,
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
      music: renderResult.music,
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

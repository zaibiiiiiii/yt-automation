import "./_setup.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { ROOT_DIR, readJson, writeJson } from "../src/core/env.mjs";
import {
  resetGuardrails,
  canUploadToday,
  checkKillSwitch,
  recordApiResult,
  recordQaResult,
  recordRetentionMetric,
  recordStrike,
  recordUploadQuota,
} from "../src/core/guardrails.mjs";
import { classifyComment } from "../src/modules/moderate.mjs";
import { routeForApproval } from "../src/modules/router.mjs";
import { scoreAndSelectTopics } from "../src/modules/scorer.mjs";
import { enforceClaimSourcing, enforceSceneSourcing, resolveLlmModel } from "../src/modules/script.mjs";
import { loadOrCreateManifest, unmatchedVisualFailure, validateVisualManifest } from "../src/modules/visuals.mjs";
import { browserPlaybackFailures, darkOpeningFailure, runQaChecks } from "../src/modules/qa.mjs";
import { phraseCaptions } from "../video-project/src/captions.mjs";
import { cueHits } from "../video-project/src/cues.mjs";
import { alignScenesToWords } from "../src/modules/render.mjs";

test("video QA requires a browser-compatible H.264/AAC MP4", () => {
  const compatibleMedia = {
    format: { format_name: "mov,mp4,m4a,3gp,3g2,mj2", duration: "30" },
    streams: [
      { codec_type: "video", codec_name: "h264", pix_fmt: "yuv420p", width: 1080, height: 1920 },
      { codec_type: "audio", codec_name: "aac" },
    ],
  };
  assert.deepEqual(browserPlaybackFailures(compatibleMedia), []);
  assert.deepEqual(
    browserPlaybackFailures({
      ...compatibleMedia,
      streams: [
        { ...compatibleMedia.streams[0], pix_fmt: "yuvj420p" },
        { ...compatibleMedia.streams[1], codec_name: "mp3" },
      ],
    }),
    [
      "pixel format yuvj420p is not browser-compatible yuv420p",
      "audio codec mp3 is not AAC",
    ]
  );
  assert.deepEqual(
    browserPlaybackFailures({
      format: { format_name: "matroska" },
      streams: [{ codec_type: "video", codec_name: "h264", pix_fmt: "yuv420p", width: 640, height: 480 }],
    }),
    ["container is not MP4", "video resolution is below 720p or unavailable", "audio stream is missing"]
  );
  assert.deepEqual(
    browserPlaybackFailures({
      ...compatibleMedia,
      streams: [{ ...compatibleMedia.streams[0], color_range: "pc" }, compatibleMedia.streams[1]],
    }),
    ["color range pc is full-range; upload must be limited-range TV"]
  );
});

test("captions break on punctuation, gaps, and a four-word cap", () => {
  const words = ["Hello", "there.", "This", "is", "four", "words", "now"].map((word, i) => ({ word, startSec: i * 0.3, endSec: i * 0.3 + 0.2 }));
  words.push({ word: "later", startSec: 4, endSec: 4.2 });
  const chunks = phraseCaptions(words);
  assert.deepEqual(chunks.map((chunk) => chunk.words.map((word) => word.word)), [
    ["Hello", "there."],
    ["This", "is", "four", "words"],
    ["now"],
    ["later"],
  ]);
});

test("sfx cues land on the open, spoken keywords, and number overlays", () => {
  const hits = cueHits({
    durationSec: 20,
    words: [
      { word: "but", startSec: 3.2, endSec: 3.4 },
      { word: "12", startSec: 8, endSec: 8.2 },
    ],
    scenes: [{ startSec: 1, overlayText: "44 million", diagram: { steps: ["A", "B"] } }],
  });
  const files = hits.map((hit) => hit.file);
  assert.ok(files.includes("audio/hit.wav"));
  assert.ok(files.includes("audio/riser.wav"));
  assert.ok(files.includes("audio/whoosh.wav"));
  assert.ok(files.includes("audio/pop.wav"));
  assert.equal(cueHits({ durationSec: 8 }).some((hit) => hit.file.includes("riser")), false);
});

test("research scenes without a fetched source are dropped", () => {
  const sources = [{ id: "SRC-1", evidence: "fetched text" }];
  const kept = enforceSceneSourcing([
    { narration: "Supported.", visualQuery: "lab bench close up", sourceIds: ["SRC-1"] },
    { narration: "Invented.", visualQuery: "random skyline", sourceIds: ["SRC-99"] },
    { narration: "Uncited.", visualQuery: "empty street" },
  ], sources);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].narration, "Supported.");
});

test("placeholder-heavy storyboards are refused before render", () => {
  const graphic = { kind: "graphic", file: "" };
  const image = { kind: "image", file: "a.jpg" };
  assert.match(unmatchedVisualFailure([graphic, graphic, image, image]), /2 of 4/);
  assert.equal(unmatchedVisualFailure([image, image, image, graphic]), null);
  assert.equal(unmatchedVisualFailure(
    [{ id: "a", kind: "graphic" }, { id: "b", kind: "graphic" }, { id: "c", kind: "image", file: "a.jpg" }, { id: "d", kind: "image", file: "b.jpg" }],
    [{ id: "a", diagram: { steps: ["Heat", "Expand"] } }, { id: "b", diagram: { steps: ["Before", "After"] } }],
  ), null);
  assert.equal(darkOpeningFailure(4.2), "opening is too dark (average luma 4.2; start on a visible frame)");
  assert.equal(darkOpeningFailure(40), null);
});

test("QA rejects a run with no rendered video files", async () => {
  await assert.rejects(
    runQaChecks({ videoId: "missing_render", scriptObj: { fullNarration: "" }, words: [] }, { dryRun: true }),
    /No rendered video files provided/
  );
});

test("retired model IDs upgrade to the active model instead of failing the run", () => {
  const active = process.env.GEMINI_ACTIVE_MODEL || "gemini-3.5-flash-lite";
  for (const retired of ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.5-flash-lite"]) {
    const resolved = resolveLlmModel(retired, { hasGemini: true, hasOpenai: false });
    assert.equal(resolved.provider, "gemini");
    assert.equal(resolved.model, active);
    assert.equal(resolved.substituted, true);
  }
  // Current model passes through untouched.
  assert.deepEqual(resolveLlmModel(active, { hasGemini: true, hasOpenai: false }), { model: active, provider: "gemini", substituted: false });
});

test("missing provider key falls back to the other provider rather than throwing", () => {
  const resolved = resolveLlmModel("gpt-4o", { hasGemini: true, hasOpenai: false });
  assert.equal(resolved.provider, "gemini");
  assert.ok(resolved.model.startsWith("gemini-"));
  assert.equal(resolveLlmModel("gemini-3.5-flash-lite", { hasGemini: false, hasOpenai: true }).provider, "openai");
  // No key anywhere is still a hard, explainable failure.
  assert.throws(() => resolveLlmModel("gemini-3.5-flash-lite", { hasGemini: false, hasOpenai: false }), /No API key/);
});

test("scorer filters blocklist, dedupes, and respects 14-day buffer", () => {
  const origHistory = readJson("state/history.json", null);
  writeJson("state/history.json", {
    published: [
      {
        id: "old1",
        title: "Already Covered Finance Collapse",
        url: "https://example.com/old1",
        ts: new Date().toISOString(),
      },
    ],
  });

  const selected = scoreAndSelectTopics([
    {
      id: "bad1",
      title: "Clickbait giveaway free money",
      url: "https://example.com/bad1",
      source: "rss",
      publishedAt: new Date().toISOString(),
      engagement: 999,
    },
    {
      id: "dup1",
      title: "Already Covered Finance Collapse",
      url: "https://example.com/old1",
      source: "hn",
      publishedAt: new Date().toISOString(),
      engagement: 500,
    },
    {
      id: "good1",
      title: "1914 Border Crisis Reshapes Geopolitics",
      url: "https://example.com/good1",
      source: "hn",
      publishedAt: new Date().toISOString(),
      engagement: 300,
    },
    {
      id: "good1b",
      title: "1914 Border Crisis Reshapes Geopolitics",
      url: "https://example.com/good1b",
      source: "rss",
      publishedAt: new Date().toISOString(),
      engagement: 250,
    },
  ]);

  assert.equal(selected.length, 1);
  assert.equal(selected[0].id, "good1");
  assert.equal(selected[0].sourceCount, 2);

  if (origHistory) writeJson("state/history.json", origHistory);
  else fs.rmSync(path.join(ROOT_DIR, "state/history.json"), { force: true });
});

test("script drops unsourced claims", () => {
  const sources = [{ id: "SRC-1", name: "hn", url: "https://example.com", evidence: "fetched text" }];
  const kept = enforceClaimSourcing(
    [
      { text: "Verified claim", sourceIds: ["SRC-1"] },
      { text: "Hallucinated claim", sourceIds: ["SRC-99"] },
      { text: "No source at all" },
    ],
    sources,
    "test_vid"
  );
  assert.equal(kept.length, 1);
  assert.equal(kept[0].text, "Verified claim");
});

test("research still produces claims when the model forgets source IDs", () => {
  const sources = [{ id: "SRC-1", name: "wiki", url: "https://example.com", evidence: "Monarch butterflies migrate thousands of miles to Mexico each winter." }];
  const kept = enforceClaimSourcing([{ text: "They fly south for winter." }], sources, "vid_no_ids");
  assert.equal(kept.length, 1);
  assert.equal(kept[0].sourceIds[0], "SRC-1");
});

test("visual manifest validates licenses and files", () => {
  assert.throws(() => validateVisualManifest([{ id: "bad", visualQuery: "x", kind: "image", file: "/nope.jpg", license: "unknown" }], "t"));
  assert.throws(() => validateVisualManifest([{ id: "bad", visualQuery: "x", kind: "video", file: "/nope.mp4", license: "All rights reserved" }], "t"));
  const dir = fs.mkdtempSync(path.join(ROOT_DIR, "vis-"));
  const file = path.join(dir, "a.mp4");
  fs.writeFileSync(file, "x");
  // Wikimedia CC BY-SA video must be accepted (previously rejected: only "Pexels License" passed)
  const ok = validateVisualManifest([{ id: "ok", visualQuery: "x", kind: "video", file, license: "CC BY-SA 4.0" }], "t");
  assert.equal(ok.length, 1);
  const imageFile = path.join(dir, "licensed.jpg");
  fs.writeFileSync(imageFile, "x");
  assert.equal(validateVisualManifest([{ id: "image", visualQuery: "x", kind: "image", file: imageFile, license: "CC BY 4.0" }], "t").length, 1);
  assert.equal(validateVisualManifest([{ id: "g", visualQuery: "x", kind: "graphic", file: "", license: "Original motion graphics" }], "t").length, 1);
  const generated = path.join(dir, "gen.jpg");
  fs.writeFileSync(generated, "x");
  assert.equal(validateVisualManifest([{ id: "gen", visualQuery: "x", kind: "image", file: generated, license: "Generated still" }], "t").length, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("visual sourcing uses attributed Wikimedia images when stock video is unavailable", async () => {
  const videoId = "commons_image_test";
  const workDir = path.join(ROOT_DIR, "work", videoId);
  fs.rmSync(workDir, { recursive: true, force: true });
  const realFetch = globalThis.fetch;
  const oldPexels = process.env.PEXELS_API_KEY;
  delete process.env.PEXELS_API_KEY;
  globalThis.fetch = async (url) => {
    if (String(url).startsWith("https://commons.wikimedia.org/w/api.php?")) {
      return { ok: true, json: async () => ({ query: { pages: [{
        title: "File:Monarch butterfly.jpg",
        imageinfo: [{
          url: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/Monarch.jpg/1800px-Monarch.jpg",
          thumburl: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/Monarch.jpg/1800px-Monarch.jpg",
          mime: "image/jpeg", thumbmime: "image/jpeg", size: 1200, thumbsize: 1200,
          descriptionurl: "https://commons.wikimedia.org/wiki/File:Monarch_butterfly.jpg",
          extmetadata: { LicenseShortName: { value: "CC BY-SA 4.0" }, Artist: { value: "Test photographer" }, LicenseUrl: { value: "https://creativecommons.org/licenses/by-sa/4.0/" } },
        }],
      }] } }) };
    }
    if (String(url).startsWith("https://upload.wikimedia.org/")) {
      return { ok: true, headers: { get: (name) => name === "content-type" ? "image/jpeg" : "3" }, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };
    }
    throw new Error(`Unexpected visual request: ${url}`);
  };
  try {
    const manifest = await loadOrCreateManifest(videoId, {
      topicQuery: "monarch butterfly",
      scenes: [{ id: "scene_1", visualQuery: "Monarch butterfly on milkweed", visualType: "image" }],
      orientation: "landscape",
    });
    assert.equal(manifest[0].kind, "image");
    assert.equal(manifest[0].license, "CC BY-SA 4.0");
    assert.equal(manifest[0].creator, "Test photographer");
    assert.equal(manifest[0].attributionUrl, "https://commons.wikimedia.org/wiki/File:Monarch_butterfly.jpg");
    assert.equal(fs.existsSync(manifest[0].file), true);
  } finally {
    globalThis.fetch = realFetch;
    if (oldPexels === undefined) delete process.env.PEXELS_API_KEY;
    else process.env.PEXELS_API_KEY = oldPexels;
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test("scene timing follows real word timestamps", () => {
  const scenes = [{ narration: "one two three four" }, { narration: "five six" }, { narration: "seven eight nine ten" }];
  const hook = "hook words";
  const total = 2 + 4 + 2 + 4;
  const words = Array.from({ length: total }, (_, i) => ({ word: `w${i}`, startSec: i * 0.5, endSec: i * 0.5 + 0.4 }));
  const timed = alignScenesToWords(scenes, words, hook, 6);
  assert.equal(timed[0].startSec, 0);
  // scene 2 begins at word index 2+4 = 6 -> ~3.0s (minus 0.08 lead-in)
  assert.ok(Math.abs(timed[1].startSec - 2.92) < 0.01, `got ${timed[1].startSec}`);
  assert.ok(Math.abs(timed[2].startSec - 3.92) < 0.01, `got ${timed[2].startSec}`);
  assert.equal(timed[2].endSec, 6);
  assert.equal(alignScenesToWords([{ narration: "" }], words, hook, 6), null);
});

test("router holds sensitive topics until approved.flag exists", () => {
  const vid = "test_sensitive_1";
  const queueDir = path.join(ROOT_DIR, "queue", vid);
  fs.rmSync(queueDir, { recursive: true, force: true });

  const held = routeForApproval({
    videoId: vid,
    scriptObj: { title: "1941 Eastern Front War", fullNarration: "Hitler invaded in 1941." },
    renderResult: {},
    visuals: [],
  });
  assert.equal(held.approved, false);

  fs.writeFileSync(path.join(queueDir, "approved.flag"), "ok");
  const approved = routeForApproval({
    videoId: vid,
    scriptObj: { title: "1941 Eastern Front War", fullNarration: "Hitler invaded in 1941." },
    renderResult: {},
    visuals: [],
  });
  assert.equal(approved.approved, true);
  fs.rmSync(queueDir, { recursive: true, force: true });
});

test("moderate holds spam/links/slurs, skips hostile/political, replies low-risk", () => {
  assert.equal(classifyComment("Free crypto https://bit.ly/x").action, "hold");
  assert.equal(classifyComment("This is political propaganda").action, "skip");
  assert.equal(classifyComment("Great map animation!").action, "reply");
});

test("kill switch trips on strikes, QA streak, API error streak, retention collapse, and quota cap", () => {
  const gPath = path.join(ROOT_DIR, "state/guardrails.json");
  const qPath = path.join(ROOT_DIR, "state/quota.json");
  fs.rmSync(gPath, { force: true });
  fs.rmSync(qPath, { force: true });

  assert.equal(checkKillSwitch().tripped, false);

  recordQaResult(false);
  recordQaResult(false);
  recordQaResult(false);
  assert.equal(checkKillSwitch().tripped, true);
  recordQaResult(true);
  assert.equal(checkKillSwitch().tripped, false);

  // Operator reset recovers a tripped streak without hand-editing state files.
  recordQaResult(false); recordQaResult(false); recordQaResult(false);
  assert.equal(checkKillSwitch().tripped, true);
  resetGuardrails();
  assert.equal(checkKillSwitch().tripped, false);

  for (let i = 0; i < 5; i++) recordApiResult(false);
  assert.equal(checkKillSwitch().tripped, true);
  recordApiResult(true);

  recordRetentionMetric(12.0);
  assert.equal(checkKillSwitch().tripped, true);
  recordRetentionMetric(55.0);

  recordStrike(1);
  assert.equal(checkKillSwitch().tripped, true);

  assert.equal(canUploadToday().allowed, true);
  recordUploadQuota();
  recordUploadQuota();
  assert.equal(canUploadToday().allowed, false);

  fs.rmSync(gPath, { force: true });
  fs.rmSync(qPath, { force: true });
});

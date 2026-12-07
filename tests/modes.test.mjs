import "./_setup.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { ROOT_DIR } from "../src/core/env.mjs";
import { computeWeights } from "../src/modules/analytics.mjs";
import { learnedBonus, pickBestTitle } from "../src/modules/hooks.mjs";
import { imageSeed, overlayLines, pollinationsGenerateUrl, pollinationsImageUrl, thumbnailTitle } from "../src/modules/freeMedia.mjs";
import { fallbackBed, pickMusic } from "../src/modules/music.mjs";
import { alignScenesToWords } from "../src/modules/render.mjs";
import { generateSourcedScript, normalizeDiagram, splitIntoScenes } from "../src/modules/script.mjs";
import { chapterLines, computeNextPublishAt } from "../src/modules/upload.mjs";

const TEXT = "The fox ran home. It was cold! Nobody saw it leave? By morning the snow had covered everything. The end came quietly.";

test("splitIntoScenes keeps every word and whole sentences", () => {
  const scenes = splitIntoScenes(TEXT);
  assert.equal(scenes.join(" "), TEXT);
  assert.ok(scenes.length >= 2 && scenes.length <= 10);
});

test("SCRIPT mode narrates the exact text with no research and no hook prepended", async () => {
  delete process.env.GEMINI_API_KEY; delete process.env.OPENAI_API_KEY;
  const script = await generateSourcedScript({ title: "Fox", customPrompt: TEXT, contentMode: "script" }, "vid_script_mode");
  assert.equal(script.fullNarration, TEXT);
  assert.equal(script.hook, "");
  assert.deepEqual(script.sources, []);
  assert.ok(script.scenes.every((s) => s.visualQuery && s.id));
  const words = TEXT.split(" ").map((w, i) => ({ word: w, startSec: i * 0.4, endSec: i * 0.4 + 0.3 }));
  const timed = alignScenesToWords(script.scenes, words, script.hook, words.length * 0.4);
  assert.equal(timed[0].startSec, 0);
  assert.ok(timed.length === script.scenes.length && timed[1].startSec > 0);
});

test("STORY mode is labelled fiction and needs no sources (mocked LLM)", async () => {
  process.env.GEMINI_API_KEY = "x";
  const real = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({
    title: "The Lantern", hook: "A story about a lantern", hookOptions: ["The lantern burned for 40 years untouched"],
    scenes: Array.from({ length: 6 }, (_, i) => ({ narration: `Part ${i + 1}.`, visualQuery: `lantern ${i}`, visualType: "image", overlayText: "" })),
  }) }] } }] }) });
  try {
    const script = await generateSourcedScript({ title: "Lantern", customPrompt: "A mystery about a lantern", contentMode: "story" }, "vid_story_mode", { model: "gemini-2.5-flash" });
    assert.equal(script.isFiction, true);
    assert.equal(script.contentMode, "story");
    assert.deepEqual(script.sources, []);
    assert.equal(script.hook, "The lantern burned for 40 years untouched");
  } finally { globalThis.fetch = real; delete process.env.GEMINI_API_KEY; }
});

test("story mode keeps scenes that omit visualQuery instead of aborting", async () => {
  process.env.OPENROUTER_API_KEY = "x";
  delete process.env.GEMINI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  const real = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ choices: [{ message: { content: JSON.stringify({
      title: "Green Light", hook: "Five red lights hang over the grid", hookOptions: ["Five red lights hang over the grid"],
      scenes: Array.from({ length: 6 }, (_, i) => ({ narration: `The car hits lap ${i + 1} with no lift.`, visualQuery: "", visualType: "image" })),
    }) } }] }),
  });
  try {
    const script = await generateSourcedScript({ title: "F1", customPrompt: "motivational f1 race", contentMode: "story" }, "vid_story_vq", { model: "openai/gpt-4o-mini" });
    assert.ok(script.scenes.length >= 4);
    assert.ok(script.scenes.every((s) => s.visualQuery));
  } finally {
    globalThis.fetch = real;
    delete process.env.OPENROUTER_API_KEY;
  }
});

test("story mode still completes when the model returns two scenes", async () => {
  process.env.OPENROUTER_API_KEY = "x";
  delete process.env.GEMINI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  const real = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ choices: [{ message: { content: JSON.stringify({
      title: "Launch", hook: "The lights hold him still", hookOptions: ["The lights hold him still"],
      scenes: [
        { narration: "The red lights hold over the grid.", visualQuery: "f1 start lights" },
        { narration: "He launches into turn one.", visualQuery: "race car corner" },
      ],
    }) } }] }),
  });
  try {
    const script = await generateSourcedScript({ title: "F1", customPrompt: "motivational f1 race animated", contentMode: "story" }, "vid_story_short", { model: "deepseek/deepseek-v4.1-flash" });
    assert.ok(script.scenes.length >= 4);
    assert.equal(script.contentMode, "story");
  } finally {
    globalThis.fetch = real;
    delete process.env.OPENROUTER_API_KEY;
  }
});

test("research mode still returns a script when the model omits source IDs", async () => {
  process.env.OPENROUTER_API_KEY = "x";
  delete process.env.GEMINI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  delete process.env.TAVILY_API_KEY;
  delete process.env.FIRECRAWL_API_KEY;
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("openrouter.ai")) {
      return {
        ok: true,
        json: async () => ({ choices: [{ message: { content: JSON.stringify({
          title: "Monarchs", hook: "They fly for months", hookOptions: ["They fly for months"],
          claims: [{ text: "Monarchs migrate south.", sourceIds: [] }],
          scenes: Array.from({ length: 6 }, (_, i) => ({ narration: `Migration beat ${i + 1}.`, visualQuery: "monarch butterfly wings", sourceIds: [] })),
        }) } }] }),
      };
    }
    if (/wikipedia|wikimedia/i.test(String(url))) {
      return { ok: true, json: async () => ({ query: { search: [] } }) };
    }
    throw new Error(`unexpected ${url}`);
  };
  try {
    const script = await generateSourcedScript({
      title: "Monarch migration",
      contentMode: "research",
      sourceItems: [{ url: "https://example.com/monarch", title: "Monarchs", source: "test", evidence: "Monarch butterflies migrate thousands of miles to Mexico each winter." }],
    }, "vid_research_uncited", { model: "openai/gpt-4o-mini" });
    assert.ok(script.scenes.length >= 4);
    assert.ok(script.claims.length >= 1);
  } finally {
    globalThis.fetch = real;
    delete process.env.OPENROUTER_API_KEY;
  }
});

test("RESEARCH mode failure still produces a fallback script", async () => {
  process.env.GEMINI_API_KEY = "x";
  const real = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({}), text: async () => "" });
  try {
    const script = await generateSourcedScript({ title: "Obscure thing", customPrompt: "Obscure thing about lanterns glowing at dusk", contentMode: "research" }, "vid_research_fail");
    assert.ok(script.scenes.length >= 4);
    assert.ok(script.fullNarration);
  } finally { globalThis.fetch = real; delete process.env.GEMINI_API_KEY; }
});

test("analytics learning needs a minimum sample, then derives weights", () => {
  const meta = Array.from({ length: 6 }, (_, i) => ({
    youtubeVideoId: `y${i}`, title: i % 2 ? "Why empires collapse quietly" : "Market crash explained", hook: i % 2 ? "Why 3 empires fell?" : "A market story",
    publishAt: `2026-11-0${i + 1}T${i % 2 ? "17" : "14"}:00:00Z`,
  }));
  const rows = meta.map((m, i) => ({
    youtubeVideoId: m.youtubeVideoId,
    views: 100 + i * 10,
    avgViewPct: i % 2 ? 60 : 40,
    avgViewDurationSec: 20 + i,
    subscribersGained: i,
  }));
  assert.equal(computeWeights(rows.slice(0, 3), meta), null);
  const w = computeWeights(rows, meta);
  assert.ok(w.keywordBoosts.empires > 1 && w.keywordBoosts.market < 1);
  assert.ok(w.hookFeatures.hasNumber > 0);
  assert.deepEqual(w.bestHoursUtc, [14, 17]);
  assert.equal(w.avgViewDurationSec, 22.73);
  assert.equal(w.subscribersGained, 15);
  assert.ok(learnedBonus("Why 3 empires fell?", { source: "youtube-analytics", hookFeatures: w.hookFeatures }) > 0);
  assert.equal(learnedBonus("x", null), 0);
});

test("publish scheduling never double-books a slot", () => {
  const now = new Date("2026-12-07T10:00:00Z");
  const first = computeNextPublishAt({ now, bestHours: [14, 17], taken: [] });
  assert.equal(first, "2026-12-07T14:00:00.000Z");
  assert.equal(computeNextPublishAt({ now, bestHours: [14, 17], taken: [first] }), "2026-12-07T17:00:00.000Z");
  assert.equal(computeNextPublishAt({ now, bestHours: [14, 17], taken: [first, "2026-12-07T17:00:00.000Z"] }), "2026-12-08T14:00:00.000Z");
  // too close to now is skipped
  assert.equal(computeNextPublishAt({ now: new Date("2026-12-07T13:45:00Z"), bestHours: [14, 17], taken: [] }), "2026-12-07T17:00:00.000Z");
});

test("diagram labels stay short and comparisons keep two sides", () => {
  assert.equal(normalizeDiagram({ type: "flow", steps: ["one"] }), null);
  assert.deepEqual(normalizeDiagram({ type: "compare", steps: ["Warm air rises fast", "Cool air sinks", "extra"] }), { type: "compare", steps: ["Warm air rises fast", "Cool air sinks"] });
});

test("openrouter sends a fallback list before a single provider", async () => {
  process.env.OPENROUTER_API_KEY = "test-openrouter";
  delete process.env.GEMINI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  const real = globalThis.fetch;
  let target = "";
  let body = {};
  let headers = {};
  globalThis.fetch = async (url, init = {}) => {
    target = String(url);
    body = JSON.parse(init.body);
    headers = init.headers || {};
    return { ok: true, json: async () => ({ choices: [{ message: { content: "{\"scenes\":[]}" } }] }) };
  };
  try {
    await generateSourcedScript({ title: "Fox", customPrompt: TEXT, contentMode: "script" }, "vid_openrouter", { model: "gpt-4o-mini" });
    assert.equal(target, "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(body.route, "fallback");
    assert.ok(body.models.length >= 2);
    assert.ok(body.models.length <= 3);
    assert.equal(body.models[0], "openai/gpt-4o-mini");
    assert.equal(body.model, "openai/gpt-4o-mini");
    assert.equal(body.max_tokens, 2000);
    assert.equal(headers["HTTP-Referer"], "https://yt-automation-ui.vercel.app");
  } finally {
    globalThis.fetch = real;
    delete process.env.OPENROUTER_API_KEY;
  }
});

test("openrouter fallback list stays at 3 models even when more are configured", async () => {
  process.env.OPENROUTER_API_KEY = "test-openrouter";
  process.env.OPENROUTER_MODELS = "google/gemini-3.5-flash,openai/gpt-4o-mini,anthropic/claude-sonnet-4.6,google/gemini-3.8-flash";
  delete process.env.GEMINI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  const real = globalThis.fetch;
  let body = {};
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).includes("openrouter.ai")) body = JSON.parse(init.body);
    return { ok: true, json: async () => ({ choices: [{ message: { content: "{\"scenes\":[]}" } }] }) };
  };
  try {
    await generateSourcedScript({ title: "Fox", customPrompt: TEXT, contentMode: "script" }, "vid_openrouter_cap", { model: "gpt-4o" });
    assert.ok(body.models.length <= 3);
    assert.equal(body.models[0], "openai/gpt-4o");
    assert.equal(new Set(body.models).size, body.models.length);
  } finally {
    globalThis.fetch = real;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.OPENROUTER_MODELS;
  }
});

test("openrouter 400 is not hidden behind a Gemini 503", async () => {
  process.env.OPENROUTER_API_KEY = "test-openrouter";
  process.env.GEMINI_API_KEY = "test-gemini";
  const real = globalThis.fetch;
  const targets = [];
  globalThis.fetch = async (url) => {
    targets.push(String(url));
    if (String(url).includes("openrouter.ai")) {
      return { ok: false, status: 400, text: async () => '{"error":{"message":"\'models\' array must have 3 items or fewer.","code":400}}' };
    }
    return { ok: false, status: 503, text: async () => '{"error":{"message":"high demand","status":"UNAVAILABLE"}}' };
  };
  try {
    const script = await generateSourcedScript({ title: "Lantern", customPrompt: "A mystery about a lantern.", contentMode: "story" }, "vid_openrouter_400", { model: "gpt-4o-mini" });
    assert.ok(script.scenes.length >= 4);
    assert.equal(targets.some((url) => url.includes("generativelanguage.googleapis.com")), false);
  } finally {
    globalThis.fetch = real;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.GEMINI_API_KEY;
  }
});

test("chapters start at 0:00 and keep marks at least 10 seconds apart", () => {
  assert.deepEqual(chapterLines([
    { startSec: 0, overlayText: "The hook" },
    { startSec: 8, narration: "Too soon to mark" },
    { startSec: 12, overlayText: "The cause" },
    { startSec: 24, narration: "The result lands here today" },
  ]), ["0:00 The hook", "0:12 The cause", "0:24 The result lands here today"]);
  assert.deepEqual(chapterLines([{ startSec: 0, overlayText: "Only" }, { startSec: 12, overlayText: "Two" }]), []);
});

test("free stills, titles, and generated beds stay usable without a stock library", () => {
  const previous = process.env.POLLINATIONS_API_KEY;
  delete process.env.POLLINATIONS_API_KEY;
  const url = pollinationsImageUrl("Ice sheet, Greenland, drone still", imageSeed("ice"));
  assert.match(url, /^https:\/\/image\.pollinations\.ai\/prompt\//);
  assert.match(url, /safe=true/);
  assert.match(pollinationsGenerateUrl("a cat", { seed: 1 }), /image\.pollinations\.ai/);
  process.env.POLLINATIONS_API_KEY = "sk_test_not_a_real_key";
  const keyed = pollinationsGenerateUrl("a cat", { seed: 1, width: 768, height: 1280 });
  assert.match(keyed, /^https:\/\/gen\.pollinations\.ai\/image\//);
  assert.doesNotMatch(keyed, /sk_/);
  assert.match(keyed, /flux\.1-schnell/);
  if (previous) process.env.POLLINATIONS_API_KEY = previous;
  else delete process.env.POLLINATIONS_API_KEY;
  assert.deepEqual(overlayLines("Middle East"), { title: "MIDDLE EAST", punch: "", stat: false });
  assert.deepEqual(overlayLines("44 million km"), { title: "44 million km", punch: "", stat: true });
  assert.deepEqual(overlayLines("Asia is this big"), { title: "ASIA IS", punch: "this big", stat: false });
  assert.deepEqual(thumbnailTitle("Why 3 Ice Sheets Are Collapsing Fast"), ["Why 3 Ice", "Sheets Are Collapsing"]);
  assert.deepEqual(thumbnailTitle(""), ["Watch this"]);
  const dest = path.join(ROOT_DIR, "work", "bed-test.wav");
  const bed = fallbackBed({ mood: "dark-cinematic", seed: "s", dest });
  assert.equal(fs.existsSync(bed.absolutePath), true);
  assert.match(bed.license, /Original/);
});

test("music picker only uses licensed, existing tracks and matches mood", () => {
  assert.equal(pickMusic({ mood: "dark-cinematic", seed: "a" }), null);
  const dir = path.join(ROOT_DIR, "music");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "a.mp3"), "x"); fs.writeFileSync(path.join(dir, "b.mp3"), "x");
  fs.writeFileSync(path.join(dir, "library.json"), JSON.stringify({ tracks: [
    { file: "a.mp3", mood: "dark-cinematic", license: "CC0", attribution: "A" },
    { file: "b.mp3", mood: "bright", license: "CC0" },
    { file: "missing.mp3", mood: "dark-cinematic", license: "CC0" },
    { file: "a.mp3", mood: "dark-cinematic" },
  ] }));
  assert.equal(pickMusic({ mood: "dark-cinematic", seed: "s" }).file, "a.mp3");
  assert.ok(["a.mp3", "b.mp3"].includes(pickMusic({ mood: "unknown", seed: "s" }).file));
});

test("title picker rejects over-long titles", () => {
  assert.equal(pickBestTitle(["x".repeat(90), "Why 3 empires fell quietly"], "A title", {}), "Why 3 empires fell quietly");
});

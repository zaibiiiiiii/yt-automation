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
import { enforceClaimSourcing, resolveLlmModel } from "../src/modules/script.mjs";
import { validateVisualManifest } from "../src/modules/visuals.mjs";
import { alignScenesToWords } from "../src/modules/render.mjs";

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

test("visual manifest validates licenses and files", () => {
  assert.throws(() => validateVisualManifest([{ id: "bad", visualQuery: "x", kind: "image", file: "/nope.jpg", license: "unknown" }], "t"));
  assert.throws(() => validateVisualManifest([{ id: "bad", visualQuery: "x", kind: "video", file: "/nope.mp4", license: "All rights reserved" }], "t"));
  const dir = fs.mkdtempSync(path.join(ROOT_DIR, "vis-"));
  const file = path.join(dir, "a.mp4");
  fs.writeFileSync(file, "x");
  // Wikimedia CC BY-SA video must be accepted (previously rejected: only "Pexels License" passed)
  const ok = validateVisualManifest([{ id: "ok", visualQuery: "x", kind: "video", file, license: "CC BY-SA 4.0" }], "t");
  assert.equal(ok.length, 1);
  assert.equal(validateVisualManifest([{ id: "g", visualQuery: "x", kind: "graphic", file: "", license: "Original motion graphics" }], "t").length, 1);
  fs.rmSync(dir, { recursive: true, force: true });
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

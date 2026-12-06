import "./_setup.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { getNicheProfile } from "../src/core/niche.mjs";
import { pickBestHook, scoreHook } from "../src/modules/hooks.mjs";
import { generateSourcedScript } from "../src/modules/script.mjs";

test("hook scoring prefers short, specific, tense hooks over filler", () => {
  const strong = scoreHook("In 1914 one telegram nobody read ended an empire");
  const filler = scoreHook("In this video we will talk about some things that happened a long time ago in Europe");
  assert.ok(strong > filler + 3, `${strong} vs ${filler}`);
  assert.ok(scoreHook("WOW!! BEST THING EVER!!") < 5);
});

test("avoid-phrases from the niche profile are penalised", () => {
  const profile = getNicheProfile("tech-ai");
  assert.ok(scoreHook("This revolutionary chip changes 3 things", profile) < scoreHook("This chip changes 3 things", profile));
});

test("niche loader is safe against path tricks and unknown ids", () => {
  assert.equal(getNicheProfile("../../etc/passwd").id, "general");
  assert.equal(getNicheProfile("finance-explainer").id, "finance-explainer");
  assert.equal(getNicheProfile("does-not-exist").id, "general");
});

test("script generation picks the best hook and uses the niche profile (mocked LLM)", async () => {
  process.env.GEMINI_API_KEY = "test";
  process.env.NICHE = "tech-ai";
  let seenPrompt = "";
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    seenPrompt = JSON.parse(init.body).contents[0].parts[0].text;
    const payload = {
      title: "Chip", hook: "In this video we look at a new chip",
      hookOptions: ["The catch nobody mentions about this 3nm chip", "A chip."],
      claims: [{ text: "The chip uses 3nm.", sourceIds: ["SRC-1"] }],
      scenes: Array.from({ length: 6 }, (_, i) => ({ narration: `Scene ${i + 1} narration here.`, visualQuery: `chip close up ${i}`, visualType: "image", overlayText: "", sourceIds: ["SRC-1"] })),
    };
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] }) };
  };
  try {
    const script = await generateSourcedScript(
      { title: "New chip", sourceItems: [{ url: "https://example.com/a", title: "A", source: "rss", evidence: "The chip uses a 3nm process." }] },
      "vid_test_hooks", { model: "gemini-2.5-flash" }
    );
    assert.equal(script.hook, "The catch nobody mentions about this 3nm chip");
    assert.match(seenPrompt, /Tech & AI news explainer/);
    assert.match(seenPrompt, /hookOptions/);
    assert.equal(script.scenes.length, 6);
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.GEMINI_API_KEY;
    delete process.env.NICHE;
  }
});

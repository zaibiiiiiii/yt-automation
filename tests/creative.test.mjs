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

test("research mode grounds narration in Tavily search and Firecrawl page extraction", async () => {
  process.env.GEMINI_API_KEY = "test-gemini";
  process.env.TAVILY_API_KEY = "test-tavily";
  process.env.FIRECRAWL_API_KEY = "test-firecrawl";
  const requests = [];
  let llmPrompt = "";
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url);
    requests.push({ target, init });
    if (target === "https://api.firecrawl.dev/v2/scrape") {
      return { ok: true, json: async () => ({ success: true, data: { markdown: "Monarch butterflies migrate between northern breeding areas and overwintering sites in Mexico.", metadata: { title: "Monarch migration" } } }) };
    }
    if (target === "https://api.tavily.com/search") {
      return { ok: true, json: async () => ({ results: [{ title: "Monarch migration overview", url: "https://1.1.1.1/tavily", content: "Monarch butterflies travel south in fall and return north in spring.", score: 0.94, published_date: "2026-01-01" }] }) };
    }
    if (target.includes("generativelanguage.googleapis.com")) {
      llmPrompt = JSON.parse(init.body).contents[0].parts[0].text;
      const payload = {
        title: "The Monarch's Long Journey", hook: "One butterfly begins a journey across a continent.",
        titleOptions: ["The Monarch's Long Journey"], hookOptions: ["One butterfly begins a journey across a continent."],
        claims: [{ text: "Monarch butterflies travel between northern breeding areas and Mexico.", sourceIds: ["SRC-1"] }],
        scenes: Array.from({ length: 4 }, (_, i) => ({ narration: `A migration detail for scene ${i + 1}.`, visualQuery: `Monarch butterfly migration scene ${i + 1}`, visualType: "image", overlayText: "", sourceIds: ["SRC-1"] })),
      };
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] }) };
    }
    throw new Error(`Unexpected fetch: ${target}`);
  };
  try {
    const script = await generateSourcedScript({
      title: "How monarch butterflies migrate",
      sourceItems: [{ url: "https://93.184.216.34/monarch", title: "Source URL", source: "Provided link" }],
    }, "vid_tavily_firecrawl", { model: "gemini-2.5-flash" });

    assert.deepEqual(requests.map(({ target }) => target), [
      "https://api.firecrawl.dev/v2/scrape",
      "https://api.tavily.com/search",
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
    ]);
    assert.equal(requests[0].init.headers.Authorization, "Bearer test-firecrawl");
    assert.equal(JSON.parse(requests[0].init.body).url, "https://93.184.216.34/monarch");
    assert.equal(requests[1].init.headers.Authorization, "Bearer test-tavily");
    assert.equal(JSON.parse(requests[1].init.body).max_results, 5);
    assert.match(llmPrompt, /Monarch butterflies migrate between northern breeding areas and overwintering sites in Mexico/);
    assert.match(llmPrompt, /Monarch butterflies travel south in fall and return north in spring/);
    assert.deepEqual(script.sources.map(({ name }) => name), ["Firecrawl extraction", "Tavily Search"]);
    assert.equal(script.sources[1].url, "https://1.1.1.1/tavily");
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.GEMINI_API_KEY;
    delete process.env.TAVILY_API_KEY;
    delete process.env.FIRECRAWL_API_KEY;
  }
});

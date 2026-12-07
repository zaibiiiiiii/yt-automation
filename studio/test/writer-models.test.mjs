import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./load-typescript.mjs";

const { catalogWriterModels, fallbackWriterGroups, isWriterModel } = await loadTypeScript(
  new URL("../lib/writerModels.ts", import.meta.url)
);

test("writer catalog keeps chat models and drops image or batch endpoints", () => {
  assert.equal(isWriterModel({ id: "google/gemini-3.5-flash", architecture: { output_modalities: ["text"] } }), true);
  assert.equal(isWriterModel({ id: "google/gemini-3.1-flash-image" }), false);
  assert.equal(isWriterModel({ id: "openai/gpt-4o-mini:batch" }), false);
  const groups = catalogWriterModels([
    { id: "google/gemini-3.5-flash", name: "Google: Gemini 3.5 Flash", architecture: { output_modalities: ["text"] } },
    { id: "anthropic/claude-sonnet-4.6", name: "Anthropic: Claude Sonnet 4.6", architecture: { output_modalities: ["text"] } },
    { id: "google/gemini-3.1-flash-image", name: "Nano Banana" },
  ]);
  const ids = groups.flatMap((group) => group.models.map((model) => model.id));
  assert.equal(groups[0].label, "OpenRouter · Recommended");
  assert.ok(ids.includes("google/gemini-3.5-flash"));
  assert.ok(ids.includes("anthropic/claude-sonnet-4.6"));
  assert.ok(ids.includes("deterministic-offline"));
  assert.equal(ids.includes("google/gemini-3.1-flash-image"), false);
  assert.ok(fallbackWriterGroups().length >= 2);
});

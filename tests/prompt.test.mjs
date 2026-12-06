import "./_setup.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { getPromptTopic } from "../src/core/prompt.mjs";

test("prompt topic extraction accepts long natural-language and cinematic briefs", () => {
  const visualBrief = "Cinematic street food scene: Medium tracking shot of a vendor flipping sizzling flatbread over a charcoal grill in a bustling night market at dusk. Warm amber lights and detailed textures.";
  assert.equal(getPromptTopic(visualBrief), "Cinematic street food scene");

  const proseBrief = "Create a 45-second documentary explaining how monarch butterflies travel between North America and Mexico, with a warm, family-friendly tone and detailed natural visuals.";
  assert.equal(getPromptTopic(proseBrief), "how monarch butterflies travel between North America and Mexico");

  assert.equal(getPromptTopic("TOPIC: Why urban gardens help pollinators\nUse a gentle tone."), "Why urban gardens help pollinators");
  assert.equal(getPromptTopic("Act as a director and make the best possible video"), null);
});

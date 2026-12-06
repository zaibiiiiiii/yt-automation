import "./_setup.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { charsToWords, whisperWords } from "../src/modules/tts/words.mjs";
import { resolveProvider, synthesize } from "../src/modules/tts/index.mjs";

test("ElevenLabs character alignment groups into words", () => {
  const chars = [..."Hi you"];
  const starts = [0, 0.1, 0.2, 0.3, 0.4, 0.5];
  const ends = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6];
  const words = charsToWords({ characters: chars, character_start_times_seconds: starts, character_end_times_seconds: ends });
  assert.deepEqual(words, [
    { word: "Hi", startSec: 0, endSec: 0.2 },
    { word: "you", startSec: 0.3, endSec: 0.6 },
  ]);
  assert.deepEqual(charsToWords({ characters: ["a"], character_start_times_seconds: [], character_end_times_seconds: [] }), []);
});

test("Whisper verbose_json words are normalised", () => {
  const out = whisperWords({ words: [{ word: " 1914", start: 0.5, end: 0.9 }, { word: "", start: 1, end: 1.1 }, { word: "war", start: "x", end: 2 }] });
  assert.deepEqual(out, [{ word: "1914", startSec: 0.5, endSec: 0.9 }]);
});

test("COMMERCIAL_MODE refuses edge-tts and unknown providers are rejected", () => {
  assert.equal(resolveProvider({}), "edge");
  assert.equal(resolveProvider({ TTS_PROVIDER: "ElevenLabs" }), "elevenlabs");
  assert.throws(() => resolveProvider({ TTS_PROVIDER: "edge", COMMERCIAL_MODE: "true" }), /not licensed/);
  assert.throws(() => resolveProvider({ TTS_PROVIDER: "nope" }), /Unknown TTS_PROVIDER/);
});

test("providers fail fast without credentials", async () => {
  await assert.rejects(() => synthesize({ text: "x", outMp3: "/tmp/x.mp3", env: { TTS_PROVIDER: "elevenlabs" } }), /ELEVENLABS_API_KEY/);
  await assert.rejects(() => synthesize({ text: "x", outMp3: "/tmp/x.mp3", env: { TTS_PROVIDER: "openai" } }), /OPENAI_API_KEY/);
});

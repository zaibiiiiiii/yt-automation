import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";
import { charsToWords, whisperWords } from "./words.mjs";

const execFileAsync = promisify(execFile);
const PROVIDERS = ["edge", "elevenlabs", "openai"];

/**
 * edge-tts uses an unofficial Microsoft endpoint with no commercial terms.
 * COMMERCIAL_MODE=true refuses it so client work can never silently depend on it.
 */
export function resolveProvider(env = process.env) {
  const provider = (env.TTS_PROVIDER || "edge").toLowerCase();
  if (!PROVIDERS.includes(provider)) throw new Error(`Unknown TTS_PROVIDER "${provider}". Use: ${PROVIDERS.join(", ")}`);
  if (provider === "edge" && String(env.COMMERCIAL_MODE).toLowerCase() === "true") {
    throw new Error("COMMERCIAL_MODE=true: edge-tts is not licensed for commercial use. Set TTS_PROVIDER=elevenlabs or openai.");
  }
  return provider;
}

async function edge({ text, outMp3, voice }) {
  const wordsJson = `${outMp3}.words.json`;
  const py = `
import asyncio, json, sys, time, edge_tts
TEXT = ${JSON.stringify(text)}
VOICE = ${JSON.stringify(voice || "en-US-AndrewMultilingualNeural")}
RAW = ${JSON.stringify(outMp3)}
WORDS = ${JSON.stringify(wordsJson)}
async def run():
    for attempt in range(3):
        try:
            c = edge_tts.Communicate(TEXT, VOICE, boundary="WordBoundary")
            words = []
            with open(RAW, "wb") as f:
                async for ch in c.stream():
                    if ch["type"] == "audio":
                        f.write(ch["data"])
                    elif ch["type"] == "WordBoundary":
                        s = ch["offset"] / 10_000_000
                        d = ch["duration"] / 10_000_000
                        words.append({"word": ch["text"], "startSec": round(s, 3), "endSec": round(s + d, 3)})
            if words:
                open(WORDS, "w", encoding="utf-8").write(json.dumps(words))
                return 0
        except Exception:
            pass
        time.sleep(4 * (attempt + 1))
    return 1
sys.exit(asyncio.run(run()))
`;
  await execFileAsync("python", ["-c", py], { timeout: 180_000 });
  return JSON.parse(fs.readFileSync(wordsJson, "utf8"));
}

async function elevenlabs({ text, outMp3, voice, env }) {
  const key = env.ELEVENLABS_API_KEY;
  const voiceId = voice || env.ELEVENLABS_VOICE_ID;
  if (!key || !voiceId) throw new Error("ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID (or TTS_VOICE) are required");
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}/with-timestamps?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ text, model_id: env.ELEVENLABS_MODEL || "eleven_multilingual_v2" }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`ElevenLabs error ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  if (!data.audio_base64) throw new Error("ElevenLabs returned no audio");
  fs.writeFileSync(outMp3, Buffer.from(data.audio_base64, "base64"));
  const words = charsToWords(data.normalized_alignment || data.alignment);
  if (!words.length) throw new Error("ElevenLabs returned no usable word alignment");
  return words;
}

async function openai({ text, outMp3, voice, env }) {
  const key = env.OPENAI_API_KEY;
  if (!key) throw new Error("OPENAI_API_KEY is required for TTS_PROVIDER=openai");
  if (text.length > 4000) throw new Error("OpenAI TTS input exceeds 4000 characters; shorten the script or split it");
  const speech = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: env.OPENAI_TTS_MODEL || "gpt-4o-mini-tts", voice: voice || "onyx", input: text, response_format: "mp3" }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!speech.ok) throw new Error(`OpenAI TTS error ${speech.status}: ${(await speech.text()).slice(0, 300)}`);
  const audio = Buffer.from(await speech.arrayBuffer());
  fs.writeFileSync(outMp3, audio);
  // OpenAI speech has no timings, so transcribe our own audio to recover word timestamps.
  const form = new FormData();
  form.append("file", new Blob([audio], { type: "audio/mpeg" }), "narration.mp3");
  form.append("model", "whisper-1");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  const tr = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(120_000),
  });
  if (!tr.ok) throw new Error(`OpenAI transcription error ${tr.status}: ${(await tr.text()).slice(0, 300)}`);
  const words = whisperWords(await tr.json());
  if (!words.length) throw new Error("OpenAI transcription returned no word timings");
  return words;
}

const IMPLEMENTATIONS = { edge, elevenlabs, openai };

/** Synthesize narration to outMp3 and return { provider, words }. */
export async function synthesize({ text, outMp3, voice, env = process.env }) {
  const provider = resolveProvider(env);
  const words = await IMPLEMENTATIONS[provider]({ text, outMp3, voice, env });
  return { provider, words };
}

/** Pure helpers that turn provider timing formats into [{word,startSec,endSec}]. */

/** ElevenLabs /with-timestamps gives per-character times; group on whitespace. */
export function charsToWords(alignment) {
  const chars = alignment?.characters || [];
  const starts = alignment?.character_start_times_seconds || [];
  const ends = alignment?.character_end_times_seconds || [];
  if (!chars.length || chars.length !== starts.length || chars.length !== ends.length) return [];
  const words = [];
  let current = null;
  for (let i = 0; i < chars.length; i++) {
    if (/\s/.test(chars[i])) {
      if (current) { words.push(current); current = null; }
      continue;
    }
    if (!current) current = { word: "", startSec: Number(starts[i].toFixed(3)), endSec: 0 };
    current.word += chars[i];
    current.endSec = Number(ends[i].toFixed(3));
  }
  if (current) words.push(current);
  return words;
}

/** OpenAI transcription verbose_json (timestamp_granularities[]=word). */
export function whisperWords(verbose) {
  return (verbose?.words || [])
    .filter((w) => w && typeof w.word === "string" && Number.isFinite(w.start) && Number.isFinite(w.end))
    .map((w) => ({ word: w.word.trim(), startSec: Number(w.start.toFixed(3)), endSec: Number(w.end.toFixed(3)) }))
    .filter((w) => w.word);
}

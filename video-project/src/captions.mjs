/** Group word timings into short spoken phrases for burned-in captions. */
export function phraseCaptions(words, { maxWords = 4, maxGapSec = 0.42 } = {}) {
  const list = (Array.isArray(words) ? words : []).filter((word) => String(word?.word || "").trim());
  const chunks = [];
  let current = [];
  const flush = () => {
    if (!current.length) return;
    chunks.push({
      words: current.map((word) => ({ word: String(word.word), startSec: Number(word.startSec), endSec: Number(word.endSec) })),
      startSec: Number(current[0].startSec),
      endSec: Number(current[current.length - 1].endSec),
    });
    current = [];
  };
  for (const word of list) {
    const prev = current[current.length - 1];
    if (prev && Number(word.startSec) - Number(prev.endSec) > maxGapSec) flush();
    current.push(word);
    if (current.length >= maxWords || /[.!?]["')\]]*$/.test(String(word.word))) flush();
  }
  flush();
  return chunks;
}

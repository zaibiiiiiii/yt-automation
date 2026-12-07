/** Tagged SFX dictionary. Hits are placed on the exact word or scene frame. */

const WHOOSH_WORD = /^(but|however|then|next|so|because|instead)$/i;
const POP_WORD = /\d|^(percent|million|billion|thousand)$/i;

function token(word) {
  return String(word || "").replace(/[^\w%]/g, "");
}

function pushUnique(hits, cue) {
  const key = `${cue.file}:${Number(cue.startSec).toFixed(1)}`;
  if (hits.some((item) => `${item.file}:${Number(item.startSec).toFixed(1)}` === key)) return;
  hits.push(cue);
}

export function cueHits({ words = [], scenes = [], durationSec = 0 } = {}) {
  const hits = [];
  pushUnique(hits, { file: "audio/hit.wav", startSec: 0, durationSec: 0.8, volume: 0.2 });
  if (durationSec > 12) pushUnique(hits, { file: "audio/riser.wav", startSec: Math.max(0, durationSec - 2.6), durationSec: 2.4, volume: 0.12 });

  let whoosh = 0;
  for (const scene of scenes) {
    if (!scene?.diagram || whoosh >= 3) continue;
    pushUnique(hits, { file: "audio/whoosh.wav", startSec: Number(scene.startSec) + 0.18, durationSec: 0.4, volume: 0.14 });
    whoosh += 1;
  }
  for (const word of words) {
    if (whoosh >= 3) break;
    if (!WHOOSH_WORD.test(token(word.word))) continue;
    pushUnique(hits, { file: "audio/whoosh.wav", startSec: Number(word.startSec) || 0, durationSec: 0.4, volume: 0.12 });
    whoosh += 1;
  }

  let pop = 0;
  for (const scene of scenes) {
    if (pop >= 2 || Number(scene.startSec) <= 0.5 || !/\d/.test(scene.overlayText || "")) continue;
    pushUnique(hits, { file: "audio/pop.wav", startSec: Number(scene.startSec) + 0.12, durationSec: 0.18, volume: 0.16 });
    pop += 1;
  }
  for (const word of words) {
    if (pop >= 2) break;
    if (Number(word.startSec) < 0.5) continue;
    if (!POP_WORD.test(token(word.word))) continue;
    pushUnique(hits, { file: "audio/pop.wav", startSec: Number(word.startSec) || 0, durationSec: 0.18, volume: 0.14 });
    pop += 1;
  }
  return hits;
}

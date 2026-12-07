export type CaptionWord = { word: string; startSec: number; endSec: number };
export type CaptionChunk = { words: CaptionWord[]; startSec: number; endSec: number };

export function phraseCaptions(
  words: CaptionWord[],
  options?: { maxWords?: number; maxGapSec?: number },
): CaptionChunk[];

export type CueHit = { file: string; startSec: number; durationSec: number; volume: number };
export type CueWord = { word: string; startSec: number; endSec?: number };
export type CueScene = { startSec: number; overlayText?: string; diagram?: unknown };

export function cueHits(input?: { words?: CueWord[]; scenes?: CueScene[]; durationSec?: number }): CueHit[];

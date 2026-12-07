import React from "react";
import {
  AbsoluteFill,
  Audio,
  Img,
  OffthreadVideo,
  Sequence,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { phraseCaptions } from "./captions.mjs";

export type AutoVideoScene = {
  id: string;
  startSec: number;
  endSec: number;
  visualQuery: string;
  overlayText?: string;
  kind: "video" | "image" | "graphic";
  file?: string;
};
export type AutoVideoWord = { word: string; startSec: number; endSec: number };
export type AutoVideoProps = {
  title: string;
  hook: string;
  scenes: AutoVideoScene[];
  words: AutoVideoWord[];
  voiceFile?: string;
  vertical: boolean;
  brandLabel?: string;
  musicFile?: string;
};

function cardLabel(scene: AutoVideoScene) {
  const line = (scene.overlayText || scene.visualQuery || "").replace(/\s+/g, " ").trim();
  return line.split(" ").slice(0, 8).join(" ");
}

const Scene: React.FC<{ scene: AutoVideoScene; hook: string; vertical: boolean; brandLabel?: string }> = ({ scene, hook, vertical, brandLabel }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const duration = Math.max(1, (scene.endSec - scene.startSec) * fps);
  const progress = frame / duration;
  const enter = interpolate(frame, [0, 12], [0, 1], { extrapolateRight: "clamp" });
  const scale = interpolate(progress, [0, 1], [1.06, 1]);
  const drift = Math.sin(frame / 48) * (vertical ? 10 : 6);
  const showHook = scene.startSec === 0 && Boolean(hook) && frame < 2.4 * fps;
  const hasAsset = (scene.kind === "video" || scene.kind === "image") && scene.file;
  return (
    <AbsoluteFill style={{ backgroundColor: "#1a2330", overflow: "hidden" }}>
      {scene.kind === "video" && scene.file ? (
        <OffthreadVideo src={staticFile(scene.file)} muted style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${scale}) translateX(${drift}px)` }} />
      ) : scene.kind === "image" && scene.file ? (
        <Img src={staticFile(scene.file)} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${scale}) translate(${drift}px, ${-drift / 2}px)` }} />
      ) : (
        <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", background: "linear-gradient(165deg, #314158 0%, #1a2330 72%)", padding: vertical ? 88 : 120 }}>
          <div style={{ width: "100%", maxWidth: vertical ? 900 : 1200, color: "white", fontFamily: "Arial, sans-serif", fontSize: vertical ? 68 : 58, fontWeight: 800, lineHeight: 1.08, textAlign: "center" }}>{cardLabel(scene)}</div>
        </AbsoluteFill>
      )}
      {hasAsset ? <AbsoluteFill style={{ background: "linear-gradient(180deg,rgba(3,6,11,.45),transparent 28%,rgba(3,6,11,.08) 58%,rgba(3,6,11,.72))" }} /> : null}
      {brandLabel ? <div style={{ position: "absolute", top: vertical ? 96 : 56, left: vertical ? 64 : 80, right: vertical ? 180 : 80, color: "#f4f7fb", fontFamily: "Arial,sans-serif", fontWeight: 700, fontSize: vertical ? 22 : 18, letterSpacing: 3 }}>{brandLabel.toUpperCase()}</div> : null}
      {scene.overlayText && !showHook && (
        <div style={{ position: "absolute", top: vertical ? "22%" : "18%", left: vertical ? 64 : 88, right: vertical ? 180 : 88, color: "white", fontFamily: "Arial,sans-serif", fontSize: vertical ? 58 : 48, fontWeight: 800, lineHeight: 1.02, textTransform: "uppercase", letterSpacing: -1, textShadow: "0 6px 28px #000", transform: `translateY(${(1 - enter) * 18}px)` }}>{scene.overlayText}</div>
      )}
      {showHook && (
        <div style={{ position: "absolute", top: vertical ? "30%" : "28%", left: vertical ? 64 : 88, right: vertical ? 180 : 88, color: "white", fontFamily: "Arial,sans-serif", fontSize: vertical ? 64 : 56, fontWeight: 800, lineHeight: 1.05, textShadow: "0 6px 28px #000" }}>{hook}</div>
      )}
    </AbsoluteFill>
  );
};

const Captions: React.FC<{ words: AutoVideoWord[]; vertical: boolean }> = ({ words, vertical }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const sec = frame / fps;
  const chunk = phraseCaptions(words).find((item) => sec >= item.startSec - 0.04 && sec < item.endSec + 0.18);
  if (!chunk) return null;
  return (
    <div style={{ position: "absolute", bottom: vertical ? 520 : 120, left: vertical ? 72 : 140, right: vertical ? 200 : 140, display: "flex", justifyContent: "center", flexWrap: "wrap", gap: "6px 12px", fontFamily: "Arial,sans-serif", fontSize: vertical ? 52 : 40, fontWeight: 800, lineHeight: 1.12, textAlign: "center" }}>
      {chunk.words.map((word, index) => {
        const spoken = sec >= word.startSec && sec < word.endSec + 0.08;
        return <span key={`${word.startSec}-${index}`} style={{ color: spoken ? "#ffe7a3" : "white", transform: spoken ? "scale(1.06)" : "scale(1)", textShadow: "0 3px 16px #000" }}>{word.word}</span>;
      })}
    </div>
  );
};

/** Music volume that dips while the narrator speaks and recovers in the gaps (smooth, no pumping). */
export const duckedVolume = (words: AutoVideoWord[], fps: number, base: number, duck = 0.3) => (frame: number) => {
  const t = frame / fps;
  let dist = Infinity;
  for (const w of words) {
    if (t >= w.startSec && t <= w.endSec) { dist = 0; break; }
    dist = Math.min(dist, t < w.startSec ? w.startSec - t : t - w.endSec);
    if (w.startSec - t > 1) break;
  }
  return base * interpolate(dist, [0, 0.45], [duck, 1], { extrapolateRight: "clamp" });
};

export const AutoVideo: React.FC<AutoVideoProps> = ({ hook, scenes, words, voiceFile, vertical, brandLabel, musicFile }) => {
  const { fps } = useVideoConfig();
  return <AbsoluteFill style={{ backgroundColor: "#1a2330" }}>
    {scenes.map((scene) => <Sequence key={scene.id} from={Math.round(scene.startSec * fps)} durationInFrames={Math.max(1, Math.round((scene.endSec - scene.startSec) * fps))}><Scene scene={scene} hook={hook} vertical={vertical} brandLabel={brandLabel} /></Sequence>)}
    <Captions words={words} vertical={vertical} />
    {voiceFile ? <Audio src={staticFile(voiceFile)} volume={1} /> : null}
    {musicFile ? <Audio src={staticFile(musicFile)} volume={duckedVolume(words, fps, 0.22)} loop /> : null}
  </AbsoluteFill>;
};

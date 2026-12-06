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

const Scene: React.FC<{ scene: AutoVideoScene; hook: string; vertical: boolean; brandLabel?: string }> = ({ scene, hook, vertical, brandLabel }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const duration = Math.max(1, (scene.endSec - scene.startSec) * fps);
  const progress = frame / duration;
  const enter = interpolate(frame, [0, 16], [0, 1], { extrapolateRight: "clamp" });
  const scale = interpolate(progress, [0, 1], [1.09, 1.01]);
  const drift = Math.sin(frame / 48) * (vertical ? 14 : 9);
  const isHookScene = scene.startSec < 4;
  return (
    <AbsoluteFill style={{ backgroundColor: "#080b12", overflow: "hidden" }}>
      {scene.kind === "video" && scene.file ? (
        <OffthreadVideo src={staticFile(scene.file)} muted style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${scale}) translateX(${drift}px)` }} />
      ) : scene.kind === "image" && scene.file ? (
        <Img src={staticFile(scene.file)} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${scale}) translate(${drift}px, ${-drift / 2}px)` }} />
      ) : (
        <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", background: "radial-gradient(ellipse at 68% 34%, #263c53 0%, #101927 38%, #070a10 78%)" }}>
          <div style={{ position: "absolute", width: width * 0.72, height: width * 0.72, borderRadius: "50%", border: "1px solid rgba(230,178,86,.28)", transform: `scale(${0.75 + Math.sin(frame / 90) * 0.1})`, boxShadow: "0 0 90px rgba(230,178,86,.1)" }} />
          <div style={{ position: "absolute", width: width * 0.48, height: width * 0.48, borderRadius: "50%", border: "1px solid rgba(255,255,255,.12)", transform: `translate(${drift * 2}px, ${-drift}px)` }} />
          <div style={{ fontSize: vertical ? 88 : 68, fontFamily: "Arial, sans-serif", color: "#e6b256", fontWeight: 800, letterSpacing: 12, opacity: 0.85 }}>{brandLabel || ""}</div>
          <div style={{ position: "absolute", width: "66%", height: 2, background: "linear-gradient(90deg,transparent,#e6b256,transparent)", transform: `translateY(${Math.sin(frame / 35) * height * 0.28}px)` }} />
        </AbsoluteFill>
      )}
      <AbsoluteFill style={{ background: "linear-gradient(180deg,rgba(3,6,11,.55),transparent 34%,rgba(3,6,11,.16) 53%,rgba(3,6,11,.9))" }} />
      {brandLabel ? <div style={{ position: "absolute", top: vertical ? 104 : 70, left: vertical ? 64 : 110, right: vertical ? 64 : 110, display: "flex", alignItems: "center", gap: 16, color: "#e6b256", fontFamily: "Arial,sans-serif", fontWeight: 700, fontSize: vertical ? 22 : 18, letterSpacing: 4 }}><span style={{ width: 36, height: 2, background: "#e6b256" }} /> {brandLabel.toUpperCase()}</div> : null}
      {scene.overlayText && (
        <div style={{ position: "absolute", top: vertical ? "27%" : "24%", left: vertical ? 58 : 100, right: vertical ? 58 : 100, color: "white", fontFamily: "Arial,sans-serif", fontSize: vertical ? 66 : 54, fontWeight: 900, lineHeight: 0.98, textTransform: "uppercase", letterSpacing: -2, textShadow: "0 8px 36px #000", transform: `translateY(${(1 - enter) * 24}px)` }}>{scene.overlayText}</div>
      )}
      {isHookScene && scene.startSec === 0 && (
        <div style={{ position: "absolute", top: vertical ? "43%" : "39%", left: vertical ? 58 : 100, right: vertical ? 58 : 100, color: "white", fontFamily: "Arial,sans-serif", fontSize: vertical ? 72 : 64, fontWeight: 900, lineHeight: 1.04, textTransform: "uppercase", textShadow: "0 8px 36px #000" }}>{hook}</div>
      )}
      
      <div style={{ position: "absolute", left: vertical ? 64 : 110, right: vertical ? 64 : 110, bottom: vertical ? 218 : 82, height: 2, background: "rgba(255,255,255,.22)" }}>
        <div style={{ width: `${Math.max(0, Math.min(100, progress * 100))}%`, height: "100%", background: "#e6b256" }} />
      </div>
      
    </AbsoluteFill>
  );
};

const Captions: React.FC<{ words: AutoVideoWord[]; vertical: boolean }> = ({ words, vertical }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const sec = frame / fps;
  const active = words.findIndex((word) => sec >= word.startSec && sec < word.endSec + 0.06);
  if (active < 0) return null;
  const start = Math.floor(active / 5) * 5;
  const chunk = words.slice(start, start + 5);
  return <div style={{ position: "absolute", bottom: vertical ? 365 : 188, left: vertical ? 64 : 180, right: vertical ? 64 : 180, display: "flex", justifyContent: "center", flexWrap: "wrap", gap: vertical ? "8px 12px" : "6px 10px", fontFamily: "Arial,sans-serif", fontSize: vertical ? 44 : 38, fontWeight: 900, lineHeight: 1.08, textAlign: "center", textShadow: "0 3px 18px #000" }}>{chunk.map((word, index) => <span key={`${start + index}-${word.word}`} style={{ color: start + index === active ? "#e6b256" : "white", background: "rgba(3,6,11,.58)", padding: "4px 9px", borderRadius: 5 }}>{word.word}</span>)}</div>;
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

export const AutoVideo: React.FC<AutoVideoProps> = ({ title, hook, scenes, words, voiceFile, vertical, brandLabel, musicFile }) => {
  const { fps } = useVideoConfig();
  return <AbsoluteFill style={{ backgroundColor: "#070a10" }}>
    {scenes.map((scene) => <Sequence key={scene.id} from={Math.round(scene.startSec * fps)} durationInFrames={Math.max(1, Math.round((scene.endSec - scene.startSec) * fps))}><Scene scene={scene} hook={hook} vertical={vertical} brandLabel={brandLabel} /></Sequence>)}
    <Captions words={words} vertical={vertical} />
    {!scenes[0]?.overlayText && <div style={{ position: "absolute", top: 36, right: 50, color: "rgba(255,255,255,.5)", fontSize: 16, fontFamily: "Arial,sans-serif" }}>{title}</div>}
    {voiceFile && <Audio src={staticFile(voiceFile)} volume={1} />}
    <Audio src={staticFile(musicFile || "audio/drone.wav")} volume={duckedVolume(words, fps, 0.28)} loop />
    {scenes.slice(1).map((scene) => <Sequence key={`impact-${scene.id}`} from={Math.max(0, Math.round((scene.startSec - 0.12) * fps))} durationInFrames={Math.round(0.8 * fps)}><Audio src={staticFile("audio/hit.wav")} volume={0.18} /></Sequence>)}
    {scenes.length > 2 && <Sequence from={Math.round(scenes[Math.floor(scenes.length * 0.72)].startSec * fps)} durationInFrames={Math.round(2.4 * fps)}><Audio src={staticFile("audio/riser.wav")} volume={0.14} /></Sequence>}
  </AbsoluteFill>;
};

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
  diagram?: { type: "flow" | "compare"; steps: string[] } | null;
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

const MOVES = ["push", "pull", "panLeft", "punch", "panRight"] as const;

function camera(move: (typeof MOVES)[number], progress: number, vertical: boolean) {
  const amp = vertical ? 26 : 16;
  if (move === "pull") return { scale: interpolate(progress, [0, 1], [1, 1.08]), x: 0, y: 0 };
  if (move === "panLeft") return { scale: 1.12, x: interpolate(progress, [0, 1], [amp, -amp]), y: 0 };
  if (move === "panRight") return { scale: 1.12, x: interpolate(progress, [0, 1], [-amp, amp]), y: 0 };
  if (move === "punch") return { scale: interpolate(progress, [0, 1], [1.16, 1.02]), x: 0, y: 0 };
  return { scale: interpolate(progress, [0, 1], [1.08, 1]), x: 0, y: 0 };
}

function cardLabel(scene: AutoVideoScene) {
  const line = (scene.overlayText || scene.visualQuery || "").replace(/\s+/g, " ").trim();
  return line.split(" ").slice(0, 8).join(" ");
}

const FlowWidget: React.FC<{ diagram: NonNullable<AutoVideoScene["diagram"]>; frame: number; vertical: boolean; boxed?: boolean }> = ({ diagram, frame, vertical, boxed = false }) => {
  const steps = diagram.steps;
  const compare = diagram.type === "compare";
  return (
    <div style={{ display: "flex", flexDirection: compare || !vertical ? "row" : "column", alignItems: "center", justifyContent: "center", gap: vertical ? 14 : 18, width: "100%", padding: boxed ? 18 : 0, borderRadius: boxed ? 22 : 0, background: boxed ? "rgba(10,14,20,.78)" : "transparent", border: boxed ? "1px solid rgba(255,231,163,.35)" : "none" }}>
      {steps.map((step, index) => {
        const shown = interpolate(frame, [6 + index * 8, 16 + index * 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        return (
          <div key={`${step}-${index}`} style={{ display: "flex", flexDirection: compare || !vertical ? "row" : "column", alignItems: "center", gap: 14, opacity: shown, transform: `translateY(${(1 - shown) * 12}px)` }}>
            {index > 0 ? <div style={{ width: compare || !vertical ? 28 : 3, height: compare || !vertical ? 3 : 22, background: "#ffe7a3" }} /> : null}
            <div style={{ minWidth: vertical ? 180 : 150, maxWidth: 280, padding: "12px 16px", borderRadius: 16, background: index === steps.length - 1 ? "#ffe7a3" : "rgba(255,255,255,.1)", color: index === steps.length - 1 ? "#1a2330" : "white", fontFamily: "Arial, sans-serif", fontWeight: 800, fontSize: vertical ? 28 : 24, lineHeight: 1.15, textAlign: "center" }}>{step}</div>
          </div>
        );
      })}
    </div>
  );
};

const Scene: React.FC<{ scene: AutoVideoScene; index: number; hook: string; vertical: boolean; ctaFromSec: number }> = ({ scene, index, hook, vertical, ctaFromSec }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const duration = Math.max(1, (scene.endSec - scene.startSec) * fps);
  const progress = frame / duration;
  const enter = interpolate(frame, [0, 12], [0, 1], { extrapolateRight: "clamp" });
  const move = camera(MOVES[index % MOVES.length], progress, vertical);
  const showHook = scene.startSec === 0 && Boolean(hook) && frame < 2.6 * fps;
  const inCta = scene.startSec + frame / fps >= ctaFromSec;
  const hasAsset = (scene.kind === "video" || scene.kind === "image") && Boolean(scene.file);
  const flash = scene.startSec === 0 ? interpolate(frame, [0, 5], [0.2, 0], { extrapolateRight: "clamp" }) : 0;
  const hookScale = interpolate(frame, [0, 10], [1.05, 1], { extrapolateRight: "clamp" });
  const label = scene.overlayText || "";
  const emphasize = /\d/.test(label) && label.trim().split(/\s+/).length <= 4;
  const mediaStyle = { width: "100%", height: "100%", objectFit: "cover" as const, filter: "contrast(1.06) saturate(0.92)", transform: `scale(${move.scale}) translate(${move.x}px, ${move.y}px)` };
  return (
    <AbsoluteFill style={{ backgroundColor: "#1a2330", overflow: "hidden" }}>
      {scene.kind === "video" && scene.file ? (
        <OffthreadVideo src={staticFile(scene.file)} muted style={mediaStyle} />
      ) : scene.kind === "image" && scene.file ? (
        <Img src={staticFile(scene.file)} style={mediaStyle} />
      ) : (
        <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", background: "linear-gradient(165deg, #314158 0%, #1a2330 72%)", padding: vertical ? 88 : 120 }}>
          {scene.diagram ? <FlowWidget diagram={scene.diagram} frame={frame} vertical={vertical} /> : <div style={{ width: "100%", maxWidth: vertical ? 900 : 1200, color: "white", fontFamily: "Arial, sans-serif", fontSize: vertical ? 68 : 58, fontWeight: 800, lineHeight: 1.08, textAlign: "center" }}>{cardLabel(scene)}</div>}
        </AbsoluteFill>
      )}
      {hasAsset ? <AbsoluteFill style={{ background: "linear-gradient(180deg,rgba(3,6,11,.5),transparent 26%,rgba(3,6,11,.05) 55%,rgba(3,6,11,.62))" }} /> : null}
      {flash > 0.01 ? <AbsoluteFill style={{ backgroundColor: "#fff", opacity: flash }} /> : null}
      {showHook && (
        <div style={{ position: "absolute", top: vertical ? "28%" : "26%", left: vertical ? 64 : 88, right: vertical ? 180 : 88, color: "white", fontFamily: "Arial,sans-serif", fontSize: vertical ? 64 : 56, fontWeight: 800, lineHeight: 1.05, textShadow: "0 6px 28px #000", transform: `scale(${hookScale})`, transformOrigin: "left center" }}>{hook}</div>
      )}
      {scene.diagram && hasAsset && !showHook && !inCta ? <div style={{ position: "absolute", left: vertical ? 48 : 80, right: vertical ? 160 : 80, top: vertical ? 210 : undefined, bottom: vertical ? undefined : 230 }}><FlowWidget diagram={scene.diagram} frame={frame} vertical={vertical} boxed /></div> : null}
      {label && !scene.diagram && !showHook && !inCta && (
        <div style={{ position: "absolute", left: vertical ? 64 : 80, right: vertical ? 180 : 80, top: vertical ? 168 : undefined, bottom: vertical ? undefined : 210, opacity: enter, transform: `translateY(${(1 - enter) * 14}px)` }}>
          <div style={{ display: "inline-block", maxWidth: "100%", background: "rgba(10,14,20,.8)", borderLeft: "4px solid #ffe7a3", padding: emphasize ? "12px 16px" : "8px 14px", color: "white", fontFamily: "Arial, sans-serif", fontWeight: 800, fontSize: emphasize ? (vertical ? 60 : 48) : (vertical ? 30 : 26), lineHeight: 1.12 }}>{label}</div>
        </div>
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

export const AutoVideo: React.FC<AutoVideoProps> = ({ title, hook, scenes, words, voiceFile, vertical, brandLabel, musicFile }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const sec = frame / fps;
  const durationSec = scenes.length ? scenes[scenes.length - 1].endSec : 0;
  const ctaFromSec = Math.max(0, durationSec - 3);
  const showCta = durationSec > 8 && sec >= ctaFromSec;
  const brandIn = interpolate(frame, [0, 16], [0, 1], { extrapolateRight: "clamp" });
  const progress = durationSec > 0 ? Math.max(0, Math.min(1, sec / durationSec)) : 0;
  return <AbsoluteFill style={{ backgroundColor: "#1a2330" }}>
    {scenes.map((scene, index) => <Sequence key={scene.id} from={Math.round(scene.startSec * fps)} durationInFrames={Math.max(1, Math.round((scene.endSec - scene.startSec) * fps))}><Scene scene={scene} index={index} hook={hook} vertical={vertical} ctaFromSec={ctaFromSec} /></Sequence>)}
    <Captions words={words} vertical={vertical} />
    <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 4, background: "rgba(255,255,255,.22)" }}>
      <div style={{ width: `${progress * 100}%`, height: "100%", background: "#ffe7a3" }} />
    </div>
    {brandLabel && !showCta ? <div style={{ position: "absolute", top: vertical ? 28 : 22, left: vertical ? 64 : 80, right: vertical ? 180 : 80, opacity: brandIn, color: "#f4f7fb", fontFamily: "Arial,sans-serif", fontWeight: 700, fontSize: vertical ? 22 : 18, letterSpacing: 3 }}>{brandLabel.toUpperCase()}</div> : null}
    {showCta ? <div style={{ position: "absolute", top: vertical ? 148 : 86, left: vertical ? 64 : 80, right: vertical ? 180 : 80 }}>
      {title ? <div style={{ color: "white", fontFamily: "Arial,sans-serif", fontWeight: 800, fontSize: vertical ? 40 : 34, lineHeight: 1.1, textShadow: "0 4px 18px #000" }}>{title}</div> : null}
      <div style={{ marginTop: 8, color: "#ffe7a3", fontFamily: "Arial,sans-serif", fontWeight: 700, fontSize: vertical ? 26 : 22 }}>{brandLabel || "Follow for the next one"}</div>
    </div> : null}
    {voiceFile ? <Audio src={staticFile(voiceFile)} volume={1} /> : null}
    {musicFile ? <Audio src={staticFile(musicFile)} volume={duckedVolume(words, fps, 0.22)} loop /> : null}
    <Sequence from={0} durationInFrames={Math.round(0.8 * fps)}><Audio src={staticFile("audio/hit.wav")} volume={0.2} /></Sequence>
    {durationSec > 12 ? <Sequence from={Math.max(0, Math.round((durationSec - 2.6) * fps))} durationInFrames={Math.round(2.4 * fps)}><Audio src={staticFile("audio/riser.wav")} volume={0.12} /></Sequence> : null}
  </AbsoluteFill>;
};

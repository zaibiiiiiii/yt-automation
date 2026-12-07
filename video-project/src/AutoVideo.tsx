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
const FILLS = ["#2ee06a", "#ffbf1f", "#ff7a33", "#4d8cff"];

function camera(move: (typeof MOVES)[number], progress: number, vertical: boolean) {
  const amp = vertical ? 18 : 12;
  if (move === "pull") return { scale: interpolate(progress, [0, 1], [1, 1.06]), x: 0, y: 0 };
  if (move === "panLeft") return { scale: 1.08, x: interpolate(progress, [0, 1], [amp, -amp]), y: 0 };
  if (move === "panRight") return { scale: 1.08, x: interpolate(progress, [0, 1], [-amp, amp]), y: 0 };
  if (move === "punch") return { scale: interpolate(progress, [0, 1], [1.1, 1.02]), x: 0, y: 0 };
  return { scale: interpolate(progress, [0, 1], [1.05, 1]), x: 0, y: 0 };
}

function overlayLines(text: string) {
  const words = String(text || "").replace(/[^\w\s²°%-]/g, " ").trim().split(/\s+/).filter(Boolean).slice(0, 6);
  if (!words.length) return { title: "", punch: "", stat: false };
  const joined = words.join(" ");
  if (/\d/.test(joined)) return { title: joined, punch: "", stat: true };
  if (words.length <= 3) return { title: joined.toUpperCase(), punch: "", stat: false };
  return { title: words.slice(0, -2).join(" ").toUpperCase(), punch: words.slice(-2).join(" ").toLowerCase(), stat: false };
}

const GRID = "repeating-linear-gradient(0deg,#32363e 0 1px,#252830 1px 72px),repeating-linear-gradient(90deg,#32363e 0 1px,#252830 1px 72px)";

const FlowWidget: React.FC<{ diagram: NonNullable<AutoVideoScene["diagram"]>; frame: number; vertical: boolean; full?: boolean }> = ({ diagram, frame, vertical, full = false }) => {
  const steps = diagram.steps;
  const compare = diagram.type === "compare";
  if (compare) {
    return (
      <div style={{ display: "flex", width: "100%", height: full ? "100%" : vertical ? 280 : 200 }}>
        {steps.map((step, index) => {
          const shown = interpolate(frame, [4 + index * 6, 14 + index * 6], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
          return (
            <div key={`${step}-${index}`} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", background: index === 0 ? "rgba(46,90,255,.62)" : "rgba(214,36,36,.62)", borderLeft: index === 1 ? "8px solid #ffe14d" : "none", opacity: shown }}>
              <div style={{ color: "white", fontFamily: "Arial,sans-serif", fontWeight: 900, fontSize: vertical ? 40 : 34, letterSpacing: 2, textAlign: "center", textShadow: "0 4px 16px #000", textTransform: "uppercase", padding: 16 }}>{step}</div>
            </div>
          );
        })}
      </div>
    );
  }
  return (
    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 14, width: "100%", padding: full ? 24 : 0 }}>
      {steps.map((step, index) => {
        const shown = interpolate(frame, [6 + index * 8, 16 + index * 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        return (
          <div key={`${step}-${index}`} style={{ opacity: shown, transform: `translateY(${(1 - shown) * 10}px)`, background: FILLS[index % FILLS.length], color: "#111", fontFamily: "Arial,sans-serif", fontWeight: 900, fontSize: vertical ? 32 : 26, letterSpacing: 1, textTransform: "uppercase", padding: "10px 18px" }}>{step}</div>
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
  const enter = interpolate(frame, [0, 10], [0, 1], { extrapolateRight: "clamp" });
  const move = camera(MOVES[index % MOVES.length], progress, vertical);
  const inCta = scene.startSec + frame / fps >= ctaFromSec;
  const hasAsset = (scene.kind === "video" || scene.kind === "image") && Boolean(scene.file);
  const lines = overlayLines(scene.overlayText || (scene.startSec === 0 ? hook : ""));
  const mediaStyle = { width: "100%", height: "100%", objectFit: "cover" as const, filter: "contrast(1.08) saturate(1.05)", transform: `scale(${move.scale}) translate(${move.x}px, ${move.y}px)` };
  return (
    <AbsoluteFill style={{ backgroundColor: "#252830", overflow: "hidden" }}>
      {scene.kind === "video" && scene.file ? (
        <OffthreadVideo src={staticFile(scene.file)} muted style={mediaStyle} />
      ) : scene.kind === "image" && scene.file ? (
        <Img src={staticFile(scene.file)} style={mediaStyle} />
      ) : (
        <AbsoluteFill style={{ background: scene.diagram?.type === "compare" ? "#1a2330" : GRID }}>
          {scene.diagram ? <FlowWidget diagram={scene.diagram} frame={frame} vertical={vertical} full /> : null}
        </AbsoluteFill>
      )}
      {hasAsset ? <AbsoluteFill style={{ background: "linear-gradient(180deg,rgba(0,0,0,.18),transparent 22%,transparent 58%,rgba(0,0,0,.35))" }} /> : null}
      {scene.diagram && hasAsset && !inCta ? (
        <div style={{ position: "absolute", left: 0, right: 0, top: vertical ? 220 : 120 }}><FlowWidget diagram={scene.diagram} frame={frame} vertical={vertical} /></div>
      ) : null}
      {lines.title && !scene.diagram && !inCta && (
        <div style={{ position: "absolute", top: lines.stat ? "28%" : "30%", left: 40, right: 40, textAlign: "center", opacity: enter }}>
          <div style={{ color: "white", fontFamily: "Arial,sans-serif", fontWeight: 900, fontSize: lines.stat ? (vertical ? 92 : 78) : (vertical ? 86 : 72), letterSpacing: lines.stat ? 1 : 6, lineHeight: 0.95, textShadow: "0 0 42px rgba(180,255,140,.45), 0 6px 22px #000" }}>{lines.title}</div>
          {lines.punch ? <div style={{ marginTop: 18, color: "white", fontFamily: "Arial,sans-serif", fontWeight: 700, fontSize: vertical ? 36 : 30, textShadow: "0 3px 14px #000" }}>{lines.punch}</div> : null}
        </div>
      )}
    </AbsoluteFill>
  );
};

const Captions: React.FC<{ words: AutoVideoWord[]; vertical: boolean }> = ({ words, vertical }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const sec = frame / fps;
  const chunk = phraseCaptions(words, { maxWords: 3 }).find((item) => sec >= item.startSec - 0.04 && sec < item.endSec + 0.18);
  if (!chunk) return null;
  return (
    <div style={{ position: "absolute", bottom: vertical ? 280 : 110, left: 48, right: 48, textAlign: "center", fontFamily: "Arial,sans-serif", fontSize: vertical ? 40 : 32, fontWeight: 800, lineHeight: 1.15, color: "white", textShadow: "0 2px 10px #000, 0 0 4px #000" }}>
      {chunk.words.map((word) => word.word).join(" ")}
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
  return <AbsoluteFill style={{ backgroundColor: "#252830" }}>
    {scenes.map((scene, index) => <Sequence key={scene.id} from={Math.round(scene.startSec * fps)} durationInFrames={Math.max(1, Math.round((scene.endSec - scene.startSec) * fps))}><Scene scene={scene} index={index} hook={hook} vertical={vertical} ctaFromSec={ctaFromSec} /></Sequence>)}
    <Captions words={words} vertical={vertical} />
    <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 2, background: "rgba(255,255,255,.18)" }}>
      <div style={{ width: `${progress * 100}%`, height: "100%", background: "white" }} />
    </div>
    {brandLabel && !showCta ? <div style={{ position: "absolute", bottom: vertical ? 72 : 36, left: vertical ? 40 : 32, opacity: 0.5 * brandIn, color: "white", fontFamily: "Arial,sans-serif", fontWeight: 800, fontSize: vertical ? 36 : 24, letterSpacing: 1 }}>{brandLabel}</div> : null}
    {showCta ? <div style={{ position: "absolute", top: vertical ? 160 : 90, left: 48, right: 48, textAlign: "center" }}>
      {title ? <div style={{ color: "white", fontFamily: "Arial,sans-serif", fontWeight: 900, fontSize: vertical ? 42 : 34, lineHeight: 1.1, textShadow: "0 4px 18px #000" }}>{title}</div> : null}
      <div style={{ marginTop: 10, color: "white", fontFamily: "Arial,sans-serif", fontWeight: 700, fontSize: vertical ? 24 : 20, opacity: 0.85 }}>{brandLabel || "Follow for the next one"}</div>
    </div> : null}
    {voiceFile ? <Audio src={staticFile(voiceFile)} volume={1} /> : null}
    {musicFile ? <Audio src={staticFile(musicFile)} volume={duckedVolume(words, fps, 0.22)} loop /> : null}
    <Sequence from={0} durationInFrames={Math.round(0.8 * fps)}><Audio src={staticFile("audio/hit.wav")} volume={0.2} /></Sequence>
    {durationSec > 12 ? <Sequence from={Math.max(0, Math.round((durationSec - 2.6) * fps))} durationInFrames={Math.round(2.4 * fps)}><Audio src={staticFile("audio/riser.wav")} volume={0.12} /></Sequence> : null}
    {scenes.filter((scene) => scene.diagram).slice(0, 3).map((scene) => (
      <Sequence key={`whoosh-${scene.id}`} from={Math.max(0, Math.round((scene.startSec + 0.18) * fps))} durationInFrames={Math.round(0.4 * fps)}>
        <Audio src={staticFile("audio/whoosh.wav")} volume={0.14} />
      </Sequence>
    ))}
    {scenes.filter((scene) => /\d/.test(scene.overlayText || "") && scene.startSec > 0.5).slice(0, 2).map((scene) => (
      <Sequence key={`pop-${scene.id}`} from={Math.max(0, Math.round((scene.startSec + 0.12) * fps))} durationInFrames={Math.round(0.18 * fps)}>
        <Audio src={staticFile("audio/pop.wav")} volume={0.16} />
      </Sequence>
    ))}
  </AbsoluteFill>;
};

import React from "react";
import {
  AbsoluteFill,
  Audio,
  Img,
  OffthreadVideo,
  Sequence,
  interpolate,
  spring,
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
  narration?: string;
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
  sfxWhoosh?: string;
  sfxHit?: string;
};

const GOLD = "#e6b256";
const FONT_DISPLAY = '"Arial Black", "Archivo Black", Impact, sans-serif';
const FONT_BODY = '"Helvetica Neue", Arial, sans-serif';

/** Ken Burns moves, varied per scene so consecutive scenes never repeat. */
function kenBurns(frame: number, durationFrames: number, index: number) {
  const p = Math.min(1, Math.max(0, frame / Math.max(1, durationFrames)));
  const eased = p * p * (3 - 2 * p); // smoothstep
  switch (index % 4) {
    case 0: // push in
      return { scale: 1.02 + eased * 0.12, x: 0, y: 0 };
    case 1: // pull out
      return { scale: 1.16 - eased * 0.12, x: 0, y: 0 };
    case 2: { // pan left→right
      const x = interpolate(eased, [0, 1], [-38, 38]);
      return { scale: 1.14, x, y: 0 };
    }
    default: {
      // pan right→left with slight rise
      const x = interpolate(eased, [0, 1], [34, -34]);
      return { scale: 1.14, x, y: interpolate(eased, [0, 1], [10, -10]) };
    }
  }
}

/** Group karaoke words into phrase-sized chunks that never break mid-sentence. */
function chunkWords(words: AutoVideoWord[], maxWords: number) {
  const chunks: Array<{ items: Array<{ word: AutoVideoWord; globalIndex: number }>; startSec: number; endSec: number }> = [];
  let current: Array<{ word: AutoVideoWord; globalIndex: number }> = [];
  const flush = () => {
    if (current.length) {
      chunks.push({
        items: current,
        startSec: current[0].word.startSec,
        endSec: current[current.length - 1].word.endSec,
      });
      current = [];
    }
  };
  words.forEach((word, globalIndex) => {
    current.push({ word, globalIndex });
    const isClauseEnd = /[.!?,;:—]$/.test(word.word) || /[.!?]$/.test(word.word.replace(/[^\p{L}\p{N}.,!?;:—]$/u, ""));
    if (current.length >= maxWords || isClauseEnd) flush();
  });
  flush();
  return chunks;
}

/** Scene-level enter/exit envelope: soft luminance dip + scale settle = clean transitions. */
function sceneEnvelope(frame: number, durationFrames: number, isLast: boolean) {
  const fadeIn = interpolate(frame, [0, 9], [0, 1], { extrapolateRight: "clamp" });
  const fadeOut = isLast ? 1 : interpolate(frame, [durationFrames - 7, durationFrames - 1], [1, 0.12], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return { opacity: Math.min(fadeIn, fadeOut) };
}

const Scene: React.FC<{
  scene: AutoVideoScene;
  index: number;
  total: number;
  hook: string;
  vertical: boolean;
  brandLabel?: string;
}> = ({ scene, index, total, hook, vertical, brandLabel }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const durationFrames = Math.max(1, Math.round((scene.endSec - scene.startSec) * fps));
  const kb = kenBurns(frame, durationFrames, index);
  const env = sceneEnvelope(frame, durationFrames, index === total - 1);
  const isHookScene = scene.startSec < 4 && index === 0;

  const overlayWords = React.useMemo(
    () => String(scene.overlayText || "").split(/\s+/).filter(Boolean).slice(0, vertical ? 6 : 8),
    [scene.overlayText, vertical]
  );

  return (
    <AbsoluteFill style={{ backgroundColor: "#06090f", overflow: "hidden", opacity: env.opacity }}>
      {/* ---- visual layer ---- */}
      {scene.kind === "video" && scene.file ? (
        <OffthreadVideo
          src={staticFile(scene.file)}
          muted
          style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${kb.scale}) translate(${kb.x}px, ${kb.y}px)` }}
        />
      ) : scene.kind === "image" && scene.file ? (
        <>
          {/* blurred cover backdrop for letterboxed images + sharp Ken Burns foreground */}
          <AbsoluteFill style={{ overflow: "hidden" }}>
            <Img
              src={staticFile(scene.file)}
              style={{ width: "110%", height: "110%", objectFit: "cover", filter: "blur(34px) brightness(.5) saturate(1.15)", transform: `scale(${1.05 + kb.scale * 0.04})`, marginLeft: "-5%", marginTop: "-5%" }}
            />
          </AbsoluteFill>
          <AbsoluteFill style={{ display: "flex", alignItems: "center", justifyContent: "center", paddingTop: vertical ? "9%" : "6%" }}>
            <Img
              src={staticFile(scene.file)}
              style={{ maxWidth: vertical ? "94%" : "88%", maxHeight: vertical ? "58%" : "68%", objectFit: "contain", transform: `scale(${kb.scale}) translate(${kb.x / 2}px, ${kb.y / 2}px)`, boxShadow: "0 40px 120px rgba(0,0,0,.65)", borderRadius: 10 }}
            />
          </AbsoluteFill>
        </>
      ) : (
        /* ---- designed motion-graphic scene ---- */
        <AbsoluteFill style={{ background: "linear-gradient(150deg, #0a1220 0%, #0c1626 45%, #070b13 100%)" }}>
          {/* drifting glow orbs */}
          {[0, 1, 2].map((o) => (
            <div
              key={o}
              style={{
                position: "absolute",
                width: width * (0.34 + o * 0.13),
                height: width * (0.34 + o * 0.13),
                borderRadius: "50%",
                background: o === 1 ? `radial-gradient(circle, rgba(230,178,86,.16), transparent 70%)` : `radial-gradient(circle, rgba(72,120,190,${0.14 - o * 0.03}), transparent 70%)`,
                filter: "blur(6px)",
                left: `${12 + o * 26 + Math.sin(frame / (70 + o * 25) + o) * 6}%`,
                top: `${8 + o * 21 + Math.cos(frame / (85 + o * 20) + o) * 5}%`,
              }}
            />
          ))}
          {/* parallax grid lines */}
          {[0, 1, 2, 3, 4].map((g) => (
            <div
              key={g}
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: `${14 + g * 18}%`,
                height: 1,
                background: "linear-gradient(90deg, transparent, rgba(255,255,255,.05) 20%, rgba(255,255,255,.05) 80%, transparent)",
                transform: `translateX(${Math.sin(frame / 140 + g) * (18 + g * 6)}px)`,
              }}
            />
          ))}
          {/* slow light sweep */}
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: `linear-gradient(${115}deg, transparent 30%, rgba(255,255,255,.045) 50%, transparent 70%)`,
              transform: `translateX(${interpolate(((frame % 130) / 130), [0, 1], [-width, width])}px)`,
            }}
          />
          {/* oversized ghost numeral for depth */}
          <div
            style={{
              position: "absolute",
              right: vertical ? "-4%" : "3%",
              bottom: vertical ? "6%" : "-6%",
              fontSize: vertical ? width * 0.62 : height * 0.78,
              fontFamily: FONT_DISPLAY,
              fontWeight: 900,
              color: "rgba(255,255,255,.035)",
              lineHeight: 1,
              transform: `translateY(${Math.sin(frame / 60) * 8}px)`,
            }}
          >
            {String(index + 1).padStart(2, "0")}
          </div>
        </AbsoluteFill>
      )}

      {/* ---- cinematic scrims ---- */}
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(3,6,11,.62), transparent 30%, transparent 55%, rgba(3,6,11,.88))" }} />
      <AbsoluteFill style={{ boxShadow: `inset 0 0 ${vertical ? 260 : 200}px rgba(0,0,0,.55)` }} />

      {/* ---- brand chip ---- */}
      {brandLabel ? (
        <div
          style={{
            position: "absolute",
            top: vertical ? 96 : 64,
            left: vertical ? 48 : 90,
            display: "flex",
            alignItems: "center",
            gap: 14,
            color: GOLD,
            fontFamily: FONT_BODY,
            fontWeight: 700,
            fontSize: vertical ? 24 : 19,
            letterSpacing: 5,
            opacity: interpolate(frame, [0, 14], [0, 1], { extrapolateRight: "clamp" }),
          }}
        >
          <span style={{ width: 42, height: 2.5, background: GOLD }} />
          {brandLabel.toUpperCase()}
        </div>
      ) : null}

      {/* ---- kinetic overlay: words pop in on a spring, one by one ---- */}
      {!isHookScene && overlayWords.length > 0 && (
        <div
          style={{
            position: "absolute",
            top: vertical ? "20%" : "17%",
            left: vertical ? 52 : 96,
            right: vertical ? 52 : 96,
            display: "flex",
            flexWrap: "wrap",
            gap: vertical ? "2px 14px" : "0px 18px",
          }}
        >
          {overlayWords.map((w, i) => {
            const s = spring({ frame: frame - i * 3, fps, config: { damping: 200, mass: 0.6 } });
            return (
              <span
                key={`${scene.id}-${i}`}
                style={{
                  fontFamily: FONT_DISPLAY,
                  fontSize: vertical ? 84 : 66,
                  fontWeight: 900,
                  color: "#fff",
                  lineHeight: 0.98,
                  textTransform: "uppercase",
                  letterSpacing: -1,
                  textShadow: "0 10px 40px rgba(0,0,0,.8)",
                  opacity: Math.min(1, s * 1.4),
                  transform: `translateY(${(1 - s) * 34}px) scale(${0.92 + s * 0.08})`,
                  display: "inline-block",
                }}
              >
                {w}
              </span>
            );
          })}
        </div>
      )}

      {/* ---- animated hook title (first scene only) ---- */}
      {isHookScene && (
        <div style={{ position: "absolute", top: vertical ? "24%" : "20%", left: vertical ? 56 : 96, right: vertical ? 56 : 96 }}>
          {String(hook || scene.overlayText || "")
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, vertical ? 9 : 10)
            .map((w, i) => {
              const s = spring({ frame: frame - 4 - i * 2.2, fps, config: { damping: 200, mass: 0.7 } });
              return (
                <span
                  key={`hook-${i}`}
                  style={{
                    display: "inline-block",
                    fontFamily: FONT_DISPLAY,
                    fontSize: vertical ? 76 : 72,
                    fontWeight: 900,
                    color: i === Math.min(2, i) ? "#fff" : "#fff",
                    lineHeight: 1.02,
                    textTransform: "uppercase",
                    letterSpacing: -1,
                    textShadow: "0 12px 44px rgba(0,0,0,.85)",
                    marginRight: 20,
                    opacity: Math.min(1, s * 1.35),
                    transform: `translateY(${(1 - s) * 42}px)`,
                  }}
                >
                  {w}
                </span>
              );
            })}
          {/* gold rule sweeps under the hook */}
          <div
            style={{
              marginTop: 26,
              height: 4,
              borderRadius: 4,
              background: `linear-gradient(90deg, ${GOLD}, rgba(230,178,86,.25))`,
              width: interpolate(frame, [6, 34], [0, vertical ? 320 : 420], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
            }}
          />
        </div>
      )}

      {/* ---- scene transition accent: gold flash line on entry ---- */}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: vertical ? "12%" : "10%",
          height: 3,
          background: `linear-gradient(90deg, transparent, ${GOLD}, transparent)`,
          width: "100%",
          opacity: interpolate(frame, [0, 5, 16], [0, 0.9, 0], { extrapolateRight: "clamp" }),
          transform: `translateX(${interpolate(frame, [0, 16], [-width * 0.4, width * 0.4], { extrapolateRight: "clamp" })}px)`,
        }}
      />
    </AbsoluteFill>
  );
};

const Captions: React.FC<{ words: AutoVideoWord[]; vertical: boolean }> = ({ words, vertical }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const sec = frame / fps;
  const chunks = React.useMemo(() => chunkWords(words, vertical ? 3 : 5), [words, vertical]);
  const activeChunk = chunks.find((c) => sec >= c.startSec - 0.12 && sec <= c.endSec + 0.1);
  if (!activeChunk) return null;
  const activeIndex = activeChunk.items.findIndex((it) => sec >= it.word.startSec && sec < it.word.endSec + 0.06);
  return (
    <div
      style={{
        position: "absolute",
        bottom: vertical ? 260 : 96,
        left: vertical ? 40 : 110,
        right: vertical ? 40 : 110,
        display: "flex",
        justifyContent: "center",
        flexWrap: "wrap",
        gap: vertical ? "6px 10px" : "4px 12px",
        fontFamily: FONT_BODY,
        fontSize: vertical ? 52 : 44,
        fontWeight: 800,
        lineHeight: 1.12,
        textAlign: "center",
      }}
    >
      {activeChunk.items.map((it, i) => {
        const isActive = i === activeIndex;
        const pop = spring({ frame: frame - Math.round(it.word.startSec * fps), fps, config: { damping: 200, mass: 0.4 } });
        return (
          <span
            key={`${it.globalIndex}-${it.word.word}`}
            style={{
              color: isActive ? "#0b0e14" : "#fff",
              background: isActive ? GOLD : "rgba(4,8,14,.66)",
              padding: vertical ? "6px 16px" : "3px 13px",
              borderRadius: 10,
              textShadow: isActive ? "none" : "0 3px 16px #000",
              transform: `scale(${isActive ? 1 + 0.1 * Math.min(1, pop) : 1})`,
              display: "inline-block",
              transition: "none",
            }}
          >
            {it.word.word}
          </span>
        );
      })}
    </div>
  );
};

/** Smooth music ducking: bed drops while the narrator speaks, breathes up in gaps. */
function useDuckedVolume(words: AutoVideoWord[], totalFrames: number, fps: number, speaking = 0.11, idle = 0.3) {
  return React.useMemo(() => {
    const duck = new Float32Array(totalFrames + 1).fill(idle);
    for (const w of words) {
      const from = Math.max(0, Math.floor((w.startSec - 0.25) * fps));
      const to = Math.min(totalFrames, Math.ceil((w.endSec + 0.25) * fps));
      for (let f = from; f <= to; f++) duck[f] = Math.min(duck[f], speaking);
    }
    // moving-average smoothing so the ducking breathes instead of snapping
    const smooth = new Float32Array(totalFrames + 1);
    const win = Math.round(fps * 0.35);
    for (let f = 0; f <= totalFrames; f++) {
      let acc = 0;
      let n = 0;
      for (let k = f - win; k <= f + win; k++) {
        if (k >= 0 && k <= totalFrames) {
          acc += duck[k];
          n++;
        }
      }
      smooth[f] = n ? acc / n : idle;
    }
    return (f: number) => smooth[Math.max(0, Math.min(totalFrames, Math.round(f)))];
  }, [words, totalFrames, fps, speaking, idle]);
}

export const AutoVideo: React.FC<AutoVideoProps> = ({ hook, scenes, words, voiceFile, vertical, brandLabel, musicFile, sfxWhoosh, sfxHit }) => {
  const { fps, durationInFrames } = useVideoConfig();
  const bedVolume = useDuckedVolume(words || [], durationInFrames, fps);
  const bedSrc = musicFile || "audio/drone.wav";
  const hitSrc = sfxHit || "audio/hit.wav";
  const whooshSrc = sfxWhoosh || "";
  return (
    <AbsoluteFill style={{ backgroundColor: "#06090f" }}>
      {scenes.map((scene, index) => (
        <Sequence key={scene.id} from={Math.round(scene.startSec * fps)} durationInFrames={Math.max(1, Math.round((scene.endSec - scene.startSec) * fps))}>
          <Scene scene={scene} index={index} total={scenes.length} hook={hook} vertical={vertical} brandLabel={brandLabel} />
        </Sequence>
      ))}
      <Captions words={words || []} vertical={vertical} />
      {voiceFile ? <Audio src={staticFile(voiceFile)} volume={1} /> : null}
      <Audio src={staticFile(bedSrc)} volume={(f) => bedVolume(f)} loop />
      {whooshSrc
        ? scenes.slice(1).map((scene) => (
            <Sequence key={`whoosh-${scene.id}`} from={Math.max(0, Math.round((scene.startSec - 0.45) * fps))} durationInFrames={Math.round(0.9 * fps)}>
              <Audio src={staticFile(whooshSrc)} volume={0.4} />
            </Sequence>
          ))
        : null}
      {scenes.slice(1).map((scene) => (
        <Sequence key={`impact-${scene.id}`} from={Math.max(0, Math.round((scene.startSec - 0.1) * fps))} durationInFrames={Math.round(0.7 * fps)}>
          <Audio src={staticFile(hitSrc)} volume={0.3} />
        </Sequence>
      ))}
      {scenes.length > 2 && (
        <Sequence from={Math.round(scenes[Math.floor(scenes.length * 0.72)].startSec * fps)} durationInFrames={Math.round(2.4 * fps)}>
          <Audio src={staticFile("audio/riser.wav")} volume={0.22} />
        </Sequence>
      )}
    </AbsoluteFill>
  );
};

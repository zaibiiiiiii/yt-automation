import React from "react";
import { AbsoluteFill, Audio, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

type BabyGardenProps = {
  durationSec: number;
  sceneEnds: number[];
  captions: { word: string; startSec: number; endSec: number }[];
  voiceFile: string;
  musicFile: string;
};

const colors = ["#ef6d73", "#f5bd46", "#4d9fe8", "#5dbb83"];

function Bunny({ frame, width }: { frame: number; width: number }) {
  const bob = Math.sin(frame / 13) * 7;
  const earWiggle = Math.sin(frame / 26) * 5;
  return (
    <div style={{ position: "absolute", left: width * 0.09, bottom: "10%", width: width * 0.27, transform: `translateY(${bob}px)` }}>
      <svg viewBox="0 0 320 430" width="100%" role="img" aria-label="Luna the bunny">
        <ellipse cx="163" cy="387" rx="100" ry="22" fill="rgba(52,112,86,.16)" />
        <g transform={`rotate(${earWiggle} 125 120)`}>
          <ellipse cx="119" cy="95" rx="31" ry="89" fill="#fff8eb" transform="rotate(-9 119 95)" />
          <ellipse cx="119" cy="91" rx="15" ry="66" fill="#f4b8bd" transform="rotate(-9 119 91)" />
        </g>
        <g transform={`rotate(${-earWiggle * 0.55} 205 120)`}>
          <ellipse cx="207" cy="95" rx="31" ry="89" fill="#fff8eb" transform="rotate(11 207 95)" />
          <ellipse cx="207" cy="91" rx="15" ry="66" fill="#f4b8bd" transform="rotate(11 207 91)" />
        </g>
        <ellipse cx="163" cy="300" rx="90" ry="104" fill="#fff8eb" />
        <ellipse cx="163" cy="182" rx="105" ry="96" fill="#fffaf0" />
        <ellipse cx="119" cy="207" rx="17" ry="10" fill="#f7c0c0" opacity=".68" />
        <ellipse cx="207" cy="207" rx="17" ry="10" fill="#f7c0c0" opacity=".68" />
        <ellipse cx="132" cy="177" rx="8" ry="11" fill="#443e48" />
        <ellipse cx="194" cy="177" rx="8" ry="11" fill="#443e48" />
        <ellipse cx="129" cy="173" rx="2.8" ry="3.2" fill="white" />
        <ellipse cx="191" cy="173" rx="2.8" ry="3.2" fill="white" />
        <path d="M156 192 Q163 184 170 192 Q170 200 163 202 Q156 200 156 192" fill="#ec8796" />
        <path d="M163 201 Q153 213 145 207 M163 201 Q173 213 181 207" fill="none" stroke="#6b5260" strokeWidth="3.5" strokeLinecap="round" />
        <path d="M93 283 Q163 317 233 283 Q224 330 163 330 Q102 330 93 283" fill="#b6d9c8" />
        <circle cx="163" cy="308" r="10" fill="#f7d36e" />
        <ellipse cx="83" cy="346" rx="27" ry="20" fill="#fff8eb" />
        <ellipse cx="243" cy="346" rx="27" ry="20" fill="#fff8eb" />
      </svg>
    </div>
  );
}

function Apple({ frame }: { frame: number }) {
  const float = Math.sin(frame / 24) * 12;
  return (
    <svg viewBox="0 0 300 330" width="100%" height="100%" style={{ overflow: "visible", transform: `translateY(${float}px)` }}>
      <ellipse cx="150" cy="287" rx="92" ry="15" fill="rgba(52,112,86,.15)" />
      <path d="M150 92 C125 54 118 30 128 15 C148 12 158 38 157 69" fill="none" stroke="#806146" strokeWidth="13" strokeLinecap="round" />
      <ellipse cx="188" cy="43" rx="31" ry="17" fill="#61bd78" transform="rotate(-25 188 43)" />
      <path d="M150 103 C112 66 43 85 42 160 C40 229 86 278 143 273 C163 271 171 271 192 274 C249 280 284 226 275 158 C265 82 194 72 150 103Z" fill="#f06d73" />
      <path d="M69 148 Q75 112 112 104" fill="none" stroke="#ffa0a2" strokeWidth="13" strokeLinecap="round" opacity=".7" />
      <ellipse cx="104" cy="163" rx="9" ry="17" fill="white" opacity=".55" transform="rotate(18 104 163)" />
    </svg>
  );
}

function Sunflower({ frame }: { frame: number }) {
  const turn = Math.sin(frame / 34) * 5;
  return (
    <svg viewBox="0 0 320 360" width="100%" height="100%" style={{ overflow: "visible", transform: `rotate(${turn}deg)` }}>
      <ellipse cx="160" cy="330" rx="88" ry="13" fill="rgba(52,112,86,.14)" />
      <path d="M160 200 C153 249 163 276 158 329" fill="none" stroke="#4caa67" strokeWidth="16" strokeLinecap="round" />
      <path d="M158 265 C114 237 100 250 92 267 C118 286 143 282 158 265Z" fill="#68bf78" />
      <path d="M160 245 C202 220 218 236 225 252 C202 270 178 266 160 245Z" fill="#82cf81" />
      {Array.from({ length: 10 }, (_, i) => <ellipse key={i} cx="160" cy="102" rx="27" ry="54" fill={i % 2 ? "#ffd65f" : "#ffc943"} transform={`rotate(${i * 36} 160 130)`} />)}
      <circle cx="160" cy="130" r="49" fill="#936642" />
      <circle cx="160" cy="130" r="36" fill="#a77446" />
      {Array.from({ length: 13 }, (_, i) => <circle key={i} cx={160 + Math.cos(i * 6.28 / 13) * 25} cy={130 + Math.sin(i * 6.28 / 13) * 25} r="3.5" fill="#eed390" />)}
    </svg>
  );
}

function Butterfly({ frame }: { frame: number }) {
  const x = Math.sin(frame / 24) * 18;
  const flap = Math.sin(frame / 5) * 13;
  return (
    <svg viewBox="0 0 320 300" width="100%" height="100%" style={{ overflow: "visible", transform: `translate(${x}px, ${Math.cos(frame / 18) * 10}px)` }}>
      <ellipse cx="95" cy="136" rx="64" ry="83" fill="#77b8ef" transform={`rotate(${flap - 18} 148 150)`} />
      <ellipse cx="225" cy="136" rx="64" ry="83" fill="#5ca3e5" transform={`rotate(${-flap + 18} 172 150)`} />
      <ellipse cx="104" cy="174" rx="47" ry="49" fill="#f4a9c3" transform={`rotate(${flap - 12} 148 150)`} />
      <ellipse cx="216" cy="174" rx="47" ry="49" fill="#f4a9c3" transform={`rotate(${-flap + 12} 172 150)`} />
      <path d="M160 105 Q150 152 160 210" fill="none" stroke="#554a67" strokeWidth="13" strokeLinecap="round" />
      <path d="M158 108 Q132 67 115 78 M162 108 Q188 67 205 78" fill="none" stroke="#554a67" strokeWidth="4" strokeLinecap="round" />
      <circle cx="115" cy="78" r="5" fill="#554a67" /><circle cx="205" cy="78" r="5" fill="#554a67" />
      <circle cx="110" cy="134" r="12" fill="white" opacity=".7" /><circle cx="210" cy="134" r="12" fill="white" opacity=".7" />
    </svg>
  );
}

function Seedling({ frame }: { frame: number }) {
  const growth = interpolate(frame % 210, [0, 90, 210], [0.82, 1.04, 1], { extrapolateRight: "clamp" });
  const sway = Math.sin(frame / 20) * 3;
  return (
    <svg viewBox="0 0 320 360" width="100%" height="100%" style={{ overflow: "visible", transform: `scale(${growth}) rotate(${sway}deg)`, transformOrigin: "50% 90%" }}>
      <ellipse cx="160" cy="320" rx="89" ry="15" fill="rgba(52,112,86,.14)" />
      <path d="M160 310 Q157 243 160 151" fill="none" stroke="#469e65" strokeWidth="14" strokeLinecap="round" />
      <path d="M157 245 C94 223 73 182 93 150 C133 154 161 183 157 245Z" fill="#72c981" />
      <path d="M161 202 C184 147 231 132 258 151 C249 194 210 215 161 202Z" fill="#56b773" />
      <path d="M107 165 Q132 192 151 226 M238 161 Q209 179 173 192" fill="none" stroke="#a8e29f" strokeWidth="5" strokeLinecap="round" />
      <path d="M115 312 Q159 291 205 312" fill="none" stroke="#b47b50" strokeWidth="14" strokeLinecap="round" />
    </svg>
  );
}

function Caption({ words, sec, width }: { words: BabyGardenProps["captions"]; sec: number; width: number }) {
  const active = words.findIndex((word) => sec >= word.startSec && sec < word.endSec + 0.08);
  if (active < 0) return null;
  const start = Math.floor(active / 6) * 6;
  return (
    <div style={{ position: "absolute", left: width * 0.18, right: width * 0.18, bottom: 48, minHeight: 74, display: "flex", justifyContent: "center", alignItems: "center", gap: 12, padding: "12px 22px", borderRadius: 28, background: "rgba(255,255,255,.9)", boxShadow: "0 12px 38px rgba(57,94,110,.16)", color: "#324a58", fontFamily: "Trebuchet MS, Arial, sans-serif", fontWeight: 700, fontSize: 38, lineHeight: 1.12 }}>
      {words.slice(start, start + 6).map((word, i) => <span key={`${start + i}-${word.word}`} style={{ color: start + i === active ? "#e47572" : "#415b67" }}>{word.word}</span>)}
    </div>
  );
}

export const BabyGarden: React.FC<BabyGardenProps> = ({ durationSec, sceneEnds, captions, voiceFile, musicFile }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const sec = frame / fps;
  const foundScene = sceneEnds.findIndex((end) => sec < end);
  const scene = foundScene < 0 ? Math.max(0, sceneEnds.length - 1) : foundScene;
  const sceneStart = scene === 0 ? 0 : sceneEnds[scene - 1] || 0;
  const sceneEnd = sceneEnds[scene] || durationSec;
  const localFrame = Math.max(0, frame - Math.round(sceneStart * fps));
  const fade = interpolate(frame, [0, 24], [0, 1], { extrapolateRight: "clamp" });
  const float = Math.sin(frame / 55) * 14;
  const objectEnter = interpolate(sec, [sceneStart + 0.12, sceneStart + 0.9], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const colorsNow = scene > 0 && scene < 5 ? colors[scene - 1] : "#79cba1";
  const title = ["LUNA'S COLOR GARDEN", "A RED APPLE", "A SUNNY YELLOW FLOWER", "A BLUE BUTTERFLY", "A LITTLE GREEN SEED", "FOUR COLORS, ONE GARDEN"][scene];
  const subline = ["A gentle color adventure", "Red is bright and round", "Yellow warms the garden", "Blue floats softly by", "Green grows little by little", "Red · Yellow · Blue · Green"][scene];
  return (
    <AbsoluteFill style={{ background: "linear-gradient(180deg,#c9eff8 0%,#e5f7ec 57%,#bce7cb 100%)", overflow: "hidden", opacity: fade, fontFamily: "Trebuchet MS, Arial, sans-serif" }}>
      <svg width="0" height="0" style={{ position: "absolute" }}><defs><radialGradient id="sunGlow"><stop stopColor="#fff5bf" /><stop offset="1" stopColor="#ffd873" /></radialGradient></defs></svg>
      <div style={{ position: "absolute", width: width * .21, height: width * .21, borderRadius: "50%", top: height * .06, right: width * .14, background: "radial-gradient(circle at 38% 35%, #fff8c9 0%, #ffdc77 65%, #f7c85f 100%)", boxShadow: "0 0 90px rgba(255,214,113,.42)", transform: `translateY(${float * .3}px)` }} />
      <div style={{ position: "absolute", top: height * .12, left: width * .12, width: width * .17, height: height * .1, borderRadius: 60, background: "rgba(255,255,255,.58)", filter: "blur(2px)", transform: `translateX(${Math.sin(frame / 90) * 28}px)` }} />
      <div style={{ position: "absolute", top: height * .20, right: width * .32, width: width * .13, height: height * .07, borderRadius: 60, background: "rgba(255,255,255,.48)", transform: `translateX(${Math.sin(frame / 110 + 1) * 35}px)` }} />
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height="100%" style={{ position: "absolute", inset: 0 }}>
        <path d={`M0 ${height * .64} Q${width * .2} ${height * .48} ${width * .43} ${height * .64} T${width} ${height * .61} V${height} H0Z`} fill="#a8dfb6" />
        <path d={`M0 ${height * .72} Q${width * .24} ${height * .59} ${width * .51} ${height * .73} T${width} ${height * .69} V${height} H0Z`} fill="#7fca98" />
        <path d={`M0 ${height * .82} Q${width * .22} ${height * .75} ${width * .47} ${height * .82} T${width} ${height * .80} V${height} H0Z`} fill="#69b985" />
        {[0,1,2,3,4,5,6].map((i) => <g key={i} transform={`translate(${width * (.08 + i * .135)} ${height * (.78 + (i % 2) * .05)})`} opacity=".85"><path d="M0 0v62" stroke="#479866" strokeWidth="5" /><circle cy="-7" r="11" fill={i % 2 ? "#fff4c6" : "#f7ced6"} /><circle cx="-10" cy="-12" r="9" fill={i % 2 ? "#fff4c6" : "#f7ced6"} /><circle cx="10" cy="-12" r="9" fill={i % 2 ? "#fff4c6" : "#f7ced6"} /></g>)}
      </svg>
      <Bunny frame={frame} width={width} />
      <div style={{ position: "absolute", right: width * .12, top: height * .27, width: width * .36, height: height * .46, display: "flex", alignItems: "center", justifyContent: "center", transform: `translateY(${float * .5}px) scale(${.86 + objectEnter * .14})`, opacity: objectEnter }}>
        {scene === 1 && <Apple frame={localFrame} />}
        {scene === 2 && <Sunflower frame={localFrame} />}
        {scene === 3 && <Butterfly frame={localFrame} />}
        {scene === 4 && <Seedling frame={localFrame} />}
        {(scene === 0 || scene === 5) && <div style={{ display: "flex", gap: 24, alignItems: "center" }}>{colors.map((c, i) => <div key={c} style={{ width: width * .065, height: width * .065, borderRadius: "50%", background: c, boxShadow: "0 12px 28px rgba(58,91,100,.18)", transform: `translateY(${Math.sin(frame / 16 + i) * 12}px)` }} />)}</div>}
      </div>
      <div style={{ position: "absolute", left: width * .40, top: height * .105, width: width * .50, textAlign: "center", color: "#365867" }}>
        <div style={{ fontSize: 24, letterSpacing: 6, fontWeight: 800, color: "#66917e", marginBottom: 16 }}>LUNA'S LITTLE WORLD</div>
        <div style={{ fontSize: scene === 0 ? 62 : 52, fontWeight: 900, lineHeight: 1.05, color: scene > 0 && scene < 5 ? colorsNow : "#3d6370", textShadow: "0 2px 0 rgba(255,255,255,.45)" }}>{title}</div>
        <div style={{ marginTop: 18, fontSize: 29, color: "#64818a", fontWeight: 600 }}>{subline}</div>
      </div>
      <div style={{ position: "absolute", left: width * .42, right: width * .11, bottom: height * .19, height: 5, borderRadius: 5, background: "rgba(255,255,255,.55)" }}>
        <div style={{ width: `${Math.max(0, Math.min(100, (sec - sceneStart) / Math.max(.1, sceneEnd - sceneStart) * 100))}%`, height: "100%", borderRadius: 5, background: scene > 0 && scene < 5 ? colorsNow : "#73bd91" }} />
      </div>
      <div style={{ position: "absolute", left: width * .42, bottom: height * .13, right: width * .11, color: "rgba(67,104,112,.72)", textAlign: "center", fontSize: 18, letterSpacing: 3, fontWeight: 800 }}>SLOW • SOFT • ORIGINAL ANIMATION</div>
      <Caption words={captions} sec={sec} width={width} />
      <Audio src={staticFile(voiceFile)} volume={1} />
      <Audio src={staticFile(musicFile)} volume={0.22} loop />
    </AbsoluteFill>
  );
};

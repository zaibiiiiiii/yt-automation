export const THEME = {
  colors: {
    bg: "#07090D",
    surface: "rgba(10, 14, 20, 0.78)",
    text: "#F4F6FA",
    muted: "#9AA4B2",
    crimson: "#FF2E4C",
    amber: "#F5B700",
    border: "rgba(255, 255, 255, 0.12)",
  },
  fonts: {
    display: "'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif",
    mono: "'JetBrains Mono', 'Cascadia Code', 'Consolas', monospace",
  },
  /** Daily AutoVideo look. Agents should read these instead of inventing new colors or easings. */
  auto: {
    bg: "#252830",
    bgDeep: "#1a2330",
    text: "#ffffff",
    fills: ["#2ee06a", "#ffbf1f", "#ff7a33", "#4d8cff"],
    compareA: "rgba(46,90,255,.62)",
    compareB: "rgba(214,36,36,.62)",
    divider: "#ffe14d",
    font: "Arial,sans-serif",
    fps: 30,
    enterFrames: 12,
    minDurationFrames: 300,
    ctaSec: 3,
    captionMaxWords: 3,
  },
} as const;

import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { EPISODE } from "../episode";
import { THEME } from "../theme";

export const HudOverlay: React.FC<{ isVertical?: boolean }> = ({ isVertical = true }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const sec = frame / fps;

  // Live loss counter: ramps from $0 at 5.9s to -$440,000,000 at 16.5s
  const lossProgress = interpolate(sec, [5.9, 16.5], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const lossAmount = Math.round(lossProgress * 440_000_000);
  const formattedLoss = `-$${lossAmount.toLocaleString("en-US")}`;

  // 45-minute clock: 09:30 AM -> 10:15 AM
  const totalMins = 9 * 60 + 30 + Math.floor(lossProgress * 45);
  const hh = String(Math.floor(totalMins / 60)).padStart(2, "0");
  const mm = String(totalMins % 60).padStart(2, "0");
  const ss = String(Math.floor((lossProgress * 45 * 60) % 60)).padStart(2, "0");
  const clockStr = `${hh}:${mm}:${ss}`;

  const overallProgress = interpolate(sec, [0, EPISODE.durationSec], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const pulse = 0.6 + 0.4 * Math.sin(frame * 0.35);

  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      {/* Top Progress Bar */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: 8,
          backgroundColor: "rgba(255,255,255,0.12)",
        }}
      >
        <div
          style={{
            height: "100%",
            width: `${overallProgress}%`,
            background: `linear-gradient(90deg, ${THEME.colors.amber}, ${THEME.colors.crimson})`,
            boxShadow: `0 0 16px ${THEME.colors.crimson}`,
          }}
        />
      </div>

      {/* Top HUD: Enlarged Clock & Loss Counter */}
      <div
        style={{
          position: "absolute",
          top: isVertical ? 108 : 42,
          left: isVertical ? 36 : 56,
          right: isVertical ? 36 : 56,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 14,
        }}
      >
        {/* Clock Pill */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            backgroundColor: "rgba(7, 9, 13, 0.88)",
            border: `1px solid ${THEME.colors.border}`,
            padding: isVertical ? "16px 24px" : "12px 20px",
            borderRadius: 16,
          }}
        >
          <div
            style={{
              width: 15,
              height: 15,
              borderRadius: "50%",
              backgroundColor: THEME.colors.crimson,
              opacity: pulse,
              boxShadow: `0 0 14px ${THEME.colors.crimson}`,
            }}
          />
          <span
            style={{
              fontFamily: THEME.fonts.mono,
              fontSize: isVertical ? 34 : 24,
              fontWeight: 800,
              color: THEME.colors.text,
              letterSpacing: 1.5,
            }}
          >
            {clockStr} AM
          </span>
        </div>

        {/* Enlarged Loss Counter Pill */}
        <div
          style={{
            backgroundColor: "rgba(7, 9, 13, 0.92)",
            border: `2px solid rgba(255, 46, 76, 0.75)`,
            padding: isVertical ? "16px 26px" : "12px 22px",
            borderRadius: 16,
            boxShadow: lossAmount > 0 ? "0 0 28px rgba(255, 46, 76, 0.35)" : "none",
          }}
        >
          <span
            style={{
              fontFamily: THEME.fonts.mono,
              fontSize: isVertical ? 42 : 28,
              fontWeight: 900,
              color: lossAmount > 0 ? THEME.colors.crimson : THEME.colors.muted,
              letterSpacing: 0.5,
            }}
          >
            {formattedLoss}
          </span>
        </div>
      </div>
    </AbsoluteFill>
  );
};

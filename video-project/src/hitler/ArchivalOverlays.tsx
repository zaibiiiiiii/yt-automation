import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { THEME } from "../theme";

export const ArchivalOverlays: React.FC<{ durationSec: number; isVertical?: boolean }> = ({
  durationSec,
  isVertical = false,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const sec = frame / fps;

  // 0-7.5s tease (1913->1945), then 1889->1918 chronological arc
  const year = Math.round(
    sec < 7.5
      ? interpolate(sec, [0, 3.6, 7.5], [1913, 1945, 1945], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : interpolate(
          sec,
          [7.5, 15.5, 22.0, 26.0, 34.0, 40.0, 47.0, durationSec],
          [1889, 1902, 1908, 1913, 1914, 1918, 1918, 1918],
          { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
        )
  );

  const progress = interpolate(sec, [0, durationSec], [0, 100], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const pulse = 0.65 + 0.35 * Math.sin(frame * 0.2);

  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      {/* Top Timeline Bar */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: isVertical ? 8 : 6,
          backgroundColor: "rgba(255,255,255,0.1)",
        }}
      >
        <div
          style={{
            height: "100%",
            width: `${progress}%`,
            background: `linear-gradient(90deg, ${THEME.colors.amber}, ${THEME.colors.crimson})`,
          }}
        />
      </div>

      {/* Top HUD */}
      <div
        style={{
          position: "absolute",
          top: isVertical ? 96 : 40,
          left: isVertical ? 36 : 56,
          right: isVertical ? 36 : 56,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            backgroundColor: "rgba(11, 14, 20, 0.88)",
            border: `1px solid ${THEME.colors.border}`,
            padding: isVertical ? "12px 18px" : "12px 22px",
            borderRadius: 12,
          }}
        >
          <div
            style={{
              width: 11,
              height: 11,
              borderRadius: "50%",
              backgroundColor: sec >= 34 ? THEME.colors.crimson : THEME.colors.amber,
              opacity: pulse,
            }}
          />
          <span
            style={{
              fontFamily: THEME.fonts.mono,
              fontSize: isVertical ? 22 : 22,
              fontWeight: 700,
              color: THEME.colors.text,
              letterSpacing: 1.2,
            }}
          >
            {isVertical ? "CH. 1 // 1889–1918" : "CHAPTER 1 // ROOTS & THE 1918 SHOCK"}
          </span>
        </div>

        <div
          style={{
            backgroundColor: "rgba(11, 14, 20, 0.9)",
            border: `2px solid ${sec >= 34 ? THEME.colors.crimson : THEME.colors.amber}`,
            padding: isVertical ? "10px 22px" : "10px 26px",
            borderRadius: 12,
          }}
        >
          <span
            style={{
              fontFamily: THEME.fonts.mono,
              fontSize: isVertical ? 32 : 34,
              fontWeight: 900,
              color: sec >= 34 ? THEME.colors.crimson : THEME.colors.amber,
              letterSpacing: 2,
            }}
          >
            {year}
          </span>
        </div>
      </div>
    </AbsoluteFill>
  );
};

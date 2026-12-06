import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { THEME } from "../theme";

export const HookTitle: React.FC<{ isVertical?: boolean }> = ({ isVertical = true }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Snaps in immediately on frame 0 and exits cleanly at 1.85s
  if (frame > 1.9 * fps) {
    return null;
  }

  const slam = spring({
    frame,
    fps,
    config: { damping: 12, stiffness: 200 },
  });

  const exit = interpolate(frame, [1.55 * fps, 1.85 * fps], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const scale = interpolate(slam, [0, 1], [1.22, 1]);

  return (
    <AbsoluteFill
      style={{
        justifyContent: "flex-start",
        alignItems: "center",
        paddingTop: isVertical ? 320 : 180,
        paddingLeft: 48,
        paddingRight: 48,
        opacity: slam * exit,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          transform: `scale(${scale})`,
          textAlign: "center",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 10,
        }}
      >
        <div
          style={{
            fontFamily: THEME.fonts.display,
            fontSize: isVertical ? 142 : 132,
            fontWeight: 900,
            lineHeight: 0.95,
            color: THEME.colors.crimson,
            textShadow: "0 12px 45px rgba(255, 46, 76, 0.55), 0 6px 20px rgba(0,0,0,0.95)",
            letterSpacing: -3,
          }}
        >
          $440M
        </div>

        <div
          style={{
            fontFamily: THEME.fonts.display,
            fontSize: isVertical ? 88 : 84,
            fontWeight: 900,
            lineHeight: 1.0,
            color: THEME.colors.text,
            textShadow: "0 10px 32px rgba(0,0,0,0.95)",
            letterSpacing: -2,
          }}
        >
          WIPED OUT
        </div>

        <div
          style={{
            marginTop: 10,
            backgroundColor: THEME.colors.amber,
            color: "#07090D",
            fontFamily: THEME.fonts.mono,
            fontSize: isVertical ? 38 : 34,
            fontWeight: 900,
            padding: "10px 28px",
            borderRadius: 10,
            letterSpacing: 2,
            boxShadow: "0 10px 30px rgba(0,0,0,0.7)",
          }}
        >
          IN 45 MINUTES
        </div>
      </div>
    </AbsoluteFill>
  );
};

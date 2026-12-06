import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { HITLER_CH1_CAPTIONS } from "../hitlerCh1Captions";
import { THEME } from "../theme";

export const HitlerCaptions: React.FC<{ isVertical?: boolean }> = ({ isVertical = false }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const sec = frame / fps;

  const activeChunk = HITLER_CH1_CAPTIONS.find(
    (c) => sec >= c.startSec && sec <= c.endSec + 0.15
  );

  if (!activeChunk) {
    return null;
  }

  return (
    <AbsoluteFill
      style={{
        justifyContent: "flex-end",
        alignItems: "center",
        paddingBottom: isVertical ? 360 : 72,
        paddingLeft: isVertical ? 48 : 140,
        paddingRight: isVertical ? 48 : 140,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          alignItems: "center",
          gap: isVertical ? "8px 12px" : "8px 12px",
          backgroundColor: "rgba(11, 14, 20, 0.86)",
          border: `1px solid ${THEME.colors.border}`,
          padding: isVertical ? "18px 26px" : "16px 30px",
          borderRadius: 14,
          maxWidth: isVertical ? 960 : 1420,
          textAlign: "center",
          boxShadow: "0 14px 40px rgba(0,0,0,0.7)",
        }}
      >
        {activeChunk.words.map((w, idx) => (
          <span
            key={`${w.word}-${idx}`}
            style={{
              fontFamily: THEME.fonts.display,
              fontSize: isVertical ? 46 : 42,
              fontWeight: w.highlight ? 900 : 700,
              lineHeight: 1.28,
              color: w.highlight ? THEME.colors.amber : THEME.colors.text,
            }}
          >
            {w.word}
          </span>
        ))}
      </div>
    </AbsoluteFill>
  );
};

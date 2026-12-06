import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { EPISODE } from "../episode";
import { THEME } from "../theme";

export const KineticCaptions: React.FC<{ isVertical?: boolean }> = ({ isVertical = true }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const sec = frame / fps;

  const activeChunk = EPISODE.captionChunks.find(
    (c) => sec >= c.startSec && sec < c.endSec
  );

  if (!activeChunk) {
    return null;
  }

  return (
    <AbsoluteFill
      style={{
        justifyContent: "flex-end",
        alignItems: "center",
        paddingBottom: isVertical ? 390 : 84,
        paddingLeft: isVertical ? 56 : 160,
        paddingRight: isVertical ? 56 : 160,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          alignItems: "center",
          gap: isVertical ? "14px 18px" : "10px 14px",
          maxWidth: isVertical ? 960 : 1280,
          textAlign: "center",
        }}
      >
        {activeChunk.words.map((w, idx) => {
          const isSpoken = sec >= w.startSec && sec <= w.endSec + 0.08;
          const isPast = sec > w.endSec + 0.08;

          return (
            <span
              key={`${w.word}-${idx}`}
              style={{
                fontFamily: THEME.fonts.display,
                fontSize: isVertical ? 68 : 54,
                fontWeight: 900,
                lineHeight: 1.18,
                color: isSpoken
                  ? THEME.colors.amber
                  : isPast
                    ? THEME.colors.text
                    : "rgba(244, 246, 250, 0.72)",
                backgroundColor: isSpoken ? "rgba(7, 9, 13, 0.92)" : "rgba(7, 9, 13, 0.72)",
                padding: isVertical ? "6px 18px" : "4px 14px",
                borderRadius: 12,
                transform: isSpoken ? "scale(1.08)" : "scale(1)",
                textShadow: "0 6px 20px rgba(0,0,0,0.95)",
                border: isSpoken
                  ? `2px solid ${THEME.colors.amber}`
                  : "2px solid transparent",
              }}
            >
              {w.word}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

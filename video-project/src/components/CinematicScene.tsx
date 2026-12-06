import React from "react";
import {
  AbsoluteFill,
  Img,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { SceneConfig } from "../episode";
import { THEME } from "../theme";

interface Props {
  scene: SceneConfig;
}

export const CinematicScene: React.FC<Props> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const totalFrames = Math.max(1, Math.round((scene.endSec - scene.startSec) * fps));

  // Crisp 3-frame flash-in on beat cuts
  const flashOpacity = interpolate(frame, [0, 3], [0.22, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const scale = interpolate(frame, [0, totalFrames], [scene.zoomFrom, scene.zoomTo], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const translateX = interpolate(frame, [0, totalFrames], scene.panX, {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const translateY = interpolate(frame, [0, totalFrames], scene.panY, {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const shakeAmp = scene.shake ?? 0;
  const shakeX = shakeAmp * Math.sin(frame * 1.9) * Math.cos(frame * 0.7);
  const shakeY = shakeAmp * Math.cos(frame * 2.3) * Math.sin(frame * 0.9);

  const pulse = scene.crimsonPulse ? 0.14 + 0.12 * Math.sin(frame * 0.35) : 0;

  return (
    <AbsoluteFill style={{ backgroundColor: THEME.colors.bg, overflow: "hidden" }}>
      <Img
        src={staticFile(scene.image)}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          transform: `scale(${scale}) translate(${translateX + shakeX}px, ${translateY + shakeY}px)`,
          filter: "contrast(1.12) saturate(0.95) brightness(0.78)",
        }}
      />

      {/* Crimson alert pulse overlay */}
      {scene.crimsonPulse && (
        <AbsoluteFill
          style={{
            backgroundColor: THEME.colors.crimson,
            opacity: pulse,
            mixBlendMode: "multiply",
          }}
        />
      )}

      {/* Vignette + dark scrim for caption contrast */}
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(circle at 50% 42%, rgba(7,9,13,0.10) 0%, rgba(7,9,13,0.78) 100%), linear-gradient(180deg, rgba(7,9,13,0.68) 0%, rgba(7,9,13,0.08) 30%, rgba(7,9,13,0.22) 60%, rgba(7,9,13,0.92) 100%)",
        }}
      />

      {/* Subtle beat-cut flash */}
      <AbsoluteFill
        style={{
          backgroundColor: "#FFFFFF",
          opacity: flashOpacity,
        }}
      />
    </AbsoluteFill>
  );
};

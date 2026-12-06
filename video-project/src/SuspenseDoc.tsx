import React from "react";
import { AbsoluteFill, Audio, Sequence, staticFile, useVideoConfig } from "remotion";
import { CinematicScene } from "./components/CinematicScene";
import { HookTitle } from "./components/HookTitle";
import { HudOverlay } from "./components/HudOverlay";
import { KineticCaptions } from "./components/KineticCaptions";
import { EPISODE } from "./episode";
import { THEME } from "./theme";

export const SuspenseDoc: React.FC<{ isVertical?: boolean }> = ({ isVertical = true }) => {
  const { fps } = useVideoConfig();
  const tickSeconds = Array.from({ length: 10 }, (_, i) => 6 + i);

  return (
    <AbsoluteFill style={{ backgroundColor: THEME.colors.bg }}>
      {/* Rapid-cut dynamic scenes */}
      {EPISODE.scenes.map((scene) => {
        const from = Math.round(scene.startSec * fps);
        const durationInFrames = Math.max(1, Math.round((scene.endSec - scene.startSec) * fps));
        return (
          <Sequence key={scene.id} from={from} durationInFrames={durationInFrames}>
            <CinematicScene scene={scene} />
          </Sequence>
        );
      })}

      {/* Overlays */}
      <HookTitle isVertical={isVertical} />
      <HudOverlay isVertical={isVertical} />
      <KineticCaptions isVertical={isVertical} />

      {/* Audio Layers */}
      <Audio src={staticFile("audio/voice_short_master.wav")} volume={1.0} />
      <Audio src={staticFile("audio/drone.wav")} volume={0.34} />

      {/* Sub-bass impact hits on key beats */}
      <Sequence durationInFrames={2 * fps}>
        <Audio src={staticFile("audio/hit.wav")} volume={0.7} />
      </Sequence>
      <Sequence from={Math.round(12.0 * fps)} durationInFrames={2 * fps}>
        <Audio src={staticFile("audio/hit.wav")} volume={0.65} />
      </Sequence>
      <Sequence from={Math.round(15.1 * fps)} durationInFrames={2 * fps}>
        <Audio src={staticFile("audio/hit.wav")} volume={0.78} />
      </Sequence>

      {/* Tension riser leading into loop */}
      <Sequence from={Math.round(13.5 * fps)} durationInFrames={4 * fps}>
        <Audio src={staticFile("audio/riser.wav")} volume={0.52} />
      </Sequence>

      {/* Clockwork tension ticks */}
      {tickSeconds.map((sec) => (
        <Sequence
          key={`tick-${sec}`}
          from={Math.round(sec * fps)}
          durationInFrames={Math.round(0.2 * fps)}
        >
          <Audio src={staticFile("audio/tick.wav")} volume={0.25} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};

import React from "react";
import { AbsoluteFill, Audio, Sequence, staticFile, useVideoConfig } from "remotion";
import { ArchivalOverlays } from "./hitler/ArchivalOverlays";
import { GeoMapScene } from "./hitler/GeoMapScene";
import { HitlerCaptions } from "./hitler/HitlerCaptions";
import { THEME } from "./theme";

export const HITLER_CH1_DURATION_SEC = 60.8;

export const HitlerCh1: React.FC<{ isVertical?: boolean }> = ({ isVertical = false }) => {
  const { fps } = useVideoConfig();

  return (
    <AbsoluteFill style={{ backgroundColor: THEME.colors.bg }}>
      <GeoMapScene isVertical={isVertical} />
      <ArchivalOverlays durationSec={HITLER_CH1_DURATION_SEC} isVertical={isVertical} />
      <HitlerCaptions isVertical={isVertical} />

      {/* Mastered Narration & Tension Drone */}
      <Audio src={staticFile("audio/hitler_ch1_master.wav")} volume={1.0} />
      <Audio src={staticFile("audio/hitler_drone.wav")} volume={0.3} />

      {/* Sub-bass impacts on key historical turning points */}
      <Sequence durationInFrames={2 * fps}>
        <Audio src={staticFile("audio/hit.wav")} volume={0.6} />
      </Sequence>
      <Sequence from={Math.round(34.4 * fps)} durationInFrames={2 * fps}>
        <Audio src={staticFile("audio/hit.wav")} volume={0.7} />
      </Sequence>
      <Sequence from={Math.round(47.4 * fps)} durationInFrames={2 * fps}>
        <Audio src={staticFile("audio/hit.wav")} volume={0.75} />
      </Sequence>
      <Sequence from={Math.round(58.3 * fps)} durationInFrames={2 * fps}>
        <Audio src={staticFile("audio/hit.wav")} volume={0.7} />
      </Sequence>
    </AbsoluteFill>
  );
};

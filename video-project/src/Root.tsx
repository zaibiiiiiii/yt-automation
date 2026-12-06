import React from "react";
import { Composition } from "remotion";
import { EPISODE } from "./episode";
import { HITLER_CH1_DURATION_SEC, HitlerCh1 } from "./HitlerCh1";
import { SuspenseDoc } from "./SuspenseDoc";
import { AutoVideo, type AutoVideoProps } from "./AutoVideo";
import { BabyGarden } from "./BabyGarden";

export const RemotionRoot: React.FC = () => {
  const shortDurationInFrames = Math.round(EPISODE.durationSec * EPISODE.fps);
  const hitlerDurationInFrames = Math.round(HITLER_CH1_DURATION_SEC * 30);

  return (
    <>
      <Composition
        id="HitlerCh1"
        component={HitlerCh1}
        durationInFrames={hitlerDurationInFrames}
        fps={30}
        width={1920}
        height={1080}
        defaultProps={{ isVertical: false }}
      />
      <Composition
        id="HitlerCh1Short"
        component={HitlerCh1}
        durationInFrames={hitlerDurationInFrames}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{ isVertical: true }}
      />
      <Composition
        id="SuspenseShort"
        component={SuspenseDoc}
        durationInFrames={shortDurationInFrames}
        fps={EPISODE.fps}
        width={1080}
        height={1920}
        defaultProps={{ isVertical: true }}
      />
      <Composition
        id="SuspenseDoc"
        component={SuspenseDoc}
        durationInFrames={shortDurationInFrames}
        fps={EPISODE.fps}
        width={1920}
        height={1080}
        defaultProps={{ isVertical: false }}
      />
      <Composition<any, AutoVideoProps>
        id="AutoVideoVertical"
        component={AutoVideo}
        durationInFrames={9000}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{ title: "Documentary", hook: "", scenes: [], words: [], voiceFile: "", vertical: true, brandLabel: "", musicFile: undefined }}
      />
      <Composition<any, AutoVideoProps>
        id="AutoVideoWide"
        component={AutoVideo}
        durationInFrames={9000}
        fps={30}
        width={1920}
        height={1080}
        defaultProps={{ title: "Documentary", hook: "", scenes: [], words: [], voiceFile: "", vertical: false, brandLabel: "", musicFile: undefined }}
      />
      <Composition
        id="BabyGardenWide"
        component={BabyGarden}
        durationInFrames={1800}
        fps={30}
        width={1920}
        height={1080}
        defaultProps={{ durationSec: 60, sceneEnds: [8, 17, 27, 36, 45, 60], captions: [], voiceFile: "", musicFile: "" }}
      />
    </>
  );
};

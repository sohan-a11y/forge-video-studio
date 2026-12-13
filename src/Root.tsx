import React from "react";
import { Composition } from "remotion";
import { AnimeVrmComposition } from "./compositions/AnimeVrmComposition";
import { GeoCityComposition } from "./compositions/GeoCityComposition";

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="AnimeVrmReel"
        component={AnimeVrmComposition}
        durationInFrames={360}
        fps={24}
        width={1080}
        height={1920}
      />
      <Composition
        id="GeoCityReel"
        component={GeoCityComposition}
        durationInFrames={360}
        fps={24}
        width={1080}
        height={1920}
      />
    </>
  );
};

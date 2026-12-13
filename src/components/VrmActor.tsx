import React, { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRM, VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import {
  createVRMAnimationClip,
  VRMAnimationLoaderPlugin,
} from "@pixiv/three-vrm-animation";
import {
  continueRender,
  delayRender,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import type { RhubarbMouthCue } from "../types/timeline";

interface VrmActorProps {
  vrmFile: string;
  vrmaFile?: string;
  animeTwos?: boolean;
  expression?: "neutral" | "happy" | "angry" | "sad" | "surprised" | "relaxed";
  expressionWeight?: number;
  mouthCues?: RhubarbMouthCue[];
}

const RHUBARB_TO_VRM: Record<string, { preset: string; weight: number }> = {
  A: { preset: "aa", weight: 0.0 },
  B: { preset: "ih", weight: 0.35 },
  C: { preset: "ee", weight: 0.62 },
  D: { preset: "aa", weight: 0.92 },
  E: { preset: "oh", weight: 0.72 },
  F: { preset: "ou", weight: 0.78 },
  G: { preset: "ih", weight: 0.38 },
  H: { preset: "ee", weight: 0.48 },
  X: { preset: "aa", weight: 0.0 },
};

const MOUTH_PRESETS = ["aa", "ih", "ou", "ee", "oh"];
const EMOTION_PRESETS = ["happy", "angry", "sad", "surprised", "relaxed"];

export const VrmActor: React.FC<VrmActorProps> = ({
  vrmFile,
  vrmaFile,
  animeTwos = true,
  expression = "neutral",
  expressionWeight = 0.65,
  mouthCues = [],
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const [vrm, setVrm] = useState<VRM | null>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const hasClipRef = useRef<boolean>(false);
  const [handle] = useState(() => delayRender(`Loading VRM (${vrmFile})`));

  useEffect(() => {
    let cancelled = false;
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    loader.register((parser) => new VRMAnimationLoaderPlugin(parser));

    (async () => {
      try {
        const gltf = await loader.loadAsync(staticFile(vrmFile));
        if (cancelled) return;

        const loadedVrm = gltf.userData.vrm as VRM | undefined;
        if (!loadedVrm) {
          throw new Error("VRM metadata missing in model");
        }

        VRMUtils.rotateVRM0(loadedVrm);
        loadedVrm.scene.traverse((obj) => {
          obj.frustumCulled = false;
          if ((obj as THREE.Mesh).isMesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });

        const mixer = new THREE.AnimationMixer(loadedVrm.scene);
        mixerRef.current = mixer;
        hasClipRef.current = false;

        if (vrmaFile) {
          try {
            const animGltf = await loader.loadAsync(staticFile(vrmaFile));
            const vrmAnims = animGltf.userData.vrmAnimations;
            if (vrmAnims && vrmAnims.length > 0) {
              const clip = createVRMAnimationClip(vrmAnims[0], loadedVrm);
              const action = mixer.clipAction(clip);
              action.play();
              hasClipRef.current = true;
            }
          } catch {
            // Optional VRMA motion clip fallback to expressive procedural breathing
          }
        }

        setVrm(loadedVrm);
      } catch (err) {
        console.error("Failed to load VRM:", err);
      } finally {
        if (!cancelled) {
          continueRender(handle);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [vrmFile, vrmaFile, handle]);

  const steppedFrame = animeTwos ? Math.floor(frame / 2) * 2 : frame;
  const t = steppedFrame / fps;

  useMemo(() => {
    if (!vrm) return;

    if (mixerRef.current && hasClipRef.current) {
      mixerRef.current.setTime(t);
    } else if (vrm.humanoid) {
      const chest = vrm.humanoid.getNormalizedBoneNode("chest");
      const head = vrm.humanoid.getNormalizedBoneNode("head");
      const leftArm = vrm.humanoid.getNormalizedBoneNode("leftUpperArm");
      const rightArm = vrm.humanoid.getNormalizedBoneNode("rightUpperArm");
      if (chest) chest.rotation.x = Math.sin(t * 2.2) * 0.03;
      if (head) {
        head.rotation.y = Math.sin(t * 1.1) * 0.16;
        head.rotation.x = Math.sin(t * 1.6) * 0.05;
      }
      if (leftArm) leftArm.rotation.z = 1.15 + Math.sin(t * 2.2) * 0.04;
      if (rightArm) rightArm.rotation.z = -1.15 - Math.sin(t * 2.2) * 0.04;
    }

    const em = vrm.expressionManager;
    if (em) {
      for (const p of EMOTION_PRESETS) {
        em.setValue(p, p === expression ? expressionWeight : 0);
      }
      for (const m of MOUTH_PRESETS) {
        em.setValue(m, 0);
      }

      const activeCue = mouthCues.find((c) => t >= c.start && t < c.end);
      if (activeCue) {
        const mapped = RHUBARB_TO_VRM[activeCue.value];
        if (mapped && mapped.weight > 0) {
          em.setValue(mapped.preset, mapped.weight);
        }
      }

      const blinkCycle = t % 3.2;
      const blink =
        blinkCycle > 3.04
          ? Math.sin(((blinkCycle - 3.04) / 0.16) * Math.PI)
          : 0;
      em.setValue("blink", Math.max(0, Math.min(1, blink)));
    }

    vrm.update(1 / fps);
  }, [vrm, t, fps, expression, expressionWeight, mouthCues]);

  if (!vrm) return null;
  return <primitive object={vrm.scene} />;
};

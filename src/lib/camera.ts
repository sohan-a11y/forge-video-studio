import { Easing, interpolate } from "remotion";
import * as THREE from "three";
import type { Vec3 } from "../types/timeline";

export interface ShotCameraSlice {
  startFrame: number;
  endFrame: number;
  camFrom: Vec3;
  camTo: Vec3;
  lookFrom: Vec3;
  lookTo: Vec3;
  fov: number;
}

export interface CameraPose {
  position: THREE.Vector3;
  lookAt: THREE.Vector3;
  fov: number;
  shotIndex: number;
  localProgress: number;
}

export function evaluateCameraTimeline<T extends ShotCameraSlice>(
  shots: T[],
  frame: number
): CameraPose {
  let shotIndex = shots.findIndex(
    (s) => frame >= s.startFrame && frame < s.endFrame
  );
  if (shotIndex === -1) {
    shotIndex = frame < shots[0].startFrame ? 0 : shots.length - 1;
  }

  const shot = shots[shotIndex];
  const localProgress = interpolate(
    frame,
    [shot.startFrame, Math.max(shot.startFrame + 1, shot.endFrame - 1)],
    [0, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: Easing.inOut(Easing.cubic),
    }
  );

  const position = new THREE.Vector3(
    THREE.MathUtils.lerp(shot.camFrom[0], shot.camTo[0], localProgress),
    THREE.MathUtils.lerp(shot.camFrom[1], shot.camTo[1], localProgress),
    THREE.MathUtils.lerp(shot.camFrom[2], shot.camTo[2], localProgress)
  );

  const lookAt = new THREE.Vector3(
    THREE.MathUtils.lerp(shot.lookFrom[0], shot.lookTo[0], localProgress),
    THREE.MathUtils.lerp(shot.lookFrom[1], shot.lookTo[1], localProgress),
    THREE.MathUtils.lerp(shot.lookFrom[2], shot.lookTo[2], localProgress)
  );

  return {
    position,
    lookAt,
    fov: shot.fov,
    shotIndex,
    localProgress,
  };
}

import React, { useMemo } from "react";
import * as THREE from "three";
import { useThree } from "@react-three/fiber";
import { ThreeCanvas } from "@remotion/three";
import {
  AbsoluteFill,
  Audio,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { VrmActor } from "../components/VrmActor";
import { KineticSubtitles } from "../components/KineticSubtitles";
import { evaluateCameraTimeline } from "../lib/camera";
import shotsData from "../scenes/anime-shots.json";
import lipsyncData from "../scenes/lipsync-sample.json";
import type { AnimeShot, CaptionCue, RhubarbData } from "../types/timeline";

const AnimeCameraRig: React.FC<{ shots: AnimeShot[] }> = ({ shots }) => {
  const frame = useCurrentFrame();
  const { camera } = useThree();

  useMemo(() => {
    const pose = evaluateCameraTimeline(shots, frame);
    camera.position.copy(pose.position);
    camera.lookAt(pose.lookAt);
    if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
      const pCam = camera as THREE.PerspectiveCamera;
      if (pCam.fov !== pose.fov) {
        pCam.fov = pose.fov;
        pCam.updateProjectionMatrix();
      }
    }
  }, [camera, shots, frame]);

  return null;
};

const NeonAnimeStage: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;

  // Deterministic floating moonlight/aura particles
  const particles = useMemo(() => {
    const arr: Array<{ x: number; y: number; z: number; s: number; speed: number; phase: number; color: string }> = [];
    for (let i = 0; i < 42; i++) {
      const angle = (i / 42) * Math.PI * 2 * 3;
      const radius = 1.4 + ((i * 7) % 10) * 0.28;
      arr.push({
        x: Math.cos(angle) * radius,
        y: 0.3 + ((i * 13) % 10) * 0.35,
        z: Math.sin(angle) * radius - 0.6,
        s: 0.02 + (i % 3) * 0.012,
        speed: 0.4 + (i % 5) * 0.14,
        phase: i * 0.7,
        color: i % 2 === 0 ? "#38bdf8" : "#c084fc",
      });
    }
    return arr;
  }, []);

  // Architectural floor ring + shrine-cyberpunk torii-style neon frame
  return (
    <group>
      {/* Reflective dark obsidian studio floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[36, 36]} />
        <meshStandardMaterial color="#0b1020" roughness={0.35} metalness={0.45} />
      </mesh>

      {/* Glowing concentric magic/tech floor circles */}
      {[1.15, 1.85, 2.75].map((r, idx) => (
        <mesh
          key={idx}
          position={[0, 0.01 + idx * 0.002, 0]}
          rotation={[-Math.PI / 2, 0, t * (idx % 2 === 0 ? 0.3 : -0.2)]}
        >
          <ringGeometry args={[r, r + 0.035, 64]} />
          <meshBasicMaterial
            color={idx === 1 ? "#a855f7" : "#38bdf8"}
            transparent
            opacity={0.75 - idx * 0.15}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}

      {/* Backlit cyberpunk shrine monoliths */}
      {[-2.4, 2.4].map((x, idx) => (
        <group key={idx} position={[x, 0, -2.8]}>
          <mesh position={[0, 2.4, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.38, 4.8, 0.38]} />
            <meshStandardMaterial color="#151d33" roughness={0.6} metalness={0.3} />
          </mesh>
          <mesh position={[0, 2.4, 0.2]}>
            <boxGeometry args={[0.07, 4.4, 0.04]} />
            <meshStandardMaterial
              color="#38bdf8"
              emissive="#38bdf8"
              emissiveIntensity={2.8}
            />
          </mesh>
        </group>
      ))}

      {/* Overhead glowing arch beam */}
      <mesh position={[0, 4.65, -2.8]}>
        <boxGeometry args={[5.8, 0.28, 0.42]} />
        <meshStandardMaterial color="#151d33" roughness={0.5} metalness={0.35} />
      </mesh>
      <mesh position={[0, 4.48, -2.6]}>
        <boxGeometry args={[5.2, 0.07, 0.05]} />
        <meshStandardMaterial
          color="#c084fc"
          emissive="#c084fc"
          emissiveIntensity={2.6}
        />
      </mesh>

      {/* Moon / Energy Halo behind character */}
      <mesh position={[0, 2.15, -4.6]}>
        <circleGeometry args={[1.65, 64]} />
        <meshBasicMaterial color="#1d4ed8" transparent opacity={0.28} />
      </mesh>
      <mesh position={[0, 2.15, -4.55]}>
        <ringGeometry args={[1.58, 1.66, 64]} />
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.65} />
      </mesh>

      {/* Floating energy motes */}
      {particles.map((p, idx) => (
        <mesh
          key={idx}
          position={[
            p.x + Math.sin(t * p.speed + p.phase) * 0.16,
            (p.y + t * 0.22 * p.speed) % 4.0,
            p.z,
          ]}
        >
          <octahedronGeometry args={[p.s, 0]} />
          <meshBasicMaterial color={p.color} />
        </mesh>
      ))}
    </group>
  );
};

export const AnimeVrmComposition: React.FC = () => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();

  const shots = shotsData as AnimeShot[];
  const rhubarb = lipsyncData as RhubarbData;
  const activePose = evaluateCameraTimeline(shots, frame);
  const activeShot = shots[activePose.shotIndex];

  const captionCues: CaptionCue[] = useMemo(
    () =>
      shots
        .filter((s) => Boolean(s.subtitle))
        .map((s) => ({
          startFrame: s.startFrame,
          endFrame: s.endFrame,
          text: s.subtitle || "",
          highlightWord: s.highlightWord,
        })),
    [shots]
  );

  return (
    <AbsoluteFill style={{ backgroundColor: "#060913" }}>
      <Audio src={staticFile("audio/narration.wav")} />

      <ThreeCanvas
        width={width}
        height={height}
        shadows
        dpr={1}
        camera={{ fov: activeShot.fov, near: 0.1, far: 100 }}
        gl={{
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.12,
        }}
      >
        <color attach="background" args={["#070b18"]} />
        <fog attach="fog" args={["#070b18", 7, 22]} />

        {/* Studio anime 3-point lighting */}
        <ambientLight intensity={0.65} color="#dbeafe" />
        <directionalLight
          position={[2.8, 4.8, 3.6]}
          intensity={2.4}
          color="#fff4e0"
          castShadow
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
        />
        <directionalLight
          position={[-3.0, 2.8, -2.5]}
          intensity={2.1}
          color="#38bdf8"
        />
        <directionalLight
          position={[2.5, 2.2, -3.0]}
          intensity={1.5}
          color="#c084fc"
        />

        <AnimeCameraRig shots={shots} />
        <NeonAnimeStage />

        <VrmActor
          vrmFile="assets/character.vrm"
          vrmaFile="assets/motion.vrma"
          animeTwos={true}
          expression={activeShot.expression ?? "neutral"}
          expressionWeight={activeShot.expressionWeight ?? 0.65}
          mouthCues={rhubarb.mouthCues}
        />
      </ThreeCanvas>

      {/* Subtle cinema vignette */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
          background:
            "radial-gradient(circle at 50% 42%, transparent 52%, rgba(4,6,14,0.62) 100%)",
        }}
      />

      {/* Top HUD */}
      <div
        style={{
          position: "absolute",
          top: 68,
          left: 48,
          right: 48,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
          color: "#f8fafc",
          pointerEvents: "none",
        }}
      >
        <div
          style={{
            background: "rgba(10, 15, 28, 0.78)",
            border: "1px solid rgba(148, 163, 184, 0.25)",
            padding: "10px 18px",
            borderRadius: 999,
            fontSize: 18,
            fontWeight: 700,
            letterSpacing: "0.08em",
          }}
        >
          FORGE ANIME STUDIO · VRM 1.0
        </div>
        <div
          style={{
            background: "rgba(10, 15, 28, 0.78)",
            border: "1px solid rgba(56, 189, 248, 0.45)",
            padding: "10px 18px",
            borderRadius: 999,
            fontSize: 16,
            fontWeight: 700,
            color: "#38bdf8",
          }}
        >
          {activeShot.label}
        </div>
      </div>

      <KineticSubtitles cues={captionCues} accentColor="#38bdf8" bottomOffset={185} />
    </AbsoluteFill>
  );
};

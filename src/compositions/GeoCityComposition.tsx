import React, { useMemo } from "react";
import * as THREE from "three";
import { useThree } from "@react-three/fiber";
import { ThreeCanvas } from "@remotion/three";
import {
  AbsoluteFill,
  Audio,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { KineticSubtitles } from "../components/KineticSubtitles";
import { evaluateCameraTimeline } from "../lib/camera";
import cityJson from "../scenes/geo-city.json";
import type {
  EditorialPhotoCard,
  GeoCitySceneData,
  GeoShot,
  StationPin,
  TransitRoute,
} from "../types/timeline";

const GeoCameraRig: React.FC<{ shots: GeoShot[] }> = ({ shots }) => {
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

function seeded(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

// Procedural skyscraper facade texture with realistic lit office windows
function createBuildingWindowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#101a2e";
  ctx.fillRect(0, 0, 256, 512);

  // Subtle vertical curtain-wall mullions
  ctx.fillStyle = "#172540";
  for (let x = 0; x < 256; x += 16) {
    ctx.fillRect(x, 0, 2, 512);
  }

  let s = 17;
  for (let y = 10; y < 502; y += 14) {
    for (let x = 4; x < 252; x += 16) {
      s++;
      const r = seeded(s);
      if (r > 0.64) {
        ctx.fillStyle = r > 0.88 ? "#fef08a" : r > 0.78 ? "#7dd3fc" : "#94a3b8";
        ctx.globalAlpha = 0.25 + (r - 0.64) * 2.0;
        ctx.fillRect(x, y, 10, 7);
      }
    }
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

// Crisp 3D station badge sprite using CanvasTexture (zero HTML portal drift)
function createStationSpriteTexture(
  name: string,
  sublabel: string,
  accentColor: string
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext("2d")!;

  ctx.clearRect(0, 0, 512, 160);

  // Rounded dark telemetry card
  ctx.fillStyle = "rgba(8, 13, 24, 0.92)";
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(12, 12, 488, 136, 24);
  ctx.fill();
  ctx.stroke();

  // Accent status dot
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.arc(48, 60, 12, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 36px system-ui, -apple-system, sans-serif";
  ctx.fillText(name, 76, 72);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 24px system-ui, -apple-system, sans-serif";
  ctx.fillText(sublabel, 76, 114);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

const TokyoUrbanLandscape: React.FC = () => {
  const windowTex = useMemo(() => createBuildingWindowTexture(), []);

  const buildings = useMemo(() => {
    const items: Array<{
      x: number;
      z: number;
      w: number;
      d: number;
      h: number;
      tiered: boolean;
      beacon: boolean;
    }> = [];
    let idx = 1;
    for (let gx = -16; gx <= 16; gx += 2.0) {
      for (let gz = -16; gz <= 16; gz += 2.0) {
        idx++;
        // Carve main diagonal expressway / rail valley
        if (Math.abs(gx - gz * 0.36) < 2.15) continue;
        // Carve crosstown avenue
        if (Math.abs(gz + gx * 0.28 - 0.6) < 1.35) continue;
        const r = Math.hypot(gx, gz);
        if (r > 18.5) continue;

        const n1 = seeded(idx);
        const n2 = seeded(idx + 733);
        const distFactor = Math.max(0.22, 1 - r / 19);
        const h = 0.9 + Math.pow(n1, 1.55) * 10.5 * distFactor;
        const w = 0.95 + n2 * 0.82;
        const d = 0.95 + seeded(idx + 419) * 0.82;
        items.push({
          x: gx + (n1 - 0.5) * 0.35,
          z: gz + (n2 - 0.5) * 0.35,
          w,
          d,
          h,
          tiered: h > 5.0,
          beacon: h > 7.2,
        });
      }
    }
    return items;
  }, []);

  // GSI-style topographic elevation contour tubes (visible crisp width in SwiftShader)
  const contourGeometries = useMemo(() => {
    const geos: THREE.TubeGeometry[] = [];
    for (let level = 1; level <= 6; level++) {
      const pts: THREE.Vector3[] = [];
      const baseR = 3.2 + level * 2.55;
      const segs = 72;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const wobble =
          Math.sin(a * 3 + level * 0.7) * 0.75 +
          Math.cos(a * 5 - level * 0.4) * 0.45;
        const r = baseR + wobble;
        pts.push(new THREE.Vector3(Math.cos(a) * r, 0.04 + level * 0.01, Math.sin(a) * r));
      }
      const curve = new THREE.CatmullRomCurve3(pts, true);
      geos.push(new THREE.TubeGeometry(curve, 96, 0.032, 6, true));
    }
    return geos;
  }, []);

  return (
    <group>
      {/* Matte dark urban terrain ground */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[100, 100]} />
        <meshStandardMaterial color="#070d19" roughness={0.95} />
      </mesh>

      {/* Topographic contours */}
      {contourGeometries.map((geo, idx) => (
        <mesh key={idx} geometry={geo}>
          <meshBasicMaterial
            color="#38bdf8"
            transparent
            opacity={0.34 - idx * 0.035}
          />
        </mesh>
      ))}

      {/* Architectural city massing with lit windows */}
      {buildings.map((b, i) => (
        <group key={i} position={[b.x, 0, b.z]}>
          <mesh position={[0, b.h / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[b.w, b.h, b.d]} />
            <meshStandardMaterial
              map={windowTex}
              emissiveMap={windowTex}
              emissive="#bae6fd"
              emissiveIntensity={b.tiered ? 0.55 : 0.3}
              roughness={0.55}
              metalness={0.25}
            />
          </mesh>
          {b.tiered && (
            <mesh position={[0, b.h + 0.55, 0]} castShadow>
              <boxGeometry args={[b.w * 0.65, 1.1, b.d * 0.65]} />
              <meshStandardMaterial color="#1e293b" roughness={0.6} metalness={0.35} />
            </mesh>
          )}
          {b.beacon && (
            <mesh position={[0, b.h + 1.35, 0]}>
              <sphereGeometry args={[0.09, 12, 12]} />
              <meshBasicMaterial color="#fb7185" />
            </mesh>
          )}
        </group>
      ))}
    </group>
  );
};

const AnimatedTransitTube: React.FC<{ route: TransitRoute }> = ({ route }) => {
  const frame = useCurrentFrame();
  const progress = interpolate(frame, [route.startFrame, route.endFrame], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const { tubeGeo, headPos } = useMemo(() => {
    const fullCurve = new THREE.CatmullRomCurve3(
      route.points.map((p) => new THREE.Vector3(p[0], p[1], p[2]))
    );
    const pClamped = Math.max(0.02, Math.min(1, progress));
    const samples = Math.max(4, Math.floor(80 * pClamped));
    const subPts: THREE.Vector3[] = [];
    for (let i = 0; i <= samples; i++) {
      subPts.push(fullCurve.getPoint((i / samples) * pClamped));
    }
    const subCurve = new THREE.CatmullRomCurve3(subPts);
    const geo = new THREE.TubeGeometry(subCurve, samples, 0.14, 10, false);
    const head = fullCurve.getPoint(pClamped);
    return { tubeGeo: geo, headPos: head };
  }, [route.points, progress]);

  if (progress <= 0.01) return null;

  return (
    <group>
      <mesh geometry={tubeGeo}>
        <meshStandardMaterial
          color={route.color}
          emissive={route.color}
          emissiveIntensity={2.6}
          roughness={0.2}
        />
      </mesh>
      <mesh position={[headPos.x, headPos.y, headPos.z]}>
        <sphereGeometry args={[0.3, 20, 20]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
    </group>
  );
};

const StationBeacon3D: React.FC<{ pin: StationPin }> = ({ pin }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const spriteTex = useMemo(
    () => createStationSpriteTexture(pin.name, pin.sublabel, pin.accentColor),
    [pin.name, pin.sublabel, pin.accentColor]
  );

  if (frame < pin.appearFrame) return null;

  const pop = spring({
    frame: frame - pin.appearFrame,
    fps,
    config: { damping: 14, stiffness: 200 },
  });

  return (
    <group position={pin.position}>
      <mesh position={[0, 1.8 * pop, 0]}>
        <cylinderGeometry args={[0.055, 0.055, 3.6 * pop, 12]} />
        <meshStandardMaterial
          color={pin.accentColor}
          emissive={pin.accentColor}
          emissiveIntensity={2.4}
        />
      </mesh>
      <mesh position={[0, 0.1, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.38 * pop, 0.62 * pop, 32]} />
        <meshBasicMaterial color={pin.accentColor} side={THREE.DoubleSide} />
      </mesh>
      <sprite position={[0, 4.35, 0]} scale={[4.8 * pop, 1.5 * pop, 1]}>
        <spriteMaterial map={spriteTex} transparent depthTest={false} />
      </sprite>
    </group>
  );
};

const EditorialCard: React.FC<{ card: EditorialPhotoCard }> = ({ card }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  if (frame < card.startFrame || frame >= card.endFrame) return null;

  const enter = spring({
    frame: frame - card.startFrame,
    fps,
    config: { damping: 16, stiffness: 180, mass: 0.8 },
  });
  const exit = interpolate(
    frame,
    [card.endFrame - 8, card.endFrame],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );

  return (
    <div
      style={{
        position: "absolute",
        top: 295,
        right: 48,
        width: 430,
        borderRadius: 22,
        overflow: "hidden",
        background: "rgba(9, 14, 26, 0.92)",
        border: "1.5px solid rgba(56, 189, 248, 0.35)",
        boxShadow: "0 24px 60px rgba(0, 0, 0, 0.65)",
        opacity: enter * exit,
        transform: `translateY(${(1 - enter) * 26}px) scale(${0.95 + enter * 0.05})`,
        fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
      }}
    >
      <Img
        src={staticFile(card.imageFile)}
        style={{ width: "100%", height: 240, objectFit: "cover", display: "block" }}
      />
      <div style={{ padding: "16px 20px" }}>
        <div style={{ fontSize: 22, fontWeight: 800, color: "#f8fafc", marginBottom: 6 }}>
          {card.title}
        </div>
        <div style={{ fontSize: 17, color: "#cbd5e1", lineHeight: 1.4 }}>
          {card.caption}
        </div>
        <div style={{ marginTop: 10, fontSize: 13, color: "#94a3b8" }}>
          {card.credit}
        </div>
      </div>
    </div>
  );
};

export const GeoCityComposition: React.FC = () => {
  const { width, height } = useVideoConfig();
  const data = cityJson as GeoCitySceneData;

  return (
    <AbsoluteFill style={{ backgroundColor: "#060a14" }}>
      <Audio src={staticFile(data.audioFile)} />

      <ThreeCanvas
        width={width}
        height={height}
        shadows
        dpr={1}
        camera={{ fov: 42, near: 0.2, far: 250 }}
        gl={{
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.18,
        }}
      >
        <color attach="background" args={["#060a14"]} />
        <fog attach="fog" args={["#060a14", 19, 54]} />

        <ambientLight intensity={0.55} color="#cbd5e1" />
        <directionalLight
          position={[14, 24, 14]}
          intensity={2.1}
          color="#f8fafc"
          castShadow
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
        />
        <directionalLight position={[-14, 12, -10]} intensity={1.4} color="#38bdf8" />

        <GeoCameraRig shots={data.shots} />
        <TokyoUrbanLandscape />

        {data.routes.map((route) => (
          <AnimatedTransitTube key={route.id} route={route} />
        ))}

        {data.stations.map((pin) => (
          <StationBeacon3D key={pin.id} pin={pin} />
        ))}
      </ThreeCanvas>

      {/* Editorial Header */}
      <div
        style={{
          position: "absolute",
          top: 72,
          left: 52,
          right: 52,
          fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
          pointerEvents: "none",
        }}
      >
        <div
          style={{
            fontSize: 18,
            fontWeight: 800,
            letterSpacing: "0.16em",
            textTransform: "uppercase",
            color: "#38bdf8",
            marginBottom: 8,
          }}
        >
          {data.kicker}
        </div>
        <div
          style={{
            fontSize: 48,
            fontWeight: 800,
            color: "#f8fafc",
            lineHeight: 1.08,
            letterSpacing: "-0.02em",
            textShadow: "0 8px 28px rgba(0,0,0,0.75)",
          }}
        >
          {data.title}
        </div>
      </div>

      {data.photos.map((card) => (
        <EditorialCard key={card.id} card={card} />
      ))}

      <KineticSubtitles cues={data.captions} accentColor="#38bdf8" bottomOffset={185} />

      {/* Attribution Footer */}
      <div
        style={{
          position: "absolute",
          bottom: 48,
          left: 52,
          right: 52,
          fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
          fontSize: 16,
          color: "rgba(148, 163, 184, 0.82)",
          display: "flex",
          justifyContent: "space-between",
        }}
      >
        <span>{data.dataCredit}</span>
        <span>Three.js · Remotion</span>
      </div>
    </AbsoluteFill>
  );
};

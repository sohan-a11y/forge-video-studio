import React, { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { ThreeCanvas } from "@remotion/three";
import { useThree } from "@react-three/fiber";
import {
  AbsoluteFill,
  Audio,
  continueRender,
  delayRender,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { EditorialHud, ProjectedPin, SubtitleCue } from "../components/EditorialHud";
import rawSubtitles from "../scenes/geo-subtitles.json";

interface BuildingSpec {
  poly: [number, number][];
  baseY: number;
  height: number;
  tier: number;
  name: string;
  cx: number;
  cz: number;
}

interface ContourSpec {
  elevation: number;
  relY: number;
  major: boolean;
  segments: [number, number, number, number][];
}

interface RailSpec {
  line: string;
  color: string;
  depth: number;
  points: [number, number, number][];
}

interface RoadSpec {
  kind: string;
  width: number;
  points: [number, number, number][];
}

interface HeroSplineSpec {
  line: string;
  label: string;
  color: string;
  radius: number;
  points: [number, number, number][];
}

interface LandmarkSpec {
  id: string;
  title: string;
  tag: string;
  color: string;
  pos: [number, number, number];
  startFrame: number;
  endFrame: number;
}

interface ShibuyaGisData {
  meta: {
    halfExtentM: number;
    gridN: number;
    centerElevationM: number;
    minElevationM: number;
    maxElevationM: number;
    realGsiDem: boolean;
    buildingCount: number;
  };
  terrain: number[];
  contours: ContourSpec[];
  buildings: BuildingSpec[];
  rails: RailSpec[];
  roads: RoadSpec[];
  heroSplines: HeroSplineSpec[];
  landmarks: LandmarkSpec[];
}

// ---------------------------------------------------------------------------
// Zero-dependency safe BufferGeometry batch merger (fast & Swangle-proof)
// ---------------------------------------------------------------------------
function mergeSimpleGeometries(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  const nonIndexed: THREE.BufferGeometry[] = [];
  for (const g of geoms) {
    const ni = g.index ? g.toNonIndexed() : g;
    const pos = ni.getAttribute("position");
    if (!pos) continue;
    if (!ni.getAttribute("normal")) ni.computeVertexNormals();
    totalVerts += pos.count;
    nonIndexed.push(ni);
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  let offset = 0;
  for (const ni of nonIndexed) {
    const pos = ni.getAttribute("position") as THREE.BufferAttribute;
    const norm = ni.getAttribute("normal") as THREE.BufferAttribute;
    const uv = ni.getAttribute("uv") as THREE.BufferAttribute | undefined;
    positions.set(pos.array as Float32Array, offset * 3);
    normals.set(norm.array as Float32Array, offset * 3);
    if (uv) {
      uvs.set(uv.array as Float32Array, offset * 2);
    }
    offset += pos.count;
    ni.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  merged.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  merged.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  merged.computeBoundingSphere();
  return merged;
}

// Procedural architectural facade window-grid texture (crisp dusk glass & warm offices)
function createArchitecturalFacadeTexture(seed: number, warmRatio: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#162033";
  ctx.fillRect(0, 0, 256, 512);

  // Subtle floor slab bands
  let s = seed * 1337 + 17;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };

  const cols = 16;
  const rows = 44;
  const cw = 256 / cols;
  const ch = 512 / rows;

  for (let r = 0; r < rows; r++) {
    // Architectural horizontal spandrel line
    ctx.fillStyle = "rgba(8, 13, 24, 0.88)";
    ctx.fillRect(0, r * ch, 256, 2.2);

    const floorLit = rand() < 0.68;
    for (let c = 0; c < cols; c++) {
      const p = rand();
      if (floorLit && p < 0.36) {
        if (rand() < warmRatio) {
          ctx.fillStyle = `rgba(255, 206, 135, ${0.42 + rand() * 0.45})`;
        } else {
          ctx.fillStyle = `rgba(148, 210, 255, ${0.30 + rand() * 0.38})`;
        }
        ctx.fillRect(c * cw + 2.2, r * ch + 3.2, cw - 4.4, ch - 5.4);
      } else {
        ctx.fillStyle = `rgba(36, 52, 78, ${0.35 + rand() * 0.25})`;
        ctx.fillRect(c * cw + 2.2, r * ch + 3.2, cw - 4.4, ch - 5.4);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(0.035, 0.022);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// 6-Act Cinematic Camera Choreography (Deterministic from frame)
// ---------------------------------------------------------------------------
interface CameraKeyframe {
  frame: number;
  pos: [number, number, number];
  look: [number, number, number];
  fov: number;
  altFocus: number;
}

const CAMERA_KEYFRAMES: CameraKeyframe[] = [
  // Act 1: Sweeping dusk reveal over Shibuya skyline
  { frame: 0, pos: [-265, 215, 295], look: [15, 45, -10], fov: 44, altFocus: 24 },
  { frame: 124, pos: [-145, 165, 245], look: [25, 30, -15], fov: 42, altFocus: 15 },
  // Act 2: Low wide sweep revealing the real GSI Japan valley bowl & plateaus
  { frame: 132, pos: [-355, 135, 140], look: [10, 8, -20], fov: 46, altFocus: 34 },
  { frame: 250, pos: [-295, 118, -145], look: [20, 6, -10], fov: 45, altFocus: 15 },
  // Act 3: Dramatic glide along the Ginza Line +12m elevated viaduct
  { frame: 258, pos: [-160, 44, 108], look: [35, 14, -18], fov: 40, altFocus: 12.5 },
  { frame: 382, pos: [148, 42, 76], look: [12, 13, -12], fov: 39, altFocus: 12.5 },
  // Act 4: X-Ray subterranean plunge 35 meters below Shibuya Crossing
  { frame: 392, pos: [165, 24, 155], look: [25, -18, 0], fov: 44, altFocus: -16 },
  { frame: 465, pos: [155, -24, 140], look: [38, -28, 5], fov: 46, altFocus: -35 },
  { frame: 522, pos: [-110, -28, 145], look: [42, -32, 8], fov: 46, altFocus: -35 },
  // Act 5 & 6: Grand vertical stack pullback illuminating all 5 transit strata
  { frame: 532, pos: [-220, 95, 240], look: [25, -4, 0], fov: 45, altFocus: 0 },
  { frame: 672, pos: [-310, 195, 315], look: [18, 12, -8], fov: 44, altFocus: 4 },
];

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function computeCameraState(frame: number) {
  let k0 = CAMERA_KEYFRAMES[0];
  let k1 = CAMERA_KEYFRAMES[CAMERA_KEYFRAMES.length - 1];
  for (let i = 0; i < CAMERA_KEYFRAMES.length - 1; i++) {
    if (frame >= CAMERA_KEYFRAMES[i].frame && frame <= CAMERA_KEYFRAMES[i + 1].frame) {
      k0 = CAMERA_KEYFRAMES[i];
      k1 = CAMERA_KEYFRAMES[i + 1];
      break;
    }
  }
  const span = Math.max(1, k1.frame - k0.frame);
  const rawT = Math.max(0, Math.min(1, (frame - k0.frame) / span));
  const t = easeInOutCubic(rawT);

  const lerp = (a: number, b: number) => a + (b - a) * t;
  // Subtle organic camera breathing (documentary float)
  const driftX = Math.sin(frame * 0.032) * 2.2;
  const driftY = Math.cos(frame * 0.025) * 1.4;

  return {
    pos: [lerp(k0.pos[0], k1.pos[0]) + driftX, lerp(k0.pos[1], k1.pos[1]) + driftY, lerp(k0.pos[2], k1.pos[2])] as [
      number,
      number,
      number,
    ],
    look: [lerp(k0.look[0], k1.look[0]), lerp(k0.look[1], k1.look[1]), lerp(k0.look[2], k1.look[2])] as [
      number,
      number,
      number,
    ],
    fov: lerp(k0.fov, k1.fov),
    altFocus: lerp(k0.altFocus, k1.altFocus),
  };
}

// ---------------------------------------------------------------------------
// 3D Scene Inner Component
// ---------------------------------------------------------------------------
const ShibuyaWorld: React.FC<{ data: ShibuyaGisData; frame: number }> = ({ data, frame }) => {
  const { camera, gl } = useThree();

  // Configure cinema ACESFilmic tone mapping once
  useEffect(() => {
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.18;
  }, [gl]);

  // Apply deterministic camera state every frame
  const camState = computeCameraState(frame);
  useEffect(() => {
    camera.position.set(...camState.pos);
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = camState.fov;
      camera.near = 1;
      camera.far = 2600;
      camera.updateProjectionMatrix();
    }
    camera.lookAt(...camState.look);
    camera.updateMatrixWorld();
  }, [camera, camState.pos, camState.look, camState.fov]);

  // X-ray subterranean transition factor (Act 4: frames 384 -> 524)
  const xray = useMemo(() => {
    const enter = interpolate(frame, [384, 412], [0, 1], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
    const exit = interpolate(frame, [516, 546], [1, 0], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
    return Math.min(enter, exit);
  }, [frame]);

  // 1. Real GSI Japan DEM Valley Terrain Mesh + Vertex Elevation Colors
  const terrainGeom = useMemo(() => {
    const N = data.meta.gridN;
    const size = data.meta.halfExtentM * 2;
    const g = new THREE.PlaneGeometry(size, size, N - 1, N - 1);
    g.rotateX(-Math.PI / 2);

    const pos = g.getAttribute("position") as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const minRel = data.meta.minElevationM - data.meta.centerElevationM;
    const maxRel = Math.max(minRel + 1, data.meta.maxElevationM - data.meta.centerElevationM);

    const colValley = new THREE.Color("#09111f");
    const colMid = new THREE.Color("#132036");
    const colRidge = new THREE.Color("#223656");
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const h = data.terrain[i] ?? 0;
      pos.setY(i, h);
      const norm = Math.max(0, Math.min(1, (h - minRel) / (maxRel - minRel)));
      if (norm < 0.5) {
        tmp.copy(colValley).lerp(colMid, norm * 2);
      } else {
        tmp.copy(colMid).lerp(colRidge, (norm - 0.5) * 2);
      }
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    g.computeVertexNormals();
    return g;
  }, [data]);

  // 2. Real Marching-Squares Topographic Contour Line Geometry
  const contourLayers = useMemo(() => {
    return data.contours.map((c) => {
      const verts: number[] = [];
      for (const [x1, z1, x2, z2] of c.segments) {
        verts.push(x1, c.relY + 0.45, z1, x2, c.relY + 0.45, z2);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
      return {
        elevation: c.elevation,
        major: c.major,
        geom: g,
      };
    });
  }, [data]);

  // 3. Real Extruded OpenStreetMap Buildings (Batched into 3 architectural tiers)
  const { tier0Geom, tier1Geom, tier2Geom, heroEdgesGeom } = useMemo(() => {
    const t0: THREE.BufferGeometry[] = [];
    const t1: THREE.BufferGeometry[] = [];
    const t2: THREE.BufferGeometry[] = [];
    const edgeVerts: number[] = [];

    for (const b of data.buildings) {
      if (b.poly.length < 3) continue;
      const shape = new THREE.Shape();
      // Shape lives in XY -> rotateX(-PI/2) maps (x, y) to (x, 0, -y), so pass (px, -pz)
      shape.moveTo(b.poly[0][0], -b.poly[0][1]);
      for (let i = 1; i < b.poly.length; i++) {
        shape.lineTo(b.poly[i][0], -b.poly[i][1]);
      }
      shape.closePath();

      const g = new THREE.ExtrudeGeometry(shape, {
        depth: b.height,
        bevelEnabled: false,
        curveSegments: 1,
      });
      g.rotateX(-Math.PI / 2);
      g.translate(0, b.baseY, 0);

      if (b.tier === 2) {
        // Extract crisp roof & vertical edge lines for hero skyscrapers
        const eg = new THREE.EdgesGeometry(g, 28);
        const ep = eg.getAttribute("position");
        for (let i = 0; i < ep.count; i++) {
          edgeVerts.push(ep.getX(i), ep.getY(i), ep.getZ(i));
        }
        eg.dispose();
        t2.push(g);
      } else if (b.tier === 1) {
        t1.push(g);
      } else {
        t0.push(g);
      }
    }

    const heroEdges = new THREE.BufferGeometry();
    heroEdges.setAttribute("position", new THREE.Float32BufferAttribute(edgeVerts, 3));

    return {
      tier0Geom: mergeSimpleGeometries(t0),
      tier1Geom: mergeSimpleGeometries(t1),
      tier2Geom: mergeSimpleGeometries(t2),
      heroEdgesGeom: heroEdges,
    };
  }, [data]);

  const facadeTexMid = useMemo(() => createArchitecturalFacadeTexture(7, 0.65), []);
  const facadeTexHero = useMemo(() => createArchitecturalFacadeTexture(19, 0.45), []);

  // 4. Real OpenStreetMap Road Arteries (Warm Amber Street Glow)
  const roadsGeom = useMemo(() => {
    const verts: number[] = [];
    for (const r of data.roads) {
      for (let i = 0; i < r.points.length - 1; i++) {
        const a = r.points[i];
        const b = r.points[i + 1];
        verts.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    return g;
  }, [data]);

  // 5. Real OSM Auxiliary Rail Network (fine glowing track veins)
  const osmRailGroups = useMemo(() => {
    const byColor = new Map<string, number[]>();
    for (const r of data.rails) {
      let arr = byColor.get(r.color);
      if (!arr) {
        arr = [];
        byColor.set(r.color, arr);
      }
      for (let i = 0; i < r.points.length - 1; i++) {
        const a = r.points[i];
        const b = r.points[i + 1];
        arr.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      }
    }
    return Array.from(byColor.entries()).map(([color, verts]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
      return { color, geom: g };
    });
  }, [data]);

  // 6. Hero Multi-Level 3D Transit Corridors (Dual-Pass Core + Additive Glow Halo + Curves)
  const heroCorridors = useMemo(() => {
    return data.heroSplines.map((sp) => {
      const pts = sp.points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
      const curve = new THREE.CatmullRomCurve3(pts);
      const coreGeom = new THREE.TubeGeometry(curve, 96, sp.radius * 0.72, 10, false);
      const haloGeom = new THREE.TubeGeometry(curve, 96, sp.radius * 2.15, 10, false);
      return { ...sp, curve, coreGeom, haloGeom };
    });
  }, [data]);

  // Animated luminous trains gliding smoothly along each hero corridor
  const trainPulses = useMemo(() => {
    const items: { key: string; pos: [number, number, number]; color: string; scale: number }[] = [];
    heroCorridors.forEach((c, cIdx) => {
      for (let k = 0; k < 3; k++) {
        const speed = c.line === "ginza" ? 0.0046 : c.line === "fukutoshin" ? 0.0052 : 0.0038;
        const dir = k % 2 === 0 ? 1 : -1;
        const phase = (frame * speed * dir + k * 0.34 + cIdx * 0.17 + 10) % 1;
        const p = c.curve.getPointAt(phase);
        items.push({
          key: `${c.line}-${k}`,
          pos: [p.x, p.y, p.z],
          color: c.color,
          scale: c.line === "ginza" || c.line === "fukutoshin" ? 3.8 : 3.0,
        });
      }
    });
    return items;
  }, [heroCorridors, frame]);

  // Subterranean structural depth rings beneath Shibuya Station (-35m Tadao Ando oval shaft)
  const shaftOpacity = 0.25 + xray * 0.75;

  // Contour highlight wave during Act 2 (frames 125 - 255)
  const act2Boost = interpolate(frame, [120, 148, 238, 264], [0.22, 1.0, 1.0, 0.28], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Building opacity dims cleanly into architectural ghost mode during subterranean X-Ray Act 4
  const bldgOpacity = 1.0 - xray * 0.74;

  return (
    <>
      <color attach="background" args={["#050912"]} />
      <fogExp2 attach="fog" args={["#060b16", xray > 0.3 ? 0.0011 : 0.00145]} />

      {/* 3-Point Architectural Twilight Studio Lighting */}
      <ambientLight intensity={0.48} color="#94a3b8" />
      <hemisphereLight args={["#60a5fa", "#1e1b4b", 0.65]} />
      <directionalLight position={[240, 380, 190]} intensity={1.75} color="#ffedd5" />
      <directionalLight position={[-280, 180, -210]} intensity={0.95} color="#38bdf8" />
      <pointLight position={[25, 42, -5]} intensity={140} distance={280} decay={1.6} color="#ff9500" />
      <pointLight position={[45, -28, 12]} intensity={180 * (0.4 + xray)} distance={260} decay={1.5} color="#f97316" />

      {/* Real GSI Japan DEM Valley Terrain */}
      <mesh geometry={terrainGeom}>
        <meshStandardMaterial
          vertexColors
          roughness={0.9}
          metalness={0.08}
          transparent={xray > 0.02}
          opacity={1 - xray * 0.88}
          depthWrite={xray < 0.25}
        />
      </mesh>

      {/* X-Ray Geological Wireframe Grid (revealed during subterranean plunge) */}
      {xray > 0.02 && (
        <mesh geometry={terrainGeom} position={[0, 0.2, 0]}>
          <meshBasicMaterial
            color="#38bdf8"
            wireframe
            transparent
            opacity={0.22 * xray}
          />
        </mesh>
      )}

      {/* Subterranean Reference Floor Plane at -40m */}
      <gridHelper
        args={[920, 46, "#1e3a5f", "#0f1e36"]}
        position={[0, -40, 0]}
      />

      {/* Tadao Ando Subterranean Oval Atrium Vertical Shaft (0m down to -35m) */}
      <group position={[52, -17.5, -6]}>
        <mesh>
          <cylinderGeometry args={[20, 20, 35, 32, 1, true]} />
          <meshBasicMaterial
            color="#f97316"
            transparent
            opacity={0.10 * shaftOpacity}
            side={THREE.DoubleSide}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
        {[-6, -14, -22, -30, -35].map((yOff) => (
          <mesh key={yOff} position={[0, yOff + 17.5, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <ringGeometry args={[19.2, 20.6, 40]} />
            <meshBasicMaterial
              color={yOff <= -30 ? "#f97316" : "#a78bfa"}
              transparent
              opacity={0.55 * shaftOpacity}
              side={THREE.DoubleSide}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
            />
          </mesh>
        ))}
      </group>

      {/* Real Marching-Squares GSI Elevation Contours */}
      {contourLayers.map((cl, idx) => {
        const wave = 0.55 + 0.45 * Math.sin(frame * 0.09 - idx * 0.65);
        const col = cl.major ? "#38bdf8" : "#64748b";
        const op = (cl.major ? 0.52 : 0.22) * act2Boost * (cl.major ? wave : 1) * (1 - xray * 0.55);
        return (
          <lineSegments key={cl.elevation} geometry={cl.geom}>
            <lineBasicMaterial
              color={col}
              transparent
              opacity={op}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
            />
          </lineSegments>
        );
      })}

      {/* Real OpenStreetMap Road Arteries (Warm Amber Dusk Glow) */}
      <lineSegments geometry={roadsGeom}>
        <lineBasicMaterial
          color="#f59e0b"
          transparent
          opacity={0.52 * (1 - xray * 0.65)}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </lineSegments>

      {/* Real Extruded OpenStreetMap Buildings (3 Batched Architectural Tiers) */}
      <mesh geometry={tier0Geom}>
        <meshStandardMaterial
          color="#1a2538"
          roughness={0.82}
          metalness={0.18}
          transparent={xray > 0.02}
          opacity={bldgOpacity}
          depthWrite={xray < 0.25}
        />
      </mesh>
      <mesh geometry={tier1Geom}>
        <meshStandardMaterial
          color="#cbd5e1"
          map={facadeTexMid}
          roughness={0.55}
          metalness={0.35}
          transparent={xray > 0.02}
          opacity={bldgOpacity}
          depthWrite={xray < 0.25}
        />
      </mesh>
      <mesh geometry={tier2Geom}>
        <meshStandardMaterial
          color="#e2e8f0"
          map={facadeTexHero}
          roughness={0.38}
          metalness={0.52}
          transparent={xray > 0.02}
          opacity={Math.min(1, bldgOpacity + 0.08)}
          depthWrite={xray < 0.25}
        />
      </mesh>

      {/* Crisp Architectural Wireframe Highlights on Hero Towers */}
      <lineSegments geometry={heroEdgesGeom}>
        <lineBasicMaterial
          color={xray > 0.2 ? "#38bdf8" : "#93c5fd"}
          transparent
          opacity={0.32 + xray * 0.22}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </lineSegments>

      {/* Real OSM Rail Veins */}
      {osmRailGroups.map((rg) => (
        <lineSegments key={rg.color} geometry={rg.geom}>
          <lineBasicMaterial
            color={rg.color}
            transparent
            opacity={0.48 + xray * 0.35}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </lineSegments>
      ))}

      {/* Hero Multi-Level 3D Transit Corridors (Dual-Pass Core + Additive Glow Halo) */}
      {heroCorridors.map((hc) => {
        const isGinzaFocus = frame >= 252 && frame <= 386 && hc.line === "ginza";
        const isSubFocus = frame >= 386 && (hc.line === "fukutoshin" || hc.line === "hanzomon");
        const boost = isGinzaFocus || isSubFocus ? 1.45 : 1.0;
        return (
          <group key={hc.line}>
            <mesh geometry={hc.coreGeom}>
              <meshBasicMaterial color={hc.color} />
            </mesh>
            <mesh geometry={hc.haloGeom}>
              <meshBasicMaterial
                color={hc.color}
                transparent
                opacity={Math.min(0.65, 0.26 * boost)}
                blending={THREE.AdditiveBlending}
                depthWrite={false}
              />
            </mesh>
          </group>
        );
      })}

      {/* Animated Luminous Train Light-Streaks */}
      {trainPulses.map((tp) => (
        <group key={tp.key} position={tp.pos}>
          <mesh>
            <sphereGeometry args={[tp.scale * 0.55, 12, 12]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>
          <mesh>
            <sphereGeometry args={[tp.scale * 1.45, 12, 12]} />
            <meshBasicMaterial
              color={tp.color}
              transparent
              opacity={0.45}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
            />
          </mesh>
        </group>
      ))}
    </>
  );
};

// ---------------------------------------------------------------------------
// Main Composition: Synchronizes 3D Scene + Projected SVG HUD + Broadcast Audio
// ---------------------------------------------------------------------------
export const GeoCityComposition: React.FC = () => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const [gisData, setGisData] = useState<ShibuyaGisData | null>(null);

  useEffect(() => {
    const handle = delayRender("Loading Shibuya GIS dataset");
    fetch(staticFile("data/shibuya-gis.json"))
      .then((r) => r.json())
      .then((json: ShibuyaGisData) => {
        setGisData(json);
        continueRender(handle);
      })
      .catch((err) => {
        console.error("Failed to load shibuya-gis.json:", err);
        continueRender(handle);
      });
  }, []);

  const camState = useMemo(() => computeCameraState(frame), [frame]);

  // Exact deterministic 3D-to-2D landmark projection for crisp SVG leader lines
  const projectedPins: ProjectedPin[] = useMemo(() => {
    if (!gisData) return [];
    const virtualCam = new THREE.PerspectiveCamera(camState.fov, width / height, 1, 2600);
    virtualCam.position.set(...camState.pos);
    virtualCam.lookAt(...camState.look);
    virtualCam.updateMatrixWorld();
    virtualCam.updateProjectionMatrix();

    return gisData.landmarks.map((lm) => {
      const v = new THREE.Vector3(lm.pos[0], lm.pos[1], lm.pos[2]);
      v.project(virtualCam);
      const sx = (v.x * 0.5 + 0.5) * width;
      const sy = (-v.y * 0.5 + 0.5) * height;
      const inFront = v.z >= -1 && v.z <= 1;

      const fadeIn = interpolate(frame, [lm.startFrame, lm.startFrame + 14], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const fadeOut = interpolate(frame, [lm.endFrame - 14, lm.endFrame], [1, 0], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      return {
        id: lm.id,
        title: lm.title,
        tag: lm.tag,
        color: lm.color,
        x: sx,
        y: sy,
        visible: inFront && frame >= lm.startFrame && frame <= lm.endFrame,
        opacity: Math.min(fadeIn, fadeOut),
      };
    });
  }, [gisData, camState, width, height, frame]);

  // Current editorial Act metadata
  const { activeAct, actLabel } = useMemo(() => {
    if (frame < 125) return { activeAct: 1, actLabel: "ACT 01 · THE VERTICAL PARADOX" };
    if (frame < 252) return { activeAct: 2, actLabel: "ACT 02 · THE BITTER VALLEY (GSI DEM)" };
    if (frame < 384) return { activeAct: 3, actLabel: "ACT 03 · 1938 GINZA VIADUCT (+12m)" };
    if (frame < 523) return { activeAct: 4, actLabel: "ACT 04 · SUBTERRANEAN STACK (-35m)" };
    return { activeAct: 5, actLabel: "ACT 05 · FIVE-TIER TRANSIT CITY" };
  }, [frame]);

  return (
    <AbsoluteFill style={{ backgroundColor: "#050912" }}>
      <Audio src={staticFile("audio/geo_doc_master.mp3")} />

      {gisData && (
        <ThreeCanvas
          width={width}
          height={height}
          gl={{ antialias: true, alpha: false, powerPreference: "high-performance" }}
          camera={{ fov: camState.fov, near: 1, far: 2600, position: camState.pos }}
        >
          <ShibuyaWorld data={gisData} frame={frame} />
        </ThreeCanvas>
      )}

      <EditorialHud
        pins={projectedPins}
        subtitles={rawSubtitles as SubtitleCue[]}
        cameraAltitudeM={camState.altFocus}
        activeAct={activeAct}
        actLabel={actLabel}
        buildingCount={gisData?.meta.buildingCount ?? 0}
        realDem={gisData?.meta.realGsiDem ?? false}
      />
    </AbsoluteFill>
  );
};

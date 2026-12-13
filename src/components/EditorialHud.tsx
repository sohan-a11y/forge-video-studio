import React, { useEffect, useState } from "react";
import {
  AbsoluteFill,
  Img,
  continueRender,
  delayRender,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

export interface ProjectedPin {
  id: string;
  title: string;
  tag: string;
  color: string;
  x: number;
  y: number;
  visible: boolean;
  opacity: number;
}

export interface SubtitleWord {
  text: string;
  startFrame: number;
  endFrame: number;
}

export interface SubtitleCue {
  startFrame: number;
  endFrame: number;
  text: string;
  words: SubtitleWord[];
}

export interface EditorialHudProps {
  pins: ProjectedPin[];
  subtitles: SubtitleCue[];
  cameraAltitudeM: number;
  activeAct: number;
  actLabel: string;
  buildingCount: number;
  realDem: boolean;
}

const PHOTO_CARDS = [
  {
    src: "photos/shibuya-crossing.jpg",
    fig: "FIG. 01",
    title: "SHIBUYA SCRAMBLE CROSSING",
    meta: "35.6595°N · +15.2m VALLEY FLOOR",
    accent: "#38BDF8",
    startFrame: 32,
    endFrame: 122,
    side: "left" as const,
  },
  {
    src: "photos/shibuya-ginza.jpg",
    fig: "FIG. 02",
    title: "GINZA LINE 3F PORTAL (1938)",
    meta: "ELEVATED VIADUCT · +12.5m ABOVE STREET",
    accent: "#FF9500",
    startFrame: 268,
    endFrame: 374,
    side: "left" as const,
  },
  {
    src: "photos/shibuya-deep.jpg",
    fig: "FIG. 03",
    title: "FUKUTOSHIN DEEP ATRIUM",
    meta: "TADAO ANDO VAULT · -35.0m B5F",
    accent: "#F97316",
    startFrame: 414,
    endFrame: 516,
    side: "left" as const,
  },
];

const STRATA = [
  { label: "PLATEAU", depth: 36, color: "#64748B" },
  { label: "GINZA 3F", depth: 12.5, color: "#FF9500" },
  { label: "YAMANOTE", depth: 4.8, color: "#84CC16" },
  { label: "STREET", depth: 0, color: "#E2E8F0" },
  { label: "HANZOMON", depth: -22, color: "#A78BFA" },
  { label: "FUKUTOSHIN", depth: -35, color: "#F97316" },
];

export const EditorialHud: React.FC<EditorialHudProps> = ({
  pins,
  subtitles,
  cameraAltitudeM,
  activeAct,
  actLabel,
  buildingCount,
  realDem,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height, durationInFrames } = useVideoConfig();
  const [fontsLoaded, setFontsLoaded] = useState(false);

  useEffect(() => {
    const handle = delayRender("Loading Google Fonts");
    const linkId = "forge-editorial-fonts";
    if (!document.getElementById(linkId)) {
      const link = document.createElement("link");
      link.id = linkId;
      link.rel = "stylesheet";
      link.href =
        "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap";
      document.head.appendChild(link);
    }
    const timer = setTimeout(() => {
      setFontsLoaded(true);
      continueRender(handle);
    }, 1800);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready
        .then(() => {
          clearTimeout(timer);
          setFontsLoaded(true);
          continueRender(handle);
        })
        .catch(() => {
          clearTimeout(timer);
          setFontsLoaded(true);
          continueRender(handle);
        });
    }
    return () => clearTimeout(timer);
  }, []);

  // Opening title animation (frames 4 - 92)
  const titleIn = spring({ frame: frame - 4, fps, config: { damping: 18, stiffness: 120 } });
  const titleOut = interpolate(frame, [74, 96], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const titleOpacity = Math.min(titleIn, titleOut);

  // Credits fade in (frames 612 - 672)
  const creditsOpacity = interpolate(frame, [608, 632], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Active subtitle cue
  const activeCue = subtitles.find((c) => frame >= c.startFrame && frame <= c.endFrame);

  // Vertical elevation gauge needle (maps +40m..-40m -> 0%..100%)
  const clampedAlt = Math.max(-38, Math.min(38, cameraAltitudeM));
  const needlePct = ((40 - clampedAlt) / 80) * 100;

  // Timecode formatted MM:SS:FF
  const sec = Math.floor(frame / fps);
  const rem = frame % fps;
  const tc = `00:${String(sec).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;

  // Progress bar across top
  const progressPct = (frame / Math.max(1, durationInFrames - 1)) * 100;

  return (
    <AbsoluteFill
      style={{
        pointerEvents: "none",
        fontFamily: fontsLoaded ? "'Inter', system-ui, sans-serif" : "system-ui, sans-serif",
      }}
    >
      {/* Subtle cinema top & bottom gradient scrims for crisp readability */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "linear-gradient(180deg, rgba(4,8,16,0.72) 0%, rgba(4,8,16,0.08) 18%, rgba(4,8,16,0.0) 64%, rgba(4,8,16,0.84) 90%, rgba(4,8,16,0.96) 100%)",
        }}
      />

      {/* Top thin progress hairline */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: "100%",
          height: 3,
          background: "rgba(255,255,255,0.08)",
        }}
      >
        <div
          style={{
            width: `${progressPct}%`,
            height: "100%",
            background: "linear-gradient(90deg, #38BDF8 0%, #F59E0B 100%)",
          }}
        />
      </div>

      {/* Top Editorial Telemetry Header */}
      <div
        style={{
          position: "absolute",
          top: 52,
          left: 52,
          right: 52,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          opacity: 1 - creditsOpacity * 0.85,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: 18,
              letterSpacing: "0.14em",
              color: "#94A3B8",
              textTransform: "uppercase",
            }}
          >
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: "50%",
                background: activeAct === 4 ? "#F97316" : "#38BDF8",
                boxShadow: activeAct === 4 ? "0 0 12px #F97316" : "0 0 12px #38BDF8",
              }}
            />
            <span>SHIBUYA · TOKYO · 35.6580°N 139.7016°E</span>
          </div>
          <div
            style={{
              fontFamily: "'Space Grotesk', sans-serif",
              fontSize: 22,
              fontWeight: 600,
              letterSpacing: "0.06em",
              color: "#F8FAFC",
            }}
          >
            {actLabel}
          </div>
        </div>

        <div
          style={{
            textAlign: "right",
            fontFamily: "'JetBrains Mono', monospace",
            fontSize: 16,
            color: "#94A3B8",
            lineHeight: 1.5,
          }}
        >
          <div style={{ color: "#E2E8F0", fontWeight: 600 }}>{tc}</div>
          <div>
            {buildingCount} OSM · {realDem ? "GSI DEM" : "TOPO"}
          </div>
        </div>
      </div>

      {/* 3D-Projected SVG Callout Leader Pins */}
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        style={{
          position: "absolute",
          inset: 0,
          opacity: 1 - creditsOpacity,
        }}
      >
        {pins.map((pin) => {
          if (!pin.visible || pin.opacity <= 0.02) return null;
          // Clamp callout target gently away from extreme margins
          if (pin.x < 90 || pin.x > width - 170 || pin.y < 180 || pin.y > height - 430) {
            return null;
          }
          const dirRight = pin.x < width * 0.56;
          const elbowX = dirRight ? pin.x + 42 : pin.x - 42;
          const elbowY = pin.y - 46;
          const endX = dirRight ? elbowX + 195 : elbowX - 195;
          const textX = dirRight ? elbowX + 8 : endX + 4;

          return (
            <g key={pin.id} opacity={pin.opacity}>
              {/* Outer reticle pulse */}
              <circle
                cx={pin.x}
                cy={pin.y}
                r={12}
                fill="none"
                stroke={pin.color}
                strokeWidth={1.6}
                strokeOpacity={0.55}
              />
              <circle cx={pin.x} cy={pin.y} r={4.5} fill={pin.color} />
              {/* Crisp hairline leader */}
              <polyline
                points={`${pin.x},${pin.y} ${elbowX},${elbowY} ${endX},${elbowY}`}
                fill="none"
                stroke={pin.color}
                strokeWidth={2}
              />
              {/* Label background strip */}
              <rect
                x={dirRight ? elbowX : endX}
                y={elbowY - 48}
                width={235}
                height={44}
                rx={3}
                fill="rgba(6, 11, 22, 0.84)"
                stroke="rgba(255,255,255,0.14)"
                strokeWidth={1}
              />
              <text
                x={textX}
                y={elbowY - 27}
                fill={pin.color}
                fontSize={13}
                fontWeight={700}
                fontFamily="'JetBrains Mono', monospace"
                letterSpacing="0.08em"
              >
                {pin.tag}
              </text>
              <text
                x={textX}
                y={elbowY - 10}
                fill="#F8FAFC"
                fontSize={14}
                fontWeight={600}
                fontFamily="'Space Grotesk', sans-serif"
                letterSpacing="0.03em"
              >
                {pin.title}
              </text>
            </g>
          );
        })}
      </svg>

      {/* Right-Margin Vertical Cross-Section Elevation Gauge */}
      <div
        style={{
          position: "absolute",
          right: 36,
          top: 390,
          height: 620,
          width: 148,
          display: "flex",
          flexDirection: "column",
          opacity: interpolate(frame, [45, 72], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          }) * (1 - creditsOpacity),
        }}
      >
        <div
          style={{
            fontFamily: "'JetBrains Mono', monospace",
            fontSize: 13,
            letterSpacing: "0.12em",
            color: "#94A3B8",
            textAlign: "right",
            marginBottom: 14,
          }}
        >
          VERTICAL SECTION
        </div>

        <div style={{ position: "relative", flex: 1 }}>
          {/* Vertical axis line */}
          <div
            style={{
              position: "absolute",
              right: 8,
              top: 0,
              bottom: 0,
              width: 2,
              background:
                "linear-gradient(180deg, rgba(148,163,184,0.4) 0%, rgba(255,149,0,0.6) 35%, rgba(226,232,240,0.8) 50%, rgba(167,139,250,0.7) 78%, rgba(249,115,22,0.85) 100%)",
            }}
          />

          {/* Strata ticks */}
          {STRATA.map((st) => {
            const pct = ((40 - st.depth) / 80) * 100;
            const isNear = Math.abs(clampedAlt - st.depth) < 9;
            return (
              <div
                key={st.label}
                style={{
                  position: "absolute",
                  top: `${pct}%`,
                  right: 0,
                  transform: "translateY(-50%)",
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <div
                  style={{
                    fontFamily: "'JetBrains Mono', monospace",
                    fontSize: isNear ? 14 : 12,
                    fontWeight: isNear ? 700 : 500,
                    color: isNear ? st.color : "rgba(203,213,225,0.68)",
                    textAlign: "right",
                    background: isNear ? "rgba(6,11,22,0.82)" : "transparent",
                    padding: isNear ? "3px 7px" : "0px",
                    borderRadius: 3,
                    whiteSpace: "nowrap",
                  }}
                >
                  {st.label} {st.depth > 0 ? `+${st.depth}m` : `${st.depth}m`}
                </div>
                <div
                  style={{
                    width: isNear ? 14 : 8,
                    height: isNear ? 3 : 2,
                    background: st.color,
                  }}
                />
              </div>
            );
          })}

          {/* Live animated elevation focus indicator */}
          <div
            style={{
              position: "absolute",
              top: `${needlePct}%`,
              right: 1,
              transform: "translateY(-50%)",
              width: 16,
              height: 16,
              borderRadius: "50%",
              border: "2.5px solid #FFFFFF",
              background: clampedAlt < -5 ? "#F97316" : "#38BDF8",
              boxShadow: "0 0 14px rgba(56,189,248,0.85)",
            }}
          />
        </div>
      </div>

      {/* Spring-Animated Documentary Editorial Photo Cards */}
      {PHOTO_CARDS.map((card) => {
        if (frame < card.startFrame || frame > card.endFrame + 16) return null;
        const enter = spring({
          frame: frame - card.startFrame,
          fps,
          config: { damping: 17, stiffness: 115 },
        });
        const exit = interpolate(frame, [card.endFrame - 10, card.endFrame + 12], [1, 0], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        });
        const op = Math.min(enter, exit);
        const slideX = interpolate(enter, [0, 1], [-48, 0]);
        const kenBurns = interpolate(frame, [card.startFrame, card.endFrame], [1.0, 1.09], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        });

        return (
          <div
            key={card.fig}
            style={{
              position: "absolute",
              left: 52,
              top: 215,
              width: 470,
              opacity: op,
              transform: `translateX(${slideX}px)`,
              background: "rgba(8, 13, 24, 0.92)",
              border: "1px solid rgba(255,255,255,0.16)",
              borderTop: `3px solid ${card.accent}`,
              boxShadow: "0 24px 60px rgba(0,0,0,0.65)",
              overflow: "hidden",
            }}
          >
            <div style={{ width: "100%", height: 264, overflow: "hidden", position: "relative" }}>
              <Img
                src={staticFile(card.src)}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  transform: `scale(${kenBurns})`,
                }}
              />
              <div
                style={{
                  position: "absolute",
                  top: 12,
                  left: 12,
                  background: "rgba(6,11,22,0.82)",
                  padding: "4px 10px",
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: 13,
                  fontWeight: 700,
                  color: card.accent,
                  letterSpacing: "0.1em",
                }}
              >
                {card.fig}
              </div>
            </div>
            <div style={{ padding: "14px 18px 16px" }}>
              <div
                style={{
                  fontFamily: "'Space Grotesk', sans-serif",
                  fontSize: 20,
                  fontWeight: 700,
                  color: "#F8FAFC",
                  letterSpacing: "0.03em",
                }}
              >
                {card.title}
              </div>
              <div
                style={{
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: 13,
                  color: "#94A3B8",
                  marginTop: 4,
                  letterSpacing: "0.06em",
                }}
              >
                {card.meta}
              </div>
            </div>
          </div>
        );
      })}

      {/* Act 1 Opening Documentary Title Plate */}
      {titleOpacity > 0.01 && (
        <div
          style={{
            position: "absolute",
            left: 52,
            right: 52,
            top: 560,
            opacity: titleOpacity,
            transform: `translateY(${interpolate(titleIn, [0, 1], [28, 0])}px)`,
          }}
        >
          <div
            style={{
              display: "inline-block",
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: 18,
              letterSpacing: "0.22em",
              color: "#F59E0B",
              marginBottom: 14,
              textTransform: "uppercase",
            }}
          >
            ARCHITECTURAL GEOGRAPHY · TOKYO
          </div>
          <div
            style={{
              fontFamily: "'Space Grotesk', sans-serif",
              fontSize: 82,
              fontWeight: 700,
              lineHeight: 0.96,
              color: "#FFFFFF",
              letterSpacing: "-0.02em",
              textShadow: "0 12px 42px rgba(0,0,0,0.85)",
            }}
          >
            THE UPSIDE-DOWN
            <br />
            SUBWAY
          </div>
          <div
            style={{
              width: 112,
              height: 4,
              background: "#F59E0B",
              marginTop: 22,
            }}
          />
        </div>
      )}

      {/* Word-Synced Editorial Documentary Captions (Bottom Third) */}
      {activeCue && creditsOpacity < 0.4 && (
        <div
          style={{
            position: "absolute",
            left: 64,
            right: 64,
            bottom: 185,
            display: "flex",
            justifyContent: "center",
            opacity: 1 - creditsOpacity * 2,
          }}
        >
          <div
            style={{
              maxWidth: 920,
              textAlign: "center",
              fontFamily: "'Space Grotesk', sans-serif",
              fontSize: 44,
              fontWeight: 700,
              lineHeight: 1.24,
              letterSpacing: "-0.01em",
              textShadow:
                "0 4px 18px rgba(0,0,0,0.95), 0 1px 4px rgba(0,0,0,0.95)",
            }}
          >
            {activeCue.words.map((w, idx) => {
              const isSpoken = frame >= w.startFrame;
              const isCurrent = frame >= w.startFrame && frame <= w.endFrame + 2;
              return (
                <span
                  key={`${w.text}-${idx}`}
                  style={{
                    color: isCurrent ? "#FBBF24" : isSpoken ? "#FFFFFF" : "rgba(226,232,240,0.58)",
                    marginRight: 11,
                    display: "inline-block",
                    transform: isCurrent ? "scale(1.04)" : "scale(1)",
                  }}
                >
                  {w.text}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Act 6 Clean Documentary End Credits Card */}
      {creditsOpacity > 0.01 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: `rgba(4, 8, 16, ${0.84 * creditsOpacity})`,
            opacity: creditsOpacity,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            padding: "0 96px",
          }}
        >
          <div
            style={{
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: 18,
              letterSpacing: "0.24em",
              color: "#F59E0B",
              marginBottom: 18,
            }}
          >
            SHIBUYA · VERTICAL TRANSIT ARCHIVE
          </div>
          <div
            style={{
              fontFamily: "'Space Grotesk', sans-serif",
              fontSize: 54,
              fontWeight: 700,
              color: "#FFFFFF",
              marginBottom: 42,
              lineHeight: 1.08,
            }}
          >
            Data & Production Credits
          </div>
          {[
            ["3D Buildings & Rail", "OpenStreetMap (ODbL)"],
            ["Valley Elevation Terrain", "GSI Japan Digital Elevation Model"],
            ["Archival Photography", "Wikimedia Commons (CC)"],
            ["3D Engine & Compositing", "Three.js + Remotion"],
            ["Narration & Score", "Neural TTS + Procedural Audio"],
          ].map(([role, source]) => (
            <div
              key={role}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "baseline",
                borderBottom: "1px solid rgba(148,163,184,0.22)",
                padding: "18px 0",
              }}
            >
              <span
                style={{
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: 20,
                  color: "#94A3B8",
                }}
              >
                {role}
              </span>
              <span
                style={{
                  fontFamily: "'Space Grotesk', sans-serif",
                  fontSize: 24,
                  fontWeight: 600,
                  color: "#F8FAFC",
                }}
              >
                {source}
              </span>
            </div>
          ))}
        </div>
      )}
    </AbsoluteFill>
  );
};

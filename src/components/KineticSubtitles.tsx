import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { CaptionCue } from "../types/timeline";

interface KineticSubtitlesProps {
  cues: CaptionCue[];
  accentColor?: string;
  bottomOffset?: number;
}

export const KineticSubtitles: React.FC<KineticSubtitlesProps> = ({
  cues,
  accentColor = "#38bdf8",
  bottomOffset = 200,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const active = cues.find((c) => frame >= c.startFrame && frame < c.endFrame);
  if (!active) return null;

  const enter = spring({
    frame: frame - active.startFrame,
    fps,
    config: { damping: 18, stiffness: 220, mass: 0.7 },
  });

  const fadeOut = interpolate(
    frame,
    [active.endFrame - 5, active.endFrame],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );

  const words = active.text.split(" ");

  return (
    <div
      style={{
        position: "absolute",
        left: 56,
        right: 56,
        bottom: bottomOffset,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
        opacity: enter * fadeOut,
        transform: `translateY(${(1 - enter) * 18}px)`,
      }}
    >
      <div
        style={{
          background: "rgba(8, 12, 22, 0.84)",
          border: "1.5px solid rgba(255, 255, 255, 0.16)",
          borderRadius: 20,
          padding: "18px 28px",
          maxWidth: 940,
          textAlign: "center",
          boxShadow: "0 20px 48px rgba(0,0,0,0.6)",
        }}
      >
        <p
          style={{
            margin: 0,
            fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
            fontSize: 40,
            fontWeight: 800,
            lineHeight: 1.3,
            letterSpacing: "-0.015em",
            color: "#f8fafc",
          }}
        >
          {words.map((word, idx) => {
            const clean = word.replace(/[^a-zA-Z0-9-]/g, "").toLowerCase();
            const isHighlight =
              active.highlightWord &&
              clean === active.highlightWord.toLowerCase();
            return (
              <span
                key={idx}
                style={{
                  color: isHighlight ? accentColor : "#f8fafc",
                  marginRight: 11,
                  display: "inline-block",
                }}
              >
                {word}
              </span>
            );
          })}
        </p>
      </div>
    </div>
  );
};

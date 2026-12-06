import React from "react";
import {
  AbsoluteFill,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { THEME } from "../theme";
import europe1914 from "./europe1914.json";

interface PhotoBeat {
  src: string;
  startSec: number;
  endSec: number;
  zoomFrom: number;
  zoomTo: number;
}

const PHOTO_BEATS: PhotoBeat[] = [
  { src: "assets/hitler_ch1/munich_1913.jpg", startSec: 0, endSec: 3.6, zoomFrom: 1.04, zoomTo: 1.14 },
  { src: "assets/hitler_ch1/ww1_trenches.jpg", startSec: 3.6, endSec: 7.5, zoomFrom: 1.14, zoomTo: 1.04 },
  { src: "assets/hitler_ch1/braunau_1889.jpg", startSec: 11.5, endSec: 15.5, zoomFrom: 1.04, zoomTo: 1.14 },
  { src: "assets/hitler_ch1/vienna_1900.jpg", startSec: 19.5, endSec: 25.0, zoomFrom: 1.03, zoomTo: 1.15 },
  { src: "assets/hitler_ch1/munich_1913.jpg", startSec: 29.0, endSec: 34.0, zoomFrom: 1.12, zoomTo: 1.03 },
  { src: "assets/hitler_ch1/ww1_trenches.jpg", startSec: 37.5, endSec: 41.0, zoomFrom: 1.04, zoomTo: 1.16 },
  { src: "assets/hitler_ch1/ww1_hospital.jpg", startSec: 41.0, endSec: 45.5, zoomFrom: 1.12, zoomTo: 1.04 },
  { src: "assets/hitler_ch1/armistice_1918.jpg", startSec: 45.5, endSec: 50.5, zoomFrom: 1.03, zoomTo: 1.14 },
];

const labelOpacity = (sec: number, start: number, end: number) =>
  interpolate(sec, [start, start + 0.5, end - 0.5, end], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

export const GeoMapScene: React.FC<{ isVertical?: boolean }> = ({ isVertical = false }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const sec = frame / fps;

  const activePhoto = PHOTO_BEATS.find((b) => sec >= b.startSec && sec < b.endSec);

  // GeoJSON Map camera pan & zoom
  const baseScale = isVertical ? 2.1 : 1.0;
  const camScale =
    baseScale *
    interpolate(
      sec,
      [7.5, 11.5, 15.5, 19.5, 25.0, 29.0, 34.0, 37.5, 50.5, 60.8],
      [1.75, 1.85, 1.75, 1.85, 1.8, 1.9, 1.6, 1.7, 1.3, 1.42],
      { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
    );

  const camX = interpolate(
    sec,
    [7.5, 15.5, 25.0, 34.0, 50.5, 60.8],
    [-190, -280, -130, 160, -40, -60],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );

  const camY = interpolate(
    sec,
    [7.5, 15.5, 25.0, 34.0, 50.5, 60.8],
    [-70, -80, -65, -20, -30, -20],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );

  const routeVienna = interpolate(sec, [15.5, 19.0], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const routeMunich = interpolate(sec, [25.0, 28.5], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const routeFront = interpolate(sec, [34.0, 37.0], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const { braunau, vienna, munich, westernFront } = europe1914.cities;
  const pulse = 1 + 0.25 * Math.sin(frame * 0.22);

  // Only label the current location, fading out after use
  const braunauOp = labelOpacity(sec, 7.5, 11.5);
  const viennaOp = labelOpacity(sec, 15.5, 19.5);
  const munichOp = labelOpacity(sec, 25.0, 29.0);
  const frontOp = labelOpacity(sec, 34.0, 37.5);
  const germanyOp = labelOpacity(sec, 50.5, 60.8);

  const stampProgress = spring({
    frame: Math.max(0, Math.round((sec - 21.8) * fps)),
    fps,
    config: { damping: 12, stiffness: 180 },
  });
  const showRejection = sec >= 21.8 && sec < 25.0;
  const showIronCross = sec >= 38.2 && sec < 41.0;
  const showArmistice = sec >= 46.5 && sec < 50.5;

  return (
    <AbsoluteFill style={{ backgroundColor: "#0B0E14", overflow: "hidden" }}>
      {activePhoto ? (
        <AbsoluteFill>
          <Img
            src={staticFile(activePhoto.src)}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              transform: `scale(${interpolate(
                sec,
                [activePhoto.startSec, activePhoto.endSec],
                [activePhoto.zoomFrom, activePhoto.zoomTo],
                { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
              )})`,
              filter: "sepia(0.32) contrast(1.12) brightness(0.76)",
            }}
          />
        </AbsoluteFill>
      ) : (
        <div
          style={{
            width: "100%",
            height: "100%",
            transform: `scale(${camScale}) translate(${camX}px, ${camY}px)`,
            transformOrigin: "center center",
          }}
        >
          <svg viewBox="0 0 1920 1080" style={{ width: "100%", height: "100%" }}>
            <rect width="1920" height="1080" fill="#0B0E14" />
            {europe1914.countries.map((c, idx) => {
              const isGermany = c.name === "Germany";
              const isAustria = c.name === "Austria-Hungary";
              return (
                <path
                  key={`${c.name}-${idx}`}
                  d={c.d}
                  fill={
                    isGermany
                      ? sec >= 47.0
                        ? "rgba(135, 24, 38, 0.45)"
                        : "#1F2836"
                      : isAustria
                        ? "#1A222E"
                        : "#121720"
                  }
                  stroke={
                    isGermany || isAustria
                      ? "rgba(245, 183, 0, 0.48)"
                      : "rgba(255, 255, 255, 0.14)"
                  }
                  strokeWidth={isGermany || isAustria ? 2.2 : 1.1}
                />
              );
            })}

            {/* Route Lines */}
            <line
              x1={braunau[0]}
              y1={braunau[1]}
              x2={braunau[0] + (vienna[0] - braunau[0]) * routeVienna}
              y2={braunau[1] + (vienna[1] - braunau[1]) * routeVienna}
              stroke={THEME.colors.amber}
              strokeWidth="3.5"
              strokeDasharray="7 5"
            />
            <line
              x1={vienna[0]}
              y1={vienna[1]}
              x2={vienna[0] + (munich[0] - vienna[0]) * routeMunich}
              y2={vienna[1] + (munich[1] - vienna[1]) * routeMunich}
              stroke={THEME.colors.amber}
              strokeWidth="3.5"
              strokeDasharray="7 5"
            />
            <line
              x1={munich[0]}
              y1={munich[1]}
              x2={munich[0] + (westernFront[0] - munich[0]) * routeFront}
              y2={munich[1] + (westernFront[1] - munich[1]) * routeFront}
              stroke={THEME.colors.crimson}
              strokeWidth="4.5"
            />

            {/* Active-Only Fading Location Labels */}
            {braunauOp > 0 && (
              <g opacity={braunauOp}>
                <circle cx={braunau[0]} cy={braunau[1]} r={9 * pulse} fill="rgba(245,183,0,0.3)" />
                <circle cx={braunau[0]} cy={braunau[1]} r="5" fill={THEME.colors.amber} />
                <text x={braunau[0] + 12} y={braunau[1] - 10} fill="#F4F6FA" fontSize="18" fontWeight="800">
                  BRAUNAU AM INN (1889)
                </text>
              </g>
            )}

            {viennaOp > 0 && (
              <g opacity={viennaOp}>
                <circle cx={vienna[0]} cy={vienna[1]} r={9 * pulse} fill="rgba(245,183,0,0.3)" />
                <circle cx={vienna[0]} cy={vienna[1]} r="5" fill={THEME.colors.amber} />
                <text x={vienna[0] + 12} y={vienna[1] - 10} fill="#F4F6FA" fontSize="18" fontWeight="800">
                  VIENNA (1907–1908)
                </text>
              </g>
            )}

            {munichOp > 0 && (
              <g opacity={munichOp}>
                <circle cx={munich[0]} cy={munich[1]} r={9 * pulse} fill="rgba(245,183,0,0.3)" />
                <circle cx={munich[0]} cy={munich[1]} r="5" fill={THEME.colors.amber} />
                <text x={munich[0] - 135} y={munich[1] - 12} fill="#F4F6FA" fontSize="18" fontWeight="800">
                  MUNICH (1913)
                </text>
              </g>
            )}

            {frontOp > 0 && (
              <g opacity={frontOp}>
                <circle cx={westernFront[0]} cy={westernFront[1]} r={11 * pulse} fill="rgba(255,46,76,0.35)" />
                <circle cx={westernFront[0]} cy={westernFront[1]} r="6" fill={THEME.colors.crimson} />
                <text x={westernFront[0] - 110} y={westernFront[1] - 14} fill={THEME.colors.crimson} fontSize="20" fontWeight="900">
                  WESTERN FRONT (1914)
                </text>
              </g>
            )}

            {germanyOp > 0 && (
              <text
                x={1080}
                y={355}
                opacity={germanyOp}
                fill="rgba(244,246,250,0.65)"
                fontSize="28"
                fontWeight="900"
                letterSpacing="6"
              >
                GERMAN EMPIRE
              </text>
            )}
          </svg>
        </div>
      )}

      {/* Archival Callouts */}
      {showRejection && (
        <div
          style={{
            position: "absolute",
            top: isVertical ? 300 : 210,
            left: "50%",
            transform: `translateX(-50%) scale(${stampProgress}) rotate(-2deg)`,
            backgroundColor: "rgba(11, 14, 20, 0.92)",
            border: `2px solid ${THEME.colors.crimson}`,
            padding: isVertical ? "20px 28px" : "24px 36px",
            borderRadius: 14,
            textAlign: "center",
            boxShadow: "0 20px 60px rgba(0,0,0,0.8)",
          }}
        >
          <div style={{ fontFamily: THEME.fonts.mono, fontSize: 18, color: THEME.colors.muted, letterSpacing: 2 }}>
            VIENNA ACADEMY OF FINE ARTS
          </div>
          <div style={{ fontFamily: THEME.fonts.display, fontSize: isVertical ? 36 : 44, fontWeight: 900, color: THEME.colors.crimson, marginTop: 6 }}>
            REJECTED (1907 &amp; 1908)
          </div>
        </div>
      )}

      {showIronCross && (
        <div
          style={{
            position: "absolute",
            top: isVertical ? 300 : 210,
            left: "50%",
            transform: "translateX(-50%)",
            backgroundColor: "rgba(11, 14, 20, 0.92)",
            border: `2px solid ${THEME.colors.amber}`,
            padding: isVertical ? "18px 26px" : "22px 34px",
            borderRadius: 14,
            textAlign: "center",
            boxShadow: "0 20px 60px rgba(0,0,0,0.8)",
          }}
        >
          <div style={{ fontFamily: THEME.fonts.mono, fontSize: 18, color: THEME.colors.amber, letterSpacing: 2 }}>
            BAVARIAN REGIMENT
          </div>
          <div style={{ fontFamily: THEME.fonts.display, fontSize: isVertical ? 34 : 42, fontWeight: 900, color: THEME.colors.text, marginTop: 6 }}>
            IRON CROSS // 1914–1918
          </div>
        </div>
      )}

      {showArmistice && (
        <div
          style={{
            position: "absolute",
            top: isVertical ? 300 : 210,
            left: "50%",
            transform: "translateX(-50%)",
            backgroundColor: "rgba(11, 14, 20, 0.92)",
            border: `2px solid ${THEME.colors.crimson}`,
            padding: isVertical ? "20px 28px" : "24px 44px",
            borderRadius: 14,
            textAlign: "center",
            boxShadow: "0 20px 60px rgba(0,0,0,0.85)",
          }}
        >
          <div style={{ fontFamily: THEME.fonts.display, fontSize: isVertical ? 38 : 48, fontWeight: 900, color: THEME.colors.text }}>
            Armistice, Nov 11, 1918
          </div>
        </div>
      )}

      {/* Vignette & readability scrim */}
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(circle at 50% 45%, rgba(7,9,13,0.08) 0%, rgba(7,9,13,0.78) 100%), linear-gradient(180deg, rgba(7,9,13,0.55) 0%, rgba(7,9,13,0.05) 30%, rgba(7,9,13,0.2) 65%, rgba(7,9,13,0.88) 100%)",
          pointerEvents: "none",
        }}
      />
    </AbsoluteFill>
  );
};

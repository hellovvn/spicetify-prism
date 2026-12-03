// Prism's icons drawn in React for use ON the page: the page header's Prism
// star (PrismIcon, the same star as the Spotify header icon,
// src/assets/prism.svg) and the big scanning icon (ScanningPrism: the star in
// a filling rainbow ring). Animations are in src/ui/styles.ts.

import React from "react";
import { svgImage } from "./svgImage";

// ----- The big scanning icon (mockup "D, glow + progress ring", developer's
// pick 2026-11-26) -----
// The Prism star (same shape and rainbow as the header icon) breathing over a
// soft glow, inside a pastel rainbow ring that fills up as the scan goes
// (`progress` 0..1). Before the song count is known (progress null) a short
// arc circles round the ring instead. The star itself never turns.
// 120x120 picture, centre 60,60. Animations in styles.ts (.prism-scan-*).
const SCAN_FILL = "prism-scan-fill"; // the ring's gradient id (one scan screen at a time)
const RING_R = 46;
const RING_LENGTH = 2 * Math.PI * RING_R;

// Each moving part is its own HTML layer the size of the whole icon (an <img>
// of a still SVG, or a box holding one SVG circle) or a round <i> (the
// sparkles): a running CSS animation on an SVG shape makes Chrome redo the
// style and layout of the WHOLE Spotify window every frame (measured over CDP
// 2026-12-02), and Chrome restyles everything inside a moving element every
// frame, so moving parts hold as little as possible. The layers share the
// 120x120 grid, so the picture is the same as the old single SVG.
const SPARKLES = [
  { cx: 88, cy: 30, r: 1.6, colour: "#ffe2a8", delay: "0s" },
  { cx: 30, cy: 90, r: 1.4, colour: "#a9cdff", delay: "-0.9s" },
];
const pct = (units: number) => `${(units / 120) * 100}%`;

export function ScanningPrism({ size = 132, progress = null }: { size?: number; progress?: number | null }) {
  const known = progress !== null && Number.isFinite(progress);
  const share = known ? Math.min(1, Math.max(0, progress as number)) : 0.2;
  const layer = (children: React.ReactNode) => (
    <svg width={size} height={size} viewBox="0 0 120 120" fill="none">
      {children}
    </svg>
  );
  return (
    <div className="prism-scan" style={{ width: size, height: size }} aria-hidden="true" data-prism="scanning-prism">
      <img className="prism-scan-layer prism-scan-glow" src={SCAN_GLOW_PICTURE} alt="" />
      {/* The ring: a faint track (with the ring's gradient: ids are page-wide,
          so the moving arc's layer can use it), then the rainbow part (starts
          at the top, clockwise). */}
      <div className="prism-scan-layer">
        {layer(
          <>
            <defs>
              <linearGradient id={SCAN_FILL} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#ffb8d9" />
                <stop offset="0.35" stopColor="#ffe2a8" />
                <stop offset="0.6" stopColor="#a8ecc9" />
                <stop offset="0.8" stopColor="#a9cdff" />
                <stop offset="1" stopColor="#d5c2ff" />
              </linearGradient>
            </defs>
            <circle cx={60} cy={60} r={RING_R} stroke="#ffffff" strokeOpacity={0.14} strokeWidth={3} />
          </>
        )}
      </div>
      <div className={known ? "prism-scan-layer" : "prism-scan-layer prism-scan-waiting"}>
        {layer(
          <circle
            className="prism-scan-ring"
            data-prism="scan-ring"
            cx={60}
            cy={60}
            r={RING_R}
            stroke={`url(#${SCAN_FILL})`}
            strokeWidth={3}
            strokeLinecap="round"
            transform="rotate(-90 60 60)"
            strokeDasharray={RING_LENGTH.toFixed(1)}
            strokeDashoffset={(RING_LENGTH * (1 - share)).toFixed(1)}
            // A round cap still shows a dot at 0%: hide the arc until there's some.
            strokeOpacity={share > 0 ? 1 : 0}
          />
        )}
      </div>
      {/* The header's 24x24 star, scaled to 52px in the middle, with its white glint. */}
      <img className="prism-scan-layer prism-scan-star" src={SCAN_STAR_PICTURE} alt="" />
      {SPARKLES.map((spark, i) => (
        <i
          key={i}
          className="prism-scan-sparkle"
          style={{
            left: pct(spark.cx - spark.r),
            top: pct(spark.cy - spark.r),
            width: pct(spark.r * 2),
            height: pct(spark.r * 2),
            background: spark.colour,
            animationDelay: spark.delay,
          }}
        />
      ))}
    </div>
  );
}

// The page header's icon: the Prism star (mockup "E", developer's pick
// 2026-11-25), the same 4-point star filled with the pastel rainbow as the
// Spotify header icon (src/assets/prism.svg) and the app's .prism-star-icon,
// with a white glint and three little sparkles round it that twinkle one
// after another (animation in styles.ts, .prism-head-sparkle).
// SPEED (2026-12-02): the sparkles are HTML <i>s laid over the SVG, not SVG
// shapes. A running animation on an SVG shape made Chrome redo style + layout
// of the whole window every frame (Prism page: ~100 layouts/s, main thread
// ~99% busy; ~45% without). HTML transform/opacity runs on the graphics card.
const FILL = "prism-head-fill"; // the gradient's id (only one header on the page)
const STAR = "M12 2.5C12.8 8.6 15.4 11.2 21.5 12 15.4 12.8 12.8 15.4 12 21.5 11.2 15.4 8.6 12.8 2.5 12 8.6 11.2 11.2 8.6 12 2.5Z";

// The scanning icon's moving pictures, as still SVGs for an <img> (see
// svgImage.ts), in the icon's 120x120 grid.
const RAINBOW_STOPS =
  '<stop offset="0" stop-color="#ffb8d9"/><stop offset="0.35" stop-color="#ffe2a8"/>' +
  '<stop offset="0.6" stop-color="#a8ecc9"/><stop offset="0.8" stop-color="#a9cdff"/><stop offset="1" stop-color="#d5c2ff"/>';
const SCAN_GLOW_PICTURE = svgImage(
  "0 0 120 120",
  '<defs><radialGradient id="g"><stop offset="0" stop-color="#ffffff" stop-opacity="0.55"/>' +
    '<stop offset="0.5" stop-color="#d5c2ff" stop-opacity="0.25"/><stop offset="1" stop-color="#d5c2ff" stop-opacity="0"/></radialGradient></defs>' +
    '<circle cx="60" cy="60" r="34" fill="url(#g)"/>'
);
// The fill runs corner to corner of the STAR's box (objectBoundingBox), as before.
const SCAN_STAR_PICTURE = svgImage(
  "0 0 120 120",
  `<defs><linearGradient id="f" x1="0" y1="0" x2="1" y2="1">${RAINBOW_STOPS}</linearGradient></defs>` +
    '<g transform="translate(34 34) scale(2.1667)">' +
    `<path d="${STAR}" fill="url(#f)"/>` +
    '<path d="M12 5.8C12.5 9.4 14.2 11.2 17.6 12" fill="none" stroke="#ffffff" stroke-opacity="0.65" stroke-width="0.7" stroke-linecap="round"/>' +
    "</g>"
);
export function PrismIcon({ size = 36 }: { size?: number }) {
  return (
    <span className="prism-head-icon" style={{ width: size, height: size }}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        strokeLinejoin="round"
        strokeLinecap="round"
        aria-hidden="true"
        data-prism="header-icon"
        style={{ overflow: "visible" }}
      >
        <defs>
          {/* Pink -> butter -> mint -> sky -> lavender, corner to corner. */}
          <linearGradient id={FILL} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ffb8d9" />
            <stop offset="0.35" stopColor="#ffe2a8" />
            <stop offset="0.6" stopColor="#a8ecc9" />
            <stop offset="0.8" stopColor="#a9cdff" />
            <stop offset="1" stopColor="#d5c2ff" />
          </linearGradient>
        </defs>
        {/* The rainbow star, then a soft white glint along its upper right edge. */}
        <path d={STAR} fill={`url(#${FILL})`} />
        <path d="M12 5.8C12.5 9.4 14.2 11.2 17.6 12" stroke="#ffffff" strokeOpacity={0.65} strokeWidth={0.7} />
      </svg>
      {/* Sparkles (HTML, see SPEED): a butter plus (top right), a sky dot
          (bottom left), a pink dot (bottom right), placed in the SVG's 24-unit grid. */}
      <span className="prism-head-sparkles" aria-hidden="true">
        <i className="prism-head-sparkle is-plus" />
        <i className="prism-head-sparkle is-sky" />
        <i className="prism-head-sparkle is-pink" />
      </span>
    </span>
  );
}

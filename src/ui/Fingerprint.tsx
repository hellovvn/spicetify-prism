// "Prism fingerprint": a little artwork made from a playlist's genre mix, for
// the stats page. Each genre is a see-through glass bubble in its colour; a
// genre that more of the playlist has gets a bigger bubble. The same mix
// always draws the same picture, so every playlist has its own.
//
// Each bubble looks like a soap bubble in its genre's tag colour (mockup
// "C3", developer's pick): see-through colour that gets stronger towards the
// edge, a soft glow in that colour, a faint white rim, a bright reflection at
// the top left and a small one at the bottom right. Bubbles float and
// wobble gently, and each one can be POPPED (click, or Enter/Space when
// focused): like a real bubble it vanishes in a flash and sprays tiny
// droplets (its colour and white) that fly out and fall, then it floats back
// in after a few seconds.
// Animations are in styles.ts (.prism-bubble...). Float and wobble move an
// empty box with the bubble as its background, never SVG shapes (see the
// note above `bubbles`).

import React from "react";
import type { ChartRow } from "../stats/playlistStats";
import { tagColour } from "./tagLabels";
import { bubbleSpots, SPOTS } from "./bubbleSpots";
import { TipWrap } from "./TipWrap";
import { svgImage, num } from "./svgImage";

// How long a popped bubble stays gone, and how long the pop itself takes.
export const RETURN_AFTER_MS = 3000;
const POP_MS = 380; // the flash takes 140 ms; the droplets keep flying a bit longer

// The droplet spray: 16 droplets around the bubble's edge. Fixed values (the
// same every time, no random numbers): droplet k sits at angle k/16 of a
// turn, with sizes and distances cycling so it doesn't look too regular.
const DROPS = Array.from({ length: 16 }, (_, k) => ({
  turn: k / 16 + (k % 2) * 0.015,
  size: 0.7 + (k % 3) * 0.35, // radius in picture units
  reach: 0.45 + (k % 4) * 0.12, // how far it flies, as a share of the bubble radius
  white: k % 3 === 0, // every third droplet is white, the rest the genre colour
  delay: (k % 4) * 25, // ms
}));

// The glow reaches 1.3 x the bubble's radius; it's also the click area.
const GLOW = 1.3;
// Room round the glow for the focus edge's stroke (1.2 wide), in grid units.
const FOCUS_ROOM = 1;

// One bubble as a still SVG picture (a CSS background), cut to the glow circle
// plus FOCUS_ROOM. The look (mockup "C3"): see-through genre colour that gets
// stronger towards the edge, a soft glow in that colour, a faint white rim, a
// bright reflection top left and a small one bottom right. `focused` = the
// keyboard-focus look: white edges on the glow, body and rim.
export function bubblePicture(spot: { x: number; y: number; r: number }, colour: string, focused: boolean): string {
  const { x, y, r } = spot;
  const half = r * GLOW + FOCUS_ROOM;
  const edge = focused ? ` stroke="#ffffff" stroke-opacity="1" stroke-width="1.2"` : "";
  const c = (cx: number, cy: number, radius: number, rest: string) =>
    `<circle cx="${num(cx)}" cy="${num(cy)}" r="${num(radius)}" ${rest}/>`;
  const e = (cx: number, cy: number, rx: number, ry: number, rest: string) =>
    `<ellipse cx="${num(cx)}" cy="${num(cy)}" rx="${num(rx)}" ry="${num(ry)}" ${rest}/>`;
  return svgImage(
    `${num(x - half)} ${num(y - half)} ${num(2 * half)} ${num(2 * half)}`,
    "<defs>" +
      // The body: see-through in the middle, the full genre colour at the edge.
      `<radialGradient id="b" cx="45%" cy="40%" r="65%"><stop offset="0" stop-color="${colour}" stop-opacity="0.25"/>` +
      `<stop offset="0.85" stop-color="${colour}" stop-opacity="0.67"/><stop offset="1" stop-color="${colour}" stop-opacity="1"/></radialGradient>` +
      // The glow: the genre colour fading out just beyond the edge.
      `<radialGradient id="g"><stop offset="0.7" stop-color="${colour}" stop-opacity="0.5"/><stop offset="1" stop-color="${colour}" stop-opacity="0"/></radialGradient>` +
      // A reflection: bright white fading to nothing.
      `<radialGradient id="s"><stop offset="0" stop-color="#ffffff" stop-opacity="0.9"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>` +
      "</defs>" +
      c(x, y, r * GLOW, `fill="url(#g)"${edge}`) +
      c(x, y, r, `fill="url(#b)"${edge}`) +
      c(x, y, r - 0.4, focused ? `fill="none"${edge}` : `fill="none" stroke="#ffffff" stroke-opacity="0.33" stroke-width="0.8"`) +
      e(x - r * 0.36, y - r * 0.48, r * 0.44, r * 0.28, `fill="url(#s)"`) +
      e(x + r * 0.36, y + r * 0.56, r * 0.2, r * 0.12, `fill="url(#s)" opacity="0.6"`)
  );
}


type BubbleState = "here" | "popping" | "gone" | "back";

export function Fingerprint({
  rows,
  size = 96,
  colourOf = tagColour,
}: {
  rows: ChartRow[];
  size?: number;
  // The page's colour for each genre, so bubbles match its bars and chips.
  colourOf?: (name: string) => string;
}) {
  // Which bubbles are popped. Keyed by genre name, so it doesn't mix up
  // bubbles if the rows change.
  const [states, setStates] = React.useState<Record<string, BubbleState>>({});
  // Timers still waiting; cleared if the page closes first, so nothing tries
  // to update a fingerprint that's gone.
  const timers = React.useRef<number[]>([]);
  React.useEffect(() => () => timers.current.forEach((t) => clearTimeout(t)), []);

  const set = (name: string, state: BubbleState) => setStates((previous) => ({ ...previous, [name]: state }));
  const later = (ms: number, run: () => void) => timers.current.push(window.setTimeout(run, ms));

  function pop(name: string) {
    if ((states[name] ?? "here") !== "here") return; // already popping or gone
    set(name, "popping"); // swell + burst
    later(POP_MS, () => set(name, "gone"));
    later(RETURN_AFTER_MS, () => set(name, "back")); // float back in
    later(RETURN_AFTER_MS + 600, () => set(name, "here"));
  }

  const shown = rows.slice(0, SPOTS.length);
  const spots = bubbleSpots(shown.map((row) => row.share));

  // Each bubble: a still box (.prism-bubble-body: the button, its hit area
  // and the pop) holding ONE empty moving box (.prism-bubble: float + wobble)
  // whose background is the bubble, drawn as a still SVG picture
  // (svgImage.ts; the keyboard-focus version swaps in by CSS). Chrome restyles
  // a moving element and everything inside it every frame (in the side panel
  // ~0.15 ms per element per frame), and lays out the whole window when SVG
  // shapes move; this way each frame only touches 8 empty boxes. Positions are
  // in % of the 100-unit grid, so the picture is the same as when it was one SVG.
  const bubbles = shown.map((row, i) => {
    const spot = spots[i];
    const { x, y, r } = spot;
    const colour = colourOf(row.name);
    const state = states[row.name] ?? "here";
    const hit = r * GLOW; // the old hit area: the glow circle
    const pad = (FOCUS_ROOM / (2 * hit)) * 100; // the picture's extra room, in % of the box
    return (
      <React.Fragment key={row.name}>
        {/* Hover text in Prism's tooltip look (not a native <title>). */}
        <TipWrap text={`${row.name}: ${row.count} songs (click to pop)`}>
          <span
            className={`prism-bubble-body is-${state}`}
            style={{
              left: `${x - hit}%`,
              top: `${y - hit}%`,
              width: `${2 * hit}%`,
              height: `${2 * hit}%`,
              // The pictures, for the moving box's background (it inherits them).
              ["--prism-bubble" as any]: `url("${bubblePicture(spot, colour, false)}")`,
              ["--prism-bubble-focus" as any]: `url("${bubblePicture(spot, colour, true)}")`,
            }}
            role="button"
            tabIndex={0}
            aria-label={`${row.name}: ${row.count} songs. Pop this bubble`}
            onClick={() => pop(row.name)}
            onKeyDown={(event) => (event.key === "Enter" || event.key === " ") && (event.preventDefault(), pop(row.name))}
          >
            {/* The float (up and down) and the wobble (a slight stretch round
                the bubble's centre), each at its own moment. */}
            <span
              className="prism-bubble"
              style={{
                inset: `${-pad}%`,
                animationDelay: `${-i * 0.7}s, ${-i * 0.45}s`,
                animationDuration: `4s, ${3 + i * 0.4}s`,
              }}
            />
          </span>
        </TipWrap>
        {/* The droplet spray: while popping/gone, droplets appear around the
            bubble's edge, fly out and fall (animation in styles.ts, which
            plays once and ends invisible). Only there for a moment. */}
        {(state === "popping" || state === "gone") && (
          <svg className="prism-bubble-drops" width={size} height={size} viewBox="0 0 100 100">
            {DROPS.map((drop, k) => {
              const angle = drop.turn * 2 * Math.PI;
              return (
                <circle
                  key={k}
                  className="prism-drop-bit"
                  cx={x + Math.cos(angle) * r * 0.9}
                  cy={y + Math.sin(angle) * r * 0.9}
                  r={drop.size}
                  fill={drop.white ? "#ffffff" : colour}
                  // --dx/--dy: where this droplet flies (it also falls a little).
                  style={{
                    ["--dx" as any]: `${Math.cos(angle) * r * drop.reach}px`,
                    ["--dy" as any]: `${Math.sin(angle) * r * drop.reach}px`,
                    animationDelay: `${drop.delay}ms`,
                  }}
                />
              );
            })}
          </svg>
        )}
      </React.Fragment>
    );
  });
  return (
    <div
      className="prism-fingerprint"
      // --prism-unit: one unit of the 100-unit grid, for the "back" animation.
      style={{ width: size, height: size, ["--prism-unit" as any]: `${size / 100}px` }}
      role="group"
      aria-label="Prism fingerprint: this playlist's genre mix as bubbles you can pop"
      data-prism="stats-fingerprint"
    >
      {bubbles}
    </div>
  );
}

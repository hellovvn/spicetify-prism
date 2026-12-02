// One frosted snowflake for the "Frosted snowflakes" theme. Redone 2026-12-01
// as mockup "D, Icy night" (the developer's pick). The developer wanted each
// flake to look like ONE fluid piece, not shapes stuck together. So the whole
// flake is a single outline: six arms with side branches, traced as one smooth
// closed path (every corner rounded off). It's filled with frosted white that
// gets stronger towards the edge and has a rim in its pastel colour; nothing
// inside it (the veins and centre dot were removed 2026-12-01, developer's
// request). The "plate" kind widens into a little plate near each tip.
// PURE: returns SVG markup centred on 0,0 that fits in a circle of radius r.
// `random` can be swapped in tests (tests/snowflake.test.ts).

type Pt = [number, number];
const f1 = (x: number) => x.toFixed(1);

export type SnowflakeKind = "fern" | "plate" | "star";
// Prism's pastels (2026-12-01, developer's request): each flake gets one at random.
export const SNOWFLAKE_COLOURS = ["#ffb3c8", "#b8d8ff", "#d8c4ff", "#b5f0d8"]; // no butter yellow (developer: "doesn't look good")
export const SNOWFLAKE_KINDS: SnowflakeKind[] = ["fern", "plate", "star"];

// Each kind's branches: [where along the arm (0-1), branch length (share of r)].
const BRANCHES: Record<SnowflakeKind, [number, number][]> = {
  fern: [[0.3, 0.26], [0.5, 0.22], [0.68, 0.16], [0.83, 0.1]],
  plate: [[0.42, 0.2], [0.64, 0.13]],
  star: [[0.55, 0.26]],
};
const SIN60 = Math.sin(Math.PI / 3), COS60 = 0.5;

// The right-hand edge of one arm, from the dip between two arms out to the tip.
// Local units: x = sideways (share of r), y = out along the arm (share of r).
function armEdge(kind: SnowflakeKind, random: () => number): Pt[] {
  const w = 0.06; // half the arm's width
  const pts: Pt[] = [[0.11, 0.19]]; // the dip between this arm and the next (round the centre)
  for (const [t, len0] of BRANCHES[kind]) {
    const bw = 0.035;
    // Branches near the centre are cut short so they never reach into the
    // next arm's branches (2026-12-01, developer's request): the tip stays
    // inside this arm's slice (under ~25 degrees off the arm; arms are 60 apart).
    const fits = (0.47 * t - w - bw) / (SIN60 - 0.47 * COS60);
    const len = Math.min(len0 * (0.9 + random() * 0.2), fits);
    // Out along the branch (60 degrees off the arm) on its lower side, round its tip, back on its upper side.
    pts.push([w, t - bw * 1.6]);
    pts.push([w + len * SIN60, t + len * COS60 - bw]);
    pts.push([w + len * SIN60 + bw * 0.4, t + len * COS60 + bw * 0.4]);
    pts.push([w - 0.01, t + bw * 1.4]);
  }
  if (kind === "plate") pts.push([0.05, 0.8], [0.12, 0.84], [0.12, 0.95]);
  pts.push([0.03, 0.97], [0, 1]);
  return pts;
}

// The whole outline: each arm's right edge, then its left edge (mirrored, in
// reverse), turned for each of the six arms. Arm 0 points up.
export function snowflakeOutline(r: number, kind: SnowflakeKind, random: () => number = Math.random): Pt[] {
  const right = armEdge(kind, random);
  const half = [...right, ...right.slice(0, -1).reverse().map(([x, y]): Pt => [-x, y])];
  const out: Pt[] = [];
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3, c = Math.cos(a), s = Math.sin(a);
    // Local (x sideways, y out) -> page: "out" = (sin a, -cos a), "sideways" = (cos a, sin a).
    // Go round clockwise: each arm is traced left side first, so the mirrored order is used.
    for (const [x, y] of [...half].reverse()) out.push([(x * c + y * s) * r, (x * s - y * c) * r]);
  }
  return out;
}

// A smooth closed path through the points: straight to each midpoint, curving
// round each corner (quadratic curve with the corner as its control point).
function smoothPath(pts: Pt[]): string {
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const start = mid(pts[pts.length - 1], pts[0]);
  let d = `M${f1(start[0])} ${f1(start[1])}`;
  for (let i = 0; i < pts.length; i++) {
    const m = mid(pts[i], pts[(i + 1) % pts.length]);
    d += `Q${f1(pts[i][0])} ${f1(pts[i][1])} ${f1(m[0])} ${f1(m[1])}`;
  }
  return d + "Z";
}

// `colour` tints the frost and the rim (one of SNOWFLAKE_COLOURS).
export function snowflakeSvg(r: number, kind: SnowflakeKind, colour: string, random: () => number = Math.random): string {
  const outline = smoothPath(snowflakeOutline(r, kind, random));
  const rim = Math.max(0.6, r * 0.022);
  // One gradient per colour; every flake of that colour shares the same id and
  // the same stops, so duplicates on the page don't matter.
  const id = `prism-flake-frost-${colour.replace("#", "")}`;
  return (
    `<defs><radialGradient id="${id}"><stop offset="0" stop-color="#fff" stop-opacity=".12"/><stop offset=".6" stop-color="${colour}" stop-opacity=".26"/><stop offset="1" stop-color="${colour}" stop-opacity=".5"/></radialGradient></defs>` +
    `<path d="${outline}" fill="url(#${id})" stroke="${colour}" stroke-opacity=".22" stroke-width="${f1(rim)}" stroke-linejoin="round"/>`
  );
}

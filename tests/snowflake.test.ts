// Unit tests for the frosted snowflake drawing (src/theme/snowflake.ts). Run with: npm test

import { describe, expect, test } from "vitest";
import { SNOWFLAKE_COLOURS, SNOWFLAKE_KINDS, snowflakeOutline, snowflakeSvg } from "../src/theme/snowflake";

const fixed = () => 0.5;

describe("snowflakeOutline", () => {
  test("six identical arms: each arm is the previous one turned 60 degrees", () => {
    for (const kind of SNOWFLAKE_KINDS) {
      const pts = snowflakeOutline(50, kind, fixed);
      expect(pts.length % 6).toBe(0);
      const per = pts.length / 6, a = Math.PI / 3;
      for (let i = 0; i < per; i++) {
        const [x, y] = pts[i], [x2, y2] = pts[i + per];
        expect(x2).toBeCloseTo(x * Math.cos(a) - y * Math.sin(a), 6);
        expect(y2).toBeCloseTo(x * Math.sin(a) + y * Math.cos(a), 6);
      }
    }
  });
  test("branches never reach into the next arm's slice (no overlaps between arms)", () => {
    for (const kind of SNOWFLAKE_KINDS) {
      const pts = snowflakeOutline(50, kind, () => 1); // the longest branches
      const arm0 = pts.slice(0, pts.length / 6);
      // Arm 0 is the one at -60 degrees from straight up; its axis is that angle.
      const axis = Math.atan2(arm0[Math.floor(arm0.length / 2)][0], -arm0[Math.floor(arm0.length / 2)][1]);
      for (const [x, y] of arm0.slice(1, -1)) {
        let off = Math.atan2(x, -y) - axis;
        off = Math.atan2(Math.sin(off), Math.cos(off));
        expect(Math.abs((off * 180) / Math.PI)).toBeLessThan(30.01);
      }
    }
  });
  test("stays inside its radius and reaches the tips", () => {
    for (const kind of SNOWFLAKE_KINDS) {
      const dists = snowflakeOutline(50, kind, () => 1).map(([x, y]) => Math.hypot(x, y));
      expect(Math.max(...dists)).toBeLessThanOrEqual(50.01);
      expect(Math.max(...dists)).toBeGreaterThan(49.9);
    }
  });
  test("plate flakes have plates near the tips (more corners than star flakes), ferns the most branches", () => {
    const n = (kind: "fern" | "plate" | "star") => snowflakeOutline(50, kind, fixed).length;
    expect(n("plate")).toBeGreaterThan(n("star"));
    expect(n("fern")).toBeGreaterThan(n("plate"));
  });
});

describe("snowflakeSvg", () => {
  test("ONE outline (one fluid piece) with a rim and frosted fill, nothing inside it", () => {
    for (const kind of SNOWFLAKE_KINDS) {
      const svg = snowflakeSvg(50, kind, "#ffb3c8", fixed);
      expect(svg.match(/fill="url\(#prism-flake-frost-ffb3c8\)"/g)).toHaveLength(1);
      expect(svg.match(/<path /g)).toHaveLength(1); // no veins
      expect(svg).not.toContain("<circle"); // no centre dot
      expect(svg).not.toContain("<polygon");
    }
  });
  test("tinted with its pastel: rim and frost in that colour, one gradient id per colour", () => {
    for (const colour of SNOWFLAKE_COLOURS) {
      const svg = snowflakeSvg(50, "star", colour, fixed);
      expect(svg).toContain(`stroke="${colour}"`);
      expect(svg).toContain(`stop-color="${colour}"`);
      expect(svg).toContain(`id="prism-flake-frost-${colour.slice(1)}"`);
    }
  });
  test("the outline is smooth (curves, no straight corners)", () => {
    const d = snowflakeSvg(50, "fern", "#b8d8ff", fixed).match(/<path d="([^"]+)" fill="url/)![1];
    expect(d).not.toContain("L");
    expect(d.match(/Q/g)!.length).toBe(snowflakeOutline(50, "fern", fixed).length);
  });
});

// Unit tests for the winter skies' pure parts (src/ui/themeSkies.ts). Run with: npm test

import { describe, expect, test } from "vitest";
import { bulbColours, flakeLanes, lightString, newSkyHtml } from "../src/ui/themeSkies";

// A small repeatable "random" (same numbers every run).
function seeded(seed: number): () => number {
  return () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

describe("lightString (Fairy lights' wires)", () => {
  test("the wire spans the whole width and bulbs hang along it, inside the box", () => {
    const { d, bulbs } = lightString(20, 18, 46, 42, seeded(1));
    expect(d.startsWith("M-20")).toBe(true);
    expect(bulbs.length).toBeGreaterThan(15);
    for (const b of bulbs) {
      expect(b.x).toBeGreaterThan(0);
      expect(b.x).toBeLessThan(1000);
      expect(Math.abs(b.angle)).toBeLessThanOrEqual(25);
    }
  });
  test("bulbs are spread out, roughly `spacing` apart, in order", () => {
    const { bulbs } = lightString(20, 18, 46, 42, seeded(2));
    for (let i = 1; i < bulbs.length; i++) {
      const gap = Math.hypot(bulbs[i].x - bulbs[i - 1].x, bulbs[i].y - bulbs[i - 1].y);
      expect(gap).toBeGreaterThan(20);
      expect(gap).toBeLessThan(70);
      expect(bulbs[i].x).toBeGreaterThan(bulbs[i - 1].x);
    }
  });
  test("the wire sags below its hooks (not a straight line)", () => {
    const { bulbs } = lightString(20, 18, 46, 42, seeded(3));
    const ys = bulbs.map((b) => b.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(15);
  });
  test("same random numbers = same string", () => {
    expect(lightString(20, 18, 46, 42, seeded(4))).toEqual(lightString(20, 18, 46, 42, seeded(4)));
  });
});

describe("winter skies", () => {
  test("fairy lights has two wires, bulbs and bokeh, no colour twice in a row", () => {
    for (let run = 0; run < 20; run++) {
      const { html } = newSkyHtml("fairylights", 1400, 2);
      expect(html.match(/<path d="M/g)).toHaveLength(2);
      expect(html).toContain("prism-pl-bokeh");
      const colours = [...html.matchAll(/prism-pl-bulb[^"]*" style="[^"]*background:(#[0-9a-f]+)/g)].map((m) => m[1]);
      expect(colours.length).toBeGreaterThan(20);
      // Neighbours on the same string differ (the two strings are listed one after the other).
      let same = 0;
      for (let i = 1; i < colours.length; i++) if (colours[i] === colours[i - 1]) same++;
      expect(same).toBeLessThanOrEqual(1); // at most the join between the two strings
    }
  });
});

describe("frosted snowflakes", () => {
  test("one-piece frosted snowflakes at two depths that fall and turn, over icy glows", () => {
    const { html } = newSkyHtml("snowflakes", 1400, 2);
    expect(html.match(/prism-pl-snow is-flake/g)).toHaveLength(12); // 8 far + 4 near
    expect(html.match(/prism-pl-flakespin/g)).toHaveLength(12);
    const opacities = new Set([...html.matchAll(/is-flake"[^>]*--o:([\d.]+)/g)].map((m) => Number(m[1])));
    expect(Math.min(...opacities)).toBeLessThan(0.7); // far ones are faint
    expect(Math.max(...opacities)).toBeGreaterThan(0.9); // near ones bright
    expect(html).toContain("prism-pl-float");
    expect(html).not.toContain("filter:blur"); // nothing blurred moves
    expect(html).toContain("prism-pl-frost"); // frosted edges
    expect(html).toContain(">let it snow</text>"); // written on the frost, top right
    expect(html).toContain('mask="url(#prism-fw-mask)"');
    expect(newSkyHtml("snowflakes", 620, 1, 72).html).not.toContain("let it snow"); // not in Settings' strip
  });
});

describe("flakeLanes (snowflakes never overlap)", () => {
  test("every flake has its own column, side by side, inside the width", () => {
    for (let run = 0; run < 30; run++) {
      const random = seeded(run + 1);
      const radii = Array.from({ length: 15 }, () => 10 + random() * 100);
      const width = 1700;
      const lanes = flakeLanes(radii, width, random);
      // Each flake's widest reach (centre range +- radius) as px intervals; none may meet.
      const spans = lanes.map(({ r, lo, hi }) => [(lo / 100) * width - r, (hi / 100) * width + r]).sort((a, b) => a[0] - b[0]);
      expect(spans[0][0]).toBeGreaterThanOrEqual(-0.01);
      expect(spans[spans.length - 1][1]).toBeLessThanOrEqual(width + 0.01);
      for (let i = 1; i < spans.length; i++) expect(spans[i][0]).toBeGreaterThanOrEqual(spans[i - 1][1] - 0.01);
      for (const l of lanes) expect(l.hi).toBeGreaterThanOrEqual(l.lo);
    }
  });
  test("flakes shrink when they wouldn't all fit", () => {
    const lanes = flakeLanes([300, 300, 300], 1000, seeded(1));
    for (const l of lanes) expect(l.r).toBeLessThan(300);
  });
  test("Settings' strip: flakes fall only its height, each in its own column", () => {
    const { html } = newSkyHtml("snowflakes", 620, 1, 72);
    expect(html.match(/is-flake is-short" data-lo=/g)).toHaveLength(7);
    expect(html).toContain("--fall:");
    expect(html).not.toContain('class="prism-pl-flakespin" style="inset:auto'); // no flakes turning in place
  });
  test("the page's flakes carry their column", () => {
    const { html } = newSkyHtml("snowflakes", 1400, 2);
    expect(html.match(/is-flake" data-lo="[\d.]+" data-hi="[\d.]+"/g)).toHaveLength(12);
  });
});

describe("bulbColours", () => {
  test("never puts the same colour on two bulbs in a row", () => {
    const palette = ["a", "b", "c", "d", "e"];
    const colours = bulbColours(500, palette, seeded(3));
    expect(colours).toHaveLength(500);
    for (let i = 1; i < colours.length; i++) expect(colours[i]).not.toBe(colours[i - 1]);
    expect(new Set(colours).size).toBe(5);
  });
});

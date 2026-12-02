// Unit tests for the library panel theme (pure parts). Run with: npm test

import { describe, expect, test } from "vitest";
import { isLikedSongsPage, panelBackground, rowBackground, rowSkyHtml } from "../src/theme/libraryTheme";

// A fixed "random" so the HTML is the same every run.
const fixed = () => 0.5;

describe("panelBackground", () => {
  test("northern lights and bubble nebula use the top glow", () => {
    expect(panelBackground("aurora")).toContain("at 30% 0%, #8ff7cf");
    expect(panelBackground("nebula")).toContain("at 30% 0%, #f6a6c8");
  });
  test("starry night uses the rising dusk", () => {
    expect(panelBackground("stars")).toContain("at 50% 110%");
    expect(panelBackground("stars")).toContain("#2a1d52");
  });
});

describe("isLikedSongsPage", () => {
  test("Liked Songs page", () => {
    expect(isLikedSongsPage("/collection/tracks")).toBe(true);
    expect(isLikedSongsPage("/collection/tracks/")).toBe(true);
  });
  test("other pages", () => {
    expect(isLikedSongsPage("/playlist/TestPlaylistId00000001")).toBe(false);
    expect(isLikedSongsPage("/collection/albums")).toBe(false);
    expect(isLikedSongsPage(undefined)).toBe(false);
  });
});

describe("rowSkyHtml", () => {
  test("northern lights = two soft veils, no streaks", () => {
    const html = rowSkyHtml("aurora", fixed);
    expect(html.match(/prism-lib-veil/g)).toHaveLength(2);
    expect(html).not.toContain("ray");
  });
  test("starry night = sparkle stars", () => {
    expect(rowSkyHtml("stars", fixed).match(/prism-lib-star/g)).toHaveLength(7);
  });
  test("bubble nebula = clouds and bubbles", () => {
    const html = rowSkyHtml("nebula", fixed);
    expect(html.match(/prism-lib-cloud/g)).toHaveLength(3);
    expect(html.match(/prism-lib-bubble/g)).toHaveLength(6);
  });
  test("same random numbers = same HTML", () => {
    expect(rowSkyHtml("stars", fixed)).toBe(rowSkyHtml("stars", fixed));
  });
  test("every theme has a row colour", () => {
    for (const t of ["aurora", "stars", "nebula"] as const) expect(rowBackground(t)).toBeTruthy();
  });
});

describe("newer themes (2026-11-25)", () => {
  const newer = ["twilight", "afterglow", "mist", "milkyway", "rain", "blossom", "fairylights", "snowflakes"] as const;
  test("each has its own still panel, row colour and moving row pieces", () => {
    const panels = new Set<string>();
    for (const theme of newer) {
      panels.add(panelBackground(theme));
      expect(rowBackground(theme)).not.toBe("#2a1a4a"); // not the nebula fallback
      expect(rowSkyHtml(theme, fixed)).toContain("prism-lib-");
    }
    expect(panels.size).toBe(newer.length);
  });
  test("blossom's row has petals, rain's has lights and drops on the glass", () => {
    expect(rowSkyHtml("blossom", fixed)).toContain("prism-lib-petal");
    expect(rowSkyHtml("rain", fixed)).toContain("prism-lib-veil");
    expect(rowSkyHtml("rain", fixed)).not.toContain("prism-lib-drop");
    expect(rowSkyHtml("rain", fixed)).toContain("prism-lib-wdrop");
  });
});

describe("winter themes (2026-11-30)", () => {
  test("fairy lights' row has a wire with bulbs", () => {
    expect(rowSkyHtml("fairylights", fixed)).toContain("prism-lib-wire");
    const row = rowSkyHtml("fairylights", fixed);
    const colours = [...row.matchAll(/prism-lib-bulb[^"]*" style="[^"]*background:(#[0-9a-f]+)/g)].map((m) => m[1]);
    expect(colours.length).toBeGreaterThanOrEqual(12);
    for (let i = 1; i < colours.length; i++) expect(colours[i]).not.toBe(colours[i - 1]);
  });
  test("frosted snowflakes' row has icy glows and little snowflakes falling and turning", () => {
    const row = rowSkyHtml("snowflakes", fixed);
    expect(row.match(/prism-lib-flakefall"/g)).toHaveLength(6); // falling ...
    expect(row.match(/prism-lib-flake"/g)).toHaveLength(6); // ... and turning
    expect(row).toContain("prism-lib-veil");
  });
});

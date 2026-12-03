import { describe, expect, it } from "vitest";
import { num, svgImage } from "../src/ui/svgImage";

describe("svgImage", () => {
  it("makes a data URL of a whole SVG with its viewBox", () => {
    const url = svgImage("0 0 10 10", '<circle cx="5" cy="5" r="4" fill="url(#g)"/>');
    expect(url.startsWith("data:image/svg+xml,")).toBe(true);
    const svg = decodeURIComponent(url.slice("data:image/svg+xml,".length));
    expect(svg).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="url(#g)"/></svg>');
  });

  it("escapes quotes and #, so the URL is safe inside url(\"...\")", () => {
    const url = svgImage("0 0 1 1", '<path fill="#fff" d="M0 0"/>');
    expect(url).not.toMatch(/["#]/);
  });
});

describe("num", () => {
  it("keeps at most 3 decimals and never writes -0", () => {
    expect(num(1.23456)).toBe("1.235");
    expect(num(-0.0001)).toBe("0");
    expect(num(12)).toBe("12");
  });
});

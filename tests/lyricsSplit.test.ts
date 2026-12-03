import { describe, expect, it } from "vitest";
import {
  clampSplitShare,
  DEFAULT_SPLIT_SHARE,
  listPathFor,
  MAX_SPLIT_SHARE,
  MIN_SPLIT_SHARE,
  parseLyricsLayout,
  parseSplitShare,
  shareAt,
} from "../src/ui/lyricsSplit";

describe("parseLyricsLayout", () => {
  it("defaults to side by side", () => {
    expect(parseLyricsLayout(null)).toBe("split");
    expect(parseLyricsLayout("split")).toBe("split");
    expect(parseLyricsLayout("odd")).toBe("split");
  });
  it("only 'full' means full", () => {
    expect(parseLyricsLayout("full")).toBe("full");
  });
});

describe("listPathFor", () => {
  it("finds playlist and album pages", () => {
    expect(listPathFor("spotify:playlist:abc")).toBe("/playlist/abc");
    expect(listPathFor("spotify:album:xyz")).toBe("/album/xyz");
  });
  it("sends Liked Songs to its page", () => {
    expect(listPathFor("spotify:user:me:collection")).toBe("/collection/tracks");
  });
  it("gives null for things that aren't lists", () => {
    expect(listPathFor(undefined)).toBeNull();
    expect(listPathFor("")).toBeNull();
    expect(listPathFor("spotify:artist:a")).toBeNull();
    expect(listPathFor("spotify:station:track:a")).toBeNull();
    expect(listPathFor("spotify:playlist:")).toBeNull();
  });
});

describe("split share (the divider)", () => {
  it("keeps shares inside the limits", () => {
    expect(clampSplitShare(10)).toBe(MIN_SPLIT_SHARE);
    expect(clampSplitShare(90)).toBe(MAX_SPLIT_SHARE);
    expect(clampSplitShare(42.345)).toBe(42.3);
    expect(clampSplitShare(NaN)).toBe(DEFAULT_SPLIT_SHARE);
  });
  it("reads the saved share, else the default", () => {
    expect(parseSplitShare(null)).toBe(DEFAULT_SPLIT_SHARE);
    expect(parseSplitShare("")).toBe(DEFAULT_SPLIT_SHARE);
    expect(parseSplitShare("abc")).toBe(DEFAULT_SPLIT_SHARE);
    expect(parseSplitShare("45")).toBe(45);
    expect(parseSplitShare("99")).toBe(MAX_SPLIT_SHARE);
  });
  it("turns the pointer into a share of the area", () => {
    expect(shareAt(500, 100, 1000)).toBe(40);
    expect(shareAt(100, 100, 1000)).toBe(MIN_SPLIT_SHARE);
    expect(shareAt(5000, 100, 1000)).toBe(MAX_SPLIT_SHARE);
    expect(shareAt(500, 100, 0)).toBe(DEFAULT_SPLIT_SHARE);
  });
});

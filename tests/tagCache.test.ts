// Unit tests for the tag cache. Run with: npm test
// Time is passed in as a number, so tests can "jump ahead 181 days" instantly.

import { describe, expect, test } from "vitest";
import { CACHE_VERSION, EMPTY_MAX_AGE_DAYS, MAX_AGE_DAYS, TagCache } from "../src/scan/tagCache";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 10, 20);
const value = { tags: [{ name: "r&b", weight: 1, source: "track" as const }], matchedTitle: "Often" };
const empty = { tags: [], matchedTitle: null };

describe("TagCache", () => {
  test("remembers a song's tags", () => {
    const cache = new TagCache();
    cache.set("spotify:track:a", value, NOW);
    expect(cache.get("spotify:track:a", NOW)).toEqual(value);
    expect(cache.get("spotify:track:other", NOW)).toBeNull();
  });

  test("survives a save + load round trip", () => {
    const cache = new TagCache();
    cache.set("spotify:track:a", value, NOW);
    const reloaded = new TagCache(cache.toJSON(NOW));
    expect(reloaded.get("spotify:track:a", NOW + DAY)).toEqual(value);
  });

  test("found genres last 180 days", () => {
    expect(MAX_AGE_DAYS).toBe(180);
    const cache = new TagCache();
    cache.set("spotify:track:a", value, NOW);
    expect(cache.get("spotify:track:a", NOW + 180 * DAY)).toEqual(value);
    expect(cache.get("spotify:track:a", NOW + 181 * DAY)).toBeNull();
  });

  test("a song with NO genres is checked again after 30 days (it may have been added since)", () => {
    expect(EMPTY_MAX_AGE_DAYS).toBe(30);
    const cache = new TagCache();
    cache.set("spotify:track:a", empty, NOW);
    expect(cache.get("spotify:track:a", NOW + 30 * DAY)).toEqual(empty);
    expect(cache.get("spotify:track:a", NOW + 31 * DAY)).toBeNull();
  });

  test("expired entries are not saved again", () => {
    const cache = new TagCache();
    cache.set("spotify:track:old", value, NOW - 200 * DAY);
    cache.set("spotify:track:oldEmpty", empty, NOW - 40 * DAY);
    cache.set("spotify:track:new", value, NOW);
    expect(new TagCache(cache.toJSON(NOW)).size).toBe(1);
  });

  test("a cache saved under another version is thrown away (source or cleanup rules changed)", () => {
    expect(CACHE_VERSION).toBe(3); // 3 = MusicBrainz instead of Last.fm: old Last.fm tags are dropped
    const old = JSON.stringify({ version: CACHE_VERSION - 1, entries: { "spotify:track:a": { ...value, at: NOW } } });
    expect(new TagCache(old).size).toBe(0);
  });

  test.each([
    ["nothing saved", null],
    ["empty text", ""],
    ["corrupt text", "{not json"],
    ["wrong shape", JSON.stringify({ version: CACHE_VERSION, entries: "nope" })],
  ])("starts empty for %s", (_label, json) => {
    expect(new TagCache(json).size).toBe(0);
  });

  test("skips individually broken entries but keeps good ones", () => {
    const json = JSON.stringify({
      version: CACHE_VERSION,
      entries: { good: { ...value, at: NOW }, noTags: { at: NOW }, noTime: { ...value } },
    });
    const cache = new TagCache(json);
    expect(cache.size).toBe(1);
    expect(cache.get("good", NOW)).toEqual(value);
  });
  test("old cached names get today's synonyms", () => {
    const cache = new TagCache();
    cache.set("spotify:track:a", { tags: [{ name: "melancholy", weight: 1, source: "track" }], matchedTitle: "A" }, 0);
    expect(cache.get("spotify:track:a", 0)?.tags.map((t) => t.name)).toEqual(["melancholic"]);
  });
});

describe("TagCache.absorb (two scans saving at once)", () => {
  test("keeps both scans' new songs; the newer entry wins for the same song", () => {
    const stored = new TagCache();
    stored.set("other-scan", value, NOW);
    stored.set("both", empty, NOW + 5);
    const mine = new TagCache();
    mine.set("mine", value, NOW);
    mine.set("both", value, NOW + 1); // older than the stored one
    stored.absorb(mine);
    expect(stored.get("other-scan", NOW)).not.toBeNull();
    expect(stored.get("mine", NOW)).not.toBeNull();
    expect(stored.get("both", NOW + 5)?.tags).toEqual([]);
    const newer = new TagCache();
    newer.set("both", value, NOW + 9);
    stored.absorb(newer);
    expect(stored.get("both", NOW + 9)?.tags[0].name).toBe("r&b");
  });
});

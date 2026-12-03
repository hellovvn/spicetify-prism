// Unit tests for ranking and default picks. Run with: npm test

import { describe, expect, test } from "vitest";
import { defaultPicks, parsePickCount, picksFor, rankSongs, songKey } from "../src/scoring/rank";
import type { ScannedSong } from "../src/scan/scan";
import type { SourcedTag } from "../src/tags/combineTags";

const t = (name: string, weight = 1): SourcedTag => ({ name, weight, source: "track" });
const song = (id: string, name: string, artist: string, tags: SourcedTag[], bpm = 100): ScannedSong => ({
  uri: `spotify:track:${id}`,
  name,
  artists: [artist],
  tags,
  audio: { bpm, key: "C", mode: "minor", camelot: "8A" },
  mood: null,
  tagStatus: tags.length ? "song" : "none",
});

const seed = {
  uri: "spotify:track:seed",
  name: "Often",
  artists: ["The Weeknd"],
  tags: [t("r&b"), t("dark", 0.5)],
  audio: { bpm: 100, key: "C", mode: "minor" as const, camelot: "8A" },
  mood: null,
};

describe("rankSongs", () => {
  test("best match first; songs with genres but none shared are left out and counted", () => {
    const { matches, noMatch } = rankSongs(seed, [
      song("a", "Only Dark", "X", [t("dark")]),
      song("b", "Both", "Y", [t("r&b"), t("dark")]),
      song("c", "Country", "Z", [t("country")]),
      song("d", "No Tags", "W", []),
    ]);
    // "No Tags" is a rough guess (tempo + key only, at half value): it stays,
    // but below the songs that really share a genre.
    expect(matches.map((s) => s.name)).toEqual(["Both", "Only Dark", "No Tags"]);
    expect(matches[2].match.partial).toBe(true);
    expect(noMatch).toBe(1);
  });

  test("a rough guess with nothing to go on (no tempo, key or mood) is left out", () => {
    const bare = { ...song("e", "Bare", "V", []), audio: null };
    const { matches, noMatch } = rankSongs(seed, [bare]);
    expect(matches).toEqual([]);
    expect(noMatch).toBe(1);
  });

  test("the seed itself is never a candidate (it goes first anyway)", () => {
    const { matches } = rankSongs(seed, [song("seed", "Often", "The Weeknd", [t("r&b")])]);
    expect(matches).toEqual([]);
  });

  test("other versions of the seed are skipped too", () => {
    const { matches } = rankSongs(seed, [song("x", "Often - Kygo Remix", "The Weeknd", [t("r&b")])]);
    expect(matches).toEqual([]);
  });

  test("two versions of the same song: only the better-scoring one is kept", () => {
    const { matches } = rankSongs(seed, [
      song("v1", "Snooze", "SZA", [t("r&b")], 150), // far tempo
      song("v2", "Snooze (Acoustic)", "SZA", [t("r&b")], 100), // same tempo
    ]);
    expect(matches.map((s) => s.uri)).toEqual(["spotify:track:v2"]);
  });

  test("each match carries its details (for the 'why' in the preview)", () => {
    const { matches } = rankSongs(seed, [song("b", "Both", "Y", [t("r&b"), t("dark")])]);
    expect(matches[0].match.matchedTags).toEqual(["r&b", "dark"]);
    expect(matches[0].match.score).toBeCloseTo(1);
  });
});

describe("songKey", () => {
  test("ignores versions, featured artists and capitals; keeps the main artist", () => {
    expect(songKey({ name: "Snooze (Acoustic) (feat. Justin Bieber)", artists: ["SZA", "Justin Bieber"] })).toBe(
      songKey({ name: "SNOOZE", artists: ["sza"] })
    );
    expect(songKey({ name: "Snooze", artists: ["SZA"] })).not.toBe(songKey({ name: "Snooze", artists: ["Someone Else"] }));
    // No artist: different songs with the same title aren't merged (the URI decides).
    expect(songKey({ name: "Intro", artists: [], uri: "spotify:track:a" })).not.toBe(
      songKey({ name: "Intro", artists: [], uri: "spotify:track:b" })
    );
    expect(songKey({ name: "Intro", artists: [], uri: "spotify:track:a" })).toBe(songKey({ name: "Intro", artists: [], uri: "spotify:track:a" }));
    // With an artist, the URI doesn't matter (another album's copy is the same song).
    expect(songKey({ name: "Snooze", artists: ["SZA"], uri: "spotify:track:a" })).toBe(songKey({ name: "Snooze", artists: ["SZA"], uri: "spotify:track:b" }));
  });
});

describe("defaultPicks", () => {
  const ranked = rankSongs(seed, [
    song("a", "A", "1", [t("r&b"), t("dark")]), // ~1.0
    song("b", "B", "2", [t("r&b")]), // ~0.8
    song("c", "C", "3", [t("dark", 0.05)], 160), // ~0.12 (tags 3%, tempo 0, key 100%): below the floor
  ]).matches;

  test("recommends the best by rank, skipping very weak matches (under 15%)", () => {
    expect(defaultPicks(ranked)).toEqual(["spotify:track:a", "spotify:track:b"]);
  });

  test("recommends at most 30 by default", () => {
    const many = rankSongs(
      seed,
      Array.from({ length: 40 }, (_, i) => song(`s${i}`, `Song ${i}`, `Artist ${i}`, [t("r&b")]))
    ).matches;
    expect(defaultPicks(many)).toHaveLength(30);
  });

  test("never more than `max`", () => {
    expect(defaultPicks(ranked, { max: 1 })).toEqual(["spotify:track:a"]);
  });
});

describe("picksFor / parsePickCount (the count chips)", () => {
  const many = rankSongs(
    seed,
    Array.from({ length: 40 }, (_, i) => song(`s${i}`, `Song ${i}`, `Artist ${i}`, [t("r&b")], 100 + i))
  ).matches;

  test("a number picks the best N, in rank order", () => {
    expect(picksFor(many, 10)).toEqual(many.slice(0, 10).map((s) => s.uri));
    expect(picksFor(many, 50)).toHaveLength(40); // fewer matches than asked: all of them
  });

  test('"all" picks every match, even weak ones', () => {
    const [one] = rankSongs(seed, [song("w", "Weak", "W", [t("dark")])]).matches;
    const weak = [{ ...one, match: { ...one.match, score: 0.05 } }]; // under the 0.15 floor
    expect(picksFor(weak, 30)).toEqual([]); // below the score floor
    expect(picksFor(weak, "all")).toEqual(["spotify:track:w"]);
  });

  test("parsePickCount accepts 1-500 and all; rejects the rest", () => {
    expect(parsePickCount("25")).toBe(25);
    expect(parsePickCount(" All ")).toBe("all");
    expect(parsePickCount("0")).toBeNull();
    expect(parsePickCount("501")).toBeNull();
    expect(parsePickCount("2.5")).toBeNull();
    expect(parsePickCount("")).toBeNull();
    expect(parsePickCount(null)).toBeNull();
  });
});

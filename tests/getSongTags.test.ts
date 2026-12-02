// Unit tests for the title retry + artist fallback chain, using a FAKE lookup
// (no MusicBrainz, no network). Run with: npm test
//
// vi.fn() creates a "mock function": it does what we tell it AND records
// every call, so tests can check e.g. "was the second title tried?".

import { describe, expect, test, vi } from "vitest";
import { getSongTags, lookupTitles, type FoundSongTags, type SongTagLookup } from "../src/tags/getSongTags";
import type { RawTag } from "../src/tags/rawTag";

// A fake lookup from a table: title -> what MusicBrainz "found" (missing = not found).
function fakeLookup(found: Record<string, FoundSongTags | Error>): SongTagLookup & ReturnType<typeof vi.fn> {
  return vi.fn(async (_artist: string, title: string) => {
    const answer = found[title];
    if (answer instanceof Error) throw answer;
    return answer ?? null;
  }) as any;
}

const tags = (...pairs: [string, number][]): RawTag[] => pairs.map(([name, count]) => ({ name, count }));

describe("lookupTitles", () => {
  test("without feat. first, then also without version markers", () => {
    expect(lookupTitles("Snooze (Acoustic) (feat. Justin Bieber)")).toEqual(["Snooze (Acoustic)", "Snooze"]);
    expect(lookupTitles("Snooze")).toEqual(["Snooze"]);
  });
});

describe("getSongTags", () => {
  test("Snooze: tries the cleaned titles until the song is found", async () => {
    const lookUp = fakeLookup({ Snooze: { songTags: tags(["rnb", 100], ["chill", 60], ["acoustic", 40]), artistTags: [] } });
    const result = await getSongTags({ name: "Snooze (Acoustic) (feat. Justin Bieber)", artists: ["SZA", "Justin Bieber"] }, lookUp);

    expect(result.titlesTried).toEqual(["Snooze (Acoustic)", "Snooze"]);
    expect(result.matchedTitle).toBe("Snooze");
    expect(result.tags.map((t) => t.name)).toEqual(["r&b", "chill", "acoustic"]);
    expect(result.usedArtistTags).toBe(false);
  });

  // A found song with no labels still stops the search: another title would
  // find the same song (and cost another second).
  test("stops at the FIRST title that is found", async () => {
    const lookUp = fakeLookup({ "Snooze (Acoustic)": { songTags: [], artistTags: tags(["r&b", 100]) }, Snooze: { songTags: tags(["pop", 100]), artistTags: [] } });
    const result = await getSongTags({ name: "Snooze (Acoustic)", artists: ["SZA"] }, lookUp);
    expect(result.matchedTitle).toBe("Snooze (Acoustic)");
    expect(lookUp).toHaveBeenCalledTimes(1);
    expect(result.tags.map((t) => [t.name, t.source])).toEqual([["r&b", "artist"]]);
  });

  test("drops tags repeating the title, but version words like '(Live)' don't count as title", async () => {
    const lookUp = fakeLookup({
      "The Color Violet (Live)": {
        songTags: tags(["color", 100], ["live", 80], ["synthwave", 60], ["r&b", 50], ["violet", 40]),
        artistTags: [],
      },
    });
    const result = await getSongTags({ name: "The Color Violet (Live)", artists: ["Tory Lanez"] }, lookUp);
    // "color"/"violet" repeat the core title -> dropped; "live" comes from the version marker -> kept.
    expect(result.tags.map((t) => t.name)).toEqual(["live", "synthwave", "r&b"]);
  });

  test("sends only the MAIN artist", async () => {
    const lookUp = fakeLookup({});
    await getSongTags({ name: "Snooze", artists: ["SZA", "Justin Bieber"] }, lookUp);
    expect(lookUp).toHaveBeenCalledWith("SZA", "Snooze");
  });

  test("few song labels: artist labels blended in at half weight", async () => {
    const lookUp = fakeLookup({ Hurt: { songTags: [], artistTags: tags(["pop", 100], ["singer-songwriter", 50]) } });
    const result = await getSongTags({ name: "Hurt", artists: ["Someone"] }, lookUp);
    expect(result.usedArtistTags).toBe(true);
    expect(result.tags).toEqual([
      { name: "pop", weight: 0.5, source: "artist" },
      { name: "singer songwriter", weight: 0.25, source: "artist" }, // cleanTags writes "-" as a space
    ]);
  });

  test("not found under any title -> no tags, matchedTitle null", async () => {
    const result = await getSongTags({ name: "Unknown Song", artists: ["Nobody"] }, fakeLookup({}));
    expect(result).toEqual({ tags: [], titlesTried: ["Unknown Song"], matchedTitle: null, usedArtistTags: false });
  });

  test("no artist -> nothing asked", async () => {
    const lookUp = fakeLookup({});
    expect((await getSongTags({ name: "Song", artists: [] }, lookUp)).tags).toEqual([]);
    expect(lookUp).not.toHaveBeenCalled();
  });

  test("a failed lookup (busy, offline) is passed on, not swallowed", async () => {
    const lookUp = fakeLookup({ Song: new Error("busy") });
    await expect(getSongTags({ name: "Song", artists: ["A"] }, lookUp)).rejects.toThrow("busy");
  });
});

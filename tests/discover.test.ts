// Unit tests for DISCOVER (new finds). Run with: npm test

import { describe, expect, test } from "vitest";
import {
  candidatesFrom,
  mergeSimilar,
  mergeByScore,
  newPicks,
  parseNewCount,
  pickCandidates,
  relatedCloseness,
  type SimilarSong,
} from "../src/discover/discover";
import { parseArtistOverview } from "../src/spotify/artists";
import { songKey, type RankedSong } from "../src/scoring/rank";

const sim = (name: string, artist: string, match: number): SimilarSong => ({
  name,
  artist,
  match,
  track: { uri: `spotify:track:${name.replace(/\W/g, "")}`, name, artists: [artist] },
  fansOf: null,
});
const seed = { name: "Kill Bill", artists: ["SZA"] };

describe("pickCandidates", () => {
  test("closest first, at most 2 per artist (the seed's artist dominates the top)", () => {
    const picked = pickCandidates(
      [sim("Snooze", "SZA", 1), sim("SOS", "SZA", 1), sim("Low", "SZA", 1), sim("Bad Habit", "Steve Lacy", 0.9)],
      { seed, libraryKeys: new Set() }
    );
    expect(picked.map((s) => s.name)).toEqual(["Snooze", "SOS", "Bad Habit"]);
  });

  test("skips the seed and songs already in the library (any version)", () => {
    const libraryKeys = new Set([songKey({ name: "Snooze", artists: ["SZA"] })]);
    const picked = pickCandidates(
      [sim("Kill Bill", "SZA", 1), sim("Snooze (Acoustic)", "SZA", 0.9), sim("Pain", "PinkPantheress", 0.5)],
      { seed, libraryKeys }
    );
    expect(picked.map((s) => s.name)).toEqual(["Pain"]);
  });

  test("stops at max", () => {
    const many = Array.from({ length: 10 }, (_, i) => sim(`Song ${i}`, `Artist ${i}`, 1 - i / 10));
    expect(pickCandidates(many, { seed, libraryKeys: new Set(), max: 4 })).toHaveLength(4);
  });
});

describe("candidates from Spotify artists", () => {
  test("relatedCloseness: 0.9 for the most related artist, down to 0.5", () => {
    expect(relatedCloseness(0, 20)).toBeCloseTo(0.9);
    expect(relatedCloseness(19, 20)).toBeCloseTo(0.5);
    expect(relatedCloseness(0, 1)).toBeCloseTo(0.9);
  });

  test("candidatesFrom keeps each artist's most-played order and where it came from", () => {
    const track = (name: string) => ({ uri: `spotify:track:${name}`, name, artists: ["Steve Lacy"] });
    const list = candidatesFrom([{ artist: "Steve Lacy", tracks: [track("BadHabit"), track("Dark")], match: 0.9, fansOf: "SZA" }]);
    expect(list.map((s) => [s.name, s.artist, s.match, s.fansOf])).toEqual([
      ["BadHabit", "Steve Lacy", 0.9, "SZA"],
      ["Dark", "Steve Lacy", 0.9, "SZA"],
    ]);
  });

  test("parseArtistOverview reads related artists and playable top tracks with covers", () => {
    const res = {
      data: {
        artistUnion: {
          relatedContent: { relatedArtists: { items: [{ uri: "spotify:artist:a", profile: { name: "Frank Ocean" } }, { profile: {} }] } },
          discography: {
            topTracks: {
              items: [
                {
                  track: {
                    uri: "spotify:track:1",
                    name: "Flower",
                    artists: { items: [{ profile: { name: "Justice" } }] },
                    playability: { playable: true },
                    albumOfTrack: {
                      coverArt: {
                        sources: [
                          { url: "https://i.scdn.co/image/ab67616d00001e02aaa" },
                          { url: "https://i.scdn.co/image/ab67616d00004851aaa" },
                        ],
                      },
                    },
                  },
                },
                { track: { uri: "spotify:track:2", name: "Gone", playability: { playable: false } } },
                { track: { uri: "spotify:episode:3", name: "Not a song" } },
              ],
            },
          },
        },
      },
    };
    expect(parseArtistOverview(res)).toEqual({
      related: [{ uri: "spotify:artist:a", name: "Frank Ocean" }],
      topTracks: [
        {
          uri: "spotify:track:1",
          name: "Flower",
          artists: ["Justice"],
          cover: "https://i.scdn.co/image/ab67616d00001e02aaa",
          coverSmall: "https://i.scdn.co/image/ab67616d00004851aaa",
        },
      ],
    });
    expect(parseArtistOverview({})).toEqual({ related: [], topTracks: [] });
  });
});

describe("mergeSimilar with Spotify tracks", () => {
  test("a collab in two artists' top songs counts once, with its best match", () => {
    const track = { uri: "spotify:track:collab", name: "Together", artists: ["A", "B"] };
    const merged = mergeSimilar([
      candidatesFrom([
        { artist: "A", tracks: [track], match: 0.6, fansOf: "S" },
        { artist: "B", tracks: [track], match: 0.8, fansOf: "S" },
      ]),
    ]);
    expect(merged.map((s) => [s.track.uri, s.artist, s.match])).toEqual([["spotify:track:collab", "B", 0.8]]);
  });
});

describe("count chips and merging", () => {
  const song = (uri: string, score: number, newFind = false) =>
    ({
      uri,
      name: uri,
      artists: ["A"],
      tags: [],
      audio: null,
      mood: null,
      tagStatus: "song",
      match: { score },
      ...(newFind ? { newFind: { similarity: 0.5, fansOf: null } } : {}),
    }) as unknown as RankedSong;

  test("newPicks: best N by score, none when off", () => {
    const finds = [song("a", 0.3, true), song("b", 0.9, true), song("c", 0.6, true)];
    expect(newPicks(finds, 2)).toEqual(["b", "c"]);
    expect(newPicks(finds, "off")).toEqual([]);
  });

  test("parseNewCount accepts Off and whole numbers 1 to 50 (Custom)", () => {
    expect(parseNewCount("off")).toBe("off");
    expect(parseNewCount("10")).toBe(10);
    expect(parseNewCount("7")).toBe(7);
    expect(parseNewCount("50")).toBe(50);
    expect(parseNewCount("51")).toBeNull();
    expect(parseNewCount("0")).toBeNull();
    expect(parseNewCount("2.5")).toBeNull();
    expect(parseNewCount("")).toBeNull();
    expect(parseNewCount(null)).toBeNull();
  });

  test("mergeByScore: one best-first list", () => {
    const merged = mergeByScore([song("lib1", 0.8), song("lib2", 0.4)], [song("new1", 0.6, true)]);
    expect(merged.map((s) => s.uri)).toEqual(["lib1", "new1", "lib2"]);
  });
});

// Unit tests for the MusicBrainz / ListenBrainz genre lookup's pure parts,
// with REAL answers recorded on 2026-12-01 (tests/fixtures/musicbrainz.json).
// Run with: npm test

import { describe, expect, test } from "vitest";
import fixture from "./fixtures/musicbrainz.json";
import { artistQuery, bestArtistTags, bestRecording, isListenBrainzAnswer, normTitle, parseListenBrainzTags, pool, recordingQuery } from "../src/musicbrainz/match";
import { cleanTags } from "../src/tags/cleanTags";

describe("normTitle", () => {
  test.each([
    ["Snooze (Acoustic)", "snooze"],
    ["Blinding Lights - Remastered 2020", "blinding lights"],
    ["Beyoncé", "beyonce"],
    ["Rock & Roll", "rock and roll"],
    ["  Hello,   World! ", "hello world"],
  ])("%s -> %s", (title, expected) => {
    expect(normTitle(title)).toBe(expected);
  });
});

describe("queries", () => {
  test("names with quotes or special characters can't break the search", () => {
    expect(recordingQuery("AC/DC", 'Say "Hi"')).toBe('recording:"Say \\"Hi\\"" AND artist:"AC\\/DC"');
    expect(artistQuery("Panic! at the Disco")).toBe('artist:"Panic\\! at the Disco"');
  });
});

describe("bestRecording (real search answer)", () => {
  test("Often by The Weeknd: the first matching version that has labels", () => {
    expect(bestRecording(fixture.recordingSearch, "The Weeknd", "Often")).toEqual({ id: fixture.chosenId });
  });

  test("another artist or another title = not found (never a guess)", () => {
    expect(bestRecording(fixture.recordingSearch, "Drake", "Often")).toBeNull();
    expect(bestRecording(fixture.recordingSearch, "The Weeknd", "Often (Remix)")).toEqual({ id: fixture.chosenId }); // brackets ignored
    expect(bestRecording(fixture.recordingSearch, "The Weeknd", "Oftener")).toBeNull();
    expect(bestRecording({}, "The Weeknd", "Often")).toBeNull();
  });

  test("a low search score doesn't count", () => {
    const weak = { recordings: fixture.recordingSearch.recordings.map((r) => ({ ...r, score: 60 })) };
    expect(bestRecording(weak, "The Weeknd", "Often")).toBeNull();
  });
});

describe("parseListenBrainzTags (real answer)", () => {
  const tags = parseListenBrainzTags(fixture.listenbrainz, fixture.chosenId);

  test("song + album labels together, artist labels apart, each level scaled to 100", () => {
    expect(tags.song.find((t) => t.name === "alternative r&b")?.count).toBe(100);
    expect(tags.song.find((t) => t.name === "trap soul")?.count).toBe(100);
    expect(tags.artist.find((t) => t.name === "r&b")?.count).toBe(100);
    expect(tags.artist.find((t) => t.name === "pop")?.count).toBeCloseTo((3 / 14) * 100);
  });

  test("after cleanup only real genres are left (chart and language labels dropped)", () => {
    const names = cleanTags(tags.song, { artistNames: ["The Weeknd"], title: "Often" }).map((t) => t.name);
    expect(names).toContain("alternative r&b");
    expect(names).toContain("trap soul");
    expect(names).not.toContain("offizielle charts");
    expect(names).not.toContain("english");
  });

  test("an unknown recording gives no labels", () => {
    expect(parseListenBrainzTags({}, "nope")).toEqual({ song: [], artist: [] });
  });
});

describe("bestArtistTags (real artist search)", () => {
  test("The Weeknd's labels; a similar name with a low score doesn't count", () => {
    const tags = bestArtistTags(fixture.artistSearch, "The Weeknd");
    expect(tags.find((t) => t.name === "r&b")?.count).toBe(100);
    expect(tags.find((t) => t.name === "pop")?.count).toBeCloseTo((4 / 15) * 100);
    expect(bestArtistTags(fixture.artistSearch, "The Weeknd's Hair")).toEqual([]);
    expect(bestArtistTags(fixture.artistSearch, "Someone Else")).toEqual([]);
  });
});

describe("pool", () => {
  test("one entry per name, the highest count wins", () => {
    expect(pool([[{ name: "Pop", count: 40 }], [{ name: "pop", count: 90 }, { name: "rock", count: 10 }]])).toEqual([
      { name: "pop", count: 90 },
      { name: "rock", count: 10 },
    ]);
  });
});

describe("isListenBrainzAnswer (errors must never become \"no genres\")", () => {
  const id = "abc-123";
  test("a known recording (keyed by its id) or an empty {} is an answer", () => {
    expect(isListenBrainzAnswer({ [id]: { tag: {} } }, id)).toBe(true);
    expect(isListenBrainzAnswer({}, id)).toBe(true);
    expect(isListenBrainzAnswer({ "merged-id": { tag: {} } }, id)).toBe(true); // keyed by another id
  });

  test("errors are not answers", () => {
    expect(isListenBrainzAnswer(new Error("offline"), id)).toBe(false); // what a thrown error looks like
    expect(isListenBrainzAnswer({ status: 503, message: "busy" }, id)).toBe(false);
    expect(isListenBrainzAnswer({ code: 429, error: "Too many requests" }, id)).toBe(false);
    expect(isListenBrainzAnswer({ message: "Service unavailable" }, id)).toBe(false);
    expect(isListenBrainzAnswer({ "other-id": null }, id)).toBe(false);
    expect(isListenBrainzAnswer({ [id]: null }, id)).toBe(false);
    expect(isListenBrainzAnswer(null, id)).toBe(false);
    expect(isListenBrainzAnswer("503", id)).toBe(false);
    expect(isListenBrainzAnswer([], id)).toBe(false);
  });
});

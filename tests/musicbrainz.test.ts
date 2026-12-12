// Unit tests for the MusicBrainz / ListenBrainz genre lookup's pure parts,
// with REAL answers recorded on 2026-12-01 (tests/fixtures/musicbrainz.json).
// Run with: npm test

import { afterEach, describe, expect, test, vi } from "vitest";
import fixture from "./fixtures/musicbrainz.json";
import { artistQuery, bestArtistTags, bestRecording, isListenBrainzAnswer, looksLikeHtmlPage, normTitle, parseListenBrainzTags, pool, recordingQuery } from "../src/musicbrainz/match";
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

// Since 2026-12 ListenBrainz sometimes answers with a "Verifying your browser"
// page (HTML, HTTP 200) instead of JSON. That's "busy": wait and ask again.
const CHALLENGE = "<!DOCTYPE html><html><head><title>Verifying your browser</title></head><body></body></html>";
const PARSE_ERROR = new SyntaxError(`Unexpected token '<', "<!DOCTYPE "... is not valid JSON`);

describe("looksLikeHtmlPage", () => {
  test("a web page or the JSON error it causes counts", () => {
    expect(looksLikeHtmlPage(CHALLENGE)).toBe(true);
    expect(looksLikeHtmlPage("  \n<html>")).toBe(true);
    expect(looksLikeHtmlPage(PARSE_ERROR)).toBe(true);
    expect(looksLikeHtmlPage({ message: PARSE_ERROR.message })).toBe(true);
    expect(looksLikeHtmlPage({ body: CHALLENGE })).toBe(true);
  });

  test("real answers and other errors don't", () => {
    expect(looksLikeHtmlPage(fixture.listenbrainz)).toBe(false);
    expect(looksLikeHtmlPage({})).toBe(false);
    expect(looksLikeHtmlPage(new Error("offline"))).toBe(false);
    expect(looksLikeHtmlPage({ status: 503, message: "busy" })).toBe(false);
    expect(looksLikeHtmlPage(null)).toBe(false);
  });
});

describe("musicbrainzLookup with a browser-check page (fake CosmosAsync)", () => {
  // MusicBrainz search answers normally; ListenBrainz answers with `labels()`.
  function fakeSpotify(labels: () => any) {
    const get = vi.fn(async (url: string) => {
      if (url.includes("musicbrainz.org")) return fixture.recordingSearch;
      return labels();
    });
    (globalThis as any).Spicetify = { CosmosAsync: { get } };
    return get;
  }
  afterEach(() => {
    delete (globalThis as any).Spicetify;
    vi.useRealTimers();
  });

  // A fresh copy of the client per test, with its own rate limiters (they
  // live on globalThis and are picked up when the module loads), so no test
  // inherits another's booked request slots.
  async function freshClient() {
    delete (globalThis as any).__prismGenreLimiters;
    vi.resetModules();
    return import("../src/musicbrainz/client");
  }

  async function run(promise: Promise<unknown>) {
    const settled = promise.then(
      (value) => ({ value }),
      (error) => ({ error })
    );
    await vi.runAllTimersAsync();
    return settled as Promise<{ value?: any; error?: unknown }>;
  }

  test("a page (returned or thrown) is retried, then the real labels come through", async () => {
    vi.useFakeTimers();
    const { musicbrainzLookup } = await freshClient();
    let calls = 0;
    const get = fakeSpotify(() => {
      calls++;
      if (calls === 1) return CHALLENGE;
      if (calls === 2) throw PARSE_ERROR;
      return fixture.listenbrainz;
    });
    const { value, error } = await run(musicbrainzLookup("The Weeknd", "Often"));
    expect(error).toBeUndefined();
    expect(value.songTags.find((t: any) => t.name === "trap soul")).toBeTruthy();
    expect(get.mock.calls.filter(([url]) => String(url).includes("listenbrainz"))).toHaveLength(3);
  });

  test("a page every time ends as BUSY, never as \"no genres\" (so nothing is cached)", async () => {
    vi.useFakeTimers();
    const { isGenreLookupBusy, musicbrainzLookup } = await freshClient();
    fakeSpotify(() => {
      throw PARSE_ERROR;
    });
    const { value, error } = await run(musicbrainzLookup("The Weeknd", "Often"));
    expect(value).toBeUndefined(); // not null = "song not found / no genres"
    expect(isGenreLookupBusy(error)).toBe(true);
  });
});

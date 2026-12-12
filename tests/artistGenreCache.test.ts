// Saved artist genres for New finds (src/discover/artistGenreCache.ts), with a
// fake lookup and clock. Run with: npm test

import { describe, expect, test, vi } from "vitest";
import { cachedArtistGenres } from "../src/discover/artistGenreCache";
import { GenreLookupError } from "../src/musicbrainz/client";
import { EMPTY_MAX_AGE_DAYS, MAX_AGE_DAYS, TagCache } from "../src/scan/tagCache";
import type { SourcedTag } from "../src/tags/combineTags";

const DAY = 24 * 60 * 60 * 1000;
const rnb: SourcedTag[] = [{ name: "r&b", weight: 1, source: "artist" }];

function setup(answer: () => Promise<SourcedTag[]>, cache = new TagCache()) {
  let now = 1_000_000;
  const lookUp = vi.fn(answer);
  const deps = { cache, now: () => now, lookUp };
  return { deps, lookUp, cache, later: (days: number) => (now += days * DAY) };
}

describe("cachedArtistGenres", () => {
  test("a new artist is looked up once, then comes from the saved cache", async () => {
    const { deps, lookUp } = setup(async () => rnb);
    expect(await cachedArtistGenres("The Weeknd", deps)).toEqual(rnb);
    expect(await cachedArtistGenres("the weeknd ", deps)).toEqual(rnb); // same artist, other spelling of case/space
    expect(lookUp).toHaveBeenCalledTimes(1);
  });

  test("survives a restart: saved as JSON, read back, no new lookup", async () => {
    const first = setup(async () => rnb);
    await cachedArtistGenres("SZA", first.deps);
    const restarted = setup(async () => [], new TagCache(first.cache.toJSON(first.deps.now())));
    expect(await cachedArtistGenres("SZA", restarted.deps)).toEqual(rnb);
    expect(restarted.lookUp).not.toHaveBeenCalled();
  });

  test("'no genres' is saved too, but asked again after 30 days", async () => {
    const { deps, lookUp, later } = setup(async () => []);
    expect(await cachedArtistGenres("Unknown Band", deps)).toEqual([]);
    later(EMPTY_MAX_AGE_DAYS - 1);
    await cachedArtistGenres("Unknown Band", deps);
    expect(lookUp).toHaveBeenCalledTimes(1);
    later(2);
    await cachedArtistGenres("Unknown Band", deps);
    expect(lookUp).toHaveBeenCalledTimes(2);
  });

  test("found genres last 180 days", async () => {
    const { deps, lookUp, later } = setup(async () => rnb);
    await cachedArtistGenres("Drake", deps);
    later(MAX_AGE_DAYS - 1);
    await cachedArtistGenres("Drake", deps);
    expect(lookUp).toHaveBeenCalledTimes(1);
    later(2);
    await cachedArtistGenres("Drake", deps);
    expect(lookUp).toHaveBeenCalledTimes(2);
  });

  test("a busy or failed lookup is NOT saved (never remembered as 'no genres')", async () => {
    let fail = true;
    const { deps, lookUp, cache } = setup(async () => {
      if (fail) throw new GenreLookupError("genre lookup failed (503)", true);
      return rnb;
    });
    await expect(cachedArtistGenres("Lorde", deps)).rejects.toBeInstanceOf(GenreLookupError);
    expect(cache.size).toBe(0);
    fail = false;
    expect(await cachedArtistGenres("Lorde", deps)).toEqual(rnb); // asked again
    expect(lookUp).toHaveBeenCalledTimes(2);
  });
});

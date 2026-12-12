// Unit tests for the scan engine, with a FAKE Spotify/genre lookup/clock.
// Run with: npm test

import { describe, expect, test, vi } from "vitest";
import {
  scanSongs,
  summarize,
  tagStatusOf,
  timeLeftText,
  type ScanDeps,
} from "../src/scan/scan";
import { TagCache } from "../src/scan/tagCache";
import { MoodCache } from "../src/scan/moodCache";

// A fake lookup error with a code, like the old Last.fm ones: 29 = "slow
// down" (retried), 10 = "fatal" (stops the whole scan). The real lookup
// (MusicBrainz) only has "busy"; the fatal path stays tested for the engine.
class FakeError extends Error {
  code: number;
  constructor(code: number, message: string) {
    super(`fake error ${code}: ${message}`);
    this.code = code;
  }
}
import type { SongTagsResult } from "../src/tags/getSongTags";

const track = (id: string, artist = "Band") => ({ uri: `spotify:track:${id}`, name: `Song ${id}`, artists: [artist] });
const songTags = (name: string): SongTagsResult => ({
  tags: [{ name, weight: 1, source: "track" }],
  titlesTried: [],
  matchedTitle: "x",
  usedArtistTags: false,
});
const bpm = { bpm: 100, key: "C", mode: "major" as const, camelot: "8B" };

// Builds fake deps. `tagsFor` decides each song's answer (or an Error to throw).
function fakeDeps(tagsFor: (name: string) => SongTagsResult | Error, cache = new TagCache()) {
  const slept: number[] = [];
  const deps: ScanDeps = {
    getAudio: vi.fn(async (uris: string[]) => new Map(uris.map((u) => [u, bpm]))),
    getTags: vi.fn(async (song) => {
      const answer = tagsFor(song.name);
      if (answer instanceof Error) throw answer;
      return answer;
    }),
    cache,
    saveCache: vi.fn(),
    clock: { now: () => 0, sleep: async (ms) => void slept.push(ms) },
    isFatal: (e) => e instanceof FakeError && e.code === 10,
    isRateLimit: (e) => e instanceof FakeError && e.code === 29,
  };
  return { deps, slept };
}

describe("scanSongs", () => {
  test("gets tags + BPM/key for every song, in the original order", async () => {
    const { deps } = fakeDeps(() => songTags("r&b"));
    const { songs, cancelled } = await scanSongs([track("a"), track("b"), track("c")], deps);
    expect(songs.map((s) => s.uri)).toEqual(["spotify:track:a", "spotify:track:b", "spotify:track:c"]);
    expect(songs.every((s) => s.tagStatus === "song" && s.audio?.bpm === 100)).toBe(true);
    expect(cancelled).toBe(false);
    expect(deps.getAudio).toHaveBeenCalledTimes(1); // all songs in one batch call
  });

  test("songs already in the cache skip the genre lookup", async () => {
    const cache = new TagCache();
    cache.set("spotify:track:a", { tags: [{ name: "cached", weight: 1, source: "track" }], matchedTitle: "x" }, 0);
    const { deps } = fakeDeps(() => songTags("fresh"), cache);
    const progress: number[] = [];
    const { songs } = await scanSongs([track("a"), track("b")], deps, (p) => progress.push(p.fromCache));
    expect(songs.map((s) => s.tags[0].name)).toEqual(["cached", "fresh"]);
    expect(deps.getTags).toHaveBeenCalledTimes(1);
    expect(progress.at(-1)).toBe(1);
  });

  test("new results go into the cache and the cache is saved", async () => {
    const { deps } = fakeDeps(() => songTags("pop"));
    await scanSongs([track("a")], deps);
    expect(deps.cache.get("spotify:track:a", 0)?.tags[0].name).toBe("pop");
    expect(deps.saveCache).toHaveBeenCalled();
  });

  test("saves the cache every `saveEvery` songs, not only at the end", async () => {
    const { deps } = fakeDeps(() => songTags("pop"));
    await scanSongs([track("a"), track("b"), track("c"), track("d"), track("e")], deps, undefined, undefined, {
      saveEvery: 2,
      concurrency: 1,
    });
    expect(deps.saveCache).toHaveBeenCalledTimes(3); // after 2, after 4, and the leftover 1 at the end
  });

  test("rate limit (error 29): waits 10 s, 20 s... then retries the same song", async () => {
    let calls = 0;
    const { deps, slept } = fakeDeps(() => (++calls <= 2 ? new FakeError(29, "slow down") : songTags("pop")));
    const { songs } = await scanSongs([track("a")], deps);
    // Slept in short slices (so Cancel is noticed), 10 s + 20 s in all.
    expect(slept.every((ms) => ms <= 500)).toBe(true);
    expect(slept.reduce((sum, ms) => sum + ms, 0)).toBe(30_000);
    expect(songs[0].tagStatus).toBe("song");
  });

  test("Cancel during a rate-limit wait stops at once: no long sleep, no retry", async () => {
    let stopped = false;
    const { deps, slept } = fakeDeps(() => {
      stopped = true; // the user clicks Cancel while this lookup is busy
      return new FakeError(29, "slow down");
    });
    const { songs, cancelled } = await scanSongs([track("a"), track("b")], deps, undefined, () => stopped, { concurrency: 1 });
    expect(deps.getTags).toHaveBeenCalledTimes(1);
    expect(slept).toEqual([]);
    expect(songs).toEqual([]);
    expect(cancelled).toBe(true);
  });

  test("the lookup is told when to give up (Cancel)", async () => {
    let stopped = false;
    const { deps } = fakeDeps(() => songTags("pop"));
    await scanSongs([track("a")], deps, undefined, () => stopped);
    const stopCheck = (deps.getTags as any).mock.calls[0][1] as () => boolean;
    expect(stopCheck()).toBe(false);
    stopped = true;
    expect(stopCheck()).toBe(true);
  });

  test("gives up on a song after too many rate limits, but keeps scanning the others", async () => {
    const { deps } = fakeDeps((name) => (name === "Song a" ? new FakeError(29, "slow down") : songTags("pop")));
    const progress: number[] = [];
    const { songs } = await scanSongs([track("a"), track("b")], deps, (p) => progress.push(p.failed), undefined, {
      maxRetries: 2,
    });
    expect(songs.map((s) => s.tagStatus)).toEqual(["error", "song"]);
    expect(progress.at(-1)).toBe(1);
    // A busy song is never cached (so not as "no genres" either): the next scan asks again.
    expect(deps.cache.get("spotify:track:a", 0)).toBeFalsy();
    expect(deps.cache.get("spotify:track:b", 0)).toBeTruthy();
  });

  test("other errors fail just that song (no retries)", async () => {
    const { deps, slept } = fakeDeps((name) => (name === "Song a" ? new Error("network") : songTags("pop")));
    const { songs } = await scanSongs([track("a"), track("b")], deps);
    expect(songs.map((s) => s.tagStatus)).toEqual(["error", "song"]);
    expect(slept).toEqual([]);
  });

  test("a fatal error stops the whole scan with that error, after saving the cache", async () => {
    const { deps } = fakeDeps((name) => (name === "Song b" ? new FakeError(10, "Invalid API key") : songTags("pop")));
    await expect(
      scanSongs([track("a"), track("b"), track("c"), track("d")], deps, undefined, undefined, { concurrency: 1 })
    ).rejects.toThrow("fake error 10");
    expect(deps.getTags).toHaveBeenCalledTimes(2); // stopped right after the bad answer
    expect(deps.saveCache).toHaveBeenCalled(); // song a's tags kept for next time
  });

  test("Cancel: returns what was scanned so far and says it was cancelled", async () => {
    const { deps } = fakeDeps(() => songTags("pop"));
    let done = 0;
    const { songs, cancelled } = await scanSongs(
      [track("a"), track("b"), track("c")],
      deps,
      (p) => (done = p.done),
      () => done >= 1,
      { concurrency: 1 }
    );
    expect(songs).toHaveLength(1);
    expect(cancelled).toBe(true);
  });

  test("BPM/key failing doesn't stop the scan", async () => {
    const { deps } = fakeDeps(() => songTags("pop"));
    deps.getAudio = async () => {
      throw new Error("Spotify changed something");
    };
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { songs } = await scanSongs([track("a")], deps);
    expect(songs[0]).toMatchObject({ tagStatus: "song", audio: null });
  });
});

describe("scanSongs: lyrics mood", () => {
  const withMood = (get: (uri: string) => Promise<any>, cache = new MoodCache()) => {
    const { deps } = fakeDeps(() => songTags("pop"));
    deps.mood = { get: vi.fn(get), cache, save: vi.fn() };
    return deps;
  };

  test("each song gets its mood; no mood deps = mood null", async () => {
    const deps = withMood(async (uri) => (uri.endsWith("a") ? { dark: 1 } : null));
    const { songs } = await scanSongs([track("a"), track("b")], deps);
    expect(songs.map((s) => s.mood)).toEqual([{ dark: 1 }, null]);

    const { deps: plain } = fakeDeps(() => songTags("pop"));
    expect((await scanSongs([track("a")], plain)).songs[0].mood).toBeNull();
  });

  test("cached moods (including 'none') skip Spotify; new ones are cached and saved", async () => {
    const cache = new MoodCache();
    cache.set("spotify:track:a", null, 0);
    const deps = withMood(async () => ({ love: 1 }), cache);
    const { songs } = await scanSongs([track("a"), track("b")], deps);
    expect(deps.mood!.get).toHaveBeenCalledTimes(1);
    expect(songs.map((s) => s.mood)).toEqual([null, { love: 1 }]);
    expect(cache.get("spotify:track:b", 0)).toEqual({ love: 1 });
    expect(deps.mood!.save).toHaveBeenCalled();
  });

  test("a failed mood lookup = mood unknown, NOT cached, scan carries on", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const deps = withMood(async () => {
      throw new Error("429");
    });
    const { songs, moodFailed } = await scanSongs([track("a")], deps);
    expect(songs[0]).toMatchObject({ tagStatus: "song", mood: null });
    expect(moodFailed).toBe(1);
    expect(deps.mood!.cache.get("spotify:track:a", 0)).toBeUndefined();
  });
});

describe("tagStatusOf / summarize", () => {
  test.each([
    [[{ name: "pop", weight: 1, source: "track" }], "song"],
    [[{ name: "pop", weight: 1, source: "track" }, { name: "x", weight: 0.5, source: "artist" }], "song"],
    [[{ name: "pop", weight: 0.5, source: "artist" }], "artist"],
    [[], "none"],
  ])("%j -> %s", (tags, status) => {
    expect(tagStatusOf(tags as any)).toBe(status);
  });

  test("summarize counts each kind", () => {
    const base = { uri: "u", name: "n", artists: [], tags: [] };
    expect(
      summarize([
        { ...base, tagStatus: "song", audio: bpm, mood: { dark: 1 } },
        { ...base, tagStatus: "artist", audio: null, mood: null },
        { ...base, tagStatus: "none", audio: bpm, mood: null },
        { ...base, tagStatus: "error", audio: null, mood: null },
      ])
    ).toEqual({ total: 4, songTags: 1, artistOnly: 1, noTags: 1, failed: 1, withBpm: 2, withMood: 1 });
  });
});

describe("timeLeftText", () => {
  const p = (done: number, total: number, fromCache = 0) => ({ done, total, fromCache, failed: 0 });

  test.each([
    ["too few lookups to guess", p(4, 100), 4_000, null],
    ["cached songs don't count as lookups", p(50, 100, 46), 4_000, null],
    ["10 songs in 10 s, 90 left -> 90 s", p(10, 100), 10_000, "about 2 min left"],
    ["under a minute", p(90, 100), 90_000, "less than a minute left"],
    ["911 songs at 1 s each", p(11, 911), 11_000, "about 15 min left"],
  ])("%s", (_label, progress, elapsed, expected) => {
    expect(timeLeftText(progress, elapsed)).toBe(expected);
  });
});

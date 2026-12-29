// Genre labels from MusicBrainz + ListenBrainz (replaced Last.fm on 2026-12-01,
// when Last.fm's API went paid). Both are free, open and need no key.
// MusicBrainz data: https://musicbrainz.org/doc/MusicBrainz_API
// ListenBrainz metadata: https://listenbrainz.readthedocs.io/en/latest/users/api/metadata.html
// Their tags/genres are CC BY-NC-SA: credited in Settings > About, non-commercial only.
//
// READ-ONLY: only song titles and artist names are sent.
//
// Requests go through Spicetify.CosmosAsync (Spotify's own request layer), not
// fetch(): measured 2026-12-01, plain fetch from Spotify's page got many
// "503 busy" answers (it can't send the User-Agent MusicBrainz asks apps for),
// CosmosAsync with Prism's User-Agent got none.
//
// Both sites allow about ONE request per second per computer, so every request
// waits its turn (createRateLimiter); parallel scans share these limiters.

import { version as PRISM_VERSION } from "../../package.json";
import { createRateLimiter } from "../scan/limits";
import type { SongTagLookup } from "../tags/getSongTags";
import type { RawTag } from "../tags/rawTag";
import {
  artistQuery,
  bestArtistTags,
  bestRecording,
  isListenBrainzAnswer,
  looksLikeHtmlPage,
  parseListenBrainzTags,
  recordingQuery,
} from "./match";

const USER_AGENT = `Prism/${PRISM_VERSION} ( https://github.com/hellovvn/spicetify-prism )`;
const MUSICBRAINZ = "https://musicbrainz.org/ws/2";
const LISTENBRAINZ = "https://api.listenbrainz.org/1";

// A bit under 1 per second, so small timing jitter doesn't trip the limit.
// ONE pair of limiters for the whole window: the page and the always-on script
// are separate bundles, and each having its own limiter let them send ~2
// requests a second together (MusicBrainz answered 503, found 2026-12-01).
const shared = ((globalThis as any).__prismGenreLimiters ??= {
  musicbrainz: createRateLimiter(0.9),
  listenbrainz: createRateLimiter(0.9),
}) as { musicbrainz: () => Promise<void>; listenbrainz: () => Promise<void> };
const waitForMusicBrainz = shared.musicbrainz;
const waitForListenBrainz = shared.listenbrainz;

// "busy" = the site asked us to slow down (HTTP 503/429, or a browser-check
// page instead of JSON): the scan waits and
// tries the same song again. Anything else (offline, server error) skips the song.
export class GenreLookupError extends Error {
  busy: boolean;
  constructor(message: string, busy: boolean) {
    super(message);
    this.busy = busy;
  }
}

export const isGenreLookupBusy = (error: unknown) => error instanceof GenreLookupError && error.busy;

// The lookup was stopped part-way (Cancel). Not busy, so it's never retried.
export class GenreLookupStopped extends GenreLookupError {
  constructor() {
    super("genre lookup stopped", false);
  }
}

// One GET through CosmosAsync. Like the lyrics lookup (src/spotify/lyrics.ts),
// CosmosAsync sometimes THROWS an error and sometimes RETURNS it as
// { code, message }, so both are handled. A THROWN error is never an answer
// (isAnswer only judges what CosmosAsync returned). Busy answers are retried
// up to 4 times here (2, 4, 8, 16 s) before giving up to the scan's own
// retries. `shouldStop` (Cancel) ends the wait early: GenreLookupStopped.
async function getJson(
  url: string,
  wait: () => Promise<void>,
  isAnswer: (data: any) => boolean,
  shouldStop: () => boolean = () => false
): Promise<any> {
  // Dev-only test switch (debug hook fakeGenreBusy): every lookup answers busy
  // at once, so the "MusicBrainz is busy" screens can be checked any time.
  // Only that hook sets it. Not behind DEV_TOOLS: a second use of DEV_TOOLS in the
  // always-on script stops esbuild from removing the hook from the public build.
  if ((globalThis as any).__prismFakeGenreBusy) throw new GenreLookupError("genre lookup failed (busy: test switch)", true);
  for (let attempt = 0; ; attempt++) {
    if (shouldStop()) throw new GenreLookupStopped();
    await wait();
    let data: any;
    let threw = false;
    try {
      data = await Spicetify.CosmosAsync.get(url, undefined, { "User-Agent": USER_AGENT, Accept: "application/json" });
    } catch (error: any) {
      data = error;
      threw = true;
    }
    if (!threw && isAnswer(data)) return data;
    const code = Number(data?.code ?? data?.status);
    // A web page instead of JSON (ListenBrainz's "Verifying your browser"
    // check, 2026-12) counts as busy: wait and ask again, never work around it.
    const page = looksLikeHtmlPage(data);
    const busy = page || code === 503 || code === 429 || /\b(503|429)\b/.test(String(data?.message ?? data));
    if (busy && attempt < 4) {
      if (!(await sleepUnlessStopped(2000 * 2 ** attempt, shouldStop))) throw new GenreLookupStopped();
      continue;
    }
    const reason = page ? "busy: got a web page instead of data" : code || String(data?.message ?? data).slice(0, 80);
    throw new GenreLookupError(`genre lookup failed (${reason})`, busy);
  }
}

// Waits `ms` in short slices so Cancel is noticed within half a second.
// false = stopped early.
async function sleepUnlessStopped(ms: number, shouldStop: () => boolean): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (shouldStop()) return false;
    await new Promise((resolve) => setTimeout(resolve, Math.min(500, end - Date.now())));
  }
  return !shouldStop();
}

// Labels for one song (title + main artist), or null when MusicBrainz doesn't
// know the song. Two requests: MusicBrainz search, then ListenBrainz labels.
export const musicbrainzLookup: SongTagLookup = (artist, title) => lookUpSong(artist, title, () => false);

// The same lookup, giving up early (GenreLookupStopped) once shouldStop() is
// true, so Cancel doesn't wait out the busy retries. Used by scans.
export const musicbrainzLookupUntil =
  (shouldStop: () => boolean): SongTagLookup =>
  (artist, title) =>
    lookUpSong(artist, title, shouldStop);

async function lookUpSong(artist: string, title: string, shouldStop: () => boolean) {
  const search = await getJson(
    `${MUSICBRAINZ}/recording?fmt=json&limit=10&query=${encodeURIComponent(recordingQuery(artist, title))}`,
    waitForMusicBrainz,
    (data) => Array.isArray(data?.recordings),
    shouldStop
  );
  const found = bestRecording(search, artist, title);
  if (!found) return null;
  const labels = await getJson(
    `${LISTENBRAINZ}/metadata/recording/?recording_mbids=${found.id}&inc=tag`,
    waitForListenBrainz,
    // A known recording answers with its id as the key; an unknown one with {}.
    (data) => isListenBrainzAnswer(data, found.id),
    shouldStop
  );
  const tags = parseListenBrainzTags(labels, found.id);
  return { songTags: tags.song, artistTags: tags.artist };
}

// An ARTIST's labels (New finds: one request per artist, not per song).
// [] = MusicBrainz doesn't know the artist or has no labels for them.
export async function musicbrainzArtistTags(name: string): Promise<RawTag[]> {
  const search = await getJson(
    `${MUSICBRAINZ}/artist?fmt=json&limit=5&query=${encodeURIComponent(artistQuery(name))}`,
    waitForMusicBrainz,
    (data) => Array.isArray(data?.artists)
  );
  return bestArtistTags(search, name);
}

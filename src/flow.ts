// The Prism flow's "work" (no UI): load the seed, scan the sources, create
// the playlist. The page (src/ui/PrismPage.tsx) calls these.
//
// Moved here from the old entry file in step 12a, when Prism became
// its own page. READ-ONLY except createFromPreview, which writes ONLY through
// src/spotify/write.ts.

import { getPlaylistCover, getPlaylistName, getSources, getSourceTracks, getTrackInfo, isInRootlist } from "./spotify/read";
import { artistOverview, mainArtistUri } from "./spotify/artists";
import { isGenreLookupBusy, musicbrainzArtistTags, musicbrainzLookupUntil } from "./musicbrainz/client";
import { keepAsking, type KeepAskingResult } from "./musicbrainz/keepAsking";
import { candidatesFrom, mergeSimilar, pickCandidates, RELATED_ARTISTS, relatedCloseness, type ArtistSongs, type SimilarSong } from "./discover/discover";
import { tagMatch } from "./scoring/score";
import {
  addSongToPlaylist,
  createMergedPlaylist,
  createPrismPlaylist,
  finishPrismPlaylist,
  HalfCreatedPlaylistError,
  PrismWriteError,
  type MergeResult,
} from "./spotify/write";
import { hasSong, rankPlaylists, type CandidatePlaylist, type FitSong, type PlaylistFit } from "./addto/fitPlaylists";
import type { TrackInfo } from "./spotify/read";
import { LOG_PREFIX } from "./log";
import { countFeature } from "./usage/countFeature";
import {
  loadArtistTagCacheText,
  loadMoodCacheText,
  loadPlaylistRecordsText,
  loadTagCacheText,
  saveArtistTagCacheText,
  saveMoodCacheText,
  savePlaylistRecordsText,
  saveTagCacheText,
  loadTonesText,
  saveTonesText,
} from "./storage";
import {
  parseTones,
  scoreAgainstTone,
  toneFromGrow,
  toneSummary,
  withTone,
  TONES_CHANGED_EVENT,
  type PlaylistTone,
  type PlaylistTones,
  type ToneSummary,
} from "./tone/tone";
import {
  addRecord,
  buildOrganizeRecord,
  buildRecord,
  estimateRecord,
  parseRecords,
  type PrismPlaylistRecord,
  RECORDS_CHANGED_EVENT,
} from "./stats/playlistStats";
import { mergeTracks, type ScanTrack } from "./scan/tracks";
import { scanSongs, tagStatusOf, type ScanProgress, type ScannedSong } from "./scan/scan";
import { createRateLimiter, realClock, runPool } from "./scan/limits";
import { TagCache } from "./scan/tagCache";
import { cachedArtistGenres } from "./discover/artistGenreCache";
import { MoodCache } from "./scan/moodCache";
import { getLyricsMood, pausingLyricsMood } from "./spotify/lyrics";
import { formatMood, type MoodProfile } from "./mood/lyricsMood";
import { getSongTags } from "./tags/getSongTags";
import { formatAudio, getAudioAttributes } from "./spotify/audio";
import { playlistExtras, type PlaylistExtras } from "./stats/playlistExtras";
import type { SourceOption } from "./sources/sources";
import { combineTags, type SourcedTag } from "./tags/combineTags";
import { cleanTags } from "./tags/cleanTags";
import { songKey, type RankedSong } from "./scoring/rank";
import { playlistOrder } from "./scoring/playlistOrder";
import type { ScanOutcome } from "./ui/ScanScreen";
import { growScorer, seedExclusions, seedId, seedTrackUris, type PlaylistSeedData, type SeedData } from "./scoring/growSeed";
import { blendMood, blendTags, typicalSongs } from "./scoring/playlistSeed";


// Genre lookups (MusicBrainz + ListenBrainz) wait their turn inside
// src/musicbrainz/client.ts (about one request per second each).
// Lyrics come from Spotify: separate, gentle limit.
// Spotify still limits bursts, see pausingLyricsMood in src/spotify/lyrics.ts.
const LYRICS_REQUESTS_PER_SECOND = 5;

// ONE lyrics limiter + 429 pause for the whole window, shared by every scan.
// Per scan, parallel scans (page, side panel, Tone view) each sent 5 a second
// and each kept asking after Spotify's 429. Like the genre limiters
// (src/musicbrainz/client.ts) it lives on globalThis, because the page and the
// always-on script are separate bundles and both run scans.
const lyricsShared = ((globalThis as any).__prismLyricsLimiter ??= {
  wait: createRateLimiter(LYRICS_REQUESTS_PER_SECOND),
  mood: pausingLyricsMood(Date.now),
}) as { wait: () => Promise<void>; mood: (uri: string) => Promise<MoodProfile | null> };

// Saving the caches. Every scan holds its own copy, so a plain save would wipe
// what another scan saved meanwhile: re-read the stored text, merge this copy
// in (newer entry wins, TagCache.absorb), save, and let this copy see the
// others' finds too.
function saveTagCache(cache: TagCache): void {
  const stored = new TagCache(loadTagCacheText());
  stored.absorb(cache);
  cache.absorb(stored);
  saveTagCacheText(stored.toJSON(Date.now()));
}

function saveMoodCache(cache: MoodCache): void {
  const stored = new MoodCache(loadMoodCacheText());
  stored.absorb(cache);
  cache.absorb(stored);
  saveMoodCacheText(stored.toJSON(Date.now()));
}



// Everything the seed screen needs: song details, tags, BPM/key, lyrics mood.
// If anything fails, the error goes back to the page, which shows friendlyError().
export async function loadSeed(uri: string): Promise<SeedData> {
  const track = await getTrackInfo(uri);
  console.log(`${LOG_PREFIX} seed song: ${track.name} - ${track.artists.join(", ")}`);

  // Promise.all starts all three at once and waits for all of them.
  // MusicBrainz busy (even after getJson's retries) no longer stops the page:
  // the seed starts without genres and the screen asks again later.
  let genresPending = false;
  const [result, audioMap, mood] = await Promise.all([
    seedTags(track).catch((error) => {
      if (!isGenreLookupBusy(error)) throw error;
      console.warn(`${LOG_PREFIX} seed genres: MusicBrainz busy, asking again in the background`);
      genresPending = true;
      return { tags: [] as SourcedTag[], matchedTitle: null };
    }),
    getAudioAttributes([uri]),
    seedMood(uri),
  ]);
  const audio = audioMap.get(uri) ?? null;

  console.log(`${LOG_PREFIX} bpm/key: ${formatAudio(audio)}`);
  console.log(`${LOG_PREFIX} ${formatMood(mood)}`); // the mood only, never the lyrics
  console.log(`${LOG_PREFIX} matched title: ${result.matchedTitle ?? "(none: not found on MusicBrainz)"}`);
  const tagList = result.tags
    .map((tag) => `${tag.name} (${tag.weight.toFixed(2)}${tag.source === "artist" ? ", via artist" : ""})`)
    .join(", ");
  console.log(`${LOG_PREFIX} tags: ${tagList || "(none)"}`);

  return { kind: "song", track, tags: result.tags, audio, mood, ...(genresPending ? { genresPending } : {}) };
}

// The seed's genres, asked again while MusicBrainz stays busy (slower each
// time, at most 5.5 min in all, then it gives up). Saved in the tag cache like
// any lookup, so the next Grow from this song has them. shouldStop (the screen
// closed) also ends a try that's already running.
export function askSeedGenresAgain(track: TrackInfo, shouldStop: () => boolean): Promise<KeepAskingResult<SourcedTag[]>> {
  const wait = (ms: number) =>
    new Promise<boolean>((resolve) => {
      const started = Date.now();
      const tick = () => {
        if (shouldStop()) return resolve(false);
        if (Date.now() - started >= ms) return resolve(true);
        setTimeout(tick, 1000);
      };
      tick();
    });
  return keepAsking({
    ask: (outOfTime) => seedTags(track, () => shouldStop() || outOfTime()).then((result) => result.tags),
    isBusy: isGenreLookupBusy,
    wait,
    now: Date.now,
  });
}

// A PLAYLIST as the seed (2026-11-26): its songs scanned like a Grow scan
// (shared caches, so a scanned playlist loads at once), then blended into
// genre chips and an average mood (src/scoring/playlistSeed.ts). READ-ONLY.
export async function loadPlaylistSeed(
  uri: string,
  onProgress: (progress: ScanProgress) => void,
  shouldStop: () => boolean
): Promise<PlaylistSeedData> {
  const [name, cover, tracks] = await Promise.all([
    getPlaylistName(uri).catch(() => null),
    getPlaylistCover(uri).catch(() => null),
    getSourceTracks(uri),
  ]);
  const songTracks = mergeTracks([tracks.filter((track) => track.uri.startsWith("spotify:track:"))]).tracks;
  if (songTracks.length === 0) throw new Error("This playlist has no songs to grow from.");
  console.log(`${LOG_PREFIX} seed playlist: ${songTracks.length} songs`);
  const { songs } = await scanTracks(songTracks, onProgress, shouldStop);
  return {
    kind: "playlist",
    playlist: { uri, name: name ?? "This playlist", cover },
    songs,
    tags: blendTags(songs),
    mood: blendMood(songs.map((song) => song.mood)),
  };
}

// The seed's genre labels: from the tag cache if a scan already looked them
// up, otherwise from MusicBrainz (and then cached, like a scan would).
async function seedTags(
  track: TrackInfo,
  shouldStop: () => boolean = () => false
): Promise<{ tags: SourcedTag[]; matchedTitle: string | null }> {
  const cache = new TagCache(loadTagCacheText());
  const cached = cache.get(track.uri, Date.now());
  if (cached) return cached;
  const result = await getSongTags(track, musicbrainzLookupUntil(shouldStop));
  cache.set(track.uri, { tags: result.tags, matchedTitle: result.matchedTitle }, Date.now());
  saveTagCache(cache);
  return result;
}

// The seed's lyrics mood: from the mood cache if a scan already looked it up,
// otherwise from Spotify (and then cached). A lyrics problem shouldn't stop
// the page: the mood is just "unknown".
async function seedMood(uri: string): Promise<MoodProfile | null> {
  const cache = new MoodCache(loadMoodCacheText());
  const cached = cache.get(uri, Date.now());
  if (cached !== undefined) return cached;
  try {
    const mood = await getLyricsMood(uri);
    cache.set(uri, mood, Date.now());
    saveMoodCache(cache);
    return mood;
  } catch (error) {
    console.warn(`${LOG_PREFIX} lyrics mood failed`, error);
    return null;
  }
}

// Read every song in the chosen sources, then get tags, BPM/key and mood.
// READ-ONLY: the sources are only read.
export async function runScan(
  sources: SourceOption[],
  onProgress: (progress: ScanProgress) => void,
  shouldStop: () => boolean
): Promise<ScanOutcome> {
  // All playlists at once; each is one fast Spotify request.
  const lists = await Promise.all(sources.map((source) => getSourceTracks(source.uri)));
  const { tracks, duplicates } = mergeTracks(lists);
  console.log(`${LOG_PREFIX} scanning ${tracks.length} songs (${duplicates} duplicates removed)`);
  const result = await scanTracks(tracks, onProgress, shouldStop);
  return { ...result, duplicates };
}

// Tags, BPM/key and lyrics mood for these songs (cached songs need no
// genre lookup). Shared by every scan: Grow, Remix and playlist tones.
// `caches`: pass your own to read the scan's finds while it runs (side panel).
async function scanTracks(
  tracks: ScanTrack[],
  onProgress: (progress: ScanProgress) => void,
  shouldStop: () => boolean,
  caches: { tags: TagCache; moods: MoodCache } = { tags: new TagCache(loadTagCacheText()), moods: new MoodCache(loadMoodCacheText()) }
) {
  onProgress({ done: 0, total: tracks.length, fromCache: 0, failed: 0 });

  const { tags: cache, moods: moodCache } = caches;
  const started = Date.now();
  const result = await scanSongs(
    tracks,
    {
      getAudio: getAudioAttributes,
      getTags: (song, stop) => getSongTags(song, musicbrainzLookupUntil(stop)),
      cache,
      saveCache: () => saveTagCache(cache),
      clock: realClock,
      isFatal: () => false,
      isRateLimit: isGenreLookupBusy,
      mood: {
        get: async (uri) => {
          await lyricsShared.wait();
          return lyricsShared.mood(uri);
        },
        cache: moodCache,
        save: () => saveMoodCache(moodCache),
      },
    },
    onProgress,
    shouldStop
  );
  console.log(
    `${LOG_PREFIX} scan ${result.cancelled ? "cancelled" : "finished"}: ${result.songs.length} songs in ${Math.round(
      (Date.now() - started) / 1000
    )} s`
  );
  return result;
}

// ----- Playlist tones (src/tone/tone.ts) -----
// The playlist's songs with their tags, BPM and lyrics mood, for the tone
// editor and the Tone view. READ-ONLY. Songs scanned before come from the
// caches at once; the rest are looked up (MusicBrainz + Spotify) and cached.
export async function loadToneSongs(
  uri: string,
  onProgress: (progress: ScanProgress) => void = () => {},
  shouldStop: () => boolean = () => false
): Promise<ScannedSong[]> {
  // The same song twice in a playlist is scanned (and scored) once.
  const { tracks } = mergeTracks([await getSourceTracks(uri)]);
  return (await scanTracks(tracks, onProgress, shouldStop)).songs;
}

export function loadTones(): PlaylistTones {
  return parseTones(loadTonesText());
}

// Saves (or, with null, removes) a playlist's tone. Only in LocalStorage on
// this computer; the playlist itself is never touched.
export function saveTone(uri: string, tone: PlaylistTone | null): void {
  saveTonesText(JSON.stringify(withTone(loadTones(), uri, tone)));
  window.dispatchEvent(new Event(TONES_CHANGED_EVENT));
}

export { TONES_CHANGED_EVENT };

// "Tone fit" for the stats page and side panel: the playlist's songs scored
// against its tone (null = no tone set). Uses loadToneSongs, so songs are
// usually cached by the Tone view already. Remembered per tone version.
const toneFitCache = new Map<string, Promise<ToneSummary | null>>();

export function loadToneFit(uri: string): Promise<ToneSummary | null> {
  const tone = loadTones()[uri];
  if (!tone) return Promise.resolve(null);
  const key = `${uri}|${tone.updatedAt}`;
  const cached = toneFitCache.get(key);
  if (cached) return cached;
  const fit = loadToneSongs(uri).then((songs) =>
    toneSummary(songs.map((s) => scoreAgainstTone(tone, { tags: s.tags, bpm: s.audio?.bpm ?? null, mood: s.mood })))
  );
  toneFitCache.set(key, fit);
  fit.catch(() => toneFitCache.delete(key)); // a failure isn't remembered
  return fit;
}

// ----- DISCOVER: new finds (build plan 14e) -----
// Songs that fit the seed but are NOT in the user's library. Since 2026-12-01
// they come from Spotify: the seed artist's "Fans also like" artists and their
// top songs (plus the seed artist's own), kept when the ARTIST's MusicBrainz
// genres share a kept chip. READ-ONLY. They only ever go into the NEW playlist
// (createFromPreview). The pure choices are in src/discover/discover.ts.

export interface NewFindsProgress {
  done: number; // steps done: related artists read from Spotify, then artist genres looked up
  total: number;
}

// Answers kept for this session, so Back -> preview again doesn't redo it.
const newFindsCache = new Map<string, RankedSong[]>();
// Artist genres asked for in this session (many seeds share related artists;
// two asks for one artist share one request). Answers are also SAVED between
// sessions (src/discover/artistGenreCache.ts), so a later Grow skips them.
const artistTagsCache = new Map<string, Promise<SourcedTag[]>>();

function artistGenres(name: string, saved: TagCache): Promise<SourcedTag[]> {
  const key = name.toLowerCase();
  let pending = artistTagsCache.get(key);
  if (!pending) {
    pending = cachedArtistGenres(name, {
      cache: saved,
      now: Date.now,
      lookUp: (artist) => musicbrainzArtistTags(artist).then((raw) => combineTags([], cleanTags(raw, { artistNames: [artist] }))),
    });
    artistTagsCache.set(key, pending);
    pending.catch(() => artistTagsCache.delete(key)); // a failure is tried again next time
  }
  return pending;
}

// Saves the artist genres, merged with what's stored now (newer entry wins),
// like saveTagCache, so two searches at once don't wipe each other's finds.
function saveArtistTagCache(cache: TagCache): void {
  const stored = new TagCache(loadArtistTagCacheText());
  stored.absorb(cache);
  saveArtistTagCacheText(stored.toJSON(Date.now()));
}

export async function findNewSongs(
  seed: SeedData,
  kept: SourcedTag[],
  onProgress: (progress: NewFindsProgress) => void,
  shouldStop: () => boolean
): Promise<RankedSong[]> {
  const cacheKey = `${seedId(seed)}|${kept.map((tag) => tag.name).join(",")}`;
  const cached = newFindsCache.get(cacheKey);
  if (cached) return cached;
  const started = Date.now();

  // 1. The seed artists (a playlist seed: the artists of its most typical songs).
  const askAbout = seed.kind === "song" ? [seed.track] : typicalSongs(seed.songs, kept);
  const seedArtists: { uri: string; name: string }[] = [];
  for (const song of askAbout) {
    const uri = await mainArtistUri(song.uri).catch(() => null);
    if (uri && !seedArtists.some((a) => a.uri === uri)) seedArtists.push({ uri, name: song.artists[0] ?? "" });
  }

  // 2. Their own top songs and their related artists' top songs (Spotify).
  const groups: ArtistSongs[] = [];
  const related: { uri: string; name: string; fansOf: string; match: number }[] = [];
  const perSeed = Math.max(1, Math.ceil(RELATED_ARTISTS / Math.max(1, seedArtists.length)));
  for (const artist of seedArtists) {
    const overview = await artistOverview(artist.uri).catch(() => null);
    if (!overview) continue;
    groups.push({ artist: artist.name, tracks: overview.topTracks, match: 1, fansOf: null });
    const list = overview.related.filter((r) => !seedArtists.some((s) => s.uri === r.uri)).slice(0, perSeed);
    list.forEach((r, i) => related.push({ ...r, fansOf: artist.name, match: relatedCloseness(i, list.length) }));
  }
  // Progress covers BOTH slow parts: Spotify's related artists, then one
  // MusicBrainz genre lookup per candidate artist (~1 per second). Until the
  // candidates are known, the second part is estimated as one per artist.
  // (Counting only the first part left the bar at "20 of 20" for 20-40 s.)
  let total = related.length * 2 + seedArtists.length;
  let done = 0;
  onProgress({ done, total });
  await runPool(
    related,
    3,
    async (artist) => {
      const overview = await artistOverview(artist.uri).catch(() => null);
      if (overview) groups.push({ artist: artist.name, tracks: overview.topTracks, match: artist.match, fansOf: artist.fansOf });
      onProgress({ done: ++done, total });
    },
    shouldStop
  );

  // 3. Skip the seed (every seed song) and anything already in the library.
  const library = await libraryIndex();
  const excluded = seedExclusions(seed);
  const libraryKeys = new Set([...library.keys, ...excluded.keys]);
  const similar = mergeSimilar([candidatesFrom(groups)]).filter((s) => !library.uris.has(s.track.uri) && !excluded.uris.has(s.track.uri));
  const candidates = askAbout[0] ? pickCandidates(similar, { seed: askAbout[0], libraryKeys }) : [];

  // 4. Genres per ARTIST (MusicBrainz, one request each), then BPM/key, then
  // the same score as library songs (lyrics mood unknown). Like every Prism
  // song, a new find must share a kept genre; a seed with no genres can't
  // check that, so its new finds are rough guesses on tempo and key.
  const lookedUp = new Set<string>();
  total = done + new Set(candidates.map((c) => c.artist.toLowerCase())).size;
  onProgress({ done, total });
  const withTags: { song: SimilarSong; tags: SourcedTag[] }[] = [];
  const savedArtistTags = new TagCache(loadArtistTagCacheText());
  for (const song of candidates) {
    if (shouldStop()) break;
    let tags: SourcedTag[] = [];
    try {
      tags = await artistGenres(song.artist, savedArtistTags);
    } catch (error) {
      console.warn(`${LOG_PREFIX} new finds: no genres for one artist`, error);
    }
    if (!lookedUp.has(song.artist.toLowerCase())) {
      lookedUp.add(song.artist.toLowerCase());
      onProgress({ done: ++done, total });
    }
    if (kept.length === 0 || tagMatch(kept, tags).score > 0) withTags.push({ song, tags });
  }
  if (lookedUp.size > 0) saveArtistTagCache(savedArtistTags); // keeps new answers (also after Cancel)
  const audio = await getAudioAttributes(withTags.map((e) => e.song.track.uri)).catch(() => new Map());
  const score = growScorer(seed, kept);
  const songs: RankedSong[] = withTags
    .map(({ song, tags }) => {
      const songAudio = audio.get(song.track.uri) ?? null;
      return {
        ...song.track,
        tags,
        audio: songAudio,
        mood: null,
        tagStatus: tagStatusOf(tags),
        match: score({ tags, audio: songAudio, mood: null }),
        newFind: { similarity: song.match, fansOf: song.fansOf },
      };
    })
    .sort((a, b) => b.match.score - a.match.score);
  console.log(
    `${LOG_PREFIX} new finds: ${groups.length} artists, ${candidates.length} candidates, ${songs.length} kept ` +
      `in ${Math.round((Date.now() - started) / 1000)} s`
  );
  if (!shouldStop()) newFindsCache.set(cacheKey, songs);
  return songs;
}

// Every song in the user's library (Liked Songs + every playlist), as URIs
// and "same song" keys. READ-ONLY. Remembered for 5 minutes.
let libraryCache: { at: number; index: Promise<{ uris: Set<string>; keys: Set<string> }> } | null = null;

function libraryIndex(): Promise<{ uris: Set<string>; keys: Set<string> }> {
  if (libraryCache && Date.now() - libraryCache.at < EXTRAS_FRESH_MS) return libraryCache.index;
  const index = (async () => {
    const sources = await getSources();
    // A playlist that can't be read is skipped (its songs may then show up as
    // New finds), but said in the console instead of silently.
    const lists = await Promise.all(
      sources.map((source) =>
        getSourceTracks(source.uri).catch((error) => {
          console.warn(`${LOG_PREFIX} new finds: couldn't read one of your playlists; its songs aren't excluded`, error);
          return [] as ScanTrack[];
        })
      )
    );
    const uris = new Set<string>();
    const keys = new Set<string>();
    for (const track of ([] as ScanTrack[]).concat(...lists)) {
      uris.add(track.uri);
      keys.add(songKey(track));
    }
    return { uris, keys };
  })();
  libraryCache = { at: Date.now(), index };
  index.catch(() => (libraryCache = null));
  return index;
}

// Creates the NEW playlist: the seed first (a seed playlist's songs in their
// own order), then the picks SHUFFLED, with any
// new finds spread through it (playlistOrder).
// All writing happens in src/spotify/write.ts. Returns the new playlist's URI.
//
// If adding the songs failed after the playlist was made, that half-made
// playlist is remembered (same name + seed), and the next Create only adds
// the songs it's missing, instead of making a second playlist.
const halfMadePlaylists = new Map<string, string>(); // `${name}|${seedId}` -> playlist URI

export async function createFromPreview(choice: {
  name: string;
  seed: SeedData;
  kept: SourcedTag[];
  sources: SourceOption[];
  songs: RankedSong[];
}): Promise<string> {
  const { name, seed, kept, sources, songs } = choice;
  const trackUris = [...seedTrackUris(seed), ...playlistOrder(songs).map((song) => song.uri)];
  console.log(
    `${LOG_PREFIX} creating "${name}" with ${trackUris.length} songs ` +
      `(tags: ${kept.map((tag) => tag.name).join(", ")}; from: ${sources.map((s) => s.name).join(", ")})`
  );
  const retryKey = `${name.trim()}|${seedId(seed)}`;
  const playlistUri = await createOrFinish(retryKey, name, trackUris);
  console.log(`${LOG_PREFIX} created ${playlistUri}`);
  countFeature("grow");
  if (songs.some((song) => song.newFind)) countFeature("grow_new_finds");
  rememberPlaylist(playlistUri, choice);
  giveGrowTone(playlistUri, choice);
  return playlistUri;
}

// Creates the playlist, or finishes the half-made one from a failed try
// (if it's still in the library). Writes only through write.ts, whose guard
// allows adds to playlists made this session only.
async function createOrFinish(retryKey: string, name: string, trackUris: string[]): Promise<string> {
  const unfinished = halfMadePlaylists.get(retryKey);
  try {
    if (unfinished && (await isInRootlist(unfinished).catch(() => false))) {
      const there = new Set((await getSourceTracks(unfinished)).map((track) => track.uri));
      console.log(`${LOG_PREFIX} finishing the half-made ${unfinished}`);
      await finishPrismPlaylist(unfinished, trackUris.filter((uri) => !there.has(uri)));
      halfMadePlaylists.delete(retryKey);
      return unfinished;
    }
    const uri = await createPrismPlaylist(name, trackUris);
    halfMadePlaylists.delete(retryKey);
    return uri;
  } catch (error) {
    if (!(error instanceof HalfCreatedPlaylistError)) throw error;
    halfMadePlaylists.set(retryKey, error.uri);
    throw new HalfCreatedPlaylistError(
      `The new playlist "${name.trim()}" was created, but adding the songs failed. Create again (same name) to finish it.`,
      error.uri
    );
  }
}

// A grown playlist starts with a tone made from the choices behind it (kept
// chips, the seed's moods, a shared tempo band): see toneFromGrow. Local only
// (prism:tones); if it fails, the playlist is still fine.
function giveGrowTone(uri: string, choice: { seed: SeedData; kept: SourcedTag[]; songs: RankedSong[] }) {
  try {
    const seedBpms = choice.seed.kind === "song" ? [choice.seed.audio?.bpm ?? null] : choice.seed.songs.map((s) => s.audio?.bpm ?? null);
    const bpms = [...seedBpms, ...choice.songs.map((s) => s.audio?.bpm ?? null)];
    saveTone(uri, toneFromGrow({ kept: choice.kept, seedMood: choice.seed.mood, bpms, now: Date.now() }));
  } catch (error) {
    console.warn(`${LOG_PREFIX} couldn't save the playlist's tone`, error);
  }
}

// Saves how this playlist was made (tags, counts) for the stats page. Only
// in Spotify's LocalStorage on this computer. If it fails, the playlist is
// still fine: the stats page just won't know about it.
function rememberPlaylist(uri: string, choice: { name: string; seed: SeedData; kept: SourcedTag[]; songs: RankedSong[] }) {
  try {
    const seed = choice.seed;
    const record = buildRecord({
      uri,
      name: choice.name,
      createdAt: Date.now(),
      seed:
        seed.kind === "song"
          ? { uri: seed.track.uri, name: seed.track.name, artists: seed.track.artists, durationMs: seed.track.durationMs, tags: seed.tags, audio: seed.audio, mood: seed.mood }
          : { playlist: { uri: seed.playlist.uri, name: seed.playlist.name }, songs: seed.songs },
      keptTags: choice.kept,
      songs: choice.songs,
    });
    saveRecord(record);
  } catch (error) {
    console.warn(`${LOG_PREFIX} couldn't save the playlist record`, error);
  }
}

function saveRecord(record: PrismPlaylistRecord) {
  savePlaylistRecordsText(JSON.stringify(addRecord(parseRecords(loadPlaylistRecordsText()), record)));
  // Tell the always-on script (same window), so the side panel picks it up.
  window.dispatchEvent(new Event(RECORDS_CHANGED_EVENT));
}

// Organize (step 13d): creates ONE new playlist for one group, then saves
// its stats record. All writing happens in src/spotify/write.ts (which only
// adds songs to a playlist it just created). Returns the new playlist's URI.
export async function createOrganizedPlaylist(choice: {
  name: string;
  songs: ScannedSong[]; // in the group's order
  labels: string[]; // "built from" on the stats page
  from: string[]; // names of the playlists that were organized
}): Promise<string> {
  const { name, songs, labels, from } = choice;
  console.log(`${LOG_PREFIX} organize: creating "${name}" with ${songs.length} songs (from: ${from.join(", ")})`);
  const uri = await createPrismPlaylist(name, songs.map((s) => s.uri));
  console.log(`${LOG_PREFIX} created ${uri}`);
  countFeature("remix");
  try {
    saveRecord(buildOrganizeRecord({ uri, name, createdAt: Date.now(), labels, from, songs }));
  } catch (error) {
    // The playlist is fine; the stats page just won't know how it was made.
    console.warn(`${LOG_PREFIX} couldn't save the playlist record`, error);
  }
  return uri;
}

// Merge playlists: create the merged playlist and (if the switch is on) tag
// the originals' names. Both writes happen in write.ts, guarded.
export async function mergePlaylists(choice: {
  name: string;
  tracks: ScanTrack[];
  sources: SourceOption[];
  renameSources: boolean;
  // Playlists that keep their name whatever the switch says, with the reason
  // (e.g. local files or episodes that couldn't go into the merge).
  keepNames?: { uri: string; reason: string }[];
}): Promise<MergeResult> {
  const { name, tracks, sources, renameSources, keepNames = [] } = choice;
  console.log(`${LOG_PREFIX} merge: creating "${name}" with ${tracks.length} songs from ${sources.length} playlists (rename: ${renameSources})`);
  const result = await createMergedPlaylist(
    name,
    tracks.map((t) => t.uri),
    sources.map((s) => ({
      uri: s.uri,
      name: s.name,
      canRename: s.canRename === true,
      keepName: keepNames.find((k) => k.uri === s.uri)?.reason,
    })),
    renameSources
  );
  countFeature("merge");
  console.log(`${LOG_PREFIX} merged into ${result.uri}; renamed ${result.renamed.length}, not renamed ${result.notRenamed.length}`);
  if (result.renamed.length) window.dispatchEvent(new Event(RECORDS_CHANGED_EVENT)); // the side panel re-checks
  return result;
}

// Stats for a playlist (the stats page). Prism playlists made since records
// were saved have one; for any other playlist, work out an ESTIMATE from songs
// Prism has scanned before: read the playlist's songs (read-only), look their
// tags and moods up in the scan caches, and get BPM/key from Spotify.
// No genre lookups (nothing is sent to MusicBrainz).
export async function loadPlaylistStats(uri: string): Promise<PrismPlaylistRecord> {
  countFeature("stats");
  const saved = parseRecords(loadPlaylistRecordsText())[uri];
  if (saved) return saved;
  const [name, tracks] = await Promise.all([getPlaylistName(uri), getSourceTracks(uri)]);
  const now = Date.now();
  const tagCache = new TagCache(loadTagCacheText());
  const moodCache = new MoodCache(loadMoodCacheText());
  const audio = await getAudioAttributes(tracks.map((track) => track.uri));
  return estimateRecord({
    uri,
    name: name ?? "This playlist",
    songs: tracks.map((track) => ({
      uri: track.uri,
      name: track.name,
      durationMs: track.durationMs,
      tags: tagCache.get(track.uri, now)?.tags ?? null,
      audio: audio.get(track.uri) ?? null,
      mood: moodCache.get(track.uri, now) ?? null,
    })),
  });
}

// The side panel's stats for ANY playlist (src/ui/panelHost.tsx). A playlist
// Prism made has a saved record (the panel uses that directly). For any
// other one: an ESTIMATE from the scan caches straight away, then the songs
// that aren't cached yet are scanned (MusicBrainz genres, BPM/key, lyrics mood,
// all cached for every Prism feature), and the estimate is worked out again
// as the caches fill. Stops when shouldStop() says so (another page, the
// "Now playing" tab...); songs done so far stay cached. READ-ONLY: the playlist is never changed.
export interface PanelStatsState {
  record: PrismPlaylistRecord;
  scanning: ScanProgress | null; // null = not scanning (done, or nothing to scan)
}

const PANEL_REBUILD_MS = 3000; // how often the estimate is redone while scanning

export async function loadPanelEstimate(
  uri: string,
  onUpdate: (state: PanelStatsState) => void,
  shouldStop: () => boolean
): Promise<void> {
  const [name, tracks] = await Promise.all([getPlaylistName(uri).catch(() => null), getSourceTracks(uri)]);
  if (shouldStop()) return;
  const audio = await getAudioAttributes(tracks.map((track) => track.uri)).catch(() => new Map<string, never>());
  // Parsed ONCE; the scan below fills these same copies as it goes (and takes
  // in other scans' finds when it saves), so a rebuild reads no storage.
  const caches = { tags: new TagCache(loadTagCacheText()), moods: new MoodCache(loadMoodCacheText()) };
  const build = () => {
    const now = Date.now();
    const { tags: tagCache, moods: moodCache } = caches;
    return {
      record: estimateRecord({
        uri,
        name: name ?? "This playlist",
        songs: tracks.map((track) => ({
          uri: track.uri,
          name: track.name,
          durationMs: track.durationMs,
          tags: tagCache.get(track.uri, now)?.tags ?? null,
          audio: audio.get(track.uri) ?? null,
          mood: moodCache.get(track.uri, now) ?? null,
        })),
      }),
      // Songs with no cached tags, or whose lyrics mood was never looked up
      // (undefined; null = looked up, no mood).
      // (Each song once, even if the playlist has it twice.)
      missing: mergeTracks([tracks.filter((track) => !tagCache.get(track.uri, now) || moodCache.get(track.uri, now) === undefined)]).tracks,
    };
  };
  let { record, missing } = build();
  onUpdate({ record, scanning: null });
  if (missing.length === 0 || shouldStop()) return;

  let rebuiltAt = Date.now();
  await scanTracks(
    missing,
    (progress) => {
      if (shouldStop()) return;
      if (Date.now() - rebuiltAt > PANEL_REBUILD_MS) {
        record = build().record; // the scan fills `caches` as it goes
        rebuiltAt = Date.now();
      }
      onUpdate({ record, scanning: progress });
    },
    shouldStop,
    caches
  );
  if (shouldStop()) return;
  onUpdate({ record: build().record, scanning: null });
}

// Artists, eras and key for a playlist (stats page and side panel), worked out
// live from the playlist's songs: names, artists and release years from
// Spotify's playlist list, keys from the same lookup as BPM. READ-ONLY.
// Remembered for 5 minutes, so switching between the side panel and the full
// page doesn't load it twice.
const extrasCache = new Map<string, { at: number; extras: Promise<PlaylistExtras> }>();
const EXTRAS_FRESH_MS = 5 * 60 * 1000;

export function loadPlaylistExtras(uri: string): Promise<PlaylistExtras> {
  const cached = extrasCache.get(uri);
  if (cached && Date.now() - cached.at < EXTRAS_FRESH_MS) return cached.extras;
  const extras = (async () => {
    const tracks = await getSourceTracks(uri);
    const audio = await getAudioAttributes(tracks.map((track) => track.uri)).catch(() => new Map());
    return playlistExtras(
      tracks.map((track) => {
        const attrs = audio.get(track.uri) ?? null;
        return { name: track.name, artists: track.artists, year: track.year, key: attrs?.key, mode: attrs?.mode };
      })
    );
  })();
  extrasCache.set(uri, { at: Date.now(), extras });
  extras.catch(() => extrasCache.delete(uri)); // a failure isn't remembered
  return extras;
}

// ----- Add with Prism (src/addto/fitPlaylists.ts) -----
// The top 5 of the user's playlists for one song. READ-ONLY until the user
// clicks a playlist (addSongTo). The library side uses the scan CACHES only
// (no genre lookups for it): playlists the user has scanned before are
// judged, others need a scan first. The song itself is looked up if needed.

export interface SongFits {
  song: TrackInfo;
  tagged: boolean; // false = MusicBrainz has no genres for the song, so nothing can be judged
  fits: PlaylistFit[];
  unjudged: number; // playlists the user can add to but with too few scanned songs
}

// The playlists the user may add to, with their songs and cached signals.
// Remembered for 2 minutes so the right-click menu opens fast; cleared after an add.
const LIBRARY_FRESH_MS = 2 * 60 * 1000;
let library: { at: number; playlists: Promise<CandidatePlaylist[]> } | null = null;

function loadAddableLibrary(): Promise<CandidatePlaylist[]> {
  if (library && Date.now() - library.at < LIBRARY_FRESH_MS) return library.playlists;
  const playlists = (async () => {
    const addable = (await getSources()).filter((s) => s.canAdd && s.uri.startsWith("spotify:playlist:"));
    // One playlist that can't be read is left out, not the whole list.
    const read = await Promise.all(
      addable.map((s) =>
        getSourceTracks(s.uri).catch((error) => {
          console.warn(`${LOG_PREFIX} add with Prism: couldn't read one playlist; it's left out`, error);
          return null;
        })
      )
    );
    const sources = addable.filter((_, i) => read[i] !== null);
    const lists = read.filter((list): list is ScanTrack[] => list !== null);
    const allUris = [...new Set(([] as ScanTrack[]).concat(...lists).map((t) => t.uri))];
    const audio = await getAudioAttributes(allUris).catch(() => new Map());
    const now = Date.now();
    const tagCache = new TagCache(loadTagCacheText());
    const moodCache = new MoodCache(loadMoodCacheText());
    return sources.map((source, i) => ({
      uri: source.uri,
      name: source.name,
      songs: lists[i].map((t) => ({
        uri: t.uri,
        name: t.name,
        artists: t.artists,
        tags: tagCache.get(t.uri, now)?.tags ?? [],
        audio: audio.get(t.uri) ?? null,
        mood: moodCache.get(t.uri, now) ?? null,
      })),
    }));
  })();
  library = { at: Date.now(), playlists };
  playlists.catch(() => (library = null)); // a failure isn't remembered
  return playlists;
}

// The song's own signals: cached tags if a scan saw it, otherwise MusicBrainz
// (cached like a scan's).
async function songSignals(uri: string): Promise<{ track: TrackInfo; song: FitSong }> {
  const track = await getTrackInfo(uri);
  const { tags } = await seedTags(track);
  const [audioMap, mood] = await Promise.all([getAudioAttributes([uri]).catch(() => new Map()), seedMood(uri)]);
  return { track, song: { uri, name: track.name, artists: track.artists, tags: tags ?? [], audio: audioMap.get(uri) ?? null, mood } };
}

export async function findPlaylistsForSong(uri: string): Promise<SongFits> {
  const [{ track, song }, playlists] = await Promise.all([songSignals(uri), loadAddableLibrary()]);
  const fits = song.tags.length > 0 ? rankPlaylists(song, playlists) : [];
  const unjudged = playlists.filter((p) => p.songs.filter((s) => s.tags.length > 0).length < 3).length;
  console.log(`${LOG_PREFIX} add with Prism: ${track.name}: ${fits.map((f) => `${f.name} ${Math.round(f.score * 100)}%`).join(", ") || "(no fits)"}`);
  return { song: track, tagged: song.tags.length > 0, fits, unjudged };
}

// Adds the song to the END of one playlist the user clicked. The playlist is
// re-read first, so a song added in the meantime is never added twice.
export async function addSongTo(playlist: { uri: string; name: string }, song: { uri: string; name: string; artists: string[] }): Promise<void> {
  const sources = await getSources();
  const source = sources.find((s) => s.uri === playlist.uri);
  const tracks = await getSourceTracks(playlist.uri);
  const already = hasSong({ uri: playlist.uri, name: playlist.name, songs: tracks.map((t) => ({ ...t, tags: [], audio: null })) }, song);
  await addSongToPlaylist({ uri: playlist.uri, name: source?.name ?? playlist.name, canAdd: source?.canAdd === true, hasSong: already }, song.uri);
  library = null; // the next lookup sees the new song
  countFeature("add");
  console.log(`${LOG_PREFIX} added ${song.name} to ${playlist.name}`);
}

// Turns known errors into messages a user can act on (shown on the page).
// ("Song not found" never gets here: getSongTags treats it as "no genres".)
export function friendlyError(error: unknown): string {
  if (isGenreLookupBusy(error)) {
    return "MusicBrainz (where Prism gets genres) is busy right now: wait a minute and try again.";
  }
  if (error instanceof PrismWriteError) return error.message; // already written for the user
  return "Something went wrong. Details are in the console.";
}

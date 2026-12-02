// DISCOVER (build plan 14e): "new finds" for a Grow playlist. Songs that fit
// the seed but are NOT in the user's library. They only ever go into the NEW
// playlist.
//
// Since 2026-12-01 (Last.fm's API went paid) they come from SPOTIFY: the seed
// artist's "Fans also like" artists and their top songs, plus the seed artist's
// own top songs. Each candidate's ARTIST genres (MusicBrainz) must share a kept
// chip, like every Prism song. (Before: Last.fm's similar songs.)
//
// This file is the PURE part (tested in tests/discover.test.ts): turning
// artists into candidates, choosing which to keep, and the count chips. The
// network part is findNewSongs in src/flow.ts.

import { songKey, type RankedSong } from "../scoring/rank";

// One Spotify song (a track), with its cover when Spotify gives one.
export interface FoundTrack {
  uri: string;
  name: string;
  artists: string[];
  cover?: string;
  coverSmall?: string;
}

// A possible new find. match = how close its artist is to the seed artist,
// 0..1 (1 = the seed's own artist; then Spotify's related-artists order).
// fansOf = the seed artist it came from (null = by the seed artist itself).
export interface SimilarSong {
  name: string;
  artist: string;
  match: number;
  track: FoundTrack;
  fansOf: string | null;
}

// One artist's top songs, ready to become candidates.
export interface ArtistSongs {
  artist: string; // the name new finds are counted by (MAX_PER_ARTIST)
  tracks: FoundTrack[]; // most played first
  match: number;
  fansOf: string | null;
}

// How close the i-th of n related artists is: 0.9 for the first, down to 0.5.
export function relatedCloseness(index: number, count: number): number {
  return count <= 1 ? 0.9 : 0.9 - (0.4 * index) / (count - 1);
}

// Every artist's songs as candidates, in their most-played order.
export function candidatesFrom(groups: ArtistSongs[]): SimilarSong[] {
  const result: SimilarSong[] = [];
  for (const group of groups) {
    for (const track of group.tracks) {
      result.push({ name: track.name, artist: group.artist, match: group.match, track, fansOf: group.fansOf });
    }
  }
  return result;
}

export const MAX_PER_ARTIST = 2; // variety: at most 2 new finds by one artist
export const MAX_CANDIDATES = 50; // candidates kept after the filters (genres checked per artist)
export const RELATED_ARTISTS = 20; // "Fans also like" artists asked about, shared by all seed artists

// Which candidates to keep, closest artists first (most played first within one): not the seed, not a
// song already in the library (same title + main artist, any version), no
// repeats, at most MAX_PER_ARTIST per artist.
export function pickCandidates(
  similar: SimilarSong[],
  options: { seed: { name: string; artists: string[] }; libraryKeys: Set<string>; max?: number; perArtist?: number }
): SimilarSong[] {
  const max = options.max ?? MAX_CANDIDATES;
  const perArtist = options.perArtist ?? MAX_PER_ARTIST;
  const seedKey = songKey(options.seed);
  const seen = new Set<string>();
  const byArtist = new Map<string, number>();
  const result: SimilarSong[] = [];
  for (const song of [...similar].sort((a, b) => b.match - a.match)) {
    if (result.length >= max) break;
    const key = songKey({ name: song.name, artists: [song.artist] });
    const artist = song.artist.toLowerCase();
    if (key === seedKey || options.libraryKeys.has(key) || seen.has(key)) continue;
    if ((byArtist.get(artist) ?? 0) >= perArtist) continue;
    seen.add(key);
    byArtist.set(artist, (byArtist.get(artist) ?? 0) + 1);
    result.push(song);
  }
  return result;
}

// A playlist seed starts from several artists: one list, the same song only
// once (its best match), closest first.
export function mergeSimilar(lists: SimilarSong[][]): SimilarSong[] {
  const best = new Map<string, SimilarSong>();
  for (const song of ([] as SimilarSong[]).concat(...lists)) {
    // Keyed by the TRACK's own main artist: a collab is in both artists' top songs
    // (same track, two "artist" groups) and must count once (found 2026-12-01).
    const key = songKey({ name: song.name, artists: [song.track?.artists[0] ?? song.artist] });
    const existing = best.get(key);
    if (!existing || song.match > existing.match) best.set(key, song);
  }
  return [...best.values()].sort((a, b) => b.match - a.match);
}

// ----- How many new finds (the "New finds" chips) -----
export type NewCount = number | "off";
export const NEW_COUNTS: NewCount[] = ["off", 5, 10, 20];
export const DEFAULT_NEW_COUNT: NewCount = 10;

// Custom (2026-11-26): any whole number up to MAX_NEW_CUSTOM. More can't be
// found anyway: one search keeps at most MAX_CANDIDATES candidates.
export const MAX_NEW_CUSTOM = MAX_CANDIDATES;

export function parseNewCount(text: string | null | undefined): NewCount | null {
  const value = (text ?? "").trim().toLowerCase();
  if (value === "off") return "off";
  if (!/^\d+$/.test(value)) return null;
  const n = Number(value);
  return n >= 1 && n <= MAX_NEW_CUSTOM ? n : null;
}

// The new finds to tick: the best `count` by score.
export function newPicks(newSongs: RankedSong[], count: NewCount): string[] {
  if (count === "off") return [];
  return [...newSongs]
    .sort((a, b) => b.match.score - a.match.score)
    .slice(0, count)
    .map((song) => song.uri);
}

// Two best-first lists into one, best first (library songs and new finds
// side by side in the preview). Ties keep library songs first.
export function mergeByScore(a: RankedSong[], b: RankedSong[]): RankedSong[] {
  return [...a, ...b].sort((x, y) => y.match.score - x.match.score);
}

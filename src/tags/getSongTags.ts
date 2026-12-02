// The full "get usable genre labels for one song" chain:
//   1. Look the song up (MusicBrainz + ListenBrainz since 2026-12-01; Last.fm
//      before it went paid), trying title variants in order
//      ("Snooze (feat. Justin Bieber)" -> "Snooze") until the song is FOUND.
//      Every lookup costs about a second, so at most two titles are tried.
//   2. Clean the song's labels (cleanTags: known genres/moods only).
//   3. If the song has fewer than 3 usable labels, blend in its artist's at
//      half weight (marked "artist"). They come with the same lookup.
//
// DEPENDENCY INJECTION: the caller passes the lookup function. The real one
// is src/musicbrainz/client.ts; unit tests pass FAKES (no network, instant).

import type { RawTag } from "./rawTag";
import { cleanTags, type CleanTag } from "./cleanTags";
import { removeFeatures, removeVersionMarkers } from "./titleVariants";
import { combineTags, type SourcedTag } from "./combineTags";

// What one lookup found for a song, or null when the song wasn't found.
export interface FoundSongTags {
  songTags: RawTag[]; // the song's own (and its album's) labels
  artistTags: RawTag[];
}

export type SongTagLookup = (artist: string, title: string) => Promise<FoundSongTags | null>;

export interface SongTagsResult {
  tags: SourcedTag[];
  // Every title we tried, in order (useful for debugging matches).
  titlesTried: string[];
  // The title the song was found under, or null if it wasn't found.
  matchedTitle: string | null;
  usedArtistTags: boolean;
}

// Titles to try: without "feat." credits first (MusicBrainz keeps those in the
// artist credit, not the title), then also without version markers.
export function lookupTitles(title: string): string[] {
  const noFeat = removeFeatures(title.trim());
  const noVersion = removeVersionMarkers(noFeat);
  return [...new Set([noFeat, noVersion].filter(Boolean))];
}

export async function getSongTags(song: { name: string; artists: string[] }, lookUp: SongTagLookup): Promise<SongTagsResult> {
  const mainArtist = song.artists[0] ?? "";
  const titlesTried: string[] = [];
  const empty = { tags: [], titlesTried, matchedTitle: null, usedArtistTags: false };
  if (!mainArtist) return empty;

  let found: FoundSongTags | null = null;
  let matchedTitle: string | null = null;
  for (const title of lookupTitles(song.name)) {
    titlesTried.push(title);
    found = await lookUp(mainArtist, title);
    if (found) {
      matchedTitle = title;
      break;
    }
  }
  if (!found) return empty;

  // title: drops labels that just repeat the song's title ("color" on "The
  // Color Violet"). Passed WITHOUT version markers/feat.: "(Acoustic)"
  // describes the sound, so an "acoustic" label on "Snooze (Acoustic)" stays.
  const coreTitle = removeVersionMarkers(removeFeatures(song.name));
  const songTags: CleanTag[] = cleanTags(found.songTags, { artistNames: song.artists, title: coreTitle });
  const artistTags: CleanTag[] = cleanTags(found.artistTags, { artistNames: song.artists });
  const tags = combineTags(songTags, artistTags);
  return { tags, titlesTried, matchedTitle, usedArtistTags: tags.some((tag) => tag.source === "artist") };
}

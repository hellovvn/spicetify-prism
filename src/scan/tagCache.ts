// Remembers each song's cleaned genre labels, so the NEXT scan skips the
// lookup for it. The first scan of a big library takes minutes (about one song
// per second); repeat scans take seconds.
//
// PURE: it only turns data into JSON text and back. Saving that text in
// Spotify's storage happens in src/storage.ts. Unit-tested in tests/tagCache.test.ts.
//
// Two ways an entry goes stale:
//  - AGE: genres hardly change, so found labels last MAX_AGE_DAYS (180). A song
//    with NO labels is checked again sooner (EMPTY_MAX_AGE_DAYS, 30): someone
//    may have added it to MusicBrainz in the meantime.
//  - RULES: if we change the source or the cleanup rules, old entries are wrong.
//    Bumping CACHE_VERSION throws the whole cache away so everything is
//    looked up again.

import type { SourcedTag } from "../tags/combineTags";
import { renameSynonyms } from "../tags/cleanTags";

// History: 2 = title-word tags dropped + spelling/plural variants merged.
//          3 = MusicBrainz/ListenBrainz instead of Last.fm (2026-12-01): every
//              song is judged by the same source from the start.
export const CACHE_VERSION = 3;
export const MAX_AGE_DAYS = 180;
export const EMPTY_MAX_AGE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface CachedTags {
  tags: SourcedTag[];
  matchedTitle: string | null; // null = the song wasn't found
}

interface Entry extends CachedTags {
  at: number; // when it was saved (milliseconds since 1970, like Date.now())
}

function isFresh(entry: Entry, now: number): boolean {
  const days = entry.tags.length > 0 ? MAX_AGE_DAYS : EMPTY_MAX_AGE_DAYS;
  return now - entry.at <= days * DAY_MS;
}

export class TagCache {
  private entries = new Map<string, Entry>();

  // Starts from saved JSON text. Anything missing, broken, or from another
  // CACHE_VERSION gives an empty cache instead of an error.
  constructor(json?: string | null) {
    if (!json) return;
    try {
      const data = JSON.parse(json);
      if (data?.version !== CACHE_VERSION || typeof data.entries !== "object") return;
      for (const [uri, entry] of Object.entries<any>(data.entries)) {
        if (Array.isArray(entry?.tags) && typeof entry.at === "number") this.entries.set(uri, entry);
      }
    } catch {
      // Corrupt text: start fresh.
    }
  }

  get(uri: string, now: number): CachedTags | null {
    const entry = this.entries.get(uri);
    if (!entry || !isFresh(entry, now)) return null;
    // Synonyms added after the entry was saved (e.g. "rain" -> "rainy") apply too.
    return { tags: renameSynonyms(entry.tags), matchedTitle: entry.matchedTitle };
  }

  // Takes in another copy's entries, the NEWER one winning per song. Used
  // before saving: several scans (page, side panel, Tone view) each hold a
  // copy, so each merges its finds into what's stored now instead of
  // overwriting the others' (src/flow.ts saveTagCache / saveMoodCache).
  absorb(other: TagCache): void {
    other.entries.forEach((entry, uri) => {
      const mine = this.entries.get(uri);
      if (!mine || entry.at >= mine.at) this.entries.set(uri, entry);
    });
  }

  set(uri: string, value: CachedTags, now: number): void {
    this.entries.set(uri, { ...value, at: now });
  }

  get size(): number {
    return this.entries.size;
  }

  // Saves only entries that haven't expired, so the stored text can't grow forever.
  toJSON(now: number): string {
    const fresh: Record<string, Entry> = {};
    this.entries.forEach((entry, uri) => {
      if (isFresh(entry, now)) fresh[uri] = entry;
    });
    return JSON.stringify({ version: CACHE_VERSION, entries: fresh });
  }
}

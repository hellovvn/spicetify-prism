// New finds look up genres per ARTIST (one MusicBrainz request each, ~1 per
// second, slower while MusicBrainz is busy). Saving the answers lets the next
// Grow, even after a Spotify restart, skip the artists it has seen before.
//
// The saved answers use the same TagCache as song genres (src/scan/tagCache.ts):
// found genres last 180 days, "no genres" 30 days, and a CACHE_VERSION bump
// clears them too. Stored apart from the song cache (prism:artistTagCache,
// src/storage.ts), keyed by the artist's name in lower case.
//
// Only real answers are saved. A failed or busy lookup throws and is NOT
// saved, so it can never be remembered as "no genres".
// Tested in tests/artistGenreCache.test.ts.

import type { TagCache } from "../scan/tagCache";
import type { SourcedTag } from "../tags/combineTags";

export interface ArtistGenreDeps {
  cache: TagCache;
  now: () => number;
  lookUp: (name: string) => Promise<SourcedTag[]>; // throws on errors (busy, offline)
}

export const artistCacheKey = (name: string) => name.trim().toLowerCase();

// The saved genres if they're still fresh, otherwise a lookup (saved if it worked).
export async function cachedArtistGenres(name: string, deps: ArtistGenreDeps): Promise<SourcedTag[]> {
  const key = artistCacheKey(name);
  const saved = deps.cache.get(key, deps.now());
  if (saved) return saved.tags;
  const tags = await deps.lookUp(name);
  deps.cache.set(key, { tags, matchedTitle: null }, deps.now());
  return tags;
}

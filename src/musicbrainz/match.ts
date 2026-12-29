// Pure helpers for the MusicBrainz / ListenBrainz genre lookup
// (src/musicbrainz/client.ts does the requests). Unit-tested in
// tests/musicbrainz.test.ts with recorded answers.
//
// How a song gets its labels (decided 2026-12-01, after Last.fm went paid):
//   1. MusicBrainz search finds the song ("recording") by title + main artist.
//   2. ListenBrainz's metadata for that recording gives the labels people chose
//      for the song, its album ("release group") and its artist.
// Song + album labels count as the song's own; artist labels are the broader
// fallback (half weight, src/tags/combineTags.ts), like before.

import type { RawTag } from "../tags/rawTag";

// "Snooze (Acoustic)", "snooze - acoustic", "Snooze!" all compare as "snooze".
// Only used to MATCH titles, never shown.
export function normTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // accents: "Beyoncé" = "beyonce"
    .replace(/\s*[([][^)\]]*[)\]]/g, "") // anything in brackets
    .replace(/\s+[-–—]\s+.*$/, "") // " - Remastered 2011"
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// A MusicBrainz search query for one song. Quotes and Lucene's special
// characters in names are escaped so "AC/DC" or 'Say "Hi"' don't break it.
export function recordingQuery(artist: string, title: string): string {
  const escape = (s: string) => s.replace(/([+\-&|!(){}[\]^"~*?:\\/])/g, "\\$1");
  return `recording:"${escape(title)}" AND artist:"${escape(artist)}"`;
}

export interface FoundRecording {
  id: string; // MusicBrainz recording id
}

// Picks the song from a MusicBrainz search answer: same title (normTitle),
// the artist among the credited artists, and a search score of 80+.
// MusicBrainz often lists one song several times (single, album, remix...).
// The first one WITH labels wins; the others' labels are NOT pooled: a real
// recording (2026-12-01) had one "Often" version tagged "new wave, party,
// synthwave", which pooling would have given the song at full strength.
export function bestRecording(search: any, artist: string, title: string): FoundRecording | null {
  const wantTitle = normTitle(title);
  const wantArtist = normTitle(artist);
  if (!wantTitle || !wantArtist) return null;
  const matches = (Array.isArray(search?.recordings) ? search.recordings : []).filter((rec: any) => {
    if (Number(rec?.score) < 80 || normTitle(String(rec?.title ?? "")) !== wantTitle) return false;
    const credits: any[] = Array.isArray(rec?.["artist-credit"]) ? rec["artist-credit"] : [];
    return credits.some((credit) =>
      [credit?.name, credit?.artist?.name, credit?.artist?.["sort-name"]].some((name) => typeof name === "string" && normTitle(name) === wantArtist)
    );
  });
  if (matches.length === 0) return null;
  // Prefer a version that has labels of its own (the search keeps MusicBrainz's order otherwise).
  const best = matches.find((rec: any) => Array.isArray(rec?.tags) && rec.tags.length > 0) ?? matches[0];
  return { id: String(best.id) };
}

// An ARTIST's labels from a MusicBrainz artist search (New finds look up
// artists, not songs: one request per artist). Same name (normTitle) and a
// search score of 90+; the best-scored one wins. [] = not found or no labels.
export function bestArtistTags(search: any, name: string): RawTag[] {
  const want = normTitle(name);
  if (!want) return [];
  const match = (Array.isArray(search?.artists) ? search.artists : []).find(
    (artist: any) =>
      Number(artist?.score) >= 90 &&
      [artist?.name, artist?.["sort-name"]].some((n) => typeof n === "string" && normTitle(n) === want)
  );
  return match ? scaled(asTags(match.tags, "name")) : [];
}

// MusicBrainz search query for an artist by name.
export function artistQuery(name: string): string {
  return `artist:"${name.replace(/([+\-&|!(){}[\]^"~*?:\\/])/g, "\\$1")}"`;
}

export interface ListenBrainzTags {
  song: RawTag[]; // song + album labels
  artist: RawTag[];
}

// Did the site send a web PAGE instead of JSON? Since 2026-12 ListenBrainz
// sometimes answers with a "Verifying your browser" page (HTML, HTTP 200).
// CosmosAsync then either throws a JSON parse error ("Unexpected token '<'")
// or hands back the HTML text. Such an answer means "busy, try later": it is
// never solved or worked around, only retried after a pause.
export function looksLikeHtmlPage(data: unknown): boolean {
  const texts = [data, (data as any)?.message, (data as any)?.body];
  return texts.some(
    (text) =>
      typeof text === "string" &&
      (/^\s*</.test(text) || /unexpected token '?<|<!doctype|<html/i.test(text))
  );
}

// Is this ListenBrainz's real answer for the recording? Only two shapes count:
// an object keyed by the recording's id (known recording), or an empty {}
// (unknown recording = no labels). Anything else is an error that must NOT be
// cached as "no genres": a thrown Error, { status: 503, message }, { code,
// error }... (an error object would otherwise look like "{} with no id").
export function isListenBrainzAnswer(data: unknown, recordingId: string): boolean {
  if (data === null || typeof data !== "object" || Array.isArray(data) || data instanceof Error) return false;
  const answer = data as Record<string, unknown>;
  const keys = Object.keys(answer);
  if (keys.length === 0) return true;
  const entry = answer[recordingId];
  if (entry !== null && typeof entry === "object") return true;
  // Keyed by another id (e.g. a merged recording): still an answer (no labels
  // for ours), as long as it holds only recording entries and no error fields.
  if (["status", "code", "error", "message"].some((key) => key in answer)) return false;
  return keys.every((key) => answer[key] !== null && typeof answer[key] === "object");
}

// ListenBrainz's metadata answer for one recording:
//   { "<id>": { tag: { recording: [{tag, count}], release_group: [...], artist: [...] } } }
// Each level is scaled to 0-100 first, so a much-voted album label doesn't
// squash the song's own labels when they're pooled.
export function parseListenBrainzTags(answer: any, recordingId: string): ListenBrainzTags {
  const tag = answer?.[recordingId]?.tag ?? {};
  return {
    song: pool([scaled(asTags(tag.recording, "tag")), scaled(asTags(tag.release_group, "tag"))]),
    artist: scaled(asTags(tag.artist, "tag")),
  };
}

// Pools several label lists: one entry per name, the highest count wins.
export function pool(lists: RawTag[][]): RawTag[] {
  const byName = new Map<string, RawTag>();
  for (const list of lists) {
    for (const tag of list) {
      const key = tag.name.toLowerCase();
      const existing = byName.get(key);
      if (!existing || tag.count > existing.count) byName.set(key, tag);
    }
  }
  return [...byName.values()];
}

// Strongest label = 100, the rest relative to it.
function scaled(tags: RawTag[]): RawTag[] {
  const max = Math.max(0, ...tags.map((t) => t.count));
  return max > 0 ? tags.map((t) => ({ name: t.name, count: (t.count / max) * 100 })) : [];
}

// MusicBrainz says {name, count}; ListenBrainz says {tag, count}. Labels
// people voted DOWN (count 0 or less) are left out.
function asTags(raw: any, nameField: "name" | "tag"): RawTag[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((t) => ({ name: String(t?.[nameField] ?? ""), count: Number(t?.count) }))
    .filter((t) => t.name && Number.isFinite(t.count) && t.count > 0);
}

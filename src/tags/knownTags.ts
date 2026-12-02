// Which tags Prism keeps: ONLY known genres and mood words (decided
// 2026-11-22). Last.fm tags are typed by its users, so besides genres they
// contain personal labels ("my top songs"), fandom tags ("starlightcore")
// and jokes. A blocklist can't keep up with those, so instead this is an
// ALLOWLIST: a tag is kept only if it is
//   - a genre on the MusicBrainz genre list (src/tags/musicbrainzGenres.ts),
//   - one of the common Last.fm genres MusicBrainz doesn't list (EXTRA_GENRES), or
//   - a mood / vibe word (MOOD_TAGS), which Prism also uses for matching.
// Pure (tested in tests/knownTags.test.ts).
//
// Matching ignores capitals, spaces, "-" and "_", so "synthpop", "synth pop"
// and "Synth-Pop" are the same; "rnb" is turned into "r&b" first by
// normalizeTagName in cleanTags.ts (the caller does that).

import { MUSICBRAINZ_GENRES } from "./musicbrainzGenres";

// Genres people tag all the time that aren't on the MusicBrainz list. Anything
// MusicBrainz already lists (kpop, edm, pop punk...) is NOT repeated here.
export const EXTRA_GENRES = [
  "alternative", "indie", "indie r&b", "rap", "underground rap", "sad rap", "slow jams", "chillhop",
  "cottagecore", "dark academia", "soundtrack", "acoustic", "piano", "covers", "bedroom r&b", "dark r&b",
  "uk r&b", "slowed", "sped up", "oldies",
  // Voice descriptors: not genres, but they say how a song sounds and help matching.
  // (Plurals like "female vocalists" are merged into these by normalizeTagName.)
  "female vocalist", "male vocalist",
  // A live recording (also comes from "(Live)" in a song's title).
  "live",
];

// Mood and vibe words: they describe how a song FEELS, and Prism matches on
// them as well as on genres. Words that mean the same ("anger" / "angry") are
// merged into one by TAG_SYNONYMS in cleanTags.ts, so only the kept form is
// listed. "dance" and "ambient" are MusicBrainz genres, so they're not here.
export const MOOD_TAGS = [
  "chill", "mellow", "calm", "relaxing", "sleep", "study",
  "sad", "melancholic", "depressing", "emotional", "heartbreak", "breakup", "lonely", "longing",
  "love", "love songs", "romantic", "sexy", "sensual", "seductive", "desire", "lust",
  "happy", "upbeat", "uplifting", "feel good", "hopeful", "energetic", "party", "summer", "sunny",
  "dark", "moody", "brooding", "haunting", "eerie", "angry", "aggressive", "numb",
  "dreamy", "ethereal", "atmospheric", "night", "late night", "rainy",
  "nostalgic", "bittersweet", "soft", "smooth", "groovy", "sultry", "intimate", "epic", "cinematic",
];

// The comparison key: lowercase, no spaces / "-" / "_".
export function tagKey(name: string): string {
  return name.toLowerCase().replace(/[\s_-]+/g, "");
}

// Every name on the allowlist, as written (MusicBrainz spelling for genres).
export const KNOWN_TAG_NAMES: string[] = [...MUSICBRAINZ_GENRES.split("\n").filter(Boolean), ...EXTRA_GENRES, ...MOOD_TAGS];

const KNOWN = new Set<string>(KNOWN_TAG_NAMES.map(tagKey));

// ONE spelling per tag. "synthpop", "synth pop" and "Synth-Pop" are all known,
// but scoring compares names exactly, so they must become the same name or
// they'd never match each other. The allowlist's own spelling wins (the first
// one listed), written the way normalizeTagName writes names: lowercase, "-"
// and "_" as spaces ("k-pop" -> "k pop").
const plain = (name: string) => name.toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
const CANONICAL = new Map<string, string>();
for (const name of KNOWN_TAG_NAMES) if (!CANONICAL.has(tagKey(name))) CANONICAL.set(tagKey(name), plain(name));

// The allowlist's spelling of a tag, or the name unchanged if it isn't listed.
export function canonicalTagName(name: string): string {
  return CANONICAL.get(tagKey(name)) ?? name;
}

// True for a genre or mood word Prism keeps. Give it a NORMALIZED name
// (normalizeTagName), so synonyms like "rnb" -> "r&b" are already applied.
// Decades ("80s", "1990s") describe an era's sound, so they're kept too.
const DECADE = /^(\d0s|\d{3}0s)$/;

export function isKnownTag(normalizedName: string): boolean {
  return KNOWN.has(tagKey(normalizedName)) || DECADE.test(normalizedName.trim());
}

// How many names are on the allowlist (for tests and notes).
export const KNOWN_TAG_COUNT = KNOWN.size;

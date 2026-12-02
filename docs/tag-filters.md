# Tag filters: how they work and how to re-check them

Prism matches songs on **genre and mood tags** (and BPM, key, lyrics mood). The tags come from
outside sources (MusicBrainz + ListenBrainz since 2026-12-01, Last.fm before). Those tags are typed by
people, so they're messy. This page explains the filters that clean them up and how to re-check
those filters, especially when Prism switches to a **new tag source**.

Last full check: 2026-12-01 (after the switch from Last.fm to MusicBrainz).

## Why it matters

Scoring (`src/scoring/score.ts`) compares tag **names**:

- exactly the same name = full credit
- one name inside the other ("pop" and "synth pop") = half credit
- anything else = **no credit**

So two spellings of the same thing ("melancholy" / "melancholic", "synthpop" / "synth pop") never
match each other unless the filters turn them into one name. And a tag the filters don't recognise
is thrown away completely.

## What happens to a tag, in order

All of this is in `src/tags/` and is pure code with unit tests.

1. **Tidy the spelling** (`normalizeTagName` in `cleanTags.ts`): lowercase, "-" and "_" become
   spaces, extra spaces go.
2. **Word synonyms** (`WORD_SYNONYMS`): single words fixed inside any tag ("rnb" -> "r&b", so
   "alternative rnb" -> "alternative r&b").
3. **Whole-tag synonyms** (`TAG_SYNONYMS`): tags that mean the same become one
   ("dnb" -> "drum and bass", "melancholy" -> "melancholic").
4. **One spelling per tag** (`canonicalTagName` in `knownTags.ts`): a known tag always uses the
   allowlist's own spelling, so "synthpop" and "Synth-Pop" both become "synth pop".
5. **Throw away junk** (`isJunk`):
   - `JUNK_TAGS`: personal labels ("seen live", "favorites", "my top songs")
   - `JUNK_PATTERNS`: years, "best of ...", "top 10", "5 stars"
   - `NATIONALITIES`: a bare country or nationality ("british"); "british soul" is kept
   - the artist's own name, and tags that only repeat the song's title (except `VIBE_WORDS`:
     a song called "Sad Girl" tagged "sad" really is sad)
   - **anything not on the allowlist** (step 6). This is the main filter; the lists above are a
     safety net.
6. **Allowlist** (`knownTags.ts`): a tag is kept only if it's
   - on the MusicBrainz genre list (`musicbrainzGenres.ts`, generated, ~2,200 genres),
   - on `EXTRA_GENRES` (common genres MusicBrainz doesn't list: "indie", "cottagecore"),
   - on `MOOD_TAGS` (feelings: "chill", "dreamy", "late night"),
   - a decade ("80s"), or a nationality + known genre ("korean r&b").
7. **Merge plurals and British spellings** (`baseForm`): "ballads" = "ballad", "colours" = "color".
   Words in `NOT_PLURAL` are left alone ("blues", "afrobeats").
8. **Weights**: the strongest tag = 1.0, weak ones (< 0.05) go, at most 15 are kept. Songs with
   fewer than 3 tags get their artist's tags at half weight (`combineTags.ts`).

Tags saved earlier in the tag cache are passed through the synonyms again when they're read
(`renameSynonyms`, used by `src/scan/tagCache.ts`), so adding a synonym needs no re-scan.

## Automatic checks

`tests/tagLists.test.ts` checks the lists themselves on every `npm test` (and in CI):

- no `EXTRA_GENRES` / `MOOD_TAGS` entry is already on the MusicBrainz list
- no name is listed twice
- every synonym turns into a tag Prism keeps (not one that's thrown away)
- no synonym's left side is also on the allowlist (that entry could never be reached)
- the plural rule never merges two different known genres (it did: "afrobeat" / "afrobeats")
- junk words, nationalities and junk patterns never match a real genre
- every `VIBE_WORDS` entry is a tag Prism keeps

If one fails after you change a list, the test's output names the entries to fix.

## Checklist: re-checking the filters (new tag source, or every few months)

The tests above catch mistakes **inside** the lists. They can't tell what a new source actually
sends. For that, look at real data:

1. **Collect real raw tags.** Record the source's answers for a mixed set of songs, at least 50-80
   (the 2026-12-01 spike used 80: pop, hip hop, indie, older songs, non-English songs). Save them
   as a fixture in `tests/fixtures/` (real data, never "fix" it later).
2. **Run them through `cleanTags`** and list two things:
   - **thrown away**: which dropped tags are real genres or moods in another spelling? Those
     need a `TAG_SYNONYMS` entry ("dnb", "alt rock", "rock n roll"). Real tags with no other
     spelling go on `EXTRA_GENRES` or `MOOD_TAGS` ("oldies").
   - **kept**: are there two names for one thing ("rain" and "rainy")? Add a synonym. Is there
     a kept tag that says nothing about the sound? Add it to `JUNK_TAGS`.
3. **Check what share of songs get any tag at all** (MusicBrainz: ~53%, Last.fm: 84%). A big drop
   means the lookup, not the filter, needs work (title matching, artist fallback).
4. **Watch for different meanings.** Some look-alikes are really different genres: "afrobeat"
   (1970s, Fela Kuti) and "afrobeats" (2010s pop). Close moods stay separate too ("heartbreak" and
   "breakup", "desire" and "lust", "night" and "late night"): merging them blurs the chips.
5. **Refresh the MusicBrainz genre list** if it's old: download
   https://musicbrainz.org/ws/2/genre/all?fmt=txt and replace the list in `musicbrainzGenres.ts`.
   Then run `npm test`: an `EXTRA_GENRES` entry MusicBrainz now lists will fail the check, so
   remove it from `EXTRA_GENRES`.
6. **Decide about the cache.** Synonym and spelling changes reach old cached tags by themselves.
   A new source, or a change to what gets dropped, needs `CACHE_VERSION` bumped in
   `src/scan/tagCache.ts` (every song is looked up again, about 1 per second).
7. **Run `npm test`** and update `tests/cleanTags.test.ts` where a real-data result changed on
   purpose (say why in a comment, e.g. `// "sex" is merged into "sexy"`).

## History

- 2026-11-22: allowlist instead of a growing blocklist (Last.fm's tags had fandom tags and jokes).
- 2026-12-01: after the switch to MusicBrainz, the lists were re-checked:
  - removed 27 `EXTRA_GENRES` that MusicBrainz already lists, plus "chillout", "dance",
    "ambient", "female/male vocalists" and "r&b soul"
  - merged same-meaning moods: melancholy, nostalgia, anger, relax, rain, sex and nocturnal now
    become melancholic, nostalgic, angry, relaxing, rainy, sexy and night
  - other spellings of genres were thrown away before: dnb, drum & bass, rock n roll,
    rhythm & blues, alt rock/pop/country, ukg, electronic dance music, retrowave
  - one spelling per tag ("synthpop" = "synth pop"), "afrobeats" no longer treated as a plural,
    "oldies" added, and the automatic checks in `tests/tagLists.test.ts`

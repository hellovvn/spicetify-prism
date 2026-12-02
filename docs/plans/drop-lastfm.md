# Plan: drop Last.fm, move to free open sources

Status: APPROVED by the developer (2026-12-01), all four decisions made. Next: step 0 (hotfix).

## Why
Since 2026-12-01 every Last.fm API key needs its owner to pay for Last.fm Pro. Prism is a free,
open-source fun project: neither the developer nor users will pay. So **every part of Last.fm
goes**, and Prism gets its genres and "similar artists" from free sources.

## What the spike showed (2026-12-01, read-only, 80 songs: smoke playlist + 40 Liked)
| Same 80 songs | Last.fm (old cache) | MusicBrainz |
|---|---|---|
| Song found | – | 84% |
| Song-level labels | 24% (song tags) | 26% (song or album genres) |
| Any label | 84% | 53% |

- Genres are clean (52 distinct, already on Prism's allowlist), but about **half the songs get no
  genre at all** (small/new artists especially). No mood tags.
- MusicBrainz throttles hard from inside Spotify (many 503 "busy" answers at 1 call/1.6 s).
- ListenBrainz `GET /1/metadata/recording/?recording_mbids=a,b,c&inc=tag` works WITHOUT a token,
  takes many songs per call, and returns song + album + artist tags in one go.
- Spotify's own `queryArtistOverview` (GraphQL) gives 40 related artists + 10 top tracks each.
- ListenBrainz Labs similar-artists works without a token (empty for niche artists).
- Spotify genres are NOT reachable from inside the client (56 artists checked): GraphQL has no
  genre fields, Spotify's artist metadata service has no genre field filled, Web API = 429.
- Other free sources (same 80 songs): Deezer album genres 59% (broad genres only, works through
  Spicetify.CosmosAsync; MusicBrainz OR Deezer = 76%), iTunes Search 50% (broad), Wikidata 34%
  (adds 1 song over MusicBrainz), TheAudioDB's free test key didn't answer.
- Needs a token (401), so NOT usable: ListenBrainz name lookup, LB Radio, top recordings per artist.

## The new data paths

### 1. Genres for a song (replaces track.getTopTags + artist.getTopTags)
1. **Find the song**: MusicBrainz search `recording:"<title>" AND artist:"<main artist>"`
   (title variants as today, but at most 2 tries, since every call costs ~1 s).
2. **Get its labels in bulk**: ListenBrainz metadata for up to ~25 found songs per call:
   song tags (full weight), album tags (full weight), artist tags (half weight, like today's
   artist fallback).
3. **Backup: Deezer** (decided 2026-12-01) for songs MusicBrainz didn't find or gave no genres:
   Deezer search (`artist:"…" track:"…"`) → the song's album → its genres. Broad genres only
   ("Pop", "R&B", "Rap/Hip Hop", "Alternative"), so they count at HALF weight, like artist tags.
   A small pure map turns Deezer names into Prism's allowlist names ("Rap/Hip Hop" → "hip hop",
   "Electro" → "electronic", "Singer & Songwriter" → "singer-songwriter", "Indie Pop/Folk" →
   "indie pop" + "folk"); names with no match ("Asian Music", "Films/Games") are dropped.
   Calls go through `Spicetify.CosmosAsync` (Deezer blocks plain `fetch` from Spotify's page).
   Fast: about 50 calls per 5 s, and albums are cached, so the backup adds little scan time.
   Spike: MusicBrainz alone 53% of songs with a genre; MusicBrainz OR Deezer 76% (Last.fm 84%).
4. Clean with the existing `cleanTags` / allowlist. MusicBrainz vote counts are scaled to 0–100 so
   the rest of Prism sees the same tag shape as before.

Code: keep `getSongTags`' dependency injection (`TagFetchers`); add `src/musicbrainz/` (client,
search, batch tags) and `src/deezer/` (search, album genres, name map + tests); `TagSource`
gains "album" and "broad" (Deezer). `src/lastfm/` is deleted.

Speed: 1 MusicBrainz call per song (vs ~2 Last.fm calls at 4/s). A first scan of 500 songs is
about 9–10 min; later scans use the cache. Cache entries live **180 days** (genres hardly change;
was 30). On 503: wait and retry, like the lyrics 429 pause; songs still missing fill in on the
next scan.

### 2. Songs with no genre (about half)
Today Grow says "no shared tags = not a match", so those songs could never be picked.
New: a song with NO genres at all is scored on lyrics mood + BPM + key only and marked
**partial** (the faded ring Tone already uses). Songs WITH genres that share none with the seed
still score 0. Seeds with no genres: Grow skips the chips step and says it's matching on
mood and tempo only. Remix/Tone/Add already handle untagged songs (mood + BPM).

### 3. New finds (replaces track.getSimilar / artist.getSimilar / artist.getTopTracks)
Seed's main artist → Spotify related artists (up to 20) → each one's top tracks → drop the seed
and anything in the library (as today) → max 2 per artist (as today) → genres for the candidates'
ARTISTS from MusicBrainz (one call per artist, not per song) → must share a kept chip → BPM/key →
`scoreSong`. Optionally mix in ListenBrainz similar-artists or Deezer's related artists
(`/artist/{id}/related`, no key), mapped to Spotify by search. Candidates with no MusicBrainz
artist genres can use Deezer's broad genres.
Change users will notice: finds become "artists like this one" rather than song-by-song
similarity. The New find tooltip says "Fans of <seed artist> also like <artist>".
This is Spotify data, read only; nothing is written. (Not Song Radio: that rule stays.)

### 4. User count (relay)
- New `GET /hello`: Prism calls it once per Spotify start; the relay counts it exactly like
  `/lastfm-key` did (IP hashed with the day, kept 2 days). `npm run users` keeps working.
- `/lastfm-key` stays as an alias that still COUNTS (old installs keep showing up) but answers
  410 "gone". Delete the Worker secret `LASTFM_APP_KEY` and the Last.fm app.

## What gets removed
- `src/lastfm/*` (client, fetchers, keyChoice, keyErrors, sharedKey) and their tests
  (keyChoice, keyErrors, Last.fm parts of getSongTags/scan tests; `tests/fixtures/lastfm-tags.json`
  is replaced by a recorded MusicBrainz/ListenBrainz fixture).
- Settings: the "Your own Last.fm key" row, its guide link, key error messages.
- Storage keys `prism:lastfmKey`, `prism:sharedLastfmKey` (deleted on first start).
- Tag cache (DECIDED 2026-12-01: drop): bump `CACHE_VERSION` to 3 in step 1 (NOT in the
  hotfix, which has no new source yet) so old Last.fm tags are dropped and every song is judged by
  the new sources from day one; problems show up now, not when old entries expire. First scan
  after updating is slow once. Saved stats records and tones keep their genre names (history; the
  names stay valid on the allowlist).
- Site page `lastfm-key.md` (+ NAV entry), README key section, Last.fm terms section in CLAUDE.md.
- Report scrubber: the Last.fm key rules (keep the rest).

## What gets added or changed
- Settings > About: credit "Genres from MusicBrainz and Deezer, similar artists from ListenBrainz"
  with links. MusicBrainz tags/genres are CC BY-NC-SA, so credit is REQUIRED and the data must stay
  non-commercial (Prism is). Text only, no logos. TO CHECK before building: Deezer's API terms
  (credit wording, non-commercial use, caching how long).
- Privacy line (README + site what-prism-changes): song title + artist go to MusicBrainz,
  ListenBrainz and Deezer (was Last.fm).
- Tooltips/wording that say "Last.fm" (scan screen, New finds step, tone, why-it-matched).
- README, site pages (how-it-works, grow, settings, install, what-prism-changes privacy line,
  support), manifest.json description, docs/ui-elements.md (the partial ring on Grow rows is a
  reuse of Tone's, no new element), CLAUDE.md (scoring signals, secrets, stack).
- Smoke test: drop the key checks; add a check that one known song gets genres.
- New release (bump version + GitHub release): installed copies are broken since today.

## Order of work
Developer's call (2026-12-01): ALL steps below go into ONE change / PR and ONE release, tested
together (no separate hotfix release).
0. **Hotfix release = remove Last.fm** (ship first; developer's call 2026-12-01: remove the
   calls, don't just skip them). Delete `src/lastfm/` and every call site, the key settings/
   errors/guide link, the shared-key fetch, their tests, and the Last.fm wording in the app.
   Tags come from the existing cache only; songs not in it have no genres. New finds are hidden
   (they needed track.getSimilar) until step 2. Partial scoring from section 2, so Prism works
   on mood/BPM/key. Relay: `/hello` in the SAME change (Prism no longer calls `/lastfm-key`,
   which was the user count); `/lastfm-key` stays as a counting alias for old installs.
   README/site/CLAUDE.md wording updated; the Last.fm credit stays until no Last.fm data is
   left (the cached tags), then becomes the MusicBrainz/Deezer credit in step 1.
1. MusicBrainz + ListenBrainz genre source with the Deezer backup (section 1) + cache bump;
   check the 503 rate on a real scan; credits switched.
2. New finds via Spotify related artists (section 3).
3. Release.

## Decisions for the developer
1. Decided: genre-less songs score on mood/BPM/key as "partial" in Grow (section 2).
2. ~~Drop old Last.fm cached tags?~~ Decided: drop (in step 1).
3. Decided: hotfix release first (step 0).
4. Decided: New finds use Spotify related artists only (ListenBrainz / Deezer related artists can
   be added later).

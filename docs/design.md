# Prism design

How Prism looks, moves and is put together. This is the overview:

- **This file**: goals, look, colours, motion, themes, app structure, data.
- [ui-elements.md](ui-elements.md): every button, chip, row and panel, how to make it and
  how it behaves. If the two disagree about one element, ui-elements.md wins.
- [tag-filters.md](tag-filters.md): how genre tags are cleaned.

## Goals

Prism helps people get more out of the music they already have:

| Task | What it does |
|---|---|
| Grow a playlist | From one song or a whole playlist, finds your songs that feel like it (plus optional "New finds") |
| Remix into moods | Splits your playlists into fresh ones by genre and mood |
| Merge playlists | Stacks playlists into one and drops the doubles |
| Add with Prism | Finds the playlists a song fits best |
| Playlist tone | Give a playlist a vibe, see which songs fit it |
| Playlist stats | What a playlist is made of, on a page and in the side panel |
| Playlist themes | Moving skies across Spotify |

Principles:

1. **Your own music first.** Songs come from your library. New finds are the one exception:
   marked, optional, and only added to the new playlist.
2. **Judge songs, not artists.** Song-level signals come first; an artist's genres only fill
   gaps, at half weight.
3. **Say why.** Every score shows its reasons. A guess is shown as a guess (faded ring).
4. **Nothing changes without a click.** Spotify is only written to from a clearly named button.
5. **One look per element.** Reuse what's in ui-elements.md. A new or changed element is shown
   to the developer first.

## Look

Purple twilight, frosted glass, soft pastel rainbow accents. Calm, never loud. No faces or
mascots. Prism's sign is the four-point **Prism star**: page header, Spotify's top bar, tone
strip, New finds, right-click menus (one colour there, so it follows the menu's text) and
the scan icon. The star twinkles or glows, but never turns.

### Colours

Shared values are CSS variables in `src/ui/styles.ts`. They're set on Prism's page and pop-up
(`.prism-cosmos`) and on the Prism parts outside them: the side panel's tabs strip, the
drop-down list and the tone strip. Use the variable, not the number. CSS for Spotify's own
pages can't see them and keeps its own values.

| Role | Variable | Value |
|---|---|---|
| Accent: main buttons, ticked, chosen | `--prism-accent` | `#b794ff` |
| Accent, hovered | `--prism-accent-hover` | `#c6a8ff` |
| Rims, focus, quiet buttons | `--prism-accent-soft` | `#cdb8ff` |
| Text on the accent | `--prism-on-accent` | `#1b0b33` |
| "You picked this tile", nothing else | `--prism-picked` | `#f4c0d1` |
| New finds | `--prism-new` | `#9fe1cb` |
| Errors | `--prism-error` | `#ffb3d1` |

| Surface | Colours |
|---|---|
| Prism's page | gradient `#150e22` → `#21143d` → `#33195a` → `#4d2270` → `#6e2f7e` |
| Quiet night (Spotify's bars and panels) | bars `#0b0817`, panels `#151029`, cards `#1d1638`, hover `#251c45` |
| Accent on themed Spotify pages (instead of green) | `#f6a6c8`, or the gradient `#f6a6c8` → `#b9a7ff` |

**Genre colours**: 11 pastels in `src/ui/tagLabels.ts`. A genre's name decides its colour, so it
looks the same everywhere. Two genres shown together get different colours while there are
enough to go round.

### Glass, corners, text

- **Glass**: see-through white gradient, thin light rim, bright top edge. Three strengths:
  controls, panels, pop-ups (darker, blurred).
- **Corners**: pop-up 20, box/card/tile/header 16, input/notice/option row 12, list row 8,
  pills 999. The smaller ones are in ui-elements.md.
- **Text**: Spotify's own font. Screen title 22 light, section heading 13 bold, body 13-14,
  small 12.
- **Wording**: short and plain. Users see "Grow", "Remix", "Merge"; the code still says
  "organize" for Remix.

## Motion

| When | What |
|---|---|
| Hover | lavender rim + soft glow, 150 ms. Clickable cards also lift 2px |
| Press | shrinks to 97% (buttons, tiles, cards, tag switches, drop-down buttons) |
| Keyboard focus | 2px lavender outline |
| Icons on the start page | play on hover, finish their loop on leave |
| Skies | always moving, slowly |

**Reduced motion** (the system setting): every loop and entrance stops, nothing lifts or
shrinks, and moving things rest somewhere visible. Every new animation needs this rule.

**Speed rules** (measured in Spotify; numbers in CLAUDE.md under PERFORMANCE):

1. Animate only `transform` and `opacity`.
2. Never put a blur or drop-shadow on something that moves. Put it on a still child.
3. Never animate shapes inside an SVG. Move an HTML box with the still picture as background.
4. Fewer moving elements beats cleverer ones.

## Playlist themes

Settings > Playlist theme picks the main theme (default: No theme). Right-click a playlist >
Prism theme gives one playlist its own. Themes are saved on this computer only; the playlist
isn't touched. Prism's own page always keeps its twilight sky.

| Theme | Id | Sky |
|---|---|---|
| Twilight | `twilight` | Prism's own sky: glows, rainbow light bands, sparkles |
| Northern lights | `aurora` | Curtains of light that drift through colours |
| Starry night | `stars` | Twinkling pastel stars |
| Milky Way | `milkyway` | Detailed star band, shooting stars |
| Bubble nebula | `nebula` | Drifting clouds, rising bubbles |
| Afterglow | `afterglow` | Sunset glow and gliding clouds |
| Misty morning | `mist` | Pastel glows behind fogged glass |
| Blossom canopy | `blossom` | Swaying blossom, falling petals |
| Window rain | `rain` | City lights behind drops running down glass |
| Fairy lights | `fairylights` | Two strings of pastel bulbs, blurred lights |
| Frosted snowflakes | `snowflakes` | Glass snowflakes turning as they fall |

### What each place gets

`pageKindFor` in `src/theme/playlistTheme.ts` decides a page's kind:

| Kind | Pages | Look |
|---|---|---|
| `playlist` | playlists | full sky, colour rail beside the songs, genre mix bar |
| `sky` | albums, artists, Liked Songs | full sky |
| `search`, `genre` | search, genre pages | full sky, pastel glass tiles |
| `podcast`, `profile`, `browse` | shows, episodes, profiles, What's New, concerts, charts, Marketplace | full sky, glass cards |
| `band` | Home | sky at the top, Quiet night below |
| `settings`, `error` | Spotify's settings, "Something went wrong" | Quiet night, no sky |

The rule: full sky where you browse or listen, a band on Home, quiet night for tools.

| Place | Follows |
|---|---|
| Playlist page, its open row on the left, lyrics playing from it | the playlist's own theme, else the main one |
| Left and right panels (still background), bars, menus, dialogs, other pages | the main theme |
| Lyrics with no theme on | twilight (Settings can switch this off) |

### Adding a theme

1. Add the id and label in `src/theme/playlistTheme.ts`, and the id to `relay/src/features.ts`.
2. Draw the sky in `src/ui/themeSkies.ts`; add the panel and open-row look in
   `src/theme/libraryTheme.ts`, the lyrics colours, and a menu swatch.
3. Check reduced motion, frame rate and grey song text on top of it.
4. Update this table, ui-elements.md, the theme count on the site and in
   `scripts/readme-cards.mjs`, then redeploy the relay.

## App structure

Prism is a Spicetify custom app with two separate bundles. They share no variables.

| Bundle | Entry | Runs |
|---|---|---|
| The page | `src/app.tsx` → `src/ui/PrismPage.tsx` | at `/prism` |
| Always-on | `src/extensions/prism.tsx` | everywhere, from Spotify's start |

They talk through:

- **the address**: `/prism?go=<screen>&r=<number>` (`src/nav.ts`); each number is handled once.
- **window events** such as `prism:records-changed`, sent after something was saved.
- **LocalStorage**, which both read.

The page is drawn once and kept, so Grow, Remix and Merge keep their screen and running scan
while you browse Spotify. One task runs at a time.

| Folder | Holds |
|---|---|
| `src/flow.ts` | the steps behind the screens: load, scan, score, create |
| `src/spotify/` | reading Spotify, and `write.ts`, the only file that changes anything |
| `src/musicbrainz/` | genre lookup |
| `src/scan/`, `src/sources/` | scanning, speed limits, caches, picking playlists |
| `src/tags/`, `src/mood/` | cleaning tags, mood from lyrics |
| `src/scoring/`, `src/discover/`, `src/addto/`, `src/tone/` | matching songs |
| `src/organize/`, `src/merge/`, `src/stats/` | Remix, Merge, stats |
| `src/theme/` | theme rules without drawing |
| `src/ui/` | screens, elements, and the always-on looks for Spotify |
| `src/report/`, `src/usage/`, `src/update/` | bug reports, anonymous counts, new-version notice |
| `relay/` | the small server for reports and counts |

Logic lives in pure functions with unit tests; screens stay thin.

## How a song is judged

| Signal | Source | Weight |
|---|---|---|
| Genre tags | MusicBrainz + ListenBrainz | 60% |
| Lyrics mood | Spotify's lyrics, counted against word lists (English only) | 15% |
| Tempo | Spotify | 15% |
| Key | Spotify | 10% |

- Both have genres but share none: not a match.
- No genres on one side: mood, tempo and key only, at half score, shown as a rough guess.
- Playlist tone uses genres 60, mood 15, tempo 15 and no key; unknown parts are left out.
- Remix groups by genre, mood and tempo; "Group mostly by" shifts the weights.

## Data and privacy

Everything Prism remembers stays in Spicetify's LocalStorage under `prism:` (mostly via
`src/storage.ts`).

| Data | Keys |
|---|---|
| Genres (180 days; "none found" 30) and moods (60 days) | `tagCache`, `artistTagCache` (New finds), `moodCache` |
| How playlists were made, tones | `playlists`, `tones` |
| Themes | `playlistTheme`, `playlistThemes` |
| Settings and last choices | `lyricsTheme`, `lyricsLayout`, `lyricsSplitShare`, `panelStats`, `growCount`, `growNewCount` |
| Anonymous counts, update check | `usageSharing`, `usageCounts`, `updateCheck` |

- Lyrics text is never stored or logged, only the mood counts.
- Outside Spotify, Prism contacts MusicBrainz and ListenBrainz (genres), GitHub (new version)
  and its relay (a hello at each Spotify start for the daily
  user count, daily feature counts unless switched off, and reports you send).
- **Writes** are only in `src/spotify/write.ts`: create a playlist, add songs, and Merge's
  `[merged] ` rename. `tests/writeGuard.test.ts` fails if a write appears anywhere else.

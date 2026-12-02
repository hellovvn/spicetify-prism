<!-- description: What Prism changes in your Spotify library, and what it never touches. -->
# What Prism changes

<p class="lead">Prism only writes to Spotify when you click a button that says so.</p>

| You click | What happens |
| --- | --- |
| **Create** ([Grow](grow.html), [Remix](remix.html)) | A **new** playlist is made and filled. |
| **Merge** | A **new** playlist is made. If "Rename the originals" is on, your own originals get "[merged] " in front of their name. Their songs, order, cover and description are never touched. |
| **Add with Prism** | One song is added to the end of the playlist you picked. |

Prism never deletes playlists and never removes or reorders songs. Tones, themes, stats and settings
are stored only on your computer. All write calls live in one file (`src/spotify/write.ts`), and a
unit test fails if one shows up anywhere else.

## Privacy

- Once per Spotify start Prism says hello to its small relay (nothing is sent but the request).
  The relay counts how many different people say hello each day, so the developer knows roughly how many
  people use Prism: your IP address is never stored (only a scrambled version for 2 days, so you're
  counted once a day), and only the daily total is kept.
- **Anonymous usage counts** (on by default, switch off in Settings > Feedback): once a day Prism
  sends how many times each feature was used (Grow, Remix, Merge, Add with Prism, tones, stats page,
  playlist themes, reports), which of a few settings are on (lyrics look, side panel stats,
  has a tone, has a playlist theme), the main theme and Prism's version. Never song,
  playlist or artist names, Spotify ids or anything that identifies you. The relay only keeps daily
  totals (your IP is used the same way as above, to count you once a day). Switched off, nothing is
  counted or sent.
- Song titles and artists are sent to MusicBrainz and ListenBrainz to look up genres (artist names
  only, for new finds). Similar artists for new finds come from Spotify itself.
- Lyrics are read to work out a mood profile. The lyrics themselves are never stored.

<!-- description: How Prism matches songs: MusicBrainz genres, lyrics mood, tempo and key, judged song by song. -->
# How songs are matched

<p class="lead">Prism judges every song on its own signals, not on its artist's genres.</p>

| Signal | Weight | Where it comes from |
| --- | --- | --- |
| Genres | 60 | MusicBrainz: the song's and its album's genres. Songs with few use their artist's at half weight. |
| Lyrics mood | 15 | Lyrics words sorted into 8 moods (love, heartbreak, desire, party…). English only. |
| Tempo (BPM) | 15 | Spotify |
| Musical key | 10 | Spotify (Camelot wheel) |

## Songs without genres

MusicBrainz (a free, open music database) knows genres for about half of all songs. A song with no
genres can still match: Prism compares its lyrics mood, tempo and key only, counts that at half
value, and shows it with a faded score ring (a rough guess). Songs that really share a genre with
your seed always rank above rough guesses. Genres are remembered for 180 days, so only the first
scan of a song looks it up (about one song per second).

## Clean tags

Tags are cleaned first: only real genres (the MusicBrainz genre list plus a few extras) and mood
tags are kept, so personal labels like "my top songs" or "saw live" are dropped.

## Remix groups

[Remix](remix.html) groups songs with the same signals. Rare genres count more than ones that are
everywhere, like "pop", and the same input always gives the same groups.

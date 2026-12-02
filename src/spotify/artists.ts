// Spotify artist data for New finds (replaced Last.fm's similar songs on
// 2026-12-01): an artist's "Fans also like" artists and their top songs.
// READ-ONLY. Uses the same internal GraphQL query as Spotify's artist page
// (queryArtistOverview), not the Web API (which answers 429). Undocumented,
// so all of it stays in this one file; the parsers are pure and tested
// (tests/spotifyArtists.test.ts).

import type { FoundTrack } from "../discover/discover";

export interface RelatedArtist {
  uri: string;
  name: string;
}

export interface ArtistOverview {
  related: RelatedArtist[]; // most related first (Spotify's order), up to 20
  topTracks: FoundTrack[]; // most played first, up to 10
}

// The main artist's URI of a song (null if Spotify doesn't say).
export async function mainArtistUri(trackUri: string): Promise<string | null> {
  const res = await Spicetify.GraphQL.Request(Spicetify.GraphQL.Definitions.getTrack, { uri: trackUri });
  const uri = res?.data?.trackUnion?.firstArtist?.items?.[0]?.uri;
  return typeof uri === "string" && uri.startsWith("spotify:artist:") ? uri : null;
}

export async function artistOverview(artistUri: string): Promise<ArtistOverview> {
  const res = await Spicetify.GraphQL.Request(Spicetify.GraphQL.Definitions.queryArtistOverview, {
    uri: artistUri,
    locale: "",
    includePrerelease: false,
  });
  return parseArtistOverview(res);
}

// res.data.artistUnion.relatedContent.relatedArtists.items[]: { uri, profile.name }
// res.data.artistUnion.discography.topTracks.items[].track: { uri, name, artists, albumOfTrack }
export function parseArtistOverview(res: any): ArtistOverview {
  const artist = res?.data?.artistUnion;
  const related: RelatedArtist[] = (artist?.relatedContent?.relatedArtists?.items ?? [])
    .map((a: any) => ({ uri: a?.uri, name: a?.profile?.name }))
    .filter((a: any) => typeof a.uri === "string" && typeof a.name === "string");
  const topTracks: FoundTrack[] = [];
  for (const item of artist?.discography?.topTracks?.items ?? []) {
    const track = item?.track;
    if (typeof track?.uri !== "string" || !track.uri.startsWith("spotify:track:") || typeof track.name !== "string") continue;
    if (track.playability && track.playability.playable === false) continue;
    const artists = (track.artists?.items ?? []).map((a: any) => a?.profile?.name).filter(Boolean);
    const sources: any[] = track.albumOfTrack?.coverArt?.sources ?? [];
    // Sizes aren't given here; Spotify's image ids carry them: ...1e02 = 300px, ...4851 = 64px.
    const cover = sources.find((s) => /ab67616d00001e02/.test(s?.url ?? ""))?.url;
    const coverSmall = sources.find((s) => /ab67616d00004851/.test(s?.url ?? ""))?.url;
    topTracks.push({ uri: track.uri, name: track.name, artists, ...(cover ? { cover } : {}), ...(coverSmall ? { coverSmall } : {}) });
  }
  return { related, topTracks };
}

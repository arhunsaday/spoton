import type { SpotifyTrack } from "../../types";

export type Song = Pick<SpotifyTrack, "id" | "uri" | "name" | "artists"> & {
  album: { name: string };
  position: number;
};

export function compare(left: Song[], right: Song[]) {
  const unique = (songs: Song[]) => {
    const byId = new Map<string, Song>();
    for (const song of songs) if (!byId.has(song.id)) byId.set(song.id, song);
    return byId;
  };
  const a = unique(left),
    b = unique(right);
  return [
    [...a.values()].filter((s) => !b.has(s.id)),
    [...a.values()].filter((s) => b.has(s.id)),
    [...b.values()].filter((s) => !a.has(s.id)),
  ];
}

export function inspect(songs: Song[]) {
  const first = new Map<string, number>();
  const repeats: Song[] = [];
  const groups = new Map<string, Song[]>();
  for (const song of songs) {
    if (first.has(song.id)) {
      repeats.push(song);
      continue;
    }
    first.set(song.id, song.position);
    // Title + lead artist is only a review hint, never a removal rule.
    const title = song.name
      .trim()
      .toLowerCase()
      .replace(/\s+(?:-|\().*remaster.*$/, "");
    const artist = song.artists[0];
    if (!artist || !title) continue;
    const key = JSON.stringify([artist.id || artist.name, title]);
    const group = groups.get(key) ?? [];
    group.push(song);
    groups.set(key, group);
  }
  return {
    first,
    repeats,
    editions: [...groups.values()].filter((g) => g.length > 1).flat(),
  };
}

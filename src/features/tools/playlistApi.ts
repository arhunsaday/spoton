import { spotifyFetch } from "@/api/client";
import { getStamp, addTracksToTarget } from "@/api/spotify";

import type { Song } from "./analysis";

type Page = {
  items: ({ item: Omit<Song, "position"> | null; is_local?: boolean } | null)[];
  next: string | null;
  total: number;
};

const changed = "Playlist changed or incomplete. Scan again.";

export async function scan(id: string, signal: AbortSignal) {
  const stamp = await getStamp(id);
  const songs: Song[] = [];
  let count = 0;
  let path: string | null =
    "/playlists/" +
    id +
    "/items?limit=50&fields=total,next,items(is_local,item(id,uri,name,artists(id,name),album(name)))";
  while (path) {
    const page: Page = await spotifyFetch<Page>(path, { signal });
    if (page.total !== stamp.total || (page.next && !page.items.length))
      throw Error(changed);
    for (const row of page.items) {
      count++;
      const track = row?.item;
      if (
        track?.id &&
        track.album?.name &&
        Array.isArray(track.artists) &&
        !row?.is_local &&
        track.uri === "spotify:track:" + track.id
      )
        songs.push({ ...track, position: count });
    }
    if (count > stamp.total) throw Error(changed);
    path = page.next;
  }
  if (!stamp.snapshot || count !== stamp.total) throw Error(changed);
  const result = {
    id,
    snapshot: stamp.snapshot,
    songs,
    skipped: count - songs.length,
  };
  await verify(result);
  return result;
}

export type Scan = Awaited<ReturnType<typeof scan>>;

async function verify(source: { id: string; snapshot: string }) {
  if ((await getStamp(source.id)).snapshot !== source.snapshot)
    throw Error(changed);
}

export async function saveCopy(
  source: Scan,
  name: string,
  excluded: Set<number>,
  created: (id: string) => void,
) {
  const ids = source.songs
    .filter((s) => !excluded.has(s.position))
    .map((s) => s.id);
  if (source.skipped || !ids.length || !excluded.size) throw Error(changed);
  await verify(source);
  const copy = await spotifyFetch<{ id: string }>("/me/playlists", {
    method: "POST",
    body: JSON.stringify({ name, public: false }),
  });
  if (!copy?.id || copy.id === source.id)
    throw Error("Could not verify the new playlist.");
  created(copy.id);
  await addTracksToTarget(copy.id, ids);
}

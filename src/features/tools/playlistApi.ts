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
  const items = await readSongs(id, signal);
  if (!stamp.snapshot || items.total !== stamp.total) throw Error(changed);
  const result = { id, snapshot: stamp.snapshot, ...items };
  await verify(result);
  return result;
}

// Read-only search needs just the item pages, without snapshot requests.
export async function readSongs(id: string, signal: AbortSignal) {
  let total: number | undefined;
  const songs: Song[] = [];
  let count = 0;
  let path: string | null =
    "/playlists/" +
    id +
    "/items?limit=50&fields=total,next,items(is_local,item(id,uri,name,artists(id,name),album(name)))";
  while (path) {
    const page: Page = await spotifyFetch<Page>(path, { signal });
    total ??= page.total;
    if (page.total !== total || (page.next && !page.items.length))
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
    if (count > total) throw Error(changed);
    path = page.next;
  }
  if (count !== total) throw Error(changed);
  return { songs, skipped: count - songs.length, total };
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
  await savePrivate([source], name, ids, created);
}

export async function savePrivate(
  sources: Scan[],
  name: string,
  ids: string[],
  created: (id: string) => void,
) {
  if (
    !ids.length ||
    !name.trim() ||
    !sources.length ||
    sources.some((s) => s.skipped)
  )
    throw Error(changed);
  for (const source of sources) await verify(source);
  const copy = await spotifyFetch<{ id: string }>("/me/playlists", {
    method: "POST",
    body: JSON.stringify({ name, public: false }),
  });
  if (!copy?.id || sources.some((source) => copy.id === source.id))
    throw Error("Could not verify the new playlist.");
  created(copy.id);
  await addTracksToTarget(copy.id, ids);
}

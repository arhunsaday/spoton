import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLibraryStore } from "@/store/useLibraryStore";
import { QuotaError, ApiError } from "@/api/client";
import { readSongs, scan, savePrivate, type Scan } from "./playlistApi";
import type { Song } from "./analysis";

function useRequest() {
  const ref = useRef<AbortController>();
  useEffect(() => () => ref.current?.abort(), []);
  function start() {
    ref.current?.abort();
    ref.current = new AbortController();
    return ref.current.signal;
  }
  return { start, cancel: () => ref.current?.abort() };
}

function SongLink({ song }: { song: Song }) {
  return (
    <a
      className="block truncate font-medium hover:underline"
      target="_blank"
      rel="noreferrer"
      href={"https://open.spotify.com/track/" + song.id}
    >
      {song.name}{" "}
      <span className="font-normal text-muted-foreground">
        · {song.artists.map((a) => a.name).join(", ")} ↗
      </span>
    </a>
  );
}

type Found = { song: Song; locations: Map<string, number[]> };
export function FindSong() {
  const playlists = useLibraryStore((s) => s.playlists);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState<Found[]>([]);
  const [running, run] = useState(false);
  const [done, count] = useState<number | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [skipped, skip] = useState(0);
  const [limit, show] = useState(25);
  const [message, warn] = useState("");
  const { start, cancel } = useRequest();
  const names = new Map(playlists.map((p) => [p.id, p.name]));
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const track = query
      .trim()
      .match(
        /(?:spotify:track:|open\.spotify\.com\/track\/)([a-zA-Z0-9]+)/,
      )?.[1];
    if (!q) return [];
    return index.filter(({ song }) =>
      track
        ? song.id === track
        : q
            .split(/\s+/)
            .every((word) =>
              [song.name, ...song.artists.map((a) => a.name)]
                .join(" ")
                .toLowerCase()
                .includes(word),
            ),
    );
  }, [query, index]);
  async function search() {
    const signal = start();
    const songs = new Map<string, Found>();
    run(true);
    count(0);
    warn("");
    setIndex([]);
    setFailed([]);
    skip(0);
    try {
      for (const [i, p] of playlists.entries()) {
        if (signal.aborted) break;
        try {
          const result = await readSongs(p.id, signal);
          if (signal.aborted) break;
          skip((n) => n + result.skipped);
          for (const song of result.songs) {
            const row = songs.get(song.id) ?? {
              song,
              locations: new Map<string, number[]>(),
            };
            const positions = row.locations.get(p.id) ?? [];
            positions.push(song.position);
            row.locations.set(p.id, positions);
            songs.set(song.id, row);
          }
        } catch (e) {
          if (signal.aborted) break;
          if (
            e instanceof QuotaError ||
            !(e instanceof ApiError) ||
            ![403, 404].includes(e.status)
          ) {
            warn("Search stopped. " + String(e));
            break;
          }
          setFailed((f) => [...f, p.name]);
        }
        count(i + 1);
        if (i % 5 === 0 || playlists.length < 20) setIndex([...songs.values()]);
      }
    } finally {
      if (!signal.aborted) {
        setIndex([...songs.values()]);
        run(false);
      }
    }
  }
  return (
    <>
      <div className="flex gap-2">
        <Input
          aria-label="Find song"
          placeholder="Title, artist or track link"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            show(25);
          }}
        />
        {running ? (
          <Button
            variant="outline"
            onClick={() => {
              cancel();
              run(false);
              warn("Stopped. Results are partial.");
            }}
          >
            Stop
          </Button>
        ) : (
          <Button
            disabled={!query.trim() || !playlists.length}
            onClick={search}
          >
            {done === null ? "Search" : "Rescan"}
          </Button>
        )}
      </div>
      <p role="status" className="text-xs text-muted-foreground">
        {done === null
          ? "Scan " +
            playlists.length +
            " playlists once, then refine your search locally. Large libraries can take a while."
          : done +
            " / " +
            playlists.length +
            " checked · " +
            matches.length +
            (matches.length === 1 ? " song · " : " songs · ") +
            skipped +
            (skipped === 1 ? " item skipped" : " items skipped")}{" "}
        {message}
      </p>
      {!!failed.length && (
        <details className="text-xs">
          <summary>{failed.length} playlists unavailable</summary>
          {failed.join(", ")}
        </details>
      )}
      {done !== null && (
        <div className="min-h-24 flex-1 divide-y overflow-y-auto rounded-lg border text-sm">
          {matches.slice(0, limit).map(({ song, locations }) => (
            <div key={song.id} className="space-y-1 p-3">
              <SongLink song={song} />
              <p className="text-xs text-muted-foreground">
                {song.album.name} · {locations.size}{" "}
                {locations.size === 1 ? "playlist" : "playlists"}
              </p>
              {[...locations].map(([id, positions]) => (
                <a
                  key={id}
                  className="block break-words py-1 text-xs text-primary hover:underline"
                  href={"https://open.spotify.com/playlist/" + id}
                  target="_blank"
                  rel="noreferrer"
                >
                  {names.get(id) ?? id} · #{positions.join(", #")} ↗
                </a>
              ))}
            </div>
          ))}
          {!matches.length && (
            <p className="p-5 text-center text-muted-foreground">
              {running ? "Searching…" : "No matching songs"}
            </p>
          )}
          {matches.length > limit && (
            <Button variant="ghost" onClick={() => show(limit + 25)}>
              Show more
            </Button>
          )}
        </div>
      )}
    </>
  );
}

export function Merge({
  busy,
  setBusy,
  allowed,
}: {
  busy: boolean;
  setBusy: (value: boolean) => void;
  allowed: boolean;
}) {
  const playlists = useLibraryStore((s) => s.playlists);
  const [ids, select] = useState<string[]>([]);
  const [data, preview] = useState<Scan[]>([]);
  const [query, filter] = useState("");
  const [name, rename] = useState("Merged playlist");
  const [error, warn] = useState("");
  const [loading, load] = useState(false);
  const [copy, created] = useState("");
  const [limit, show] = useState(25);
  const { start, cancel } = useRequest();
  const songs = useMemo(() => {
    const unique = new Map<string, Song>();
    for (const list of data)
      for (const song of list.songs)
        if (!unique.has(song.id)) unique.set(song.id, song);
    return [...unique.values()];
  }, [data]);
  const skipped = data.reduce((n, list) => n + list.skipped, 0);
  const duplicates =
    data.reduce((n, list) => n + list.songs.length, 0) - songs.length;
  async function check() {
    const signal = start();
    warn("");
    load(true);
    try {
      const lists: Scan[] = [];
      for (const id of ids) {
        lists.push(await scan(id, signal));
        if (signal.aborted) return;
      }
      preview(lists);
      show(25);
    } catch (e) {
      if (!signal.aborted) warn("Could not read all playlists. " + String(e));
    } finally {
      if (!signal.aborted) load(false);
    }
  }
  async function save() {
    setBusy(true);
    try {
      await savePrivate(
        data,
        name.trim(),
        songs.map((s) => s.id),
        created,
      );
    } catch (e) {
      warn(String(e) + " Check Spotify before retrying.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (copy && !busy)
      void useLibraryStore
        .getState()
        .loadPlaylists(true)
        .catch(() => {});
  }, [copy, busy]);
  return (
    <>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {copy ? (
        busy ? (
          <p role="status">Saving songs…</p>
        ) : (
          <a
            className="text-primary underline"
            href={"https://open.spotify.com/playlist/" + copy}
            target="_blank"
            rel="noreferrer"
          >
            {error ? "Inspect partial playlist" : "Open merged playlist"} ↗
          </a>
        )
      ) : data.length ? (
        <>
          <Input
            aria-label="New playlist name"
            maxLength={100}
            disabled={busy}
            value={name}
            onChange={(e) => rename(e.target.value)}
          />
          <p className="text-sm">
            {songs.length} unique songs · {duplicates} repeats skipped
          </p>
          {!!skipped && (
            <p className="text-xs">
              Cannot merge without losing {skipped} unsupported or unavailable
              items.
            </p>
          )}
          <div className="min-h-24 flex-1 divide-y overflow-y-auto rounded-lg border text-sm">
            {songs.slice(0, limit).map((song, i) => (
              <div key={song.id} className="flex gap-3 p-3">
                <span className="text-muted-foreground">{i + 1}</span>
                <SongLink song={song} />
              </div>
            ))}
            {songs.length > limit && (
              <Button variant="ghost" onClick={() => show(limit + 25)}>
                Show more
              </Button>
            )}
          </div>
          {!allowed && <p>Sign in again to allow private playlist creation.</p>}
          <div className="flex justify-between">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                preview([]);
                warn("");
              }}
            >
              Back
            </Button>
            <Button
              disabled={
                !allowed ||
                busy ||
                !!skipped ||
                !!error ||
                !songs.length ||
                !name.trim()
              }
              onClick={save}
            >
              {busy ? "Saving…" : "Create private playlist"}
            </Button>
          </div>
        </>
      ) : (
        <>
          <Input
            aria-label="Filter playlists"
            placeholder="Filter playlists"
            value={query}
            onChange={(e) => filter(e.target.value)}
          />
          <div className="min-h-24 flex-1 divide-y overflow-y-auto rounded-lg border">
            {playlists
              .filter((p) =>
                p.name.toLowerCase().includes(query.trim().toLowerCase()),
              )
              .map((p) => (
                <label
                  key={p.id}
                  className="flex cursor-pointer items-center gap-3 p-3 text-sm hover:bg-accent"
                >
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    disabled={loading}
                    checked={ids.includes(p.id)}
                    onChange={(e) =>
                      select(
                        e.target.checked
                          ? [...ids, p.id]
                          : ids.filter((id) => id !== p.id),
                      )
                    }
                  />
                  <span className="flex-1 truncate">{p.name}</span>
                  {ids.includes(p.id) && (
                    <span className="text-primary">
                      #{ids.indexOf(p.id) + 1}
                    </span>
                  )}
                </label>
              ))}
          </div>
          <div className="flex items-center justify-between text-sm">
            {ids.length} selected
            {loading ? (
              <Button
                variant="outline"
                onClick={() => {
                  cancel();
                  load(false);
                }}
              >
                Cancel
              </Button>
            ) : (
              <Button disabled={ids.length < 2} onClick={check}>
                Preview merge
              </Button>
            )}
          </div>
        </>
      )}
    </>
  );
}

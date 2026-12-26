import { FindSong, Merge } from "./LibraryTools";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogTrigger,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { useLibraryStore } from "@/store/useLibraryStore";
import { useAuthStore } from "@/store/useAuthStore";
import { compare, inspect } from "./analysis";
import { scan, saveCopy, type Scan } from "./playlistApi";

export function PlaylistTools({ compact = false }: { compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!busy) setOpen(v);
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size={compact ? "icon-sm" : "default"}
          className={compact ? "hidden md:inline-flex" : undefined}
          aria-label="Playlist tools"
          title="Playlist tools"
        >
          <Wrench className={compact ? "size-4" : "mr-2 size-4"} />
          {!compact && "Playlist tools"}
        </Button>
      </DialogTrigger>
      <DialogContent
        hideClose={busy}
        onKeyDown={(event) => event.stopPropagation()}
        className="flex max-h-[90dvh] max-w-2xl flex-col gap-3 overflow-y-auto p-4 sm:p-6"
      >
        <Tools busy={busy} setBusy={setBusy} />
      </DialogContent>
    </Dialog>
  );
}

function Tools({
  busy,
  setBusy,
}: {
  busy: boolean;
  setBusy: (v: boolean) => void;
}) {
  const playlists = useLibraryStore((s) => s.playlists);
  const source = useLibraryStore((s) => s.sourceId);
  const scope = useAuthStore((s) => s.tokens?.scope);
  const allowed =
    !scope || scope.split(" ").includes("playlist-modify-private");
  const [tool, mode] = useState(0);
  const clean = tool === 1;
  const [a, left] = useState(
    playlists.find((p) => p.id === source)?.id ?? playlists[0]?.id ?? "",
  );
  const [b, right] = useState("");
  const [data, setData] = useState<Scan[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, warn] = useState("");
  const [copy, setCopy] = useState("");
  const [review, confirm] = useState(false);
  const [excluded, select] = useState(new Set<number>());
  const [tab, setTab] = useState(0);
  const [query, filter] = useState("");
  const [page, go] = useState(0);
  const request = useRef<AbortController>();
  useEffect(() => () => request.current?.abort(), []);
  function switchTab(n: number) {
    setTab(n);
    filter("");
    go(0);
  }
  function reset() {
    request.current?.abort();
    setLoading(false);
    setData([]);
    warn("");
    setCopy("");
    confirm(false);
    select(new Set());
    switchTab(0);
  }
  async function run() {
    reset();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    try {
      const first = await scan(a, controller.signal);
      const result = [first];
      if (!clean) result.push(await scan(b, controller.signal));
      if (!controller.signal.aborted) setData(result);
    } catch (e) {
      if (!controller.signal.aborted)
        warn(
          "Could not read playlist. Choose an accessible playlist or retry. " +
            String(e),
        );
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  const { first, repeats, editions } = useMemo(
    () => inspect(data[0]?.songs ?? []),
    [data],
  );
  const diff = useMemo(
    () => (data.length === 2 ? compare(data[0].songs, data[1].songs) : []),
    [data],
  );
  const skipped = data.reduce((n, d) => n + d.skipped, 0);
  const groups = clean ? [repeats, editions] : diff;
  const rows = review
    ? repeats.filter((s) => excluded.has(s.position))
    : (groups[tab] ?? []);
  const matches = rows.filter((s) =>
    [s.name, s.album.name, ...s.artists.map((x) => x.name)]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const name =
    (playlists.find((p) => p.id === a)?.name ?? "Playlist").slice(0, 85) +
    " · Clean";
  async function save() {
    setBusy(true);
    try {
      await saveCopy(data[0], name, excluded, setCopy);
    } catch (e) {
      warn(
        e instanceof Error && e.message.includes("Scan again")
          ? e.message
          : String(e) +
              " Check Spotify before retrying. A partial copy may exist.",
      );
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (copy && !busy) {
      void useLibraryStore
        .getState()
        .loadPlaylists(true)
        .catch(() => {
          // The copy link remains usable even if refreshing the picker fails.
        });
    }
  }, [copy, busy]);
  function picker(label: string, value: string, set: (v: string) => void) {
    return (
      <label className="min-w-0 flex-1 text-xs text-muted-foreground">
        {label}
        <select
          className="mt-1 h-10 w-full rounded-md border bg-background px-2 text-sm text-foreground"
          value={value}
          onChange={(e) => {
            reset();
            set(e.target.value);
          }}
        >
          <option value="">Choose playlist</option>
          {playlists.map((p) => (
            <option
              key={p.id}
              value={p.id}
              disabled={label === "B" && p.id === a}
            >
              {p.name} · {p.items?.total ?? "–"}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <>
      <DialogHeader className="text-left">
        <DialogTitle>Playlist tools</DialogTitle>
        <DialogDescription>
          {tool === 2
            ? "Find a song across your playlists by title, artist or Spotify link."
            : tool === 3
              ? "Combine playlists in selection order. Keep the first copy of each Spotify track."
              : clean
                ? "Skip exact repeats in a new private copy. Your original stays intact."
                : "Compare unique songs by Spotify ID, including all pages."}
        </DialogDescription>
      </DialogHeader>
      {!review && (
        <>
          <div className="flex rounded-lg bg-secondary p-1">
            {["Compare", "Clean", "Find song", "Merge"].map((t, i) => (
              <Button
                key={t}
                size="sm"
                className="flex-1 px-1 text-xs sm:text-sm"
                disabled={busy}
                variant={tool === i ? "outline" : "ghost"}
                aria-pressed={tool === i}
                onClick={() => {
                  reset();
                  mode(i);
                }}
              >
                {t}
              </Button>
            ))}
          </div>
          {tool === 2 ? (
            <FindSong />
          ) : tool === 3 ? (
            <Merge busy={busy} setBusy={setBusy} allowed={allowed} />
          ) : (
            <div className="flex items-end gap-2">
              {picker(clean ? "Playlist" : "A", a, (v) => {
                left(v);
                if (v === b) right("");
              })}
              {!clean && picker("B", b, right)}
              <Button
                disabled={!a || (!clean && (!b || a === b)) || loading}
                onClick={run}
              >
                {loading ? "Reading…" : data.length ? "Rescan" : "Scan"}
              </Button>
            </div>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {copy && busy && <p role="status">Saving songs in order…</p>}
      {copy && !busy && (
        <a
          className="text-sm text-primary underline"
          target="_blank"
          rel="noreferrer"
          href={"https://open.spotify.com/playlist/" + copy}
        >
          {error ? "Inspect partial copy" : "Open private copy"} ↗
        </a>
      )}
      {!!data.length && !copy && (
        <>
          {!!skipped && (
            <p className="text-xs text-muted-foreground">
              {skipped} local, unavailable or non-song items skipped.{" "}
              {clean && "Copy disabled to prevent omissions."}
            </p>
          )}
          {review ? (
            <p className="break-words text-sm">
              Create “{name}” with {data[0].songs.length - excluded.size} songs
              in order? These {excluded.size} occurrences will be omitted.
            </p>
          ) : (
            <>
              <div className="flex gap-1">
                {(clean
                  ? ["Repeats", "Possible editions"]
                  : ["Only A", "Both", "Only B"]
                ).map((label, i) => (
                  <Button
                    className="flex-1 px-1 text-xs"
                    key={label}
                    size="sm"
                    variant={tab === i ? "secondary" : "ghost"}
                    aria-pressed={tab === i}
                    onClick={() => switchTab(i)}
                  >
                    {label}{" "}
                    <span className="ml-1 text-primary">
                      {groups[i].length}
                    </span>
                  </Button>
                ))}
              </div>
              {clean && (
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  {tab
                    ? "Same title and lead artist, different IDs. Review only."
                    : "Check repeats to skip. First plays stay."}
                  {!tab && !!repeats.length && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        select(
                          new Set(
                            excluded.size === repeats.length
                              ? []
                              : repeats.map((s) => s.position),
                          ),
                        )
                      }
                    >
                      {excluded.size === repeats.length
                        ? "Clear"
                        : "Select all " + repeats.length}
                    </Button>
                  )}
                </div>
              )}
              {!!rows.length && (
                <Input
                  placeholder="Filter songs, artists or albums"
                  aria-label="Filter results"
                  value={query}
                  onChange={(e) => {
                    filter(e.target.value);
                    go(0);
                  }}
                />
              )}
            </>
          )}
          <div
            key={page + ":" + tab + ":" + query + ":" + review}
            className="min-h-24 flex-1 divide-y overflow-y-auto rounded-lg border scrollbar-thin"
          >
            {!matches.length && (
              <p className="p-6 text-center text-sm text-muted-foreground">
                {query
                  ? "No matches"
                  : clean && !tab
                    ? "No exact repeats"
                    : "No songs in this group"}
              </p>
            )}
            {matches.slice(page * 25, page * 25 + 25).map((s) => (
              <div
                key={s.position}
                className="flex items-center gap-2 px-3 py-2"
              >
                <label className="flex min-w-0 flex-1 items-center gap-3">
                  {clean && !tab && !review && (
                    <input
                      type="checkbox"
                      className="size-4 shrink-0 accent-primary"
                      checked={excluded.has(s.position)}
                      onChange={(e) => {
                        const next = new Set(excluded);
                        if (e.target.checked) next.add(s.position);
                        else next.delete(s.position);
                        select(next);
                      }}
                    />
                  )}
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">
                      {s.name}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      #{s.position}{" "}
                      {clean && !tab && "· keep #" + first.get(s.id)} ·{" "}
                      {s.artists.map((x) => x.name).join(", ")} · {s.album.name}
                    </span>
                  </span>
                </label>
                <a
                  className="p-2 text-muted-foreground hover:text-primary"
                  href={"https://open.spotify.com/track/" + s.id}
                  aria-label={"Open " + s.name + " on Spotify"}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ArrowUpRight className="size-4" />
                </a>
              </div>
            ))}
          </div>
          {matches.length > 25 && (
            <div className="flex items-center justify-between text-xs">
              <Button
                size="sm"
                variant="ghost"
                disabled={!page}
                onClick={() => go(page - 1)}
              >
                Previous
              </Button>
              {page + 1} / {Math.ceil(matches.length / 25)}
              <Button
                size="sm"
                variant="ghost"
                disabled={(page + 1) * 25 >= matches.length}
                onClick={() => go(page + 1)}
              >
                Next
              </Button>
            </div>
          )}
          {clean && !allowed && (
            <p className="text-xs">
              Sign in again to allow private playlist creation.
            </p>
          )}
          {clean && !!repeats.length && (
            <div className="flex justify-end gap-2">
              {review ? (
                <>
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      if (error) reset();
                      else {
                        confirm(false);
                        go(0);
                      }
                    }}
                  >
                    {error ? "Start over" : "Back"}
                  </Button>
                  <Button disabled={busy || !!error || !allowed} onClick={save}>
                    {busy ? "Saving…" : "Create private copy"}
                  </Button>
                </>
              ) : (
                <Button
                  disabled={!allowed || !!skipped || !excluded.size}
                  onClick={() => {
                    switchTab(0);
                    confirm(true);
                  }}
                >
                  Review {excluded.size} selected
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </>
  );
}

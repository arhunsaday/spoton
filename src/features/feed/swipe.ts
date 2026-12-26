import { useAuthStore } from "@/store/useAuthStore";
import { useUiStore } from "@/store/useUiStore";
import { create } from "zustand";
import { toast } from "sonner";
import { addTracksToTarget, getTargetTrackIds } from "@/api/spotify";
import { QuotaError } from "@/api/client";
import { LIKED_SOURCE_ID, useLibraryStore } from "@/store/useLibraryStore";
import { useSessionStore } from "@/store/useSessionStore";
import type { SpotifyTrack } from "@/types";

export type Side = "left" | "right";

// Serialize reads and writes so rapid swipes cannot race a membership load
// or add the same song twice while a previous request is in flight.
type Membership = Record<string, Set<string> | undefined>;
export const useFeedStore = create<{ ids: Membership }>(() => ({ ids: {} }));
let queue = Promise.resolve();
function enqueue(work: () => Promise<void>) {
  const user = useAuthStore.getState().user;
  queue = queue
    .then(async () => {
      if (user && user === useAuthStore.getState().user) await work();
    })
    .catch(() => {
      toast.error("Could not sync Feed. Check Spotify.");
    });
}

function update(id: string, value?: Set<string>) {
  useFeedStore.setState((s) => ({ ids: { ...s.ids, [id]: value } }));
}

async function membership(id: string, active: () => boolean) {
  const known = useFeedStore.getState().ids[id];
  if (known) return known;
  const ids = new Set(await getTargetTrackIds(id, active));
  if (!active()) throw Error("Session changed");
  update(id, ids);
  return ids;
}

export function prepareFeed(ids: string[]) {
  const user = useAuthStore.getState().user;
  const active = () =>
    user === useAuthStore.getState().user &&
    useUiStore.getState().view === "feed" &&
    useLibraryStore.getState().feedTargetIds === ids;
  enqueue(async () => {
    if (!active()) return;
    for (const id of Object.keys(useFeedStore.getState().ids)) {
      if (!ids.includes(id)) update(id);
    }
    for (const id of ids) {
      if (!active()) return;
      try {
        await membership(id, active);
      } catch (e) {
        // Retry unknown membership on swipe, never assume an empty list.
        if (e instanceof QuotaError) break;
      }
    }
  });
}

useAuthStore.subscribe((s, prev) => {
  if (s.user !== prev.user) useFeedStore.setState({ ids: {} });
});
useUiStore.subscribe((s, prev) => {
  if (s.view !== prev.view) useFeedStore.setState({ ids: {} });
});

function label(id: string) {
  if (id === LIKED_SOURCE_ID) return "Liked Songs";
  return (
    useLibraryStore.getState().playlists.find((p) => p.id === id)?.name ??
    "your playlist"
  );
}

export function feedTarget() {
  const ids = useLibraryStore.getState().feedTargetIds;
  if (!ids.length) return null;
  return {
    ids,
    name: ids.length === 1 ? label(ids[0]) : ids.length + " destinations",
  };
}

function file(track: SpotifyTrack, ids: string[]) {
  const user = useAuthStore.getState().user;
  const active = () => user === useAuthStore.getState().user;
  enqueue(async () => {
    const failed: string[] = [];
    for (const id of ids) {
      if (!active()) return;
      try {
        const known = await membership(id, active);
        if (!active()) return;
        if (known.has(track.id)) continue;
        await addTracksToTarget(id, [track.id]);
        if (!active()) return;
        update(id, new Set(known).add(track.id));
        const session = useSessionStore.getState();
        if (session.membership[id])
          session._setMembership(id, track.id, true, true);
      } catch (e) {
        if (!active()) return;
        update(id); // a lost response may have reached Spotify
        if (e instanceof QuotaError) {
          failed.push(...ids.slice(ids.indexOf(id)));
          break;
        }
        failed.push(id);
      }
    }
    if (failed.length)
      toast.error(
        "Check “" + track.name + "” in " + failed.map(label).join(", "),
        {
          action: {
            label: "Retry",
            onClick: () => {
              if (active()) file(track, failed);
            },
          },
        },
      );
  });
}

export function commitSwipe(
  side: Side,
): "added" | "already" | "skipped" | "no-target" {
  const session = useSessionStore.getState();
  const track = session.current();
  if (!track) return "skipped";
  let result: ReturnType<typeof commitSwipe> = "skipped";
  if (side === "right") {
    const target = feedTarget();
    if (!target) return "no-target";
    const missing = target.ids.filter(
      (id) => !useFeedStore.getState().ids[id]?.has(track.id),
    );
    if (missing.length) {
      file(track, missing);
      result = "added";
    } else result = "already";
  }
  session.next();
  return result;
}

/* The mounted feed registers its animated versions here, so the keyboard
 * triggers the same fly-out a finger would. */
interface FeedControls {
  swipe: (side: Side) => void;
  page: (dir: 1 | -1) => void;
}
let controls: FeedControls | null = null;
export const registerFeedControls = (c: FeedControls | null) => {
  controls = c;
};
export const feedControls = () => controls;

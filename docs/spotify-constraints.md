# Spotify API constraints (verified July 2026)

These are the non-obvious limitations that dictate the whole architecture. Each
was confirmed against Spotify's developer blog / docs during the planning chat.

## 1. `preview_url` deprecated for new apps — 2024-11-27

- As of 2024-11-27, the Web API no longer serves `preview_url` (30s MP3) to:
  - apps registered on/after that date, and
  - existing apps still in development mode without a pending extension request.
- **Any app you create now will get `null`.** This is permanent for new apps.
- Policy note in the docs: audio preview clips may not be offered as a standalone
  service/product — keep previews as an in-app judging aid, not the product.

### Workarounds (in order of preference)
1. **iTunes Search API (Apple)** — free, unauthenticated, returns 30s
   `previewUrl` for most commercial tracks. Match by **ISRC** (from Spotify's
   `external_ids.isrc`), fall back to a name+artist term search. This is our
   chosen primary. Independent of Spotify quota.
2. **Web Playback SDK** — full-track playback (Premium only, login required). Use
   as fallback and for the bottom player bar. "Seek to ~30%" to approximate a hook.
3. ❌ **`/v1/search` returning a non-null preview_url** — reported as an
   undocumented quirk; unstable, likely ToS-adjacent. Do NOT build on it.
4. ❌ **iframe embed** (`open.spotify.com/embed/track/...`) — cross-origin
   sandbox means you cannot programmatically click/control it or wire keyboard
   shortcuts. Rejected.

## 2. Personal tier (ex development mode) — updated 2026-12-08

- 2025-05-15: extended quota became org-only with **≥250k MAUs**.
- 2026-02-11: dev mode requires Premium, 5 users per Client ID, and a reduced
  endpoint set (see `api-reference.md`).
- 2026-07-23: up to 25 Client IDs per developer, but **one quota shared by all
  of them**.
- 2026-12-08: dev mode → **Personal tier**, extended quota → **Business tier**.
  The 250k MAU rule is gone; Business needs a registered business, KYB
  verification and an app review.
- **Consequence:** Spoton stays on the **Personal tier**.
  - Max **5 users**, each manually **allowlisted** in the dashboard
    (Settings → User Management). Non-allowlisted users get 403 on API calls.
  - **Shared quota bucket** across grouped endpoints → 429 with
    `{"error":{"status":429,"reason":"QUOTA_EXCEEDED"}}` when exceeded. Different
    from rate limits. Mitigate by caching playlist data locally.
  - The **app owner needs Spotify Premium** for a dev-mode app to work.

## 3. OAuth security migration — enforced 2025-11-27 (new apps since 2025-04-09)

- **Implicit grant flow: removed.** Use **Authorization Code Flow with PKCE**.
- **HTTP redirect URIs: rejected.** Must be **HTTPS** …
- **…except loopback addresses**, where HTTP is still permitted.
- **The literal `localhost` alias is banned.** Use **`http://127.0.0.1:<port>`**
  for local dev instead. Loopback may use dynamically assigned ports.
- Dashboard gotcha: if saving the redirect URI errors with a vague "something
  went wrong," delete any leftover `localhost` entry so only the `127.0.0.1`
  entry remains, then save.
- Deployed (non-loopback) builds require a real **HTTPS** URL.

## 4. Spotify-owned playlists hidden — 2024-11-27

- The same 2024-11-27 change removed access to **algorithmic and
  Spotify-owned editorial playlists** (Discover Weekly, Release Radar, Daily
  Mixes, "Today's Top Hits"…) for apps in development mode.
- They never appear in `GET /me/playlists` for this app, and reading one by id
  fails. Nothing in Spoton can fetch them.
- Workaround, shown in the setup dialog: copy the tracks into a playlist you own
  in the Spotify app, then use that as the source.
- Source: <https://developer.spotify.com/blog/2024-11-27-changes-to-the-web-api>

## Practical implications baked into the design

- Preview audio = iTunes, not Spotify. Budget for a match-rate < 100% and a
  Web Playback SDK fallback.
- Assume Premium for anyone using the app; document it in the README.
- Cache playlists/track lists (Zustand persist) to respect the shared quota.
- Local dev URL is always `http://127.0.0.1:<port>/...`, never `localhost`.

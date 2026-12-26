// With Vite running on port 5173 and Playwright installed, run node tests/tools.cjs.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
async function test(browser, width) {
  const page = await browser.newPage({
    viewport: { width, height: width === 390 ? 844 : 900 },
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(30000);
  page.on("pageerror", console.error);
  const writes = [];
  const songs = Array.from({ length: 102 }, (_, i) => i + 1).concat(1, 2, 1);
  const lists = [songs, [1, 103, 103], [], []];
  let stale = false,
    partial = false;
  const playlists = lists.map((a, i) => ({
    name: ["Late Night", "Morning Mix", "Coastal", "After Hours"][i],
    id: String(i),
    owner: { id: "me" },
    items: { total: a.length },
    snapshot_id: "v1",
    images: [],
  }));
  const song = (id) => ({
    item: {
      id: String(id),
      uri: "spotify:track:" + id,
      name:
        [
          "",
          "Low Tide",
          "Evening Light",
          "Low Tide - Remastered",
          "Blue Hour",
          "In Orbit",
          "On the Coast",
          "Solstice",
        ][id] || "Song " + id,
      artists: [{ id: "p", name: "North Pier" }],
      duration_ms: 180000,
      album: { images: [], name: id === 3 ? "Deluxe" : "After Dark" },
    },
  });
  await page.addInitScript(() => {
    localStorage.setItem(
      "spoton.library",
      JSON.stringify({ version: 2, state: { feedTargetId: "1" } }),
    );
  });
  await page.addInitScript(() =>
    localStorage.setItem(
      "spoton.auth",
      JSON.stringify({
        state: {
          tokens: { access_token: "fixture", expires_at: Date.now() + 3600000 },
        },
        version: 0,
      }),
    ),
  );
  await page.route("**/*", async (r) => {
    const u = new URL(r.request().url());
    if (u.hostname === "127.0.0.1") return r.continue();
    if (u.hostname !== "api.spotify.com") return r.abort();
    const path = u.pathname.slice(3);
    if (r.request().method() === "POST") {
      writes.push([path, r.request().postDataJSON()]);
      if (partial && [3, 5].includes(writes.length))
        return r.fulfill({ status: 403, json: {} });
      return r.fulfill({ json: { id: "copy", snapshot_id: "new" } });
    }
    if (path === "/me") return r.fulfill({ json: { id: "me" } });
    if (path === "/me/playlists")
      return r.fulfill({ json: { items: playlists, next: null } });
    const id = path.split("/")[2];
    if (!lists[id]) return r.abort();
    if (!path.endsWith("/items"))
      return r.fulfill({
        json: { ...playlists[id], snapshot_id: stale ? "v2" : "v1" },
      });
    const offset = Number(u.searchParams.get("offset"));
    const list = lists[id];
    u.searchParams.set("offset", String(offset + 50));
    return r.fulfill({
      json: {
        total: list.length,
        items: list.slice(offset, offset + 50).map(song),
        next: offset + 50 < list.length ? u.href : null,
      },
    });
  });
  await page.goto("http://127.0.0.1:5173/");
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.getByRole("button", { name: "Set source" }).nth(1).click();
  await page.getByRole("tab", { name: "Feed" }).click();
  const check = (name) => page.getByRole("checkbox", { name });
  assert(await check(/Morning Mix/).isChecked());
  await check(/Coastal/).click();
  await check(/After Hours/).click();
  await page.getByText("3 selected").waitFor();
  if (process.env.SHOTS && width === 390)
    await page.screenshot({ path: "/tmp/feed.png" });
  if (width > 400) {
    await click("Done");
    const header = page.locator("header");
    await header.getByRole("button", { name: "Keyboard shortcuts" }).waitFor();
    if (process.env.SHOTS) await header.screenshot({ path: "/tmp/header.png" });
    await header.getByRole("button", { name: "Playlist tools" }).click();
  } else await click("Playlist tools");
  await click("Find song");
  const search = page.getByRole("textbox", { name: "Find song" });
  await search.fill("Low Tide");
  await click("Search");
  await page.getByText(/4 \/ 4 checked/).waitFor();
  await page.getByText(/Late Night · #1, #103, #105/).waitFor();
  await search.fill("spotify:track:1");
  await page.getByText(/After Dark · 2 playlists/).waitFor();
  await search.fill("Low Tide");
  await page.getByText(/2 songs ·/).waitFor();
  if (process.env.SHOTS && width === 390)
    await page.screenshot({ path: "/tmp/find.png" });
  await click("Merge");
  await check(/Morning Mix/).click();
  await check(/Late Night/).click();
  await click("Preview merge");
  await page.getByText("103 unique songs · 5 repeats skipped").waitFor();
  await page.getByLabel("New playlist name").fill("Weekend");
  if (process.env.SHOTS && width > 400)
    await page.screenshot({ path: "/tmp/merge.png" });
  stale = true;
  await click("Create private playlist");
  await page.getByText(/Playlist changed/).waitFor();
  assert.equal(writes.length, 0);
  stale = false;
  await click("Back");
  await click("Preview merge");
  await click("Create private playlist");
  await page.getByText(/Open merged playlist/).waitFor();
  assert.deepEqual(writes[0], [
    "/me/playlists",
    { name: "Weekend", public: false },
  ]);
  assert.deepEqual(
    writes.slice(1).flatMap((x) => x[1].uris),
    [1, 103, ...songs.slice(1, 102)].map((id) => "spotify:track:" + id),
  );
  writes.length = 0;
  await click("Compare");
  await page.getByRole("combobox").last().selectOption("1");
  await click("Scan");
  await click("Only A 101");
  await click("Next");
  await page.getByText("Song 27", { exact: true }).waitFor();
  await page.getByLabel("Filter results").fill("Evening");
  await page.getByText("Evening Light", { exact: true }).waitFor();
  await click("Only B 1");
  await click("Both 1");
  await click("Only A 101");
  const dialog = page.getByRole("dialog", { name: "Playlist tools" });
  async function shot(key) {
    assert(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth));
    if (process.env.SHOTS)
      await page.screenshot({ path: "/tmp/" + key + ".png" });
  }
  if (width > 400) await shot("compare");
  await click("Clean");
  await click("Scan");
  await click("Possible editions 2");
  assert.equal(await page.getByRole("checkbox").count(), 0);
  await click("Repeats 3");
  await click("Select all 3");
  await page.getByRole("checkbox").last().uncheck();
  if (width === 390) await shot("clean");
  await click("Review 2 selected");
  stale = true;
  await click("Create private copy");
  await page.getByText(/Playlist changed/).waitFor();
  assert.equal(writes.length, 0);
  await click("Start over");
  stale = false;
  partial = width === 390;
  await click("Scan");
  await click("Select all 3");
  await click("Review 3 selected");
  await click("Create private copy");
  await page.getByText(partial ? /Inspect partial/ : /Open private/).waitFor();
  assert.deepEqual(
    writes.map((x) => x[0]),
    ["/me/playlists", "/playlists/copy/items", "/playlists/copy/items"],
  );
  assert.equal(writes[0][1].public, false);
  assert.deepEqual(
    writes.slice(1).flatMap((x) => x[1].uris),
    songs.slice(0, 102).map((i) => "spotify:track:" + i),
  );
  await page.keyboard.press("Escape");
  if (width === 390) await click("Done");
  await page.getByRole("radio").nth(1).click();
  await click("Got it");
  const lastWrite = () =>
    page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        r.url().endsWith("/playlists/3/items"),
    );
  await Promise.all([lastWrite(), page.keyboard.press("ArrowRight")]);
  assert.deepEqual(
    writes.slice(3).map(([path, body]) => [path, body.uris]),
    [
      ["/playlists/2/items", ["spotify:track:1"]],
      ["/playlists/3/items", ["spotify:track:1"]],
    ],
  );
  if (partial) {
    await Promise.all([lastWrite(), click("Retry")]);
    assert.deepEqual(writes.slice(5), [writes[4]]);
  }
  console.log(width, "passed");
  await page.close();
}
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM,
  });
  try {
    for (const width of [1280, 390]) await test(browser, width);
  } finally {
    await browser.close();
  }
})();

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
  const lists = [songs, [1, 103, 103]];
  let stale = false,
    partial = false;
  const playlists = lists.map((a, i) => ({
    name: ["Late Night", "Morning Mix"][i],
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
      album: { name: id === 3 ? "Deluxe" : "After Dark" },
    },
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
      if (partial && writes.length === 3)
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
  await click("Playlist tools");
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

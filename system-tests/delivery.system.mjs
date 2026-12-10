import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { levelAsset } from "../dist/js/rooms.js";
import { loadLevelPack } from "../dist/js/levels.js";

const origin = process.env.SNAPBACK_TEST_URL ?? "http://127.0.0.1:4173";

async function get(path) {
  const response = await fetch(new URL(path, origin));
  assert.equal(response.status, 200, `${path} should be served successfully`);
  return response;
}

test("S38 delivers the editor page, style and browser entry modules", async () => {
  const page = await get("/editor.html");
  assert.match(page.headers.get("content-type"), /text\/html/i);
  const html = await page.text();
  assert.match(html, /href="\.\/editor\.css"/);
  assert.match(html, /src="\.\/js\/editor\.js"/);
  assert.match((await get("/editor.css")).headers.get("content-type"), /text\/css/i);
  for (const module of ["editor", "editor-data", "editor-map"]) {
    assert.match((await get(`/js/${module}.js`)).headers.get("content-type"), /javascript/i);
  }
});

test("delivered page, styling, and browser module graph are served", async () => {
  const pageResponse = await get("/");
  assert.match(pageResponse.headers.get("content-type") ?? "", /text\/html/i);
  const html = await pageResponse.text();

  const stylePath = html.match(/<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)/i)?.[1]
    ?? html.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']stylesheet/i)?.[1];
  const entryPath = html.match(/<script\b[^>]*type=["']module["'][^>]*src=["']([^"']+)/i)?.[1];
  assert.ok(stylePath, "delivered page links a stylesheet");
  assert.ok(entryPath, "delivered page declares a module entry point");

  const styleResponse = await get(new URL(stylePath, origin).pathname);
  assert.match(styleResponse.headers.get("content-type") ?? "", /text\/css/i);
  const css = await styleResponse.text();
  assert.match(css, /#room-canvas\s*\{[^}]*display:\s*block/i);
  assert.match(css, /@media\s*\(max-width:/i, "layout has a narrow viewport rule");

  const queue = [new URL(entryPath, origin)];
  const visited = new Set();
  while (queue.length) {
    const url = queue.shift();
    if (visited.has(url.href)) continue;
    visited.add(url.href);
    const response = await get(url.pathname);
    assert.match(response.headers.get("content-type") ?? "", /javascript/i, `${url.pathname} is JavaScript`);
    const source = await response.text();
    for (const match of source.matchAll(/\bimport\s+(?:[^'";]*?\s+from\s*)?["']([^"']+)["']/g)) {
      const specifier = match[1];
      if (specifier.startsWith(".")) queue.push(new URL(specifier, url));
    }
  }
  assert.ok(visited.size > 1, "entry module has a delivered dependency graph");
  assert.ok([...visited].some(url => url.endsWith("/js/rooms/pitCrossing.js")), "the local server delivers nested room modules");
});

test("delivered game page exposes the playable surface and controls", async () => {
  const html = await (await get("/" )).text();
  assert.match(html, /<main\b[^>]*class=["']game/i);
  assert.match(html, /<canvas\b[^>]*id=["']room-canvas["'][^>]*aria-label=["']Top-down puzzle room/i);
  assert.match(html, /Keyboard controls/i);
  for (const label of ["↑", "←", "↓", "→", "Space", "R"]) assert.ok(html.includes(label), `control label ${label} is visible`);
  assert.match(html, /id=["']room-title["']/);
  assert.match(html, /id=["']game-hud["']/);
});

test("authored first-room data supplies the S01 challenge, exit, and one machine", async () => {
  const entry = await (await get("/" )).text();
  const modulePath = entry.match(/<script\b[^>]*type=["']module["'][^>]*src=["']([^"']+)/i)?.[1];
  assert.ok(modulePath);
  const source = await (await get(new URL(modulePath, origin).pathname)).text();
  // Delivered entry is the authoritative package metadata edge to the level pack.
  const roomsSpecifier = source.match(/from\s+["']([^"']*rooms\.js)["']/)?.[1];
  assert.ok(roomsSpecifier, "entry imports the room configuration");
  const roomsUrl = new URL(roomsSpecifier, new URL(modulePath, origin));
  const rooms = await (await get(roomsUrl.pathname)).text();
  assert.equal(rooms, await readFile(new URL("../dist/js/rooms.js", import.meta.url), "utf8"));
  const loaded = loadLevelPack(levelAsset);
  assert.equal(loaded.ok, true);
  const [crossing] = loaded.value.rooms;
  assert.equal(crossing.title, "The Crossing");
  assert.equal(crossing.machine.id, "machine");
  assert.equal(crossing.exit.id, "exit");
  assert.deepEqual(crossing.plates.map(plate => plate.id), ["plate-upper"]);
});

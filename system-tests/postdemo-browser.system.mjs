import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import test from "node:test";
import { loadLevelPack } from "../dist/js/levels.js";
import { levelAsset } from "../dist/js/rooms.js";
import { createSession } from "../dist/js/session.js";
import { runCurrentRoute } from "../scripts/current-campaign-routes.mjs";
import { authorPreviewFixture } from "../scripts/author-preview-fixture.mjs";

const prefix = "/Snapback/";
const otherPrefix = "/other-prefix/";
const authorPrefix = "/author-preview/";
const checkpointKey = `snapback:progress:v2:${prefix}`;
const legacyCheckpointKey = `snapback:checkpoint:v1:${prefix}`;
const dist = new URL("../dist/", import.meta.url);
const browserPath = process.env.SNAPBACK_CHROMIUM_PATH ?? [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/chromium",
  "/usr/bin/google-chrome",
].find(existsSync);

function connect(browser) {
  let lastId = 0;
  let buffer = "";
  const pending = new Map();
  const listeners = new Map();
  const closed = error => {
    for (const { reject } of pending.values()) reject(error);
    pending.clear();
  };
  browser.on("error", closed);
  browser.on("exit", (code, signal) => closed(new Error(`Chromium exited (${code ?? signal})`)));
  browser.stdio[3].on("error", closed);
  browser.stdio[4].setEncoding("utf8").on("data", chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf("\0")) !== -1) {
      const message = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      if (message.id) {
        const request = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) request?.reject(new Error(message.error.message));
        else request?.resolve(message.result);
      } else {
        listeners.get(message.method)?.(message.params);
      }
    }
  });
  return {
    on(event, handler) { listeners.set(event, handler); },
    send(method, params = {}, sessionId) {
      return new Promise((resolve, reject) => {
        if (browser.exitCode !== null || browser.signalCode !== null) {
          reject(new Error("Chromium is no longer running"));
          return;
        }
        const id = ++lastId;
        pending.set(id, { resolve, reject });
        browser.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
      });
    },
  };
}

// Only the browser clock and frame scheduling are controlled. Chromium still
// dispatches keyboard events and runs the shipped game through its normal entry.
function installClock() {
  let now = 0;
  let nextId = 0;
  const frames = new Map();
  window.testTrustedKeys = 0;
  window.testPageTag = Math.random().toString(36).slice(2);
  window.testCanvasLabels = [];
  window.testCanvasTextMetrics = [];
  window.testWallSpans = [];
  window.testPulseSamples = [];
  window.testTracks = 0;
  const fillRect = CanvasRenderingContext2D.prototype.fillRect;
  CanvasRenderingContext2D.prototype.fillRect = function(...rect) {
    if (this.fillStyle === "#253d50") window.testWallSpans.push(rect);
    if (/^rgba\(171, 220, 255, /.test(this.fillStyle)) window.testPulseSamples.push({ opacity: Number(this.fillStyle.split(",").at(-1).replace(")", "")), rect });
    return fillRect.apply(this, rect);
  };
  const ellipse = CanvasRenderingContext2D.prototype.ellipse;
  CanvasRenderingContext2D.prototype.ellipse = function(...args) {
    if (this.fillStyle === "#ffde70") window.testTracks++;
    return ellipse.apply(this, args);
  };
  const fillText = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
    window.testCanvasLabels.push(text);
    const measured = this.measureText(String(text));
    const canvas = this.canvas;
    const cssScale = (canvas?.clientWidth && canvas.width) ? canvas.clientWidth / canvas.width : 1;
    const transformScale = this.getTransform().a || 1;
    window.testCanvasTextMetrics.push({ text: String(text), font: this.font,
      width: measured.width, ascent: measured.actualBoundingBoxAscent, descent: measured.actualBoundingBoxDescent,
      cssWidth: measured.width * transformScale * cssScale,
      cssAscent: measured.actualBoundingBoxAscent * transformScale * cssScale,
      cssDescent: measured.actualBoundingBoxDescent * transformScale * cssScale,
      screenX: this.getTransform().e * cssScale, screenY: this.getTransform().f * cssScale, x: args[0], y: args[1] });
    return fillText.call(this, text, ...args);
  };
  performance.now = () => now / 1000;
  window.requestAnimationFrame = callback => { frames.set(++nextId, callback); return nextId; };
  window.cancelAnimationFrame = id => frames.delete(id);
  for (const name of ["keydown", "keyup"]) {
    window.addEventListener(name, event => {
      if (event.isTrusted) window.testTrustedKeys++;
      Object.defineProperty(event, "timeStamp", { value: (now + 1) / 1000 });
    }, true);
  }
  window.advanceTestFrame = count => {
    now += count * 16667;
    window.testCanvasLabels = [];
    window.testCanvasTextMetrics = [];
    window.testWallSpans = [];
    const ready = [...frames.values()];
    frames.clear();
    for (const frame of ready) frame(performance.now());
  };
}

const directions = {
  E: ["ArrowRight", "ArrowRight", 39], W: ["ArrowLeft", "ArrowLeft", 37],
  N: ["ArrowUp", "ArrowUp", 38], S: ["ArrowDown", "ArrowDown", 40],
  Space: ["Space", " ", 32], Restart: ["KeyR", "r", 82],
  Escape: ["Escape", "Escape", 27],
};

async function runBrowserScenario(t, scenario) {
  assert.ok(browserPath, "Set SNAPBACK_CHROMIUM_PATH to a Chromium executable");
  const filenames = ["index.html", "editor.html", "editor.css", "styles.css", "assets/lab-floor.png",
    ...(await readdir(new URL("js/", dist), { recursive: true }))
      .filter(name => name.endsWith(".js")).map(name => `js/${name.replaceAll("\\", "/")}`)];
  const files = new Set(filenames);
  let preview;
  const served = new Set();
  let omitArtwork = false;
  let missingArtworkRequests = 0;
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, "http://localhost").pathname;
    const mount = [prefix, otherPrefix, authorPrefix].find(candidate => path.startsWith(candidate));
    const filename = mount ? path.slice(mount.length) || "index.html" : "";
    if (!files.has(filename) && !(mount === authorPrefix && filename === "js/rooms/authorPreview.js")) {
      response.writeHead(404).end(); return;
    }
    if (omitArtwork && filename === "assets/lab-floor.png") {
      missingArtworkRequests++;
      response.writeHead(404).end();
      return;
    }
    const suffix = filename.split(".").at(-1);
    const contentType = { html: "text/html", css: "text/css", js: "text/javascript", png: "image/png" }[suffix];
    const body = await readFile(new URL(filename, mount === authorPrefix ? preview.dist : dist));
    if (mount !== authorPrefix) served.add(filename);
    response.writeHead(200, { "Content-Type": contentType }).end(body);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}${prefix}`;
  assert.equal((await fetch(new URL("/assets/lab-floor.png", url))).status, 404);

  const tempRoot = resolve(tmpdir());
  const profile = resolve(await mkdtemp(join(tempRoot, "snapback-chromium-")));
  assert.equal(dirname(profile), tempRoot);
  assert.match(basename(profile), /^snapback-chromium-[a-z0-9]+$/i);
  const browser = spawn(browserPath, [
    "--headless", "--no-first-run", "--disable-background-networking", "--disable-component-update",
    "--remote-debugging-pipe", `--user-data-dir=${profile}`, "about:blank",
  ], { windowsHide: true, stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] });
  let browserErrors = "";
  browser.stderr.on("data", chunk => { browserErrors += chunk; });
  const exited = new Promise(resolve => browser.once("close", resolve));
  const cdp = connect(browser);
  t.after(async () => {
    if (browser.exitCode === null && browser.signalCode === null) browser.kill();
    await exited;
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 }).catch(error => {
      t.diagnostic(`Chromium profile cleanup failed: ${error.message}`);
    });
  });
  const version = await cdp.send("Browser.getVersion");
  t.diagnostic(version.product);
  let targetId;
  let sessionId;
  const send = (method, params) => cdp.send(method, params, sessionId);
  const evaluate = async expression => {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    assert.equal(result.exceptionDetails, undefined, JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const runtimeFailures = [];
  cdp.on("Runtime.exceptionThrown", event => runtimeFailures.push(event.exceptionDetails.text));
  cdp.on("Network.loadingFailed", event => {
    if (!event.canceled) runtimeFailures.push(event.errorText);
  });
  const resize = width => send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: false });
  const openTarget = async (address = url) => {
    ({ targetId } = await cdp.send("Target.createTarget", { url: "about:blank" }).catch(error => {
      throw new Error(`${error.message}\n${browserErrors}`);
    }));
    ({ sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true }));
    await send("Runtime.enable");
    await send("Network.enable");
    await send("Page.enable");
    await resize(1280);
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `(${installClock.toString()})();` });
    await send("Page.navigate", { url: address });
  };
  await openTarget();
  const hud = () => evaluate(`(() => {
    const text = id => document.getElementById(id)?.textContent;
    return { title: text("room-title"), level: text("level-label"), status: text("game-status"),
      details: text("status-detail"), replays: text("replay-count"), carry: text("carry-indicator"),
      cue: text("machine-ready"), duration: text("rewind-duration"), countdown: text("countdown"), clock: text("room-clock"),
      focused: document.hasFocus(), destination: !!document.getElementById("rewind-target"), pageTag: window.testPageTag };
  })()`);
  const waitPlaying = async (title, oldTag) => {
    let view;
    for (let poll = 0; poll < 100; poll++) {
      view = await hud().catch(() => undefined);
      if (view?.status === "Playing" && view.title === title && view.pageTag && view.pageTag !== oldTag) return view;
      await evaluate("window.advanceTestFrame?.(20)").catch(() => {});
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.fail(`Expected ${title} to start. Observed ${JSON.stringify(view)}`);
  };
  const loadPage = async (title, address) => {
    const { pageTag } = await hud();
    if (address) await send("Page.navigate", { url: address });
    else await send("Page.reload", { ignoreCache: true });
    return waitPlaying(title, pageTag);
  };
  const ready = await waitPlaying("The Crossing");
  assert.equal(ready.status, "Playing", JSON.stringify(ready));
  assert.equal(ready.clock, "00:00");
  assert.ok(ready.focused);
  assert.equal(ready.destination, false);
  const labels = () => evaluate("window.testCanvasLabels");
  const initialLabels = await labels();
  assert.ok(initialLabels.includes("LIVE") && initialLabels.includes("PLATE"));

  const key = async (direction, down, autoRepeat = false) => {
    const [code, value, keyCode] = directions[direction];
    await send("Input.dispatchKeyEvent", { type: down ? "rawKeyDown" : "keyUp", code, key: value,
      windowsVirtualKeyCode: keyCode, autoRepeat });
  };
  const frame = count => evaluate(`window.advanceTestFrame(${count})`);
  const move = async (direction, count, activate = false) => {
    const axes = direction === "I" ? [] : [...direction];
    for (const axis of axes) await key(axis, true);
    await frame(count - Number(activate));
    if (activate) {
      await key("Space", true);
      await frame(1);
      await key("Space", false);
    }
    for (const axis of axes) await key(axis, false);
  };
  const centerOf = selector => evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    element.scrollIntoView({ block: "nearest" });
    const r = element.getBoundingClientRect();
    return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
  })()`);
  const click = async selector => {
    const point = await centerOf(selector);
    await send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 });
  };
  const screenshot = async name => {
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    await writeFile(join(process.env.SNAPBACK_CAPTURE_DIR ?? tmpdir(), name), Buffer.from(data, "base64"));
  };
  const durationSamples = new Set();
  const machineLabel = async (state, width) => {
    const view = await hud();
    const measurements = await evaluate(`window.testCanvasTextMetrics.filter(entry => entry.text === ${JSON.stringify(view.duration)})`);
    const measured = measurements.at(-1);
    assert.ok(measured?.cssWidth > 0 && measured.cssAscent > 0, JSON.stringify({ state, view, measured }));
    const fontPixels = Number(measured.font.match(/([0-9.]+)px/)?.[1]);
    assert.ok(fontPixels * measured.cssWidth / measured.width >= 11.99, "duration font is at least 12 CSS pixels");
    const inkHeight = (measured.cssAscent + measured.cssDescent).toFixed(1);
    if (state === "before activation") durationSamples.add(view.duration);
    t.diagnostic(`${view.title}, ${state}, ${width}px viewport: ${view.duration} rendered, ink height ${inkHeight} CSS px`);
  };

  const checkpoint = () => evaluate('JSON.parse(localStorage.getItem('+JSON.stringify(checkpointKey)+'))');
  const livePosition=()=>evaluate('window.testCanvasTextMetrics.find(entry=>entry.text==="LIVE")');
  const setCheckpoint = value => evaluate('localStorage.setItem('+JSON.stringify(checkpointKey)+','+JSON.stringify(value)+')');
  if (scenario === "campaign") {
  const pack=loadLevelPack(levelAsset).value;
  const reciprocalOrder = pack.rooms.map(room => room.id);
  const afterYouPosition = reciprocalOrder.indexOf("after-you");
  assert.ok(afterYouPosition >= 0 && reciprocalOrder[afterYouPosition + 1] === "hold-that-thought",
    "Levels registers After You immediately before Hold That Thought");
  const codes={east:"E",west:"W",north:"N",south:"S",idle:"I",
    "north-east":"NE","north-west":"NW","south-east":"SE","south-west":"SW"};
  const progress = (activeRoomId, clearedRoomIds = []) => ({ version: 2, activeRoomId, clearedRoomIds });
  const grid = () => evaluate(`(() => {
    const dialog = document.getElementById("levels-dialog");
    return { open: dialog.open, tiles: [...dialog.querySelectorAll(".level-tile")].map(e => ({
      label:e.textContent, locked:e.dataset.locked, cleared:e.dataset.cleared, disabled:e.disabled,
    })) };
  })()`);
  // Approach the booth from its left on a path just below and then above half
  // overlap. The shipped renderer and keyboard action must agree.
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await move("S", 43);
  await move("E", 17);
  assert.doesNotMatch((await hud()).cue, /· rewind/);
  assert.equal(await evaluate('document.getElementById("machine-ready").dataset.ready'), "false");
  await move("E", 1);
  assert.match((await hud()).cue, /· rewind/);
  assert.equal(await evaluate('document.getElementById("machine-ready").dataset.ready'), "true");
  await move("I", 1, true);
  const justRewound = await hud();
  assert.match(justRewound.clock, /^-\d{2}:\d{2}$/);
  assert.match(justRewound.countdown, /s$/, "the rewind landed before the original avatar enters the room");
  for (let i = 0; i < 6; i++) await frame(3);
  assert.notEqual((await hud()).countdown, justRewound.countdown, "simulation continues during the rewind tint");
  const reducedPeak = Math.max(...(await evaluate("window.testPulseSamples")).map(sample => sample.opacity));
  assert.ok(reducedPeak >= 0.07 && reducedPeak <= 0.081, "reduced motion uses the gentler tint");
  await move("N", 24);
  await click("#open-levels");
  const pausedClock = (await hud()).clock;
  await frame(120);
  assert.equal((await hud()).clock, pausedClock, "Levels pauses the signed clock");
  await click("#close-levels");
  await frame(600);
  assert.match((await hud()).clock, /^00:0[01]$/, "the controlled clock crosses zero");
  await send("Emulation.setEmulatedMedia", { features: [] });
  await loadPage("The Crossing", `${url}?playtest=0`);
  await evaluate('document.getElementById("open-levels").focus()');
  await key("Space", true); await key("Space", false);
  let selection = await grid();
  assert.equal(selection.open, true);
  assert.equal(selection.tiles.length, pack.rooms.length);
  assert.ok(selection.tiles.slice(1).every(tile => tile.locked === "true" && tile.disabled));
  await click("#close-levels");
  await loadPage("The Crossing", url);
  await click("#open-levels");
  selection = await grid();
  const objectIndex = pack.rooms.findIndex(room => room.id === "object-time-machine");
  assert.match(selection.tiles[objectIndex].label, /^\d+\. Object Portal · Locked$/);
  assert.equal(selection.tiles[objectIndex].disabled, false);
  await click(`.level-tile:nth-child(${objectIndex + 1})`);
  await waitPlaying("Object Portal");
  assert.ok((await labels()).includes("PORTAL IN") && (await labels()).includes("PORTAL OUT"));
  assert.deepEqual(await checkpoint(), progress("object-time-machine"));
  await loadPage("The Crossing", `${url}?playtest=0`);
  assert.deepEqual(await checkpoint(), progress("crossing"), "normal mode falls back from a locked saved room");
  const schedules=[];
  for(const room of pack.rooms) {
    const commands=runCurrentRoute(createSession({rooms:[room]},room).value);
    const segments=[];
    for(const command of commands) {
      const code=codes[command.direction];
      const last=segments.at(-1);
      if(last && last[0]===code && !last[2] && !command.actionPressed)last[1]++;
      else segments.push([code,1,command.actionPressed]);
    }
    schedules.push(segments);
  }
  for(const [index,room] of pack.rooms.entries()) {
    await waitPlaying(room.title);
    assert.equal((await hud()).level,`Room ${index + 1} of ${pack.rooms.length}`);
    await machineLabel("before activation",1280);
    const walls = await evaluate("window.testWallSpans");
    const scale = room.coordinateScale;
    for (const door of [room.entryDoor, room.exitDoor]) {
      const vertical = door.inward === "east" || door.inward === "west";
      const span = vertical ? [door.rect.top / scale, door.rect.bottom / scale] : [door.rect.left / scale, door.rect.right / scale];
      const bounds = room.bounds;
      const edge = (door.inward === "east" ? bounds.left : door.inward === "west" ? bounds.right :
        door.inward === "south" ? bounds.top : bounds.bottom) / scale;
      const aligned = walls.filter(([x,y,w,h]) => (door.inward === "east" ? x : door.inward === "west" ? x+w :
        door.inward === "south" ? y : y+h) === edge && (vertical ? w<h : h<w));
      assert.ok(aligned.length >= 2, "wall spans flank the aperture");
      assert.ok(aligned.every(([x,y,w,h]) => vertical ? y+h <= span[0] || y >= span[1] : x+w <= span[0] || x >= span[1]), "wall leaves a real gap");
    }
    assert.ok(!(await labels()).includes("EXIT"));
    if (room.id === "after-you" || room.id === "hold-that-thought") {
      const initialRoomLabels = await labels();
      assert.ok(initialRoomLabels.includes("TRIGGER"), `${room.id} renders its inactive trigger`);
      assert.ok(initialRoomLabels.some(label => /OPEN · WAITING/.test(label)), `${room.id} starts with the middle door open`);
    }
    if (room.paintPatches.length) assert.ok((await labels()).includes("WET"), room.id);
    await evaluate("window.testPulseSamples = []; window.testTracks = 0");
    let sent = false, retrieved = false, pulseTicks = 0;
    let reciprocalTriggerSeen = false;
    let reciprocalHeldDoorSeen = false;
    for(const segment of schedules[index]) {
      let [direction, count, activate] = segment;
      while (pulseTicks > 0 && count > 3) {
        await move(direction, 3);
        count -= 3;
        pulseTicks -= 3;
      }
      await move(direction, count, activate);
      pulseTicks -= count;
      if (room.portals.length && segment[2]) {
        const after = await hud();
        if (/delivered to the portal output/.test(after.cue)) {
          assert.doesNotMatch(after.clock, /^-/);
          assert.equal(after.replays, "0");
          sent = true;
        }
        retrieved ||= sent && /Carrying amber/.test(after.carry);
      }
      if (room.id === "return-route" && activate && (await hud()).countdown) {
        pulseTicks = 24;
      }
      if (room.id === "after-you" || room.id === "hold-that-thought") {
        const roomLabels = await labels();
        reciprocalTriggerSeen ||= roomLabels.includes("LATCHED");
        reciprocalHeldDoorSeen ||= roomLabels.some(label => /OPEN · LATCHED/.test(label));
      }
    }
    if (room.id === "after-you" || room.id === "hold-that-thought") {
      assert.ok(reciprocalTriggerSeen, `${room.id} visibly latches its trigger during replay`);
      assert.ok(reciprocalHeldDoorSeen, `${room.id} visibly opens the middle door for the replay`);
    }
    if (room.portals.length) assert.ok(sent && retrieved, "trusted keyboard sent then retrieved the original cell without rewinding");
    if (room.id === "return-route") {
      const samples = await evaluate("window.testPulseSamples");
      assert.ok(samples.length >= 3, "the rewind tint rises and falls over multiple frames");
      const peak = Math.max(...samples.map(sample => sample.opacity));
      assert.ok(peak > samples[0].opacity && peak > samples.at(-1).opacity && peak <= 0.181);
      assert.deepEqual(samples[0].rect, [room.bounds.left / scale, room.bounds.top / scale,
        (room.bounds.right - room.bounds.left) / scale, (room.bounds.bottom - room.bounds.top) / scale]);
    }
    if (room.paintPatches.length) assert.ok(await evaluate("window.testTracks > 0"), `${room.id} left tracks`);
    const exited=await hud();
    assert.equal(exited.status,"Room cleared",JSON.stringify(exited));
    assert.equal(exited.title,room.title);
    const beforeCheckpoint=await checkpoint();
    assert.equal(beforeCheckpoint.activeRoomId,room.id,"checkpoint waits for walk-off");
    assert.ok(beforeCheckpoint.clearedRoomIds.includes(room.id), "clear is saved before walk-off");
    await frame(0);await frame(6);
    assert.equal((await hud()).clock, exited.clock, "the clock holds at the committed exit during walk-off");
    await frame(12);
    if(index<pack.rooms.length-1) {
      await waitPlaying(pack.rooms[index+1].title);
      assert.equal((await checkpoint()).activeRoomId,pack.rooms[index+1].id);
    }else assert.equal((await hud()).status,"Escaped");
    if (index === 0) {
      await click("#open-levels");
      const unlocked = (await grid()).tiles;
      assert.deepEqual(unlocked.slice(0, 3).map(tile => [tile.cleared, tile.disabled]),
        [["true", false], ["false", false], ["false", true]], "clear unlocks only the immediate successor");
      await click("#close-levels");
      await click("#room-canvas");
    }
    t.diagnostic(`${index+1}/${pack.rooms.length} ${room.title} completed with trusted keys`);
  }
  assert.ok(await evaluate("window.testTrustedKeys > 100"));
  await loadPage(pack.rooms.at(-1).title);
  assert.equal((await hud()).replays,"0");
  assert.equal((await hud()).carry,"");
  // An unsupported crossing uses the normal keyboard, failure scene, clock and restart.
  await click("#open-levels");
  const movingDeckIndex = pack.rooms.findIndex(room => room.id === "pit-crossing");
  await click(`.level-tile:nth-child(${movingDeckIndex + 1})`);
  await waitPlaying("Moving Deck");
  await move("N", 63);
  await move("E", 120);
  assert.equal((await hud()).status, "Fell into a pit");
  const fallClock = (await hud()).clock;
  await frame(120);
  assert.equal((await hud()).clock, fallClock);
  await key("Restart", true); await frame(1); await key("Restart", false);
  assert.equal((await hud()).clock, "00:00");
  await evaluate(`localStorage.removeItem(${JSON.stringify(checkpointKey)}); localStorage.setItem(${JSON.stringify(legacyCheckpointKey)}, ${JSON.stringify(JSON.stringify({ roomId: "object-time-machine" }))})`);
  await loadPage("Object Portal", url);
  assert.deepEqual(await checkpoint(), progress("object-time-machine"), "legacy checkpoint migrates without inferred clears");
  // Check default WASD plus arrows through real browser input.
  const rawKey=async(code,value,keyCode,down)=>send("Input.dispatchKeyEvent",{type:down?"rawKeyDown":"keyUp",code,key:value,windowsVirtualKeyCode:keyCode});
  const start=await livePosition();
  await rawKey("KeyD","d",68,true);await frame(1);await rawKey("KeyD","d",68,false);
  const east=await livePosition();assert.ok(east.screenX>start.screenX);
  await rawKey("KeyW","w",87,true);await key("E",true);await frame(1);
  await rawKey("KeyW","w",87,false);await key("E",false);
  const diagonal=await livePosition();assert.ok(diagonal.screenX>east.screenX && diagonal.screenY<east.screenY);
  // Reload before touch play to remove the keyboard displacement.
  await loadPage("Object Portal");
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:2,mobile:true,
    screenOrientation:{type:"portraitPrimary",angle:0}});
  await send("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:5});
  await frame(0);
  const layout=()=>evaluate('(()=>{const r=id=>{const b=document.getElementById(id).getBoundingClientRect();return {left:b.left,top:b.top,right:b.right,bottom:b.bottom,width:b.width,height:b.height}};return {canvas:r("room-canvas"),stick:r("joystick"),action:r("touch-interact"),restart:r("touch-restart"),clock:r("room-clock"),width:innerWidth,height:innerHeight}})()');
  let mobile=await layout();
  assert.ok(mobile.stick.width>=48 && mobile.action.height>=48);
  assert.ok(mobile.stick.top>=mobile.canvas.bottom && mobile.stick.bottom<=mobile.height,JSON.stringify(mobile));
  assert.ok(mobile.clock.width > 45 && mobile.clock.right <= mobile.width);
  const beforeMenu = await livePosition();
  const tap = async selector => {
    const point = await centerOf(selector);
    await send("Input.dispatchTouchEvent", {type:"touchStart",touchPoints:[point]});
    await send("Input.dispatchTouchEvent", {type:"touchEnd",touchPoints:[]});
  };
  await tap("#open-levels");
  assert.equal((await grid()).open, true, "touch opens the level grid");
  await key("E", true); await frame(60); await key("E", false);
  assert.equal((await livePosition()).x, beforeMenu.x, "the modal pauses room movement");
  await tap("#close-levels");
  assert.equal((await grid()).open, false, "touch resumes the attempt");
  const stick={id:1,x:mobile.stick.right-4,y:(mobile.stick.top+mobile.stick.bottom)/2};
  const action={id:2,x:(mobile.action.left+mobile.action.right)/2,y:(mobile.action.top+mobile.action.bottom)/2};
  await send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[stick]});
  await frame(48);
  await send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  await send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{...stick,x:(mobile.stick.left+mobile.stick.right)/2,y:mobile.stick.bottom-4}]});
  await frame(43);
  await send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  assert.match((await hud()).cue,/pick up amber/);
  await send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[action]});
  await frame(1);assert.match((await hud()).carry,/Carrying amber/);
  await send("Input.dispatchTouchEvent",{type:"touchCancel",touchPoints:[]});
  await frame(1);const stopped=await livePosition();await frame(5);
  const still=await livePosition();assert.equal(still.screenX,stopped.screenX);assert.equal(still.screenY,stopped.screenY);
  await screenshot("snapback-fourth-mobile-portrait.png");
  await send("Emulation.setDeviceMetricsOverride",{width:844,height:390,deviceScaleFactor:2,mobile:true,
    screenOrientation:{type:"landscapePrimary",angle:90}});
  await frame(0);mobile=await layout();
  assert.ok(mobile.stick.top>=mobile.canvas.bottom && mobile.stick.bottom<=mobile.height,JSON.stringify(mobile));
  assert.ok(mobile.clock.width > 45 && mobile.clock.right <= mobile.width);
  assert.match((await hud()).carry,/Carrying amber/,"rotation preserves inventory");
  const touchWalk = async (x, y, ticks) => {
    await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ id: 4, x, y }] });
    await frame(ticks);
    await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await frame(1);
  };
  await touchWalk(mobile.stick.right - 4, (mobile.stick.top + mobile.stick.bottom) / 2, 19);
  await touchWalk((mobile.stick.left + mobile.stick.right) / 2, mobile.stick.bottom - 4, 14);
  assert.match((await hud()).cue, /rewind.*with cell/);
  const rewindPoint = { id: 5, x: (mobile.action.left + mobile.action.right) / 2, y: (mobile.action.top + mobile.action.bottom) / 2 };
  await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [rewindPoint] });
  await frame(1);
  await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  assert.match((await hud()).carry, /Carrying amber/);
  assert.match((await hud()).clock, /^-/);
  const restartPoint={id:3,x:(mobile.restart.left+mobile.restart.right)/2,y:(mobile.restart.top+mobile.restart.bottom)/2};
  await send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[restartPoint]});await frame(1);
  await send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  assert.equal((await hud()).status,"Entering");
  await frame(0);await frame(18);assert.equal((await hud()).carry,"");
  await screenshot("snapback-fourth-mobile-landscape.png");
  await tap("#open-levels");
  await tap(`.level-tile:nth-child(${objectIndex + 1})`);
  await waitPlaying("Object Portal");
  mobile = await layout();
  const midX = (mobile.stick.left + mobile.stick.right) / 2;
  const midY = (mobile.stick.top + mobile.stick.bottom) / 2;
  const touchInteract = async () => {
    const point = await centerOf("#touch-interact");
    await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await frame(1);
    await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  await touchWalk(midX, mobile.stick.bottom - 4, 43);
  await touchWalk(mobile.stick.right - 4, midY, 49);
  assert.match((await hud()).cue, /pick up amber/);
  await touchInteract();
  assert.match((await hud()).carry, /Carrying amber/);
  await touchWalk(mobile.stick.right - 4, midY, 56);
  assert.match((await hud()).cue, /send amber through the portal/);
  await touchInteract();
  assert.match((await hud()).cue, /delivered to the portal output/);
  assert.equal((await hud()).carry, "");
  await send("Emulation.setTouchEmulationEnabled",{enabled:false});
  await resize(1280);await frame(0);
  await loadPage("The Crossing",new URL(otherPrefix,url).href);
  const otherKey='snapback:progress:v2:'+otherPrefix;
  assert.equal((await evaluate('JSON.parse(localStorage.getItem('+JSON.stringify(otherKey)+'))')).activeRoomId,"crossing");
  assert.equal((await checkpoint()).activeRoomId,"object-time-machine");
  await setCheckpoint("{bad json");await loadPage("The Crossing",url);
  await setCheckpoint(JSON.stringify(progress("unknown-room", ["unknown-room"])));await loadPage("The Crossing");
  const {identifier}=await send("Page.addScriptToEvaluateOnNewDocument",{source:'Object.defineProperty(window,"localStorage",{get(){throw new Error("storage denied")}})'});
  await loadPage("The Crossing");
  await send("Page.removeScriptToEvaluateOnNewDocument",{identifier});
  assert.deepEqual(runtimeFailures,[]);
  for (const filename of ["index.html", "styles.css", "assets/lab-floor.png", "js/main.js", "js/clock.js",
    "js/platforms.js", "js/rooms/objectTimeMachine.js", "js/rooms/pitCrossing.js", "js/rooms/platePoweredPit.js"]) {
    assert.ok(served.has(filename), `browser loaded ${filename} from the build under the project prefix`);
  }
  assert.ok(!served.has("js/object-transfer.js"), "production no longer loads the old transfer module");
  omitArtwork=true;await loadPage("The Crossing");
  assert.ok(missingArtworkRequests>0);
  assert.equal((await hud()).status,"Playing");
  omitArtwork = false;
  preview = await authorPreviewFixture(t);
  await loadPage("The Crossing Preview", new URL(authorPrefix, url).href);
  await click("#open-levels");
  assert.match((await grid()).tiles.at(-1).label, new RegExp(`^${pack.rooms.length + 1}\\. Author Preview`));
  await click(`.level-tile:nth-child(${pack.rooms.length + 1})`);
  await waitPlaying("Author Preview");
  assert.equal((await hud()).level, `Room ${pack.rooms.length + 1} of ${pack.rooms.length + 1}`);
  const authoredStart = await livePosition();
  await move("E", 10);
  assert.ok((await livePosition()).screenX > authoredStart.screenX);
  await preview.breakPlateLink();
  await send("Page.reload", { ignoreCache: true });
  let startupError;
  for (let poll = 0; poll < 100; poll++) {
    startupError = await hud().catch(() => undefined);
    if (startupError?.status === "Startup error") break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.equal(startupError?.status, "Startup error");
  assert.match(startupError?.details, /crossing \/ plates\.0\.doorId/);
  t.diagnostic("Chrome touch emulation covers portrait, landscape, multi-touch, cancel/release and restart. Physical iOS Safari and Android devices remain a human playtest check.");
  await cdp.send("Browser.close").catch(()=>{});
  return;
  }

  // S38–S40: authoring workflow in the trusted browser. Pointer events go
  // through Chromium's input dispatcher; file input is fed serialized JSON.
  await setCheckpoint(JSON.stringify({ activeRoomId: "return-route", clearedRoomIds: ["crossing"] }));
  await send("Page.navigate", {url:new URL("editor.html", url).href});
  for (let poll=0; poll<100; poll++) {
    if (await evaluate('!!document.querySelector("#object-list button")').catch(()=>false)) break;
    await new Promise(resolve=>setTimeout(resolve,20));
  }
  assert.equal(await evaluate('document.title'),"Room editor · Snapback");
  await click("#copy-room");
  assert.equal(await evaluate('document.getElementById("draft-title").textContent'), "The Crossing");
  await click("#new-draft");
  assert.equal(await evaluate('document.getElementById("draft-title").textContent'), "New Room");
  const editorState = () => evaluate(`(() => ({
    selected: document.getElementById("selection-name").textContent,
    objects: [...document.querySelectorAll("#object-list button")].map(b => b.textContent),
    diagnostics: document.getElementById("draft-diagnostics").textContent,
    valid: document.getElementById("draft-diagnostics").dataset.valid,
    playDisabled: document.getElementById("play-draft").disabled,
    editHidden: document.getElementById("edit-view").hidden,
    playHidden: document.getElementById("play-view").hidden,
  }))()`);
  const editorCanvasPoint = async (x, y) => evaluate(`(() => {
    const c = document.getElementById("editor-map"), r = c.getBoundingClientRect();
    const scale = Math.min((r.width - 64) / 5120, (r.height - 64) / 3072);
    return {x:r.left+(r.width-5120*scale)/2+${x}*256*scale,
      y:r.top+(r.height-3072*scale)/2+${y}*256*scale};
  })()`);
  const editorDrag = async (a, b) => {
    const from = await editorCanvasPoint(...a), to = await editorCanvasPoint(...b);
    await send("Input.dispatchMouseEvent", {type:"mouseMoved", ...from});
    await send("Input.dispatchMouseEvent", {type:"mousePressed", ...from, button:"left", clickCount:1});
    await send("Input.dispatchMouseEvent", {type:"mouseMoved", ...to, button:"left", buttons:1});
    await send("Input.dispatchMouseEvent", {type:"mouseReleased", ...to, button:"left", clickCount:1});
  };
  const editorChooseTool = async collection => evaluate(`(() => {
    const s=document.getElementById("map-tool"); s.value=${JSON.stringify(collection)};
    s.dispatchEvent(new Event("change",{bubbles:true}));
  })()`);
  const editorObjects = async () => evaluate('[...document.querySelectorAll("#object-list button")].map(b=>({text:b.textContent,key:b.dataset.objectKey}))');
  const clickEditorObject = key => evaluate(`[...document.querySelectorAll("#object-list button")].find(b=>b.dataset.objectKey===${JSON.stringify(key)})?.click()`);
  if (scenario === "editor-followup") {
    const quickToolSelector = async label => {
      const index = await evaluate(`[...document.querySelectorAll("#quick-tools button")].findIndex(b=>b.textContent===${JSON.stringify(label)})`);
      assert.ok(index >= 0, `quick tool ${label} is present`);
      return `#quick-tools button:nth-child(${index + 1})`;
    };
    const chooseQuickTool = async label => click(await quickToolSelector(label));
    const ctrlKey = async keyName => {
      const keyCode = keyName.toUpperCase().charCodeAt(0);
      await send("Input.dispatchKeyEvent", {type:"keyDown", key:keyName, code:`Key${keyName.toUpperCase()}`, windowsVirtualKeyCode:keyCode, modifiers:2});
      await send("Input.dispatchKeyEvent", {type:"keyUp", key:keyName, code:`Key${keyName.toUpperCase()}`, windowsVirtualKeyCode:keyCode, modifiers:2});
    };
    const changeField = async (name, value) => evaluate(`(() => {const i=document.querySelector('#object-fields [data-field=${JSON.stringify(name)}]');i.focus();i.value=${JSON.stringify(String(value))};i.dispatchEvent(new Event("input",{bubbles:true}));i.blur();})()`);
    const toolState = () => evaluate(`(() => ({select:[...document.querySelectorAll("#quick-tools button")].find(b=>b.textContent==="Select and move")?.getAttribute("aria-pressed"), walls:[...document.querySelectorAll("#quick-tools button")].find(b=>b.textContent==="Wall")?.getAttribute("aria-pressed"), tool:document.getElementById("map-tool").value}))()`);

    // S41: use the common-tool bank and the dropdown, then return to selection.
    await chooseQuickTool("Wall");
    assert.equal((await toolState()).walls,"true");
    await editorDrag([3,5.5],[4,6.5]);
    let objects = await editorObjects();
    let wall = objects.find(item=>item.key.startsWith("walls:"));
    assert.ok(wall,"the selected quick tool creates a wall on the map");
    await editorChooseTool("pits");
    assert.equal((await toolState()).tool,"pits","a less common tool remains available in the dropdown");
    const selectionButton = await quickToolSelector("Select and move");
    await evaluate(`document.querySelector(${JSON.stringify(selectionButton)}).focus()`);
    await key("Space",true); await key("Space",false);
    assert.equal((await toolState()).select,"true");
    assert.equal((await toolState()).tool,"");

    // S42: place a closing door as its paired door and trigger, with no plate.
    await editorChooseTool("closingDoor");
    await editorDrag([6,3],[7,5]);
    assert.match(await evaluate('document.getElementById("map-help").textContent'),/trigger on the far side/);
    await editorDrag([8,3],[9,5]);
    objects=await editorObjects();
    const closingDoor=objects.find(item=>item.key.startsWith("doors:"));
    const trigger=objects.find(item=>item.key.startsWith("doorTriggers:"));
    assert.ok(closingDoor && trigger,"the second placement completes a door and trigger without a plate");
    assert.equal((await editorState()).valid,"true",(await editorState()).diagnostics);
    await clickEditorObject(closingDoor.key);
    assert.equal(await evaluate('document.querySelector("#object-fields [data-field=\\"initialOpen\\"]")?.checked'),true,"closing door starts open");
    const draftFolder=join(profile,"drafts-followup"); await mkdir(draftFolder);
    await cdp.send("Browser.setDownloadBehavior",{behavior:"allow",downloadPath:draftFolder});
    await click("#download-draft");
    const exportedPath=join(draftFolder,"new-room.json");
    let exportedJson;
    for(let poll=0;poll<100&&exportedJson===undefined;poll++){
      exportedJson=await readFile(exportedPath,"utf8").catch(error=>{if(error.code!=="ENOENT")throw error;});
      if(exportedJson===undefined) await new Promise(resolve=>setTimeout(resolve,20));
    }
    assert.ok(exportedJson,"plate-free closing door draft downloads as JSON");
    const exported=JSON.parse(exportedJson);
    const exportedDoor=exported.room.doors.find(item=>item.id===JSON.parse(closingDoor.key.slice("doors:".length)));
    const exportedTrigger=exported.room.doorTriggers.find(item=>item.id===JSON.parse(trigger.key.slice("doorTriggers:".length)));
    assert.equal(exportedDoor.initialOpen,true);
    assert.equal(exportedTrigger.doorId,exportedDoor.id);
    const pageBeforeReopen=await evaluate("window.testPageTag");
    await send("Page.reload",{ignoreCache:true});
    for(let poll=0;poll<100;poll++){
      if(await evaluate(`window.testPageTag !== ${JSON.stringify(pageBeforeReopen)} && !!document.querySelector("#object-list button")`).catch(()=>false)) break;
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    const {result:fileNode}=await send("Runtime.evaluate",{expression:'document.getElementById("draft-file")'});
    await send("DOM.setFileInputFiles",{files:[exportedPath],objectId:fileNode.objectId});
    for(let poll=0;poll<100;poll++){
      if(/Opened new-room/.test(await evaluate('document.getElementById("file-status").textContent'))) break;
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    assert.match(await evaluate('document.getElementById("file-status").textContent'),/Opened new-room/);
    assert.equal((await editorState()).valid,"true","JSON reopens as a valid plate-free door draft");
    assert.equal(await evaluate('document.getElementById("undo-draft").disabled'),true,"import starts fresh history");
    await click("#play-draft");
    assert.equal((await editorState()).editHidden,true);
    await waitPlaying("New Room");
    const startX=(await livePosition()).screenX;
    await move("E",110);
    const beyondClosingDoor=await livePosition();
    assert.ok(beyondClosingDoor.screenX>startX);
    assert.ok((await labels()).includes("CLOSED · LATCHED"),"crossing trips the plate-free door");
    await move("W",30);
    const blocked=(await livePosition()).screenX;
    assert.ok(blocked<beyondClosingDoor.screenX);
    await move("W",12);
    assert.equal((await livePosition()).screenX,blocked,"the closed door blocks the return path");
    await move("S",85); await move("W",75);
    await move("I",1,true);
    assert.equal((await hud()).replays,"1","the draft can rewind after the closing-door route");
    assert.ok((await labels()).includes("OPEN · WAITING"),"rewinding past the trigger restores the open door");
    await key("Restart",true); await frame(1); await key("Restart",false);
    assert.equal((await hud()).clock,"00:00","restart clears the closing-door run");
    await waitPlaying("New Room");
    assert.ok((await labels()).includes("OPEN · WAITING"),"restart clears the latch");
    await click("#back-to-edit");
    assert.equal((await editorState()).playHidden,true,"the reopened door draft can enter Play and return to editing");

    // S43: mixed map and inspector edits survive undo/redo with selection.
    const priorWalls=(await editorObjects()).filter(item=>item.key.startsWith("walls:")).map(item=>item.key);
    await editorChooseTool("walls"); await editorDrag([11,3],[12,4]);
    objects=await editorObjects();
    const historyWall=objects.find(item=>item.key.startsWith("walls:")&&!priorWalls.includes(item.key));
    await clickEditorObject(historyWall.key);
    await changeField("rect.left",11.25);
    const hasUnsavedChanges = () => evaluate('!window.dispatchEvent(new Event("beforeunload",{cancelable:true}))');
    assert.equal(await hasUnsavedChanges(),true,"edited draft triggers the unsaved-changes guard");
    await click("#undo-draft");
    assert.equal(await evaluate('document.querySelector("#object-fields [data-field=\\"rect.left\\"]")?.value'),"11","undo restores inspector geometry");
    assert.match((await editorState()).selected,/Wall/);
    await click("#undo-draft");
    assert.ok(!(await editorObjects()).some(item=>item.key===historyWall.key),"a second Undo removes the map placement");
    assert.equal(await evaluate('document.getElementById("undo-draft").disabled'),true,"history stops at the imported draft");
    assert.equal(await hasUnsavedChanges(),false,"undo to the imported snapshot clears the unsaved-changes guard");
    await click("#redo-draft");
    assert.ok((await editorObjects()).some(item=>item.key===historyWall.key),"Redo restores the map placement");
    await click("#redo-draft");
    assert.equal(await evaluate('document.querySelector("#object-fields [data-field=\\"rect.left\\"]")?.value'),"11.25","redo restores the committed inspector edit");
    await clickEditorObject(historyWall.key);
    const beforeCount=(await editorObjects()).length;
    await ctrlKey("c"); await ctrlKey("v");
    objects=await editorObjects();
    assert.equal(objects.length,beforeCount+1,"Ctrl+C and Ctrl+V duplicate the selected wall");
    const pastedWall=objects.find(item=>item.key.startsWith("walls:")&&item.key!==historyWall.key);
    assert.ok(pastedWall);
    assert.match((await editorState()).selected,/Wall/);
    assert.equal(await evaluate('Number(document.querySelector("#object-fields [data-field=\\"rect.left\\"]")?.value)'),11.5,"the inspected duplicate is offset by a quarter tile");
    await changeField("rect.left",11.75);
    await chooseQuickTool("Plate"); await editorDrag([15,3],[16,4]);
    assert.ok((await editorObjects()).some(item=>item.key.startsWith("plates:")),"a further map edit follows the inspector edit");
    await click("#undo-draft");
    assert.equal((await editorObjects()).filter(item=>item.key.startsWith("plates:")).length,0,"first Undo removes the later map placement");
    await click("#undo-draft");
    assert.equal(Number(await evaluate('document.querySelector("#object-fields [data-field=\\"rect.left\\"]")?.value')),11.5,"second Undo restores the inspected geometry");
    await click("#undo-draft");
    assert.equal((await editorObjects()).length,beforeCount,"third Undo removes the pasted item");
    await click("#redo-draft");
    assert.equal((await editorObjects()).length,beforeCount+1);
    await click("#redo-draft");
    assert.equal(Number(await evaluate('document.querySelector("#object-fields [data-field=\\"rect.left\\"]")?.value')),11.75);
    await click("#redo-draft");
    assert.equal((await editorObjects()).filter(item=>item.key.startsWith("plates:")).length,1);

    // Copying a door includes its trigger and remaps the trigger to the new door.
    const sourceDoor=(await editorObjects()).find(item=>item.key.startsWith("doors:"));
    await clickEditorObject(sourceDoor.key); await ctrlKey("c"); await ctrlKey("v");
    objects=await editorObjects();
    const doors=objects.filter(item=>item.key.startsWith("doors:"));
    const triggers=objects.filter(item=>item.key.startsWith("doorTriggers:"));
    assert.equal(doors.length,2); assert.equal(triggers.length,2);
    const copiedDoor=doors.find(item=>item.key!==sourceDoor.key);
    const copiedTrigger=triggers.find(item=>item.key!==trigger.key);
    await clickEditorObject(copiedTrigger.key);
    const copiedId=JSON.parse(copiedDoor.key.slice("doors:".length));
    assert.equal(await evaluate(`(() => {const s=document.querySelector('#object-fields [data-field="doorId"]');return s?.value})()`),copiedId,"inspecting the copied trigger shows its remapped door link");
    await click("#undo-draft");
    assert.equal((await editorObjects()).filter(item=>item.key.startsWith("doors:")).length,1,"one Undo removes the copied door and paired trigger");
    assert.equal((await editorObjects()).filter(item=>item.key.startsWith("doorTriggers:")).length,1);
    await clickEditorObject(historyWall.key);
    const objectsBeforeTextPaste=(await editorObjects()).length;
    await evaluate(`document.querySelector('#object-fields [data-field="rect.left"]').focus()`);
    await ctrlKey("v");
    assert.equal((await editorObjects()).length,objectsBeforeTextPaste,"text-field shortcuts bypass the object clipboard");
    await changeField("rect.left",11.375);
    assert.equal(await evaluate('document.getElementById("redo-draft").disabled'),true,"a new edit drops the redo branch");
    for(let index=0;index<21;index++) await changeField("rect.left",index%2===0?11.5:11.375);
    for(let index=0;index<20;index++) await click("#undo-draft");
    assert.equal(await evaluate('document.getElementById("undo-draft").disabled'),true,"history retains the latest twenty commits");
    assert.equal(await evaluate(`document.querySelector('#object-fields [data-field="rect.left"]').value`),"11.5");
    await cdp.send("Browser.close").catch(()=>{});
    return;
  }
  await editorChooseTool("walls");
  await editorDrag([6,5],[9,6]);
  let editorObjectsNow = await editorObjects();
  const newWall = editorObjectsNow.find(item => item.key.startsWith("walls:"));
  assert.ok(newWall, "pointer drag creates a wall");
  await clickEditorObject(newWall.key);
  await editorDrag([6.5,5.5],[6.75,5.75]);
  assert.equal(await evaluate('document.querySelector("#object-fields [data-field=\\"rect.left\\"]")?.value'),"6.25","pointer moves the wall in quarter-tile steps");
  await editorDrag([9.25,6.25],[9.75,6.75]);
  assert.equal(await evaluate('document.querySelector("#object-fields [data-field=\\"rect.right\\"]")?.value'),"9.75","pointer resizes the wall from its handle");
  await evaluate(`(() => {const i=document.querySelector('#object-fields [data-field="rect.left"]');i.value="6.5";i.dispatchEvent(new Event("input",{bubbles:true}));})()`);
  assert.equal(await evaluate('document.querySelector("#object-fields [data-field=\\"rect.left\\"]")?.value'),"6.5");
  await evaluate(`(() => {const i=document.querySelector('#object-fields [data-field="rect.left"]');i.focus();i.value="";i.dispatchEvent(new Event("input",{bubbles:true}));})()`);
  assert.equal((await editorState()).valid,"false","incomplete numeric input has field-level validation");
  await key("Escape",true); await key("Escape",false);
  assert.equal((await editorState()).valid,"true","Escape restores the last complete value");
  await editorChooseTool("cells");
  const cellPoint = await editorCanvasPoint(7.5,5.5);
  await send("Input.dispatchMouseEvent",{type:"mousePressed",...cellPoint,button:"left",clickCount:1});
  await send("Input.dispatchMouseEvent",{type:"mouseReleased",...cellPoint,button:"left",clickCount:1});
  editorObjectsNow=await editorObjects();
  const cell=editorObjectsNow.find(item=>item.key.startsWith("cells:"));
  assert.ok(cell,"point tool places a portable cell");
  await clickEditorObject(cell.key);
  assert.match((await editorState()).selected,/Portable cell/);
  await clickEditorObject(newWall.key);
  assert.match((await editorState()).selected,/Wall/);
  await editorDrag([7.5,5.5],[7.5,7.5]);
  assert.equal(await evaluate(`document.querySelector('#object-fields [data-field="initialPosition.y"]')?.value`), "7.5");
  // Delete a linked door to leave an editable, visibly invalid draft.
  await editorChooseTool("doors"); await editorDrag([14,3],[16,4]);
  editorObjectsNow=await editorObjects();
  const door=editorObjectsNow.find(item=>item.key.startsWith("doors:"));
  await editorChooseTool("doors"); await editorDrag([11,8],[11.5,9]);
  const replacementDoor=(await editorObjects()).find(item=>item.key.startsWith("doors:") && item.key!==door.key);
  await editorChooseTool("plates"); await editorDrag([10,8],[11,9]);
  editorObjectsNow=await editorObjects();
  const plate=editorObjectsNow.find(item=>item.key.startsWith("plates:"));
  assert.ok(door && plate,"door and plate can be created by pointer");
  await clickEditorObject(plate.key);
  const doorId = JSON.parse(door.key.slice("doors:".length));
  await evaluate(`(() => {const s=document.querySelector('#object-fields [data-field="doorId"]');s.value=${JSON.stringify(doorId)};s.dispatchEvent(new Event("input",{bubbles:true}));})()`);
  await clickEditorObject(door.key);
  await click("#remove-object");
  assert.equal((await editorState()).valid,"false","deleted link is reported while draft geometry remains editable");
  assert.equal((await editorState()).playDisabled,true,"invalid gameplay link blocks Play");
  // Fix the link by assigning the other door before playing the draft.
  await clickEditorObject(plate.key);
  const replacementId = JSON.parse(replacementDoor.key.slice("doors:".length));
  await evaluate(`(() => {const s=document.querySelector('#object-fields [data-field="doorId"]');s.value=${JSON.stringify(replacementId)};s.dispatchEvent(new Event("input",{bubbles:true}));})()`);
  assert.equal((await editorState()).valid,"true",(await editorState()).diagnostics);
  const draftFolder = join(profile, "drafts");
  await mkdir(draftFolder);
  await cdp.send("Browser.setDownloadBehavior", {behavior:"allow", downloadPath:draftFolder});
  await click("#download-draft");
  const exportedPath = join(draftFolder, "new-room.json");
  let exportedJson;
  for (let poll=0; poll<100 && exportedJson === undefined; poll++) {
    exportedJson = await readFile(exportedPath, "utf8").catch(error => {
      if (error.code !== "ENOENT") throw error;
    });
    if (exportedJson === undefined) await new Promise(resolve => setTimeout(resolve,20));
  }
  assert.ok(exportedJson, "the browser downloads the draft JSON file");
  const exported = JSON.parse(exportedJson);
  assert.equal(exported.format,"snapback-room");
  assert.equal(exported.version,1);
  assert.ok(exported.room.walls.length && exported.room.cells.length);
  const campaignBeforeEditorPlay=await checkpoint();
  assert.deepEqual(campaignBeforeEditorPlay,{activeRoomId:"return-route",clearedRoomIds:["crossing"]});
  await clickEditorObject(newWall.key);
  await click("#play-draft");
  assert.equal((await editorState()).editHidden,true,"Play switches to the runtime view");
  await waitPlaying("New Room");
  await move("S",36);
  await move("E",100);
  const blocked = await livePosition();
  await move("E",30);
  assert.equal((await livePosition()).screenX, blocked.screenX, "the authored wall blocks runtime movement");
  await key("Restart", true); await frame(1); await key("Restart", false);
  await waitPlaying("New Room");
  assert.equal((await hud()).clock, "00:00");
  await move("E",135); await move("S",78);
  assert.ok((await labels()).includes("ACTIVE"),"the plate activates in the runtime");
  await move("E",140);
  await frame(0);
  await frame(30);
  assert.equal((await hud()).status,"Escaped","the edited room can be cleared");
  await click("#back-to-edit");
  assert.equal((await editorState()).playHidden,true,"Back returns to the editor");
  assert.deepEqual(await checkpoint(),campaignBeforeEditorPlay,"editor play does not change campaign progress");
  assert.equal((await editorState()).selected,"Wall · walls-1","Back restores the selected draft object");
  // Reopen export in a fresh editor page, then verify broken-link, malformed,
  // and unsupported-version imports preserve the active draft.
  const openJson = async (path, statusPattern) => {
    const {result} = await send("Runtime.evaluate", {expression:'document.getElementById("draft-file")'});
    await send("DOM.setFileInputFiles", {files:[path], objectId:result.objectId});
    let status;
    for (let poll=0; poll<100; poll++) {
      status = await evaluate('document.getElementById("file-status").textContent');
      if (statusPattern.test(status)) return;
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    assert.match(status, statusPattern);
  };
  const openFixture = async (name, content, statusPattern) => {
    const path = join(draftFolder,name);
    await writeFile(path,content);
    await openJson(path,statusPattern);
  };
  const editorTag = await evaluate("window.testPageTag");
  await send("Page.reload", {ignoreCache:true});
  for (let poll=0; poll<100; poll++) {
    if (await evaluate(`window.testPageTag !== ${JSON.stringify(editorTag)} && !!document.querySelector("#object-list button")`).catch(()=>false)) break;
    await new Promise(resolve=>setTimeout(resolve,20));
  }
  await openJson(exportedPath,/Opened new-room\.json/);
  assert.equal(await evaluate('document.getElementById("draft-title").textContent'),exported.room.title);
  await clickEditorObject(newWall.key);
  assert.equal(await evaluate(`document.querySelector('#object-fields [data-field="rect.right"]')?.value`),"9.75");
  const activeId=await evaluate('document.getElementById("draft-title").textContent');
  await openFixture("malformed.json","{not json",/not valid JSON/);
  assert.equal(await evaluate('document.getElementById("draft-title").textContent'),activeId,"malformed import retains active draft");
  await openFixture("unsupported.json",JSON.stringify({...exported,version:999}),/supported version/);
  assert.equal(await evaluate('document.getElementById("draft-title").textContent'),activeId,"unsupported version retains active draft");
  const badLink={...exported,room:{...exported.room,plates:[{id:"orphan",rect:{left:512,top:512,right:768,bottom:768},doorId:"missing-door"}]}};
  await openFixture("gameplay-invalid.json",JSON.stringify(badLink),/Opened gameplay-invalid/);
  assert.equal((await editorState()).valid,"false","structurally sound gameplay-invalid draft opens");
  assert.equal(await evaluate('document.getElementById("draft-title").textContent'),activeId);
  await cdp.send("Browser.close").catch(()=>{});
}

test("Chromium campaign", { timeout: 300000 }, t => runBrowserScenario(t, "campaign"));
test("Chromium S38–S40 room editor", { timeout: 300000 }, t => runBrowserScenario(t, "editor"));
test("Chromium S41–S43 room editor follow-up", { timeout: 300000 }, t => runBrowserScenario(t, "editor-followup"));

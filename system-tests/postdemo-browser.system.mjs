import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import test from "node:test";

const prefix = "/Snapback/";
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
  window.testCanvasLabels = [];
  const fillText = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
    window.testCanvasLabels.push(text);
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
    const ready = [...frames.values()];
    frames.clear();
    for (const frame of ready) frame(performance.now());
  };
}

const directions = {
  E: ["ArrowRight", "ArrowRight", 39], W: ["ArrowLeft", "ArrowLeft", 37],
  N: ["ArrowUp", "ArrowUp", 38], S: ["ArrowDown", "ArrowDown", 40],
  Space: ["Space", " ", 32], Restart: ["KeyR", "r", 82],
};
const upperRecording = [["E", 43], ["N", 64], ["I", 373], ["W", 43], ["S", 128, true]];
// Schedules verified independently by the unit room-route fixtures.
const campaign = [
  ["The Crossing", [...upperRecording, ["I", 276], ["E", 64], ["N", 64]]],
  ["Return Route", [["E", 107], ["N", 75], ["W", 53], ["I", 220], ["W", 53], ["S", 128], ["W", 12, true], ["E", 140], ["N", 53]]],
  ["Double Lock", [...upperRecording, ["E", 43], ["N", 21], ["I", 365], ["W", 43], ["S", 21, true], ["E", 64], ["N", 64]]],
  ["Relay Lab", [["E", 64], ["N", 64], ["S", 64]]],
  ["Service Tunnel", [["E", 64], ["N", 64], ["E", 64], ["S", 128], ["W", 128, true], ["N", 128], ["E", 149], ["S", 64]]],
  ["Test Span", [["E", 214], ["S", 64], ["W", 214, true], ["N", 85], ["E", 182], ["I", 326], ["E", 53], ["S", 21]]],
  ["Load Test", [["N", 21], ["E", 213], ["N", 43], ["I", 240], ["S", 128], ["W", 213, true],
    ["N", 43], ["E", 184], ["I", 75], ["E", 51], ["N", 21]]],
  ["Pulse Chamber", [["E", 175]]],
  ["Phase Shift", [...upperRecording, ["E", 64], ["N", 64]]],
  ["Final Experiment", [["N", 21], ["E", 64], ["N", 43], ["W", 21], ["E", 21], ["S", 64],
    ["E", 64], ["N", 21], ["E", 85], ["N", 43], ["I", 240], ["S", 128],
    ["W", 85], ["N", 64], ["W", 128], ["S", 64, true], ["N", 64], ["E", 128], ["S", 21], ["E", 54], ["I", 97], ["E", 46], ["N", 21]]],
];

test("S09–S13 desktop Chromium loads the packaged lab and clears all ten rooms by keyboard under /Snapback/", { timeout: 60000 }, async t => {
  assert.ok(browserPath, "Set SNAPBACK_CHROMIUM_PATH to a Chromium executable");
  const filenames = ["index.html", "styles.css", "assets/lab-floor.png",
    ...(await readdir(new URL("js/", dist))).filter(name => name.endsWith(".js")).map(name => `js/${name}`)];
  const files = new Set(filenames);
  const served = new Set();
  let omitArtwork = false;
  let missingArtworkRequests = 0;
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, "http://localhost").pathname;
    const filename = path.startsWith(prefix) ? path.slice(prefix.length) || "index.html" : "";
    if (!files.has(filename)) { response.writeHead(404).end(); return; }
    if (omitArtwork && filename === "assets/lab-floor.png") {
      missingArtworkRequests++;
      response.writeHead(404).end();
      return;
    }
    const suffix = filename.split(".").at(-1);
    const contentType = { html: "text/html", css: "text/css", js: "text/javascript", png: "image/png" }[suffix];
    const body = await readFile(new URL(filename, dist));
    served.add(filename);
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
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" }).catch(error => {
    throw new Error(`${error.message}\n${browserErrors}`);
  });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params) => cdp.send(method, params, sessionId);
  const evaluate = async expression => {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true });
    assert.equal(result.exceptionDetails, undefined, JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const runtimeFailures = [];
  cdp.on("Runtime.exceptionThrown", event => runtimeFailures.push(event.exceptionDetails.text));
  cdp.on("Network.loadingFailed", event => {
    if (!event.canceled) runtimeFailures.push(event.errorText);
  });
  await send("Runtime.enable");
  await send("Network.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(${installClock.toString()})();` });
  await send("Page.navigate", { url });
  const hud = () => evaluate(`(() => {
    const text = id => document.getElementById(id)?.textContent;
    return { title: text("room-title"), level: text("level-label"), status: text("game-status"),
      details: text("status-detail"), replays: text("replay-count"), focused: document.hasFocus() };
  })()`);
  let ready;
  for (let poll = 0; poll < 100; poll++) {
    ready = await hud();
    if (ready.status === "Playing") break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal(ready.status, "Playing", JSON.stringify(ready));
  assert.ok(ready.focused);
  const labels = () => evaluate("window.testCanvasLabels");
  const initialLabels = await labels();
  assert.ok(initialLabels.includes("LIVE") && initialLabels.includes("REWIND BOOTH") && initialLabels.includes("PLATE"));

  const key = async (direction, down) => {
    const [code, value, keyCode] = directions[direction];
    await send("Input.dispatchKeyEvent", { type: down ? "rawKeyDown" : "keyUp", code, key: value, windowsVirtualKeyCode: keyCode });
  };
  const frame = count => evaluate(`window.advanceTestFrame(${count})`);
  const move = async (direction, count, activate = false) => {
    if (direction !== "I") await key(direction, true);
    await frame(count - Number(activate));
    if (activate) {
      await key("Space", true);
      await frame(1);
      await key("Space", false);
    }
    if (direction !== "I") await key(direction, false);
  };
  const screenshot = async name => {
    if (!process.env.SNAPBACK_CAPTURE_DIR) return;
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    await writeFile(join(process.env.SNAPBACK_CAPTURE_DIR, name), Buffer.from(data, "base64"));
  };

  await move("S", 64, true);
  await frame(660);
  const failed = await hud();
  assert.equal(failed.status, "Timeline broken", JSON.stringify(failed));
  assert.match(failed.details, /Replay.*live avatar/);
  assert.ok((await labels()).includes("V1"));
  await screenshot("snapback-crossing-failure.png");
  const restart = async () => {
    await key("Restart", true);
    await frame(1);
    await key("Restart", false);
  };
  await restart();
  for (const [index, [title, route]] of campaign.entries()) {
    const before = await hud();
    assert.equal(before.title, title);
    assert.equal(before.level, `Room ${index + 1} of 10`);
    assert.equal(before.replays, "0");
    await move("E", 1);
    await restart();
    assert.equal((await hud()).title, title);
    if (title === "Test Span") {
      // An early live crossing collapses the bridge while the earlier version
      // is still waiting to arrive. Stay short of the exit to see it fail.
      for (const segment of [...route.slice(0, 3), ["N", 85], ["E", 235], ["I", 380]]) {
        await move(...segment);
      }
      const broken = await hud();
      assert.equal(broken.status, "Timeline broken", JSON.stringify(broken));
      assert.match(broken.details, /Replay.*bridge/);
      assert.ok((await labels()).includes("COLLAPSED"));
      await screenshot("snapback-bridge-failure.png");
      await restart();
    }
    for (const segment of route) {
      await move(...segment);
      const after = await hud();
      assert.equal(after.status, "Playing", JSON.stringify(after));
    }
    if (index === 0) {
      const crossingLabels = await labels();
      assert.ok(crossingLabels.includes("LIVE") && crossingLabels.includes("V1") && crossingLabels.includes("ACTIVE"));
      await screenshot("snapback-crossing-play.png");
    }
    if (title === "Pulse Chamber") {
      await move("E", 45);
      await move("I", 125);
      assert.ok((await labels()).includes("HELD OPEN"), "the shutter defers closure around the live avatar");
    }
    const expected = index === campaign.length - 1 ? "Escaped" : "Room cleared";
    await key("E", true);
    let after;
    for (let remaining = 700; remaining > 0; remaining -= 20) {
      await frame(20);
      after = await hud();
      if (after.status !== "Playing") break;
    }
    await key("E", false);
    assert.equal(after.status, expected, JSON.stringify(after));
    t.diagnostic(`${index + 1}/10 ${title} → ${expected}`);
    if (expected === "Room cleared") await frame(1);
  }
  assert.deepEqual(runtimeFailures, []);
  assert.ok(await evaluate("window.testTrustedKeys > 100"), "Chromium emitted trusted keyboard events");
  assert.deepEqual([...served].sort(), [...files].sort(), "Chromium requested the complete package under the repository path");

  omitArtwork = true;
  await send("Page.reload", { ignoreCache: true });
  let fallback;
  for (let poll = 0; poll < 100; poll++) {
    fallback = await hud();
    if (missingArtworkRequests > 0 && fallback.title === "The Crossing" && fallback.status === "Playing") break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal(missingArtworkRequests, 1);
  assert.equal(fallback.title, "The Crossing");
  assert.equal(fallback.status, "Playing");
  await move("S", 64);
  assert.match(await evaluate('document.getElementById("machine-ready").textContent'), /Ready/);
  t.diagnostic("Floor image returned HTTP 404. The Crossing started and accepted keyboard movement.");
  await cdp.send("Browser.close").catch(() => {});
});

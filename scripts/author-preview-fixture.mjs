import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const source = new URL("../", import.meta.url);
const compiler = fileURLToPath(new URL("node_modules/typescript/lib/tsc.js", source));

export async function authorPreviewFixture(test) {
  const temp = resolve(tmpdir());
  const folder = resolve(await mkdtemp(join(temp, "snapback-author-preview-")));
  assert.equal(dirname(folder), temp);
  assert.match(basename(folder), /^snapback-author-preview-[a-z0-9]+$/i);
  test.after(() => rm(folder, { recursive: true, force: true }));
  await mkdir(join(folder, "scripts"));
  for (const name of ["src", "assets", "package.json", "tsconfig.json", "index.html", "styles.css", "editor.html", "editor.css", "scripts/copy-assets.mjs"]) {
    await cp(new URL(name, source), join(folder, name), { recursive: true });
  }

  const existing = join(folder, "src", "rooms", "crossing.ts");
  const edited = (await readFile(existing, "utf8")).replace('"The Crossing"', '"The Crossing Preview"')
    .replace("tileRect(4, 2)", "tileRect(4.25, 2)");
  assert.match(edited, /tileRect\(4\.25, 2\)/);
  await writeFile(existing, edited);

  const sample = await readFile(join(folder, "src", "rooms", "pulseChamber.ts"), "utf8");
  await writeFile(join(folder, "src", "rooms", "authorPreview.ts"), sample
    .replace("const pulseChamber", "const authorPreview")
    .replace('"pulse-chamber"', '"author-preview"')
    .replace('"Pulse Chamber"', '"Author Preview"'));
  const registry = join(folder, "src", "rooms.ts");
  const registered = (await readFile(registry, "utf8"))
    .replace("export { CAMPAIGN_SPEED };", 'import { authorPreview } from "./rooms/authorPreview.js";\nexport { CAMPAIGN_SPEED };')
    .replace(".concat(raceYouThere)", ".concat(raceYouThere, withEdgeDoors(authorPreview))");
  assert.match(registered, /\.concat\(raceYouThere, withEdgeDoors\(authorPreview\)\)/);
  await writeFile(registry, registered);

  const build = async () => {
    await run(process.execPath, [compiler, "-p", "tsconfig.json"], { cwd: folder, windowsHide: true });
    await run(process.execPath, ["scripts/copy-assets.mjs"], { cwd: folder, windowsHide: true });
  };
  await build();
  return {
    dist: pathToFileURL(join(folder, "dist") + "/"),
    async breakPlateLink() {
      await writeFile(existing, edited.replace('doorId: "door-upper"', 'doorId: "missing-door"'));
      await build();
    },
  };
}

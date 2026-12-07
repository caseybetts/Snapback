// Pinned R01–R35 room layouts keep earlier exact route/geometry regressions
// independent of the R36–R41 campaign redesign. Current-round tests import
// dist/js/rooms.js and dist/js/levels.js directly.
import { readFileSync } from "node:fs";
import { loadLevelPack as loadScaled, firstRoom, successor } from "../dist/js/levels.js";
import { scaleRoom } from "../dist/js/coordinates.js";
const fixture = JSON.parse(readFileSync(new URL("../tests/fixtures/first-playtest.json", import.meta.url)));
export const { levelAsset, fixturePacks, CAMPAIGN_SPEED } = fixture;
export { firstRoom, successor };
export function loadLevelPack(asset, hz) {
  const loaded = loadScaled(asset, hz);
  return loaded.ok ? { ok: true, value: Object.freeze({ rooms: Object.freeze(loaded.value.rooms.map(room => scaleRoom(room, 1 / room.coordinateScale))) }) } : loaded;
}

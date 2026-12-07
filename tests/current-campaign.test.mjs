import test from "node:test";
import assert from "node:assert/strict";
import { levelAsset } from "../dist/js/rooms.js";
import { loadLevelPack } from "../dist/js/levels.js";
import { createSession } from "../dist/js/session.js";
import { runCurrentRoute } from "../scripts/current-campaign-routes.mjs";
for (const id of levelAsset.order) {
  test("R42–R49 current campaign route " + id, () => {
    const loaded=loadLevelPack({order:[id],rooms:{[id]:levelAsset.rooms[id]}});
    assert.equal(loaded.ok,true,JSON.stringify(loaded.error));
    const session=createSession(loaded.value).value;
    runCurrentRoute(session);
    assert.equal(session.readView().mode,"game-complete");
    if (["power-up", "return-route", "bridge-relay"].includes(id))
      assert.ok(Object.keys(session.readView().snapshot.paint ?? {}).length > 0, id + " should leave a paint trail");
    if (id === "object-time-machine") {
      assert.equal(session.readView().snapshot.objectArrivalApplied, true);
      assert.equal(session.readView().snapshot.cells["amber-cell"].kind, "installed");
    }
  });
}

import { createRoomCheckpoint } from "./checkpoints.js";
import { installHost } from "./host.js";
import { KeyboardInput } from "./input.js";
import { firstRoom, loadLevelPack } from "./levels.js";
import { CAMPAIGN_SPEED, levelAsset } from "./rooms.js";
import { createSession } from "./session.js";

function start(): void {
  const canvas = document.querySelector<HTMLCanvasElement>("#room-canvas");
  const hud = document.querySelector<HTMLElement>("#game-hud");
  if (!canvas || !hud) {
    document.body.textContent = "Snapback could not start: required game elements are missing.";
    return;
  }
  const status = document.getElementById("game-status");
  const detail = document.getElementById("status-detail");
  const showError = (message: string): void => {
    if (status) status.textContent = "Startup error";
    if (detail) {
      detail.textContent = message;
      detail.hidden = false;
    } else {
      hud.textContent = message;
    }
  };

  const loaded = loadLevelPack(levelAsset);
  if (!loaded.ok) {
    showError(loaded.error.map(item => item.message).join("\n"));
    return;
  }
  const pack = loaded.value;
  if (pack.rooms.some(room => room.movement.speed !== CAMPAIGN_SPEED)) {
    showError("Campaign rooms must use the same walking speed.");
    return;
  }
  const checkpoint = createRoomCheckpoint(new URL("../", import.meta.url).pathname);
  const room = checkpoint.read(pack) ?? firstRoom(pack);
  const created = createSession(pack, room);
  if (!created.ok) {
    showError(created.error.message);
    return;
  }
  checkpoint.save(room.id);

  // The renderer uses the plain lab floor until the image is available.
  const floorArt = new Image();
  floorArt.src = new URL("../assets/lab-floor.png", import.meta.url).href;
  const clock = { nowUs: () => Math.round(performance.now() * 1000) };
  installHost(canvas, hud, created.value, new KeyboardInput(), clock, floorArt, checkpoint.save);
}

start();


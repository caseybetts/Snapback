import { createCampaignProgress } from "./checkpoints.js";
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
    showError(loaded.error.map(item => {
      const location = [item.roomId, item.field].filter(Boolean).join(" / ");
      return location ? `${location}: ${item.message}` : item.message;
    }).join("\n"));
    return;
  }
  const pack = loaded.value;
  if (pack.rooms.some(room => room.movement.speed / (room.coordinateScale ?? 1) !== CAMPAIGN_SPEED)) {
    showError("Campaign rooms must use the same walking speed.");
    return;
  }
  const progress = createCampaignProgress(new URL("../", import.meta.url).pathname);
  const saved = progress.read(pack);
  const playtestAccess = new URL(window.location.href).searchParams.get("playtest") !== "0";
  const room = pack.rooms.find(item => item.id === saved.activeRoomId) ?? firstRoom(pack);
  const created = createSession(pack, room, saved.clearedRoomIds, playtestAccess);
  if (!created.ok) {
    showError(created.error.message);
    return;
  }

  // The renderer uses the plain lab floor until the image is available.
  const floorArt = new Image();
  floorArt.src = new URL("../assets/lab-floor.png", import.meta.url).href;
  const clock = { nowUs: () => Math.round(performance.now() * 1000) };
  installHost(canvas, hud, created.value, new KeyboardInput(), clock, floorArt, undefined, progress);
}

start();


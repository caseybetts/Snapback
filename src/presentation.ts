import { canActivate, shutterPhase } from "./puzzles.js";
import { TICK_RATE, type AvatarPose, type Rect, type RoomDefinition, type RoomSnapshot,
  type SessionMode, type SessionView, type Tick } from "./types.js";

export interface Viewport { readonly width: number; readonly height: number; readonly pixelRatio?: number }
export interface SceneAvatar { readonly id: number; readonly role: "live" | "replay"; readonly x: number; readonly y: number; readonly halfWidth: number; readonly halfHeight: number }
export interface SceneDoor { readonly id: string; readonly rect: Rect; readonly open: boolean; readonly deferred: boolean }
export interface ScenePassage { readonly id: string; readonly rect: Rect; readonly direction: Exclude<RoomDefinition["passages"][number]["allowedDirection"], "idle"> }
export interface SceneRelay { readonly id: string; readonly rect: Rect; readonly latched: boolean }
export interface SceneBridge { readonly id: string; readonly rect: Rect; readonly occupied: boolean; readonly collapsed: boolean }
export interface SceneShutter { readonly id: string; readonly rect: Rect; readonly open: boolean; readonly deferred: boolean; readonly phaseProgress: number | null }

export interface RenderScene {
  readonly room: RoomDefinition;
  readonly snapshot: RoomSnapshot;
  readonly viewport: Viewport;
  readonly avatars: readonly SceneAvatar[];
  readonly doors: readonly SceneDoor[];
  readonly passages: readonly ScenePassage[];
  readonly relays: readonly SceneRelay[];
  readonly bridges: readonly SceneBridge[];
  readonly shutters: readonly SceneShutter[];
  readonly mode: SessionMode;
  readonly title: string;
  readonly level: string;
  readonly hint: string;
  readonly status: string;
  readonly detail: string;
  readonly machineReady: boolean;
  readonly rewindDuration: string;
  readonly rewindTarget: string;
  readonly replayCount: string;
  readonly countdown: string;
  readonly failure?: SessionView["failure"];
}

export function formatTick(tick: Tick, rateHz = TICK_RATE): string {
  const sign = tick < 0 ? "−" : "";
  const hundredths = Math.round(Math.abs(tick) * 100 / rateHz);
  return `${sign}${Math.floor(hundredths / 100)}.${String(hundredths % 100).padStart(2, "0")} s`;
}

export function buildScene(view: SessionView, viewport: Viewport): RenderScene {
  const { room } = view;
  const { halfWidth, halfHeight } = room.movement;
  const live = view.avatars.find(avatar => avatar.role === "live");
  const playing = view.mode === "playing";
  const avatars = view.failure?.avatars ?? view.avatars;
  const status = {
    playing: "Playing",
    "room-complete": "Room cleared",
    "game-complete": "Escaped",
    broken: "Timeline broken",
    diagnostic: "Simulation stopped",
  }[view.mode];
  let detail = "";
  if (view.failure) {
    const failure = view.failure;
    const time = failure.tick + Number(failure.fraction.n) / Number(failure.fraction.d);
    const actor = failure.affectedRole === "replay" ? `Replay ${failure.affectedId}` : "You";
    const blocker = failure.blockerKind === "avatar"
      ? (live?.id === failure.blockerId ? "the live avatar" : `replay ${failure.blockerId}`)
      : `a ${failure.blockerKind}`;
    detail = `${actor} collided with ${blocker} at ${formatTick(time)}. Press R to retry.`;
  } else if (view.diagnostic) {
    detail = `${view.diagnostic.message} Press R to retry.`;
  } else if (view.mode === "room-complete") {
    detail = "The next room is opening.";
  } else if (view.mode === "game-complete") {
    detail = "You cleared every room. Press R to replay the final room.";
  }
  return {
    room, snapshot: view.snapshot, viewport,
    avatars: avatars.map(({ id, role, position }: AvatarPose) => ({ id, role, ...position, halfWidth, halfHeight })),
    doors: room.doors.map(door => ({
      id: door.id, rect: door.rect, open: view.snapshot.doors[door.id]?.open ?? door.initialOpen,
      deferred: view.snapshot.doors[door.id]?.deferred ?? false,
    })),
    passages: room.passages.map(({ id, rect, allowedDirection }) => ({ id, rect, direction: allowedDirection })),
    relays: room.relays.map(({ id, rect }) => ({ id, rect, latched: view.snapshot.latchedRelayIds.includes(id) })),
    bridges: room.bridges.map(({ id, rect }) => ({ id, rect,
      occupied: view.snapshot.bridges[id]?.occupied ?? false, collapsed: view.snapshot.bridges[id]?.collapsed ?? false })),
    shutters: room.shutters.map(shutter => {
      const state = view.snapshot.shutters[shutter.id];
      const phase = shutterPhase(view.tick, shutter);
      return { id: shutter.id, rect: shutter.rect, open: state?.open ?? (phase < shutter.openTicks),
        deferred: state?.deferred ?? false, phaseProgress: playing ? phase / shutter.periodTicks : null };
    }),
    mode: view.mode, title: room.title, level: `Room ${view.levelIndex + 1} of ${view.levelCount}`,
    hint: playing ? room.hint : "", status, detail,
    machineReady: playing && !!live && canActivate(room, live, true),
    rewindDuration: formatTick(room.machine.rewindTicks),
    rewindTarget: view.previewTick === undefined ? "—" : formatTick(view.previewTick),
    replayCount: String(avatars.filter(avatar => avatar.role === "replay").length),
    countdown: playing && view.tick < 0 ? formatTick(-view.tick) : "",
    failure: view.failure,
  };
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
}

function drawRect(ctx: CanvasRenderingContext2D, rect: Rect, fill: string, stroke?: string): void {
  const width = rect.right - rect.left;
  const height = rect.bottom - rect.top;
  roundedRect(ctx, rect.left, rect.top, width, height, 20);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 12; ctx.stroke(); }
}

function drawAvatar(ctx: CanvasRenderingContext2D, avatar: SceneAvatar, live: boolean, highlighted: boolean): void {
  const x = avatar.x, y = avatar.y, w = avatar.halfWidth * 2, h = avatar.halfHeight * 2;
  const color = live ? "#42d9cb" : `hsl(${(avatar.id * 79 + 178) % 360} 62% 57%)`;
  // Tiny time-lab technician silhouette, scaled from the simulation footprint.
  ctx.save();
  ctx.translate(x, y);
  ctx.shadowColor = live ? "#69fff0" : color;
  ctx.shadowBlur = live ? 34 : 18;
  ctx.fillStyle = color;
  ctx.strokeStyle = highlighted ? "#ff526f" : live ? "#e5ffff" : "#12283a";
  ctx.lineWidth = live ? 18 : 11;
  roundedRect(ctx, -w * .32, -h * .04, w * .64, h * .44, w * .14); ctx.fill(); ctx.stroke();
  // Backpack and belt make the body read as a suited engineer, not a tile.
  roundedRect(ctx, w * .23, -h * .02, w * .17, h * .34, w * .04); ctx.fillStyle = live ? "#187c80" : "#33475a"; ctx.fill(); ctx.stroke();
  ctx.fillStyle = live ? "#d9ffff" : "#e2f0f0";
  ctx.fillRect(-w * .3, h * .25, w * .6, h * .075);
  // Helmet visor.
  ctx.beginPath(); ctx.ellipse(0, -h * .25, w * .37, h * .20, 0, 0, Math.PI * 2); ctx.fillStyle = "#d9f4f1"; ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(0, -h * .23, w * .25, h * .13, 0, Math.PI * 1.05, Math.PI * 1.95); ctx.fillStyle = live ? "#276d80" : "#25455b"; ctx.fill();
  // Separate boots and a crisp badge identify replay versions.
  roundedRect(ctx, -w * .3, h * .33, w * .22, h * .14, w * .05); ctx.fillStyle = "#172d3b"; ctx.fill(); ctx.stroke();
  roundedRect(ctx, w * .08, h * .33, w * .22, h * .14, w * .05); ctx.fill(); ctx.stroke();
  ctx.shadowBlur = 0;
  const badge = live ? "LIVE" : `V${avatar.id}`;
  roundedRect(ctx, -w * .23, -h * .02, w * .46, h * .17, w * .045); ctx.fillStyle = live ? "#e2ffff" : "#11273a"; ctx.fill();
  ctx.fillStyle = live ? "#115560" : "#effbff"; ctx.font = `bold ${Math.max(32, h * .105)}px ui-monospace, monospace`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(badge, 0, h * .065, w * .44);
  ctx.restore();
}

export function renderFrame(ctx: CanvasRenderingContext2D, hud: HTMLElement, scene: RenderScene, scale: number, art?: HTMLImageElement): void {
  const dpr = scene.viewport.pixelRatio ?? 1;
  const pxWidth = scene.viewport.width * dpr;
  const pxHeight = scene.viewport.height * dpr;
  const { bounds } = scene.room;
  const roomW = bounds.right - bounds.left, roomH = bounds.bottom - bounds.top;
  const padding = Math.min(48, scene.viewport.height * 0.12) * dpr;
  const roomScale = Math.max(0, Math.min((pxWidth - padding) / roomW, (pxHeight - padding) / roomH));
  const unitScale = Number.isFinite(scale) && scale > 0 ? Math.min(scale, roomScale) : roomScale;
  const drawW = roomW * unitScale, drawH = roomH * unitScale;
  const offsetX = (pxWidth - drawW) / 2 - bounds.left * unitScale;
  const offsetY = (pxHeight - drawH) / 2 - bounds.top * unitScale;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.fillStyle = "#071522";
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(unitScale, 0, 0, unitScale, offsetX, offsetY);
  ctx.fillStyle = "#0c2031";
  ctx.fillRect(bounds.left, bounds.top, roomW, roomH);
  ctx.save();
  ctx.beginPath(); ctx.rect(bounds.left, bounds.top, roomW, roomH); ctx.clip();
  if (art?.complete && art.naturalWidth > 0) {
    ctx.globalAlpha = .48;
    ctx.drawImage(art, bounds.left, bounds.top, roomW, roomH);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "rgba(5,19,31,.46)"; ctx.fillRect(bounds.left, bounds.top, roomW, roomH);
  }
  // Subtle lab floor traces and instrument glyphs keep the play field legible.
  ctx.strokeStyle = "rgba(87,190,195,.09)"; ctx.lineWidth = 8;
  ctx.strokeRect(bounds.left + 44, bounds.top + 44, roomW - 88, roomH - 88);
  ctx.fillStyle = "rgba(117,226,217,.15)";
  for (let i = 0; i < 4; i++) {
    const x = bounds.left + 100 + i * 82;
    ctx.fillRect(x, bounds.top + 88, 36, 12); ctx.fillRect(x, bounds.bottom - 100, 36, 12);
  }
  ctx.strokeStyle = "rgba(80, 160, 189, .09)";
  ctx.lineWidth = 2;
  const tile = 256;
  for (let x = bounds.left; x <= bounds.right; x += tile) { ctx.beginPath(); ctx.moveTo(x, bounds.top); ctx.lineTo(x, bounds.bottom); ctx.stroke(); }
  for (let y = bounds.top; y <= bounds.bottom; y += tile) { ctx.beginPath(); ctx.moveTo(bounds.left, y); ctx.lineTo(bounds.right, y); ctx.stroke(); }
  for (const wall of scene.room.walls) drawRect(ctx, wall.rect, wall.id.startsWith("boundary") ? "#253d50" : "#345369", "#52758c");
  for (const passage of scene.passages) {
    drawRect(ctx, passage.rect, "#102b38", "#69d9cd");
    const cx = (passage.rect.left + passage.rect.right) / 2, cy = (passage.rect.top + passage.rect.bottom) / 2;
    const arrows: Record<ScenePassage["direction"], string> = { east: "→", west: "←", north: "↑", south: "↓" };
    ctx.fillStyle = "#a7fff2"; ctx.font = "bold 100px ui-monospace, monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(arrows[passage.direction], cx, cy);
  }
  for (const bridge of scene.bridges) {
    const r = bridge.rect, cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    drawRect(ctx, r, bridge.collapsed ? "rgba(20,26,34,.84)" : bridge.occupied ? "#49695e" : "#406c70", bridge.collapsed ? "#65717a" : "#9ee8cd");
    if (bridge.collapsed) {
      ctx.strokeStyle = "#91a0a7"; ctx.lineWidth = 18; ctx.beginPath(); ctx.moveTo(r.left + 30, r.top + 30); ctx.lineTo(r.right - 30, r.bottom - 30); ctx.moveTo(r.right - 30, r.top + 30); ctx.lineTo(r.left + 30, r.bottom - 30); ctx.stroke();
      ctx.fillStyle = "#c2cbd0"; ctx.font = "bold 46px ui-monospace, monospace"; ctx.textAlign = "center"; ctx.fillText("COLLAPSED", cx, cy);
    } else {
      ctx.strokeStyle = "rgba(209,255,229,.72)"; ctx.lineWidth = 12;
      for (let x = r.left + 40; x < r.right - 20; x += 90) { ctx.beginPath(); ctx.moveTo(x, r.top + 26); ctx.lineTo(x + 52, r.bottom - 26); ctx.stroke(); }
      if (bridge.occupied) { ctx.fillStyle = "#e0ffe9"; ctx.font = "bold 40px ui-monospace, monospace"; ctx.textAlign = "center"; ctx.fillText("LOAD", cx, cy); }
    }
  }
  for (const plate of scene.room.plates) {
    const held = scene.snapshot.heldPlateIds.includes(plate.id);
    const mid = (plate.rect.top + plate.rect.bottom) / 2;
    drawRect(ctx, plate.rect, held ? "#317c70" : "#284e58", held ? "#b8ffe0" : "#77d6ca");
    ctx.fillStyle = held ? "#80efc0" : "#5999a2";
    ctx.fillRect(plate.rect.left + 28, held ? mid + 16 : mid - 18, plate.rect.right - plate.rect.left - 56, 38);
    ctx.fillStyle = "#e4ffff"; ctx.font = "bold 44px ui-monospace, monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(held ? "ACTIVE" : "PLATE", (plate.rect.left + plate.rect.right) / 2, plate.rect.top + 42,
      plate.rect.right - plate.rect.left - 24);
  }
  for (const relay of scene.relays) {
    const cx = (relay.rect.left + relay.rect.right) / 2, cy = (relay.rect.top + relay.rect.bottom) / 2;
    drawRect(ctx, relay.rect, relay.latched ? "#3d654f" : "#263b4d", relay.latched ? "#a8ffd0" : "#7594ab");
    const lampColor = relay.latched ? "#baff70" : "#e4a452";
    ctx.beginPath(); ctx.arc(cx, cy - 12, 40, 0, Math.PI * 2); ctx.fillStyle = lampColor; ctx.shadowColor = lampColor; ctx.shadowBlur = relay.latched ? 52 : 16; ctx.fill(); ctx.shadowBlur = 0;
    ctx.fillStyle = "#eaf8f2"; ctx.font = "bold 40px ui-monospace, monospace"; ctx.textAlign = "center"; ctx.fillText(relay.latched ? "LATCHED" : "RELAY", cx, cy + 55);
  }
  for (const door of scene.doors) if (!door.open) drawRect(ctx, door.rect, "#b34a53", "#f37d77");
  else {
    drawRect(ctx, door.rect, door.deferred ? "rgba(243, 191, 97, .2)" : "rgba(66, 201, 182, .17)", door.deferred ? "#f3bf61" : "#42c9b6");
    ctx.save(); ctx.setLineDash([30, 24]); ctx.strokeStyle = door.deferred ? "#f3bf61" : "#42c9b6"; ctx.lineWidth = 9;
    ctx.strokeRect(door.rect.left + 18, door.rect.top + 18, door.rect.right - door.rect.left - 36, door.rect.bottom - door.rect.top - 36); ctx.restore();
  }
  for (const shutter of scene.shutters) {
    const r = shutter.rect;
    const color = shutter.deferred ? "#f3bf61" : shutter.open ? "#42c9b6" : "#f37d77";
    drawRect(ctx, r, shutter.open ? "rgba(49,190,169,.12)" : "#7c3547", color);
    if (shutter.open) {
      ctx.setLineDash([28, 20]); ctx.strokeStyle = color; ctx.lineWidth = 14;
      ctx.strokeRect(r.left + 24, r.top + 24, r.right - r.left - 48, r.bottom - r.top - 48); ctx.setLineDash([]);
      ctx.fillStyle = color; ctx.font = "bold 38px ui-monospace, monospace"; ctx.textAlign = "center";
      ctx.fillText(shutter.deferred ? "HELD OPEN" : "OPEN", (r.left + r.right) / 2, (r.top + r.bottom) / 2);
    } else {
      // Closed shutter bars communicate a physical, timed obstruction.
      ctx.strokeStyle = "#ffbbc2"; ctx.lineWidth = 18;
      const gap = Math.max(70, (r.right - r.left) / 5);
      for (let x = r.left + 36; x < r.right - 24; x += gap) { ctx.beginPath(); ctx.moveTo(x, r.top + 20); ctx.lineTo(x, r.bottom - 20); ctx.stroke(); }
      ctx.fillStyle = "#fff0f1"; ctx.font = "bold 38px ui-monospace, monospace"; ctx.textAlign = "center";
      ctx.fillText("CLOSED", (r.left + r.right) / 2, (r.top + r.bottom) / 2);
    }
    if (shutter.phaseProgress !== null) {
      const meterWidth = Math.max(0, r.right - r.left - 56);
      ctx.fillStyle = "#172332"; ctx.fillRect(r.left + 28, r.bottom - 58, meterWidth, 14);
      ctx.fillStyle = color; ctx.fillRect(r.left + 28, r.bottom - 58, meterWidth * shutter.phaseProgress, 14);
    }
  }
  const exit = scene.room.exit.rect;
  drawRect(ctx, exit, "#6b592b", "#f5d879");
  ctx.fillStyle = "#ffed9e"; ctx.fillRect(exit.left + 30, exit.top + 30, 22, exit.bottom - exit.top - 60);
  ctx.fillRect(exit.right - 52, exit.top + 30, 22, exit.bottom - exit.top - 60);
  ctx.fillStyle = "#fff4bd"; ctx.font = "bold 52px ui-monospace, monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("EXIT", (exit.left + exit.right) / 2, (exit.top + exit.bottom) / 2);
  const booth = scene.room.machine.rect, bx = (booth.left + booth.right) / 2;
  drawRect(ctx, booth, "#39265b", "#d6a7ff");
  ctx.strokeStyle = "#a77bd5"; ctx.lineWidth = 18;
  ctx.beginPath(); ctx.moveTo(booth.left + 32, booth.bottom - 28); ctx.lineTo(booth.left + 32, booth.top + 66); ctx.quadraticCurveTo(bx, booth.top - 12, booth.right - 32, booth.top + 66); ctx.lineTo(booth.right - 32, booth.bottom - 28); ctx.stroke();
  ctx.fillStyle = "rgba(144,103,200,.26)"; ctx.fillRect(booth.left + 52, booth.top + 76, booth.right - booth.left - 104, booth.bottom - booth.top - 126);
  ctx.fillStyle = "#f4eaff"; ctx.font = "bold 44px ui-monospace, monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("REWIND BOOTH", bx, booth.top + 42, booth.right - booth.left - 28);
  ctx.fillStyle = "#d8b4ff"; ctx.font = "bold 38px ui-monospace, monospace";
  ctx.fillText("◴  TIME", bx, (booth.top + booth.bottom) / 2);
  const fail = scene.failure;
  for (const avatar of scene.avatars.filter(a => a.role === "replay")) drawAvatar(ctx, avatar, false, fail?.affectedId === avatar.id);
  const live = scene.avatars.find(a => a.role === "live");
  if (live) drawAvatar(ctx, live, true, fail?.affectedId === live.id);
  if (fail) {
    const affected = scene.avatars.find(a => a.id === fail.affectedId);
    const blockerAvatar = fail.blockerKind === "avatar" ? scene.avatars.find(a => a.id === fail.blockerId) : undefined;
    if (affected) drawRect(ctx, { left: affected.x - affected.halfWidth - 32, right: affected.x + affected.halfWidth + 32, top: affected.y - affected.halfHeight - 32, bottom: affected.y + affected.halfHeight + 32 }, "rgba(255,62,94,.16)", "#ff526f");
    if (!blockerAvatar) {
      const solid = fail.blockerKind === "door" ? scene.room.doors.find(d => d.id === fail.blockerId)
        : fail.blockerKind === "bridge" ? scene.bridges.find(b => b.id === fail.blockerId)
        : fail.blockerKind === "shutter" ? scene.shutters.find(s => s.id === fail.blockerId)
        : fail.blockerKind === "passage" ? scene.passages.find(p => p.id === fail.blockerId)
        : fail.blockerKind === "machine" ? scene.room.machine.id === fail.blockerId ? scene.room.machine : undefined : scene.room.walls.find(w => w.id === fail.blockerId);
      if (solid) drawRect(ctx, solid.rect, "rgba(255,62,94,.18)", "#ff526f");
    } else drawRect(ctx, { left: blockerAvatar.x - blockerAvatar.halfWidth - 26, right: blockerAvatar.x + blockerAvatar.halfWidth + 26, top: blockerAvatar.y - blockerAvatar.halfHeight - 26, bottom: blockerAvatar.y + blockerAvatar.halfHeight + 26 }, "rgba(255,62,94,.12)", "#ff526f");
  }
  ctx.restore();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  renderHud(hud.ownerDocument, scene);
}

function renderHud(document: Document, scene: RenderScene): void {
  const fields = {
    "room-title": scene.title,
    "level-label": scene.level,
    "game-status": scene.status,
    "machine-ready": scene.mode !== "playing" ? "Paused" :
      scene.machineReady ? "Ready — press Space" : "Step inside to rewind",
    "rewind-duration": scene.rewindDuration,
    "rewind-target": scene.rewindTarget,
    "replay-count": scene.replayCount,
    "countdown": scene.countdown,
    "room-hint": scene.hint,
    "status-detail": scene.detail,
  };
  for (const [id, text] of Object.entries(fields)) {
    const element = document.getElementById(id);
    if (element && element.textContent !== text) element.textContent = text;
  }
  const setHidden = (id: string, hidden: boolean) => {
    const element = document.getElementById(id);
    if (element) element.hidden = hidden;
  };
  document.getElementById("game-status")?.setAttribute("data-mode", scene.mode);
  document.getElementById("machine-ready")?.setAttribute("data-ready", String(scene.machineReady));
  setHidden("status-detail", !scene.detail);
  setHidden("countdown-row", !scene.countdown);
}


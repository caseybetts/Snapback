import { scaleRoom, scalePoint, scaleRect } from "./coordinates.js";
import { shutterPhase } from "./puzzles.js";
import { cellDefinition, heldItemId, selectInteraction } from "./interactions.js";
import { TICK_RATE, type AvatarPose, type CellLocation, type ObjectId, type Rect, type RoomDefinition, type RoomSnapshot,
  type SessionMode, type SessionView, type Tick } from "./types.js";
import type { InteractionChoice } from "./interactions.js";

export interface Viewport { readonly width: number; readonly height: number; readonly pixelRatio?: number }
export interface SceneAvatar { readonly id: number; readonly role: "live" | "replay"; readonly x: number; readonly y: number; readonly halfWidth: number; readonly halfHeight: number }
export interface SceneDoor { readonly id: string; readonly rect: Rect; readonly open: boolean; readonly deferred: boolean }
export interface ScenePassage { readonly id: string; readonly rect: Rect; readonly direction: RoomDefinition["passages"][number]["allowedDirection"]; readonly emptyHands?: boolean }
export interface SceneRelay { readonly id: string; readonly rect: Rect; readonly latched: boolean }
export interface SceneBridge { readonly id: string; readonly rect: Rect; readonly occupied: boolean; readonly collapsed: boolean }
export interface SceneShutter { readonly id: string; readonly rect: Rect; readonly open: boolean; readonly deferred: boolean; readonly phaseProgress: number | null }
export interface SceneCell { readonly id: ObjectId; readonly type: string; readonly kind: CellLocation["kind"]; readonly x: number; readonly y: number; readonly socketId?: ObjectId; readonly avatarId?: number }
export interface SceneSocket { readonly id: ObjectId; readonly rect: Rect; readonly accepts: string; readonly occupiedBy?: ObjectId }

export interface RenderScene {
  readonly paintScale?: number;
  readonly room: RoomDefinition;
  readonly snapshot: RoomSnapshot;
  readonly viewport: Viewport;
  readonly avatars: readonly SceneAvatar[];
  readonly doors: readonly SceneDoor[];
  readonly passages: readonly ScenePassage[];
  readonly relays: readonly SceneRelay[];
  readonly bridges: readonly SceneBridge[];
  readonly shutters: readonly SceneShutter[];
  readonly cells: readonly SceneCell[];
  readonly sockets: readonly SceneSocket[];
  readonly mode: SessionMode;
  readonly title: string;
  readonly level: string;
  readonly hint: string;
  readonly status: string;
  readonly detail: string;
  readonly machineReady: boolean;
  readonly readyPortalId?: ObjectId;
  readonly interactionCue: string;
  readonly carryText: string;
  readonly rewindDuration: string;
  readonly replayCount: string;
  readonly countdown: string;
  readonly failure?: SessionView["failure"];
}

export function formatTick(tick: Tick, rateHz = TICK_RATE): string {
  const sign = tick < 0 ? "−" : "";
  const hundredths = Math.round(Math.abs(tick) * 100 / rateHz);
  return `${sign}${Math.floor(hundredths / 100)}.${String(hundredths % 100).padStart(2, "0")} s`;
}

export function formatDuration(ticks: Tick, rateHz = TICK_RATE): string {
  const scaled = BigInt(ticks) * 100n;
  const rate = BigInt(rateHz);
  const hundredths = (scaled * 2n + rate) / (2n * rate);
  const approximate = hundredths * rate !== scaled;
  const seconds = hundredths / 100n;
  const remainder = hundredths % 100n;
  const label = remainder === 0n
    ? `${seconds} s`
    : `${seconds}.${String(remainder).padStart(2, "0")} s`;
  return `${approximate ? "≈" : ""}${label}`;
}

function carriedType(room: RoomDefinition, snapshot: RoomSnapshot, actor?: AvatarPose): string {
  if (!actor) return "";
  const carried = heldItemId(snapshot.cells, actor.id);
  return carried ? cellDefinition(room, carried, snapshot.cellVersions)?.type ?? "cell" : "";
}

function interactionCue(choice: InteractionChoice | undefined, room: RoomDefinition, snapshot: RoomSnapshot): string {
  if (!choice) return "";
  if (choice.kind === "rewind") return `Space / Interact · rewind ${formatDuration(room.machine.rewindTicks)}${choice.itemId ? " with cell" : ""}`;
  const type = "itemId" in choice ? cellDefinition(room, choice.itemId, snapshot.cellVersions)?.type ?? "cell" : "cell";
  if (choice.kind === "portal") return `Space / Interact · send ${type} through the portal`;
  if (choice.kind === "pickup") return `Space / Interact · pick up ${type}`;
  if (choice.kind === "install") return `Space / Interact · install ${type}`;
  if (choice.kind === "drop") return `Space / Interact · drop ${type}`;
  if (choice.kind === "hold") return choice.reason ?? "Step outside to drop or use the cell.";
  return choice.kind === "none" ? choice.reason : "";
}

function selectViewInteraction(view: SessionView): InteractionChoice | undefined {
  const live = view.avatars.find(avatar => avatar.role === "live");
  if (view.mode !== "playing" || !live) return undefined;
  return selectInteraction(view.room, view.snapshot.cells, live, view.snapshot.cellVersions);
}

export function buildScene(view: SessionView, viewport: Viewport): RenderScene {
  const scale = view.room.coordinateScale ?? 1;
  if (scale === 1) return buildWorldScene(view, viewport);
  const convertAvatar = (avatar: AvatarPose): AvatarPose => ({ ...avatar, position: scalePoint(avatar.position, 1 / scale) });
  const convertSnapshot = (snapshot: RoomSnapshot): RoomSnapshot => ({ ...snapshot,
    platforms: snapshot.platforms ? Object.fromEntries(Object.entries(snapshot.platforms).map(([id, state]) => [id,
      { ...state, position: scalePoint(state.position, 1 / scale), progress: state.progress / scale }])) : undefined,
    cells: Object.fromEntries(Object.entries(snapshot.cells).map(([id, location]) => [id,
      location.kind === "ground" ? { ...location, position: scalePoint(location.position, 1 / scale) } : location])) });
  const normalized: SessionView = { ...view, room: scaleRoom(view.room, 1 / scale),
    avatars: view.avatars.map(convertAvatar), snapshot: convertSnapshot(view.snapshot),
    failure: view.failure ? { ...view.failure, avatars: view.failure.avatars.map(convertAvatar),
      snapshot: convertSnapshot(view.failure.snapshot), targetRect: view.failure.targetRect ? scaleRect(view.failure.targetRect, 1 / scale) : undefined } : undefined };
  const interaction = selectViewInteraction(view);
  return { ...buildWorldScene(normalized, viewport, interaction), paintScale: scale };
}

function buildWorldScene(view: SessionView, viewport: Viewport, selected?: InteractionChoice): RenderScene {
  const { room } = view;
  const { halfWidth, halfHeight } = room.movement;
  const live = view.avatars.find(avatar => avatar.role === "live");
  const playing = view.mode === "playing";
  const interaction = selected ?? selectViewInteraction(view);
  const avatars = view.failure?.avatars ?? view.avatars;
  const status = {
    entering: "Entering",
    exiting: "Room cleared",
    playing: "Playing",
    "room-complete": "Room cleared",
    "game-complete": "Escaped",
    broken: view.failure?.blockerKind === "pit" && view.failure.affectedRole === "live" ? "Fell into a pit" : "Timeline broken",
    diagnostic: "Simulation stopped",
  }[view.mode];
  let detail = "";
  if (view.failure) {
    const failure = view.failure;
    const time = failure.tick + Number(failure.fraction.n) / Number(failure.fraction.d);
    const actor = failure.affectedRole === "replay" ? `Replay ${failure.affectedId}` : "You";
    const blocker = failure.blockerKind === "avatar"
      ? (live?.id === failure.blockerId ? "the live avatar" : `replay ${failure.blockerId}`)
      : failure.blockerKind === "item" ? "the cell"
      : failure.blockerKind === "socket" ? `socket ${failure.blockerId}`
      : `a ${failure.blockerKind}`;
    detail = failure.blockerKind === "pit"
      ? `${actor} fell into a pit at ${formatTick(time)}. Press R or Restart to retry.`
      : failure.blockerKind === "platform"
      ? `${actor} could not follow the recorded path on the platform. Press R or Restart to retry.`
      : failure.blockerKind === "item" || failure.blockerKind === "socket" || failure.blockerKind === "portal"
      ? `${actor}'s recorded interaction with ${blocker} failed at ${formatTick(time)}. ${failure.reason ? `${failure.reason} ` : ""}Press R or Restart to retry.`
      : `${actor} collided with ${blocker} at ${formatTick(time)}. Press R or Restart to retry.`;
  } else if (view.diagnostic) {
    detail = `${view.diagnostic.message} Press R or Restart to retry.`;
  } else if (view.mode === "room-complete") {
    detail = "The next room is opening.";
  } else if (view.mode === "game-complete") {
    detail = !view.clearedRoomIds || view.clearedRoomIds.length === view.levelCount
      ? "You cleared every room. Press R or Restart to replay the final room."
      : "You cleared the final room. Open Levels to play other rooms.";
  }
  return {
    room, snapshot: view.snapshot, viewport,
    avatars: avatars.map(({ id, role, position }: AvatarPose) => ({ id, role, ...position, halfWidth, halfHeight })),
    doors: room.doors.map(door => ({
      id: door.id, rect: door.rect, open: view.snapshot.doors[door.id]?.open ?? door.initialOpen,
      deferred: view.snapshot.doors[door.id]?.deferred ?? false,
    })),
    passages: room.passages.map(({ id, rect, allowedDirection, emptyHands }) => ({ id, rect, direction: allowedDirection, emptyHands })),
    relays: room.relays.map(({ id, rect }) => ({ id, rect, latched: view.snapshot.latchedRelayIds.includes(id) })),
    bridges: room.bridges.map(({ id, rect }) => ({ id, rect,
      occupied: view.snapshot.bridges[id]?.occupied ?? false, collapsed: view.snapshot.bridges[id]?.collapsed ?? false })),
    shutters: room.shutters.map(shutter => {
      const state = view.snapshot.shutters[shutter.id];
      const phase = shutterPhase(view.tick, shutter);
      return { id: shutter.id, rect: shutter.rect, open: state?.open ?? (phase < shutter.openTicks),
        deferred: state?.deferred ?? false, phaseProgress: playing ? phase / shutter.periodTicks : null };
    }),
    cells: Object.entries(view.snapshot.cells).flatMap(([id, location]): SceneCell[] => {
      const cell = cellDefinition(room, id, view.snapshot.cellVersions);
      if (!cell) return [];
      if (location.kind === "ground") return [{ id, type: cell.type, kind: location.kind, ...location.position }];
      if (location.kind === "installed") {
        const socket = room.sockets.find(candidate => candidate.id === location.socketId);
        return socket ? [{ id, type: cell.type, kind: location.kind, x: (socket.rect.left + socket.rect.right) / 2,
          y: (socket.rect.top + socket.rect.bottom) / 2, socketId: location.socketId }] : [];
      }
      const carrier = avatars.find(avatar => avatar.id === location.avatarId);
      return carrier ? [{ id, type: cell.type, kind: location.kind, x: carrier.position.x, y: carrier.position.y, avatarId: location.avatarId }] : [];
    }),
    sockets: room.sockets.map(socket => ({ id: socket.id, rect: socket.rect, accepts: socket.accepts,
      occupiedBy: Object.entries(view.snapshot.cells).find(([, location]) => location.kind === "installed" && location.socketId === socket.id)?.[0] })),
    mode: view.mode, title: room.title, level: `Room ${view.levelIndex + 1} of ${view.levelCount}`,
    hint: playing ? room.hint : "", status, detail,
    machineReady: playing && !!live && interaction?.kind === "rewind",
    readyPortalId: interaction?.kind === "portal" ? interaction.portalId : undefined,
    interactionCue: view.interactionNotice || interactionCue(interaction, room, view.snapshot),
    carryText: playing ? carriedType(room, view.snapshot, live) : "",
    rewindDuration: formatDuration(room.machine.rewindTicks),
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

function drawPortals(ctx: CanvasRenderingContext2D, scene: RenderScene, cssScale: number): void {
  for (const { id, rect, output } of scene.room.portals ?? []) {
    const ready = scene.readyPortalId === id;
    const accent = ready ? "#fff8bd" : typeColor(id);
    drawRect(ctx, rect, ready ? "#77551f" : "#312944", accent);
    const tray = { left: output.x - 60, right: output.x + 60, top: output.y - 60, bottom: output.y + 60 };
    drawRect(ctx, tray, "#282538", accent);
    ctx.save();
    ctx.fillStyle = accent;
    ctx.font = `bold ${Math.max(32, 9 / cssScale)}px ui-monospace, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("PORTAL IN", (rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2, rect.right - rect.left - 24);
    ctx.textBaseline = "top";
    ctx.fillText("PORTAL OUT", output.x, tray.bottom + 14);
    ctx.restore();
  }
}

function deckRect(scene: RenderScene, id: ObjectId): Rect | undefined {
  const deck = scene.room.platforms?.find(platform => platform.id === id);
  if (!deck) return undefined;
  const position = scene.snapshot.platforms?.[id]?.position;
  if (!position) return deck.rect;
  return { left: position.x, top: position.y,
    right: position.x + deck.rect.right - deck.rect.left, bottom: position.y + deck.rect.bottom - deck.rect.top };
}

function typeColor(type: string): string {
  let hash = 0;
  for (let i = 0; i < type.length; i++) hash = (hash * 31 + type.charCodeAt(i)) >>> 0;
  return `hsl(${hash % 360} 78% 62%)`;
}

function drawCell(ctx: CanvasRenderingContext2D, cell: SceneCell, x = cell.x, y = cell.y): void {
  const color = typeColor(cell.type);
  const size = 72;
  ctx.save();
  ctx.translate(x, y);
  ctx.shadowColor = color; ctx.shadowBlur = 24;
  ctx.beginPath(); ctx.moveTo(0, -size / 2); ctx.lineTo(size / 2, 0); ctx.lineTo(0, size / 2); ctx.lineTo(-size / 2, 0); ctx.closePath();
  ctx.fillStyle = color; ctx.strokeStyle = "#fff7ff"; ctx.lineWidth = 9; ctx.fill(); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#101827"; ctx.font = "bold 34px ui-monospace, monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(cell.type.slice(0, 2).toUpperCase(), 0, 1, size * .62);
  ctx.restore();
  ctx.fillStyle = "#ffffff"; ctx.font = "bold 30px ui-monospace, monospace"; ctx.textAlign = "center"; ctx.textBaseline = "top";
  ctx.fillText(cell.type, x, y + size / 2 + 5, 220);
}

function drawMachineDuration(ctx: CanvasRenderingContext2D, booth: Rect, duration: string, cssScale: number): void {
  const minimumFont = 12 / Math.max(cssScale, .001);
  ctx.font = `900 ${minimumFont}px ui-monospace, monospace`;
  const measuredWidth = ctx.measureText(duration).width;
  const labelWidth = Math.max(booth.right - booth.left - 24,
    (Number.isFinite(measuredWidth) ? measuredWidth : duration.length * minimumFont * .65) + 16);
  const center = (booth.left + booth.right) / 2;
  const left = center - labelWidth / 2, right = center + labelWidth / 2;
  const top = booth.top + 12;
  const width = right - left, height = Math.max(minimumFont * 1.35, Math.min(110, (booth.bottom - booth.top) * .30));
  if (width <= 16 || height <= 0) return;
  const x = (left + right) / 2, y = top + height / 2;
  roundedRect(ctx, left, top, width, height, 18); ctx.fillStyle = "#120c20"; ctx.fill();
  ctx.strokeStyle = "#f0d8ff"; ctx.lineWidth = 9; ctx.stroke();
  let fontSize = Math.max(minimumFont, Math.min(96, height * .9));
  ctx.font = `900 ${fontSize}px ui-monospace, monospace`;
  while (ctx.measureText(duration).width > width - 16 && fontSize > minimumFont) {
    fontSize = Math.max(minimumFont, fontSize - 2); ctx.font = `900 ${fontSize}px ui-monospace, monospace`;
  }
  ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(duration, x, y, width - 16);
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

export function renderFrame(ctx: CanvasRenderingContext2D, hud: HTMLElement, scene: RenderScene, scale: number, art?: HTMLImageElement, pulseOpacity = 0): void {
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
  for (const pit of scene.room.pits ?? []) {
    const r = pit.rect;
    ctx.fillStyle = "#080d18";
    ctx.fillRect(r.left, r.top, r.right - r.left, r.bottom - r.top);
    ctx.lineWidth = 12;
    ctx.strokeStyle = "#c9885c";
    ctx.setLineDash([38, 30]);
    ctx.strokeRect(r.left, r.top, r.right - r.left, r.bottom - r.top);
    ctx.setLineDash([]);
  }
  for (const patch of scene.room.paintPatches ?? []) {
    drawRect(ctx, patch.rect, "#ffcc3977", "#ffe477");
    ctx.fillStyle = "#fff2b5"; ctx.font = "bold 35px ui-monospace, monospace"; ctx.textAlign = "center";
    ctx.fillText("WET", (patch.rect.left + patch.rect.right) / 2, (patch.rect.top + patch.rect.bottom) / 2);
  }
  const batches = [];
  for (let batch = scene.snapshot.paintMarks; batch; batch = batch.previous) batches.push(batch);
  for (const batch of batches.reverse()) for (const mark of batch.marks) {
    ctx.save(); ctx.translate(mark.position.x / (scene.paintScale ?? 1), mark.position.y / (scene.paintScale ?? 1));
    ctx.rotate(mark.angle); ctx.fillStyle = "#ffde70";
    ctx.beginPath(); ctx.ellipse(0, mark.rightFoot ? 18 : -18, 18, 8, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  for (const deck of scene.room.platforms ?? []) {
    const r = deckRect(scene, deck.id)!;
    const enabled = deck.plateId === undefined || scene.snapshot.heldPlateIds.includes(deck.plateId);
    const accent = deck.plateId === undefined ? "#97e3cb" : typeColor(deck.plateId);
    drawRect(ctx, r, enabled ? "#416963" : "#3e4656", accent);
    const centerY = (r.top + r.bottom) / 2;
    ctx.fillStyle = accent;
    for (let x = r.left + 45; x < r.right - 30; x += 86) ctx.fillRect(x, centerY - 9, 40, 18);
  }
  drawRoomPerimeter(ctx, scene.room);
  for (const wall of scene.room.walls.filter(wall => !wall.id.startsWith("boundary-"))) drawRect(ctx, wall.rect, "#345369", "#52758c");
  for (const passage of scene.passages) {
    drawRect(ctx, passage.rect, "#102b38", "#69d9cd");
    const cx = (passage.rect.left + passage.rect.right) / 2, cy = (passage.rect.top + passage.rect.bottom) / 2;
    const arrows: Record<ScenePassage["direction"], string> = { east: "→", west: "←", north: "↑", south: "↓" };
    ctx.fillStyle = "#a7fff2"; ctx.font = "bold 100px ui-monospace, monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(arrows[passage.direction], cx, cy);
    if (passage.emptyHands) {
      ctx.font = "bold 42px ui-monospace, monospace";
      ctx.fillText("NO CARGO", cx, cy + 74, passage.rect.right - passage.rect.left - 10);
    }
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
  // Draw trigger connections and markers before plates so a trigger that
  // overlaps a return plate cannot obscure its surface or ACTIVE label.
  for (const trigger of scene.room.doorTriggers ?? []) {
    const door = scene.doors.find(candidate => candidate.id === trigger.doorId);
    if (!door) continue;
    const activated = (scene.snapshot.activatedDoorTriggerIds ?? []).includes(trigger.id);
    const r = trigger.rect;
    const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    const color = activated ? "#baff70" : "#d7a7ff";
    if (trigger.showConnector !== false) {
      const dx = (door.rect.left + door.rect.right) / 2, dy = (door.rect.top + door.rect.bottom) / 2;
      ctx.save();
      ctx.strokeStyle = activated ? "rgba(186,255,112,.78)" : "rgba(215,167,255,.72)";
      ctx.lineWidth = 12;
      ctx.setLineDash([26, 20]);
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(dx, dy); ctx.stroke();
      ctx.restore();
    }
    drawRect(ctx, r, activated ? "rgba(91,128,53,.72)" : "rgba(77,53,100,.78)", color);
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 14;
    ctx.beginPath(); ctx.moveTo(cx - 44, cy); ctx.lineTo(cx + 44, cy); ctx.moveTo(cx, cy - 44); ctx.lineTo(cx, cy + 44); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 29, 0, Math.PI * 2); ctx.fillStyle = color;
    ctx.shadowColor = color; ctx.shadowBlur = activated ? 46 : 18; ctx.fill(); ctx.shadowBlur = 0;
    ctx.fillStyle = "#f5eaff"; ctx.font = "bold 38px ui-monospace, monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(activated ? "LATCHED" : "TRIGGER", cx, r.top + 42, Math.max(1, r.right - r.left - 20));
    ctx.restore();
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
    if (scene.room.platforms?.some(deck => deck.plateId === plate.id)) {
      ctx.fillStyle = typeColor(plate.id);
      ctx.fillRect(plate.rect.left + 28, plate.rect.bottom - 30, plate.rect.right - plate.rect.left - 56, 12);
    }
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
  for (const trigger of scene.room.doorTriggers ?? []) {
    const door = scene.doors.find(candidate => candidate.id === trigger.doorId);
    if (!door) continue;
    const activated = (scene.snapshot.activatedDoorTriggerIds ?? []).includes(trigger.id);
    const label = door.deferred ? "HELD OPEN" : door.open ? "OPEN" : "CLOSED";
    const cx = (door.rect.left + door.rect.right) / 2, cy = door.rect.top - 28;
    ctx.save();
    ctx.fillStyle = door.deferred ? "#ffe0a3" : door.open ? "#d8fff5" : "#fff0f1";
    ctx.font = "bold 34px ui-monospace, monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.shadowColor = "#101923"; ctx.shadowBlur = 10;
    ctx.fillText(`${label} · ${activated ? "LATCHED" : "WAITING"}`, cx, cy, Math.max(180, door.rect.right - door.rect.left + 180));
    ctx.restore();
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
  for (const socket of scene.sockets) {
    const occupied = !!socket.occupiedBy;
    drawRect(ctx, socket.rect, occupied ? "#3b3356" : "#202d42", occupied ? "#e0bdff" : "#9a8abd");
    const cx = (socket.rect.left + socket.rect.right) / 2, cy = (socket.rect.top + socket.rect.bottom) / 2;
    ctx.save(); ctx.strokeStyle = occupied ? "#ead8ff" : "#aaa0c5"; ctx.lineWidth = 11;
    ctx.beginPath(); ctx.arc(cx, cy, 48, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = "#f4edff"; ctx.font = "bold 32px ui-monospace, monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(occupied ? "FILLED" : socket.accepts.toUpperCase(), cx, cy, socket.rect.right - socket.rect.left - 28); ctx.restore();
  }
  drawPortals(ctx, scene, unitScale / dpr);
  const booth = scene.room.machine.rect, bx = (booth.left + booth.right) / 2;
  if (scene.machineReady) {
    ctx.save(); ctx.shadowColor = "#cf9bff"; ctx.shadowBlur = 150;
    drawRect(ctx, booth, "#64458e", "#f0d0ff"); ctx.restore();
  } else drawRect(ctx, booth, "#39265b", "#d6a7ff");
  ctx.strokeStyle = "#a77bd5"; ctx.lineWidth = 18;
  ctx.beginPath(); ctx.moveTo(booth.left + 32, booth.bottom - 28); ctx.lineTo(booth.left + 32, booth.top + 66); ctx.quadraticCurveTo(bx, booth.top - 12, booth.right - 32, booth.top + 66); ctx.lineTo(booth.right - 32, booth.bottom - 28); ctx.stroke();
  ctx.fillStyle = "rgba(144,103,200,.26)"; ctx.fillRect(booth.left + 52, booth.top + 76, booth.right - booth.left - 104, booth.bottom - booth.top - 126);
  const fail = scene.failure;
  for (const avatar of scene.avatars.filter(a => a.role === "replay")) drawAvatar(ctx, avatar, false, fail?.affectedId === avatar.id);
  const live = scene.avatars.find(a => a.role === "live");
  if (live) drawAvatar(ctx, live, true, fail?.affectedId === live.id);
  for (const cell of scene.cells) {
    if (cell.kind === "carried") {
      const carrier = scene.avatars.find(avatar => avatar.id === cell.avatarId);
      drawCell(ctx, cell, carrier ? carrier.x + carrier.halfWidth - 10 : cell.x, carrier ? carrier.y - carrier.halfHeight + 8 : cell.y);
    } else drawCell(ctx, cell);
  }
  drawMachineDuration(ctx, booth, scene.rewindDuration, unitScale / dpr);
  if (fail) {
    const affected = scene.avatars.find(a => a.id === fail.affectedId);
    const blockerAvatar = fail.blockerKind === "avatar" ? scene.avatars.find(a => a.id === fail.blockerId) : undefined;
    if (affected) drawRect(ctx, { left: affected.x - affected.halfWidth - 32, right: affected.x + affected.halfWidth + 32, top: affected.y - affected.halfHeight - 32, bottom: affected.y + affected.halfHeight + 32 }, "rgba(255,62,94,.16)", "#ff526f");
    if (!blockerAvatar) {
      const item = fail.blockerKind === "item" ? scene.cells.find(c => c.id === fail.blockerId) : undefined;
      const socket = fail.blockerKind === "socket" ? scene.sockets.find(s => s.id === fail.blockerId) : undefined;
      const solid = fail.blockerKind === "door" ? scene.room.doors.find(d => d.id === fail.blockerId)
        : fail.blockerKind === "bridge" ? scene.bridges.find(b => b.id === fail.blockerId)
        : fail.blockerKind === "shutter" ? scene.shutters.find(s => s.id === fail.blockerId)
        : fail.blockerKind === "passage" ? scene.passages.find(p => p.id === fail.blockerId)
        : fail.blockerKind === "item" || fail.blockerKind === "socket" ? undefined
        : fail.blockerKind === "machine" ? scene.room.machine.id === fail.blockerId ? scene.room.machine : undefined : scene.room.walls.find(w => w.id === fail.blockerId);
      const hazard = fail.blockerKind === "pit" ? scene.room.pits?.find(pit => pit.id === fail.blockerId)?.rect
        : fail.blockerKind === "platform" ? deckRect(scene, String(fail.blockerId)) : undefined;
      if (solid || hazard) drawRect(ctx, hazard ?? solid!.rect, "rgba(255,62,94,.18)", "#ff526f");
      if (socket) drawRect(ctx, socket.rect, "rgba(255,62,94,.24)", "#ff526f");
      if (item) drawRect(ctx, { left: item.x - 58, right: item.x + 58, top: item.y - 58, bottom: item.y + 58 }, "rgba(255,62,94,.20)", "#ff526f");
    } else drawRect(ctx, { left: blockerAvatar.x - blockerAvatar.halfWidth - 26, right: blockerAvatar.x + blockerAvatar.halfWidth + 26, top: blockerAvatar.y - blockerAvatar.halfHeight - 26, bottom: blockerAvatar.y + blockerAvatar.halfHeight + 26 }, "rgba(255,62,94,.12)", "#ff526f");
    if (fail.targetRect) drawRect(ctx, fail.targetRect, "rgba(255,215,96,.16)", "#ffd760");
  }
  const tint = Math.max(0, Math.min(1, pulseOpacity));
  if (tint > 0) { ctx.fillStyle = `rgba(171, 220, 255, ${tint})`; ctx.fillRect(bounds.left, bounds.top, roomW, roomH); }
  ctx.restore();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  renderHud(hud.ownerDocument, scene);
}

function drawRoomPerimeter(ctx: CanvasRenderingContext2D, room: RoomDefinition): void {
  const b = room.bounds;
  const depth = Math.min(48, room.movement.halfWidth, room.movement.halfHeight);
  const trim = Math.min(9, depth / 3);
  const doors = [room.entryDoor, room.exitDoor].filter((door): door is NonNullable<typeof door> => !!door);
  const drawSpans = (
    start: number, end: number, intervals: readonly (readonly [number, number])[],
    rect: (a: number, z: number, inset: number, width: number) => Rect,
  ): void => {
    const drawSpan = (a: number, z: number): void => {
      const fill = (r: Rect, color: string): void => {
        ctx.fillStyle = color;
        ctx.fillRect(r.left, r.top, r.right - r.left, r.bottom - r.top);
      };
      fill(rect(a, z, 0, depth), "#253d50");
      fill(rect(a, z, depth - trim, trim), "#52758c");
    };
    let cursor = start;
    for (const [a, z] of intervals.slice().sort((x, y) => x[0] - y[0])) {
      const left = Math.max(start, a), right = Math.min(end, z);
      if (left > cursor) drawSpan(cursor, left);
      cursor = Math.max(cursor, right);
    }
    if (cursor < end) drawSpan(cursor, end);
  };
  const alongX = (door: NonNullable<typeof doors[number]>) => [door.rect.left, door.rect.right] as const;
  const alongY = (door: NonNullable<typeof doors[number]>) => [door.rect.top, door.rect.bottom] as const;
  drawSpans(b.left, b.right, doors.filter(d => d.inward === "south").map(alongX),
    (a, z, inset, width) => ({ left: a, right: z, top: b.top + inset, bottom: b.top + inset + width }));
  drawSpans(b.left, b.right, doors.filter(d => d.inward === "north").map(alongX),
    (a, z, inset, width) => ({ left: a, right: z, top: b.bottom - inset - width, bottom: b.bottom - inset }));
  drawSpans(b.top, b.bottom, doors.filter(d => d.inward === "east").map(alongY),
    (a, z, inset, width) => ({ left: b.left + inset, right: b.left + inset + width, top: a, bottom: z }));
  drawSpans(b.top, b.bottom, doors.filter(d => d.inward === "west").map(alongY),
    (a, z, inset, width) => ({ left: b.right - inset - width, right: b.right - inset, top: a, bottom: z }));
}

function renderHud(document: Document, scene: RenderScene): void {
  const fields = {
    "room-title": scene.title,
    "level-label": scene.level,
    "game-status": scene.status,
    "machine-ready": scene.mode === "entering" ? "Entering the room..." : scene.mode === "exiting" ? "Leaving the room..." : scene.mode !== "playing" ? "Press R or Restart to retry." : scene.interactionCue,
    "rewind-duration": scene.rewindDuration,
    "replay-count": scene.replayCount,
    "countdown": scene.countdown,
    "room-hint": scene.hint,
    "status-detail": scene.detail,
  };
  for (const [id, text] of Object.entries(fields)) {
    const element = document.getElementById(id);
    if (element && element.textContent !== text) element.textContent = text;
  }
  const carry = document.getElementById("carry-indicator");
  if (carry) {
    const text = scene.carryText ? `Carrying ${scene.carryText}` : "";
    carry.hidden = !text;
    if (carry.textContent !== text) carry.textContent = text;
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


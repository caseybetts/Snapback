import type { RoomAsset } from "./levels.js";
import type { Rect, Vec2 } from "./types.js";
import { listDraftObjects, type DraftGeometry } from "./editor-data.js";

export interface EditorMapState {
  readonly room: RoomAsset;
  readonly selectedKey?: string;
  readonly tool?: { readonly collection: string; readonly geometry: "rect" | "point" };
  /** Door rectangle being positioned before the editor commits it. */
  readonly pendingDoor?: Rect;
}
export interface EditorMapCallbacks {
  onSelect(key: string | undefined): void;
  onPreview(key: string | undefined, geometry: DraftGeometry): void;
  onCommit(key: string | undefined, geometry: DraftGeometry): void;
  onCreate(geometry: DraftGeometry): void;
  onCancel(): void;
  onGestureChange?(): void;
}
export interface EditorMapHandle { draw(state: EditorMapState): void; cancel(): void; isGesturing(): boolean; dispose(): void }

type Item = ReturnType<typeof listDraftObjects>[number];
type Gesture =
  | { kind: "draw"; pointerId: number; start: Vec2; current: Vec2; collection: string }
  | { kind: "move"; pointerId: number; key: string; geometry: DraftGeometry; origin: Vec2; current: Vec2 }
  | { kind: "resize"; pointerId: number; key: string; geometry: Rect; handle: Handle; origin: Vec2; current: Vec2 };
type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
type Projection = { scale: number; x: number; y: number; width: number; height: number };

const HANDLE_ORDER: readonly Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const COLORS: Record<string, string> = {
  walls: "#596579", doors: "#c97839", plates: "#e2b84d", cells: "#45a8a2", sockets: "#6b9cdd",
  portals: "#bd75d8", pits: "#252d3a", platforms: "#91b964", shutters: "#dc6470", bridges: "#72a9a3",
  relays: "#d58e53", passages: "#a78bd0", doorTriggers: "#e6a45f", paintPatches: "#799bce",
  machine: "#b775e4", exit: "#70bf7c", entryDoor: "#63b8c2", exitDoor: "#63b8c2",
  "platform-endpoint": "#91b964", "portal-output": "#bd75d8",
};

function normalize(a: Vec2, b: Vec2): Rect { return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y) }; }
function pointGeometry(p: Vec2): DraftGeometry { return { kind: "point", value: p }; }
function rectGeometry(r: Rect): DraftGeometry { return { kind: "rect", value: r }; }
function sameGeometry(a: DraftGeometry, b: DraftGeometry): boolean {
  if (a.kind === "point" && b.kind === "point") return a.value.x === b.value.x && a.value.y === b.value.y;
  if (a.kind !== "rect" || b.kind !== "rect") return false;
  return a.value.left === b.value.left && a.value.top === b.value.top &&
    a.value.right === b.value.right && a.value.bottom === b.value.bottom;
}
function snap(value: number): number { return Math.round(value / 64) * 64; }
function itemRect(item: Item): Rect | undefined { return item.geometry.kind === "rect" ? item.geometry.value : undefined; }
function visibleItems(room: RoomAsset): Item[] { return listDraftObjects(room).filter(item => item.collection !== "metadata" && item.collection !== "movement"); }

/** Canvas map for authored room geometry. All pointer math remains in authored room units. */
export function installEditorMap(canvas: HTMLCanvasElement, callbacks: EditorMapCallbacks): EditorMapHandle {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D is unavailable.");
  let state: EditorMapState | undefined;
  let projection: Projection = { scale: 1, x: 0, y: 0, width: 1, height: 1 };
  let gesture: Gesture | undefined;
  let previewed = false;
  let disposed = false;
  let cssWidth = 1, cssHeight = 1;

  const worldToScreen = (p: Vec2): Vec2 => ({ x: projection.x + p.x * projection.scale, y: projection.y + p.y * projection.scale });
  const screenToWorld = (x: number, y: number): Vec2 => ({
    x: (x - projection.x) / projection.scale, y: (y - projection.y) / projection.scale,
  });
  const localPoint = (event: PointerEvent): Vec2 => {
    const box = canvas.getBoundingClientRect();
    return { x: (event.clientX - box.left) * cssWidth / Math.max(1, box.width), y: (event.clientY - box.top) * cssHeight / Math.max(1, box.height) };
  };
  const fit = (room: RoomAsset) => {
    const margin = 32;
    const width = Math.max(1, room.bounds.right - room.bounds.left);
    const height = Math.max(1, room.bounds.bottom - room.bounds.top);
    const scale = Math.min(Math.max(1, cssWidth - margin * 2) / width, Math.max(1, cssHeight - margin * 2) / height);
    projection = { scale, width, height,
      x: (cssWidth - width * scale) / 2 - room.bounds.left * scale,
      y: (cssHeight - height * scale) / 2 - room.bounds.top * scale };
  };
  const rectScreen = (r: Rect) => {
    const p = worldToScreen({ x: r.left, y: r.top });
    return { x: p.x, y: p.y, w: (r.right - r.left) * projection.scale, h: (r.bottom - r.top) * projection.scale };
  };
  const drawBoundary = (room: RoomAsset) => {
    const { bounds: b } = room;
    const breaks = [room.entryDoor, room.exitDoor].filter((item): item is NonNullable<typeof item> => !!item);
    ctx!.strokeStyle = "#dae2ef"; ctx!.lineWidth = 2;
    ctx!.beginPath();
    for (const [a, z] of [
      [{ x: b.left, y: b.top }, { x: b.right, y: b.top }],
      [{ x: b.right, y: b.top }, { x: b.right, y: b.bottom }],
      [{ x: b.right, y: b.bottom }, { x: b.left, y: b.bottom }],
      [{ x: b.left, y: b.bottom }, { x: b.left, y: b.top }],
    ] as const) {
      const horizontal = a.y === z.y;
      const doorIntervals = breaks.filter(d => horizontal ? d.rect.top <= a.y && d.rect.bottom >= a.y : d.rect.left <= a.x && d.rect.right >= a.x)
        .map(d => horizontal ? [d.rect.left, d.rect.right] : [d.rect.top, d.rect.bottom]).sort((x, y) => x[0]! - y[0]!);
      const low = horizontal ? Math.min(a.x, z.x) : Math.min(a.y, z.y), high = horizontal ? Math.max(a.x, z.x) : Math.max(a.y, z.y);
      let cursor = low;
      for (const interval of doorIntervals) {
        const start = Math.max(low, interval[0]!), end = Math.min(high, interval[1]!);
        if (start > cursor) {
          const p1 = worldToScreen(horizontal ? { x: cursor, y: a.y } : { x: a.x, y: cursor });
          const p2 = worldToScreen(horizontal ? { x: start, y: a.y } : { x: a.x, y: start });
          ctx!.moveTo(p1.x, p1.y); ctx!.lineTo(p2.x, p2.y);
        }
        cursor = Math.max(cursor, end);
      }
      if (cursor < high) {
        const p1 = worldToScreen(horizontal ? { x: cursor, y: a.y } : { x: a.x, y: cursor });
        const p2 = worldToScreen(horizontal ? { x: high, y: a.y } : { x: a.x, y: high });
        ctx!.moveTo(p1.x, p1.y); ctx!.lineTo(p2.x, p2.y);
      }
    }
    ctx!.stroke();
  };
  const handlePoints = (r: Rect): Record<Handle, Vec2> => ({
    nw: { x: r.left, y: r.top }, n: { x: (r.left + r.right) / 2, y: r.top }, ne: { x: r.right, y: r.top },
    e: { x: r.right, y: (r.top + r.bottom) / 2 }, se: { x: r.right, y: r.bottom }, s: { x: (r.left + r.right) / 2, y: r.bottom },
    sw: { x: r.left, y: r.bottom }, w: { x: r.left, y: (r.top + r.bottom) / 2 },
  });
  const draw = () => {
    if (!state || disposed) return;
    const dpr = window.devicePixelRatio || 1;
    const box = canvas.getBoundingClientRect();
    cssWidth = Math.max(1, box.width); cssHeight = Math.max(1, box.height);
    const pixelWidth = Math.round(cssWidth * dpr), pixelHeight = Math.round(cssHeight * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) { canvas.width = pixelWidth; canvas.height = pixelHeight; }
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx!.clearRect(0, 0, cssWidth, cssHeight);
    ctx!.fillStyle = "#151b25"; ctx!.fillRect(0, 0, cssWidth, cssHeight);
    if (!gesture) fit(state.room);
    const floor = rectScreen(state.room.bounds);
    ctx!.fillStyle = "#202938"; ctx!.fillRect(floor.x, floor.y, floor.w, floor.h);
    ctx!.strokeStyle = "#344155"; ctx!.lineWidth = 1;
    const grid = 256 * projection.scale;
    if (grid >= 12) {
      ctx!.beginPath();
      for (let i = 1; i * grid < floor.w; i++) { ctx!.moveTo(floor.x + i * grid, floor.y); ctx!.lineTo(floor.x + i * grid, floor.y + floor.h); }
      for (let i = 1; i * grid < floor.h; i++) { ctx!.moveTo(floor.x, floor.y + i * grid); ctx!.lineTo(floor.x + floor.w, floor.y + i * grid); }
      ctx!.stroke();
    }
    const items = visibleItems(state.room);
    for (const item of items) {
      const selected = item.key === state.selectedKey;
      const color = COLORS[item.collection] ?? "#94a0b2";
      if (item.geometry.kind === "rect") {
        const s = rectScreen(item.geometry.value);
        ctx!.fillStyle = color + "44"; ctx!.fillRect(s.x, s.y, s.w, s.h);
        ctx!.strokeStyle = selected ? "#fff" : color; ctx!.lineWidth = selected ? 2.5 : 1.4;
        ctx!.strokeRect(s.x, s.y, s.w, s.h);
      } else {
        const p = worldToScreen(item.geometry.value);
        ctx!.beginPath(); ctx!.arc(p.x, p.y, selected ? 7 : 5, 0, Math.PI * 2);
        ctx!.fillStyle = color; ctx!.fill(); ctx!.strokeStyle = selected ? "#fff" : "#111824"; ctx!.lineWidth = 2; ctx!.stroke();
      }
    }
    drawBoundary(state.room);
    if (state.pendingDoor) {
      const s = rectScreen(state.pendingDoor);
      ctx!.fillStyle = "#63b8c244"; ctx!.fillRect(s.x, s.y, s.w, s.h);
      ctx!.strokeStyle = "#8de9ef"; ctx!.lineWidth = 2; ctx!.setLineDash([6, 4]);
      ctx!.strokeRect(s.x, s.y, s.w, s.h); ctx!.setLineDash([]);
    }
    if (state.selectedKey) {
      const selected = items.find(item => item.key === state!.selectedKey);
      const r = selected && itemRect(selected);
      if (r) for (const handle of HANDLE_ORDER) {
        const p = worldToScreen(handlePoints(r)[handle]);
        ctx!.fillStyle = "#fff"; ctx!.strokeStyle = "#31425a"; ctx!.lineWidth = 1;
        ctx!.fillRect(p.x - 4, p.y - 4, 8, 8); ctx!.strokeRect(p.x - 4, p.y - 4, 8, 8);
      }
    }
    if (gesture?.kind === "draw") {
      const s = rectScreen(normalize(gesture.start, gesture.current));
      ctx!.fillStyle = "#79b8ff33"; ctx!.strokeStyle = "#a8d3ff"; ctx!.setLineDash([5, 4]);
      ctx!.fillRect(s.x, s.y, s.w, s.h); ctx!.strokeRect(s.x, s.y, s.w, s.h); ctx!.setLineDash([]);
    }
  };
  const hitHandle = (p: Vec2, r: Rect): Handle | undefined => {
    const points = handlePoints(r);
    return HANDLE_ORDER.find(handle => { const q = worldToScreen(points[handle]); return Math.abs(q.x - p.x) <= 8 && Math.abs(q.y - p.y) <= 8; });
  };
  const hitItem = (p: Vec2): Item | undefined => {
    if (!state) return undefined;
    return visibleItems(state.room).slice().reverse().find(item => {
      if (item.geometry.kind === "point") { const q = worldToScreen(item.geometry.value), s = worldToScreen(p); return Math.hypot(q.x - s.x, q.y - s.y) <= 10; }
      const r = item.geometry.value;
      return p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;
    });
  };
  const pointerDown = (event: PointerEvent) => {
    if (!state || disposed || gesture || event.button !== 0) return;
    canvas.focus();
    previewed = false;
    const s = localPoint(event), raw = screenToWorld(s.x, s.y), p = { x: snap(raw.x), y: snap(raw.y) };
    if (state.tool) {
      if (state.tool.geometry === "point") {
        const point = pointGeometry(p); callbacks.onPreview(undefined, point); callbacks.onCreate(point); return;
      }
      gesture = { kind: "draw", pointerId: event.pointerId, start: p, current: p, collection: state.tool.collection };
      canvas.setPointerCapture(event.pointerId);
      callbacks.onGestureChange?.();
      draw();
      return;
    }
    const selected = state.selectedKey && visibleItems(state.room).find(item => item.key === state!.selectedKey);
    const rect = selected && itemRect(selected);
    const handle = rect && hitHandle(s, rect);
    if (selected && rect && handle) {
      gesture = { kind: "resize", pointerId: event.pointerId, key: selected.key, geometry: rect, handle, origin: raw, current: raw };
      canvas.setPointerCapture(event.pointerId);
      callbacks.onGestureChange?.();
      return;
    }
    const item = hitItem(raw);
    callbacks.onSelect(item?.key);
    if (item && item.key !== "bounds") {
      gesture = { kind: "move", pointerId: event.pointerId, key: item.key, geometry: item.geometry, origin: raw, current: raw };
      canvas.setPointerCapture(event.pointerId);
      callbacks.onGestureChange?.();
    }
    draw();
  };
  const gestureGeometry = (): DraftGeometry | undefined => {
    if (!gesture) return undefined;
    if (gesture.kind === "draw") {
      const r = normalize(gesture.start, gesture.current);
      return r.left < r.right && r.top < r.bottom ? rectGeometry(r) : undefined;
    }
    if (gesture.kind === "move") {
      const dx = snap(gesture.current.x - gesture.origin.x), dy = snap(gesture.current.y - gesture.origin.y);
      if (gesture.geometry.kind === "point") return pointGeometry({ x: gesture.geometry.value.x + dx, y: gesture.geometry.value.y + dy });
      const r = gesture.geometry.value; return rectGeometry({ left: r.left + dx, right: r.right + dx, top: r.top + dy, bottom: r.bottom + dy });
    }
    const r = { ...gesture.geometry }, h = gesture.handle;
    const dx = snap(gesture.current.x - gesture.origin.x), dy = snap(gesture.current.y - gesture.origin.y);
    if (h.includes("w")) r.left = Math.min(r.left + dx, r.right - 1); if (h.includes("e")) r.right = Math.max(r.right + dx, r.left + 1);
    if (h.includes("n")) r.top = Math.min(r.top + dy, r.bottom - 1); if (h.includes("s")) r.bottom = Math.max(r.bottom + dy, r.top + 1);
    return rectGeometry(r);
  };
  const pointerMove = (event: PointerEvent) => {
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const s = localPoint(event), raw = screenToWorld(s.x, s.y);
    if (gesture.kind === "draw") gesture.current = { x: snap(raw.x), y: snap(raw.y) };
    else gesture.current = raw;
    const geometry = gestureGeometry();
    if (geometry) {
      previewed = true;
      callbacks.onPreview(gesture.kind === "draw" ? undefined : gesture.key, geometry);
    }
    draw();
  };
  const finish = (event: PointerEvent, commit: boolean) => {
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const current = gesture;
    if (commit) {
      const s = localPoint(event), raw = screenToWorld(s.x, s.y);
      current.current = current.kind === "draw" ? { x: snap(raw.x), y: snap(raw.y) } : raw;
    }
    const geometry = gestureGeometry();
    const wasPreviewed = previewed;
    gesture = undefined;
    previewed = false;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    if (commit && geometry) {
      if (current.kind === "draw") callbacks.onCreate(geometry);
      else if (!sameGeometry(geometry, current.kind === "resize" ? rectGeometry(current.geometry) : current.geometry)) {
        callbacks.onCommit(current.key, geometry);
      }
      else if (wasPreviewed) callbacks.onCancel();
    } else if (!commit || wasPreviewed) callbacks.onCancel();
    callbacks.onGestureChange?.();
    draw();
  };
  const pointerUp = (event: PointerEvent) => finish(event, true);
  const pointerCancel = (event: PointerEvent) => finish(event, false);
  const lostCapture = (event: PointerEvent) => { if (gesture?.pointerId === event.pointerId) { gesture = undefined; previewed = false; callbacks.onCancel(); draw(); } };
  const cancel = () => {
    if (!gesture) return;
    const pointerId = gesture.pointerId;
    gesture = undefined;
    previewed = false;
    callbacks.onCancel();
    if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
    draw();
  };
  const keyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !gesture) return;
    event.preventDefault();
    cancel();
  };
  const onResize = () => draw();
  canvas.addEventListener("pointerdown", pointerDown);
  canvas.addEventListener("pointermove", pointerMove);
  canvas.addEventListener("pointerup", pointerUp);
  canvas.addEventListener("pointercancel", pointerCancel);
  canvas.addEventListener("lostpointercapture", lostCapture);
  canvas.addEventListener("keydown", keyDown);
  const observer = new ResizeObserver(onResize); observer.observe(canvas);
  window.addEventListener("resize", onResize);
  return {
    draw(next) { state = next; draw(); },
    cancel,
    isGesturing() { return gesture !== undefined; },
    dispose() {
      if (disposed) return; disposed = true;
      if (gesture) { callbacks.onCancel(); gesture = undefined; }
      canvas.removeEventListener("pointerdown", pointerDown); canvas.removeEventListener("pointermove", pointerMove);
      canvas.removeEventListener("pointerup", pointerUp); canvas.removeEventListener("pointercancel", pointerCancel);
      canvas.removeEventListener("lostpointercapture", lostCapture); canvas.removeEventListener("keydown", keyDown);
      observer.disconnect(); window.removeEventListener("resize", onResize);
    },
  };
}

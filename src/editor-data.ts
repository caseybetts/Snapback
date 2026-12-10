import type { RoomAsset } from "./levels.js";
import { TILE } from "./room-authoring.js";
import type { Diagnostic, Rect, Vec2 } from "./types.js";

export type DraftGeometry = { readonly kind: "rect"; readonly value: Rect } | { readonly kind: "point"; readonly value: Vec2 };
export interface DraftField { readonly name: string; readonly label: string; readonly value: string | number | boolean | undefined; readonly type: "number" | "text" | "boolean" | "select"; readonly unit?: string; readonly options?: readonly { readonly value: string; readonly label: string }[] }
export interface DraftObject { readonly key: string; readonly collection: string; readonly id?: string; readonly label: string; readonly geometry: DraftGeometry; readonly fields: readonly DraftField[]; readonly removable: boolean }
export interface AddableCollection { readonly collection: string; readonly label: string; readonly geometry: "rect" | "point" }
export const quickTools: readonly string[] = ["", "walls", "doors", "plates", "cells"];
const rectangleLabels = {
  walls: "Wall", doors: "Door", plates: "Plate", paintPatches: "Paint patch",
  passages: "One-way passage", relays: "Relay", bridges: "Collapsing bridge",
  shutters: "Timed shutter", pits: "Pit", platforms: "Platform", sockets: "Socket",
  portals: "Object portal", doorTriggers: "Door trigger",
};
export const addableCollections: readonly AddableCollection[] = [
  ...Object.entries(rectangleLabels).map(([collection, label]) => ({ collection, label, geometry: "rect" as const })),
  { collection: "closingDoor", label: "Closing door", geometry: "rect" },
  { collection: "cells", label: "Portable cell", geometry: "point" },
  { collection: "entryDoor", label: "Entry opening", geometry: "rect" },
  { collection: "exitDoor", label: "Exit opening", geometry: "rect" },
];
export type RectEdge = "left" | "right" | "top" | "bottom";
export const DRAFT_FORMAT = "snapback-room";
export const DRAFT_VERSION = 1;
const DIRECTIONS = ["north", "south", "east", "west"];
const deepCopy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function collectionEntries(room: RoomAsset): { collection: string; values: readonly unknown[] }[] {
  return ["walls", "doors", "plates", "paintPatches", "passages", "relays", "bridges", "shutters", "pits", "platforms", "cells", "sockets", "portals", "doorTriggers"]
    .map(collection => ({ collection, values: ((room as unknown as Record<string, unknown>)[collection] as readonly unknown[] | undefined) ?? [] }));
}
function usedIds(room: RoomAsset): Set<string> {
  const used = new Set<string>(["boundary-north", "boundary-south", "boundary-east", "boundary-west"]);
  for (const { values } of collectionEntries(room)) for (const value of values) {
    const item = obj(value);
    if (typeof item.id === "string") used.add(item.id);
    for (const [name, target] of Object.entries(item)) if (name.endsWith("Id") && typeof target === "string" && target) used.add(target);
  }
  for (const key of ["entryDoor", "exitDoor", "exit", "machine"] as const) {
    const item = room[key] as unknown as Record<string, unknown> | undefined;
    if (item && typeof item.id === "string") used.add(item.id);
  }
  return used;
}
function freshId(room: RoomAsset, base: string): string {
  return freshIdFromSet(usedIds(room), base);
}
function freshIdFromSet(used: Set<string>, base: string): string {
  if (!used.has(base)) return base;
  for (let suffix = 2; ; suffix++) if (!used.has(`${base}-${suffix}`)) return `${base}-${suffix}`;
}
function obj(value: unknown): Record<string, unknown> { return value as Record<string, unknown>; }
function rectOf(value: unknown): Rect { return obj(value).rect as Rect; }
function addField(fields: DraftField[], name: string, value: unknown, type: DraftField["type"] = "text", unit?: string, options?: readonly { value: string; label: string }[]) {
  const label = name.replace(/^rect\./, "").replace(/\./g, " ").replace(/([a-z])([A-Z])/g, "$1 $2");
  fields.push({ name, label: label[0].toUpperCase() + label.slice(1), value: value as DraftField["value"], type, unit, options });
}
function snapDoorToBounds(rect: Rect, bounds: Rect, inward: string): Rect {
  const width = rect.right - rect.left, height = rect.bottom - rect.top;
  if (inward === "east") { const top = Math.max(bounds.top, Math.min(bounds.bottom - height, rect.top)); return { left: bounds.left, right: bounds.left + width, top, bottom: top + height }; }
  if (inward === "west") { const top = Math.max(bounds.top, Math.min(bounds.bottom - height, rect.top)); return { left: bounds.right - width, right: bounds.right, top, bottom: top + height }; }
  if (inward === "south") { const left = Math.max(bounds.left, Math.min(bounds.right - width, rect.left)); return { left, right: left + width, top: bounds.top, bottom: bounds.top + height }; }
  const left = Math.max(bounds.left, Math.min(bounds.right - width, rect.left)); return { left, right: left + width, top: bounds.bottom - height, bottom: bounds.bottom };
}
function fieldsFor(collection: string, item: Record<string, unknown>, room?: RoomAsset): DraftField[] {
  const fields: DraftField[] = [];
  if (collection === "plates") item = { doorId: undefined, ...item };
  if (collection === "platforms") item = { plateId: undefined, ...item };
  if (collection === "doorTriggers") item = { showConnector: true, ...item };
  if (collection === "passages") item = { emptyHands: false, ...item };
  const rect = collection === "bounds" ? item : item.rect;
  if (isRecord(rect)) {
    if (collection !== "bounds") for (const edge of ["left", "top", "right", "bottom"] as const) {
      addField(fields, `rect.${edge}`, rect[edge], "number", "tile");
    }
    const bounds = rect as unknown as Rect;
    addField(fields, "width", bounds.right - bounds.left, "number", "tile");
    addField(fields, "height", bounds.bottom - bounds.top, "number", "tile");
  }
  for (const [name, value] of Object.entries(item)) {
    if (name === "id") continue;
    if (name === "rect" || name === "initialPosition" || name === "activationCenter" || name === "output" || name === "end") continue;
    if (value !== undefined && !["string", "number", "boolean"].includes(typeof value)) continue;
    let kind: DraftField["type"] = typeof value === "boolean" ? "boolean" : typeof value === "number" ? "number" : "text";
    let unit: string | undefined;
    if (name.endsWith("Id") || name === "accepts" || name === "pitId") kind = "select";
    if (name === "rewindSeconds") unit = "seconds";
    if (name.endsWith("Ticks")) unit = "ticks";
    if (["left", "right", "top", "bottom", "x", "y", "speed", "halfWidth", "halfHeight", "pairInset"].some(p => name === p || name.endsWith(`.${p}`))) unit = "tile";
    if (name === "speed") unit = "units/tick";
    if (name === "allowedDirection" || name === "inward") kind = "select";
    const target = room ? (name === "doorId" ? room.doors.map(x => x.id) : name === "plateId" ? room.plates.map(x => x.id) : name === "pitId" ? (room.pits ?? []).map(x => x.id) : name === "accepts" ? [...new Set((room.cells ?? []).map(x => x.type))] : []) : [];
    if ((collection === "plates" && name === "doorId") || name === "plateId") target.unshift("");
    const options = (name === "allowedDirection" || name === "inward" ? DIRECTIONS : target)
      .map(value => ({ value, label: value || "None" }));
    addField(fields, name, value, kind, unit, options.length ? options : undefined);
  }
  if (collection === "machine") {
    const p = item.activationCenter as Vec2;
    addField(fields, "activationCenter.x", p?.x, "number", "tile"); addField(fields, "activationCenter.y", p?.y, "number", "tile");
  }
  if (collection === "cells") {
    const p = item.initialPosition as Vec2;
    addField(fields, "initialPosition.x", p?.x, "number", "tile"); addField(fields, "initialPosition.y", p?.y, "number", "tile");
  }
  if (collection === "platforms" || collection === "portals") {
    const p = (collection === "platforms" ? item.end : item.output) as Vec2;
    const name = collection === "platforms" ? "end" : "output";
    const start = collection === "platforms" ? rectOf(item) : undefined;
    addField(fields, `${name}.x`, p.x + (start?.left ?? 0), "number", "tile");
    addField(fields, `${name}.y`, p.y + (start?.top ?? 0), "number", "tile");
  }
  return fields;
}
function idOf(value: Record<string, unknown>, index: number): string | undefined { return typeof value.id === "string" ? value.id : undefined; }
export function listDraftObjects(room: RoomAsset): DraftObject[] {
  const out: DraftObject[] = [];
  const singleton = (collection: string, value: Record<string, unknown>, geometry: DraftGeometry) => out.push({ key: collection, collection, id: typeof value.id === "string" ? value.id : undefined, label: collection, geometry, fields: fieldsFor(collection, value, room), removable: false });
  singleton("bounds", { ...room.bounds }, { kind: "rect", value: room.bounds });
  singleton("entry", { id: "entry", x: room.entry.x, y: room.entry.y }, { kind: "point", value: room.entry });
  singleton("exit", room.exit as unknown as Record<string, unknown>, { kind: "rect", value: room.exit.rect });
  singleton("machine", room.machine as unknown as Record<string, unknown>, { kind: "rect", value: room.machine.rect });
  for (const { collection, values } of collectionEntries(room)) values.forEach((raw, index) => {
    const item = obj(raw); const id = idOf(item, index); const key = `${collection}:${JSON.stringify(id ?? String(index))}`;
    const g: DraftGeometry = collection === "cells" ? { kind: "point", value: item.initialPosition as Vec2 } : { kind: "rect", value: rectOf(item) };
    const label = addableCollections.find(tool => tool.collection === collection)?.label ?? collection;
    out.push({ key, collection, id, label, geometry: g, fields: fieldsFor(collection, item, room), removable: true });
    if (collection === "platforms" && item.end) { const r = rectOf(item), e = item.end as Vec2; out.push({ key: `${key}:endpoint`, collection: "platform-endpoint", id, label: `${id ?? collection} endpoint`, geometry: { kind: "point", value: { x: r.left + e.x, y: r.top + e.y } }, fields: [{ name: "end.x", label: "End x", value: r.left + e.x, type: "number", unit: "tile" }, { name: "end.y", label: "End y", value: r.top + e.y, type: "number", unit: "tile" }], removable: false }); }
    if (collection === "portals" && item.output) out.push({ key: `${key}:output`, collection: "portal-output", id, label: `${id ?? collection} output`, geometry: { kind: "point", value: item.output as Vec2 }, fields: [], removable: false });
  });
  for (const collection of ["entryDoor", "exitDoor"] as const) {
    const value = room[collection]; if (value) out.push({ key: collection, collection, id: value.id, label: collection === "entryDoor" ? "Entry opening" : "Exit opening", geometry: { kind: "rect", value: value.rect }, fields: fieldsFor(collection, value as unknown as Record<string, unknown>, room), removable: true });
  }
  for (const [name, value] of [["title", room.title], ["hint", room.hint], ["id", room.id]] as const) out.push({ key: name, collection: "metadata", label: name, geometry: { kind: "point", value: { x: 0, y: 0 } }, fields: [{ name, label: name, value, type: "text" }], removable: false });
  for (const [name, value] of Object.entries(room.movement)) out.push({ key: `movement:${name}`, collection: "movement", label: `movement ${name}`, geometry: { kind: "point", value: { x: 0, y: 0 } }, fields: [{ name, label: name, value, type: "number", unit: "tile" }], removable: false });
  return out;
}
export function getDraftObject(room: RoomAsset, key: string): DraftObject | undefined { return listDraftObjects(room).find(item => item.key === key); }
export function copyRoomAsset(room: RoomAsset): RoomAsset { return deepCopy(room); }
function replaceCollection(room: RoomAsset, collection: string, values: unknown[]): RoomAsset { return { ...room, [collection]: values } as RoomAsset; }
function updateItem(room: RoomAsset, key: string, fn: (item: Record<string, unknown>) => Record<string, unknown>): RoomAsset {
  const separator = key.indexOf(":"); const collection = separator < 0 ? key : key.slice(0, separator); const rawId = key.slice(separator + 1);
  if (collection === "bounds") return room;
  if (collection === "entry") return room;
  if (collection === "exit") return { ...room, exit: fn(room.exit as unknown as Record<string, unknown>) as unknown as RoomAsset["exit"] };
  if (collection === "machine") return { ...room, machine: fn(room.machine as unknown as Record<string, unknown>) as unknown as RoomAsset["machine"] };
  if (collection === "entryDoor" || collection === "exitDoor") {
    const item = room[collection]; return item ? { ...room, [collection]: fn(item as unknown as Record<string, unknown>) } as RoomAsset : room;
  }
  const vals = ((room as unknown as Record<string, unknown>)[collection!] as unknown[] | undefined) ?? [];
  const index = vals.findIndex((v, i) => JSON.stringify(String(obj(v).id ?? i)) === rawId);
  if (index < 0) return room;
  return replaceCollection(room, collection!, vals.map((v, i) => i === index ? fn(obj(v)) : v));
}
export function setDraftGeometry(room: RoomAsset, key: string, geometry: DraftGeometry): RoomAsset {
  if (geometry.kind === "rect") {
    if (key === "bounds") return { ...room, bounds: geometry.value };
    if (key === "exit" && room.exitDoor) return setDraftGeometry(room, "exitDoor", geometry);
    if (key === "machine") {
      const old = room.machine.rect; const oldCenter = room.machine.activationCenter;
      const dx = Math.trunc(((geometry.value.left - old.left) + (geometry.value.right - old.right)) / 2);
      const dy = Math.trunc(((geometry.value.top - old.top) + (geometry.value.bottom - old.bottom)) / 2);
      return { ...room, machine: { ...room.machine, rect: geometry.value, activationCenter: { x: oldCenter.x + dx, y: oldCenter.y + dy } } };
    }
    if (key === "entryDoor" || key === "exitDoor") {
      const d = room[key]; if (!d) return room;
      const snapped = snapDoorToBounds(geometry.value, room.bounds, d.inward);
      const center = { x: Math.round((snapped.left + snapped.right) / 2), y: Math.round((snapped.top + snapped.bottom) / 2) };
      const nextEntry = d.inward === "east" ? { x: room.bounds.left + room.movement.halfWidth, y: center.y }
        : d.inward === "west" ? { x: room.bounds.right - room.movement.halfWidth, y: center.y }
          : d.inward === "south" ? { x: center.x, y: room.bounds.top + room.movement.halfHeight }
            : { x: center.x, y: room.bounds.bottom - room.movement.halfHeight };
      return key === "entryDoor" ? { ...room, entryDoor: { ...d, rect: snapped }, entry: nextEntry }
        : { ...room, exitDoor: { ...d, rect: snapped }, exit: { ...room.exit, rect: snapped } };
    }
    return updateItem(room, key, item => ({ ...item, rect: geometry.value }));
  }
  if (key === "entry") return { ...room, entry: geometry.value };
  if (key.startsWith("cells:")) return updateItem(room, key, item => ({ ...item, initialPosition: geometry.value }));
  if (key.endsWith(":endpoint") || key.endsWith(":output")) {
    const baseKey = key.slice(0, key.lastIndexOf(":"));
    if (key.endsWith(":endpoint")) return updateItem(room, baseKey, item => { const r = item.rect as Rect; return { ...item, end: { x: geometry.value.x - r.left, y: geometry.value.y - r.top } }; });
    return updateItem(room, baseKey, item => ({ ...item, output: geometry.value }));
  }
  return room;
}
export function updateDraftField(room: RoomAsset, key: string, field: string, value: unknown): RoomAsset {
  if (key === "title" || key === "hint" || key === "id") return { ...room, [key]: value };
  if (key.startsWith("movement:")) return { ...room, movement: { ...room.movement, [field]: value } };
  if (key === "entry" && (field === "x" || field === "y")) return { ...room, entry: { ...room.entry, [field]: value as number } };
  if (key.startsWith("cells:") && field.startsWith("initialPosition.")) { const axis = field.endsWith(".x") ? "x" : "y"; return updateItem(room, key, item => ({ ...item, initialPosition: { ...(item.initialPosition as Vec2), [axis]: value } })); }
  if ((key.endsWith(":endpoint") || key.endsWith(":output")) && (field.endsWith(".x") || field.endsWith(".y"))) {
    const point = getDraftObject(room, key)?.geometry;
    if (point?.kind !== "point") return room;
    const axis = field.endsWith(".x") ? "x" : "y";
    return setDraftGeometry(room, key, { kind: "point", value: { ...point.value, [axis]: value as number } });
  }
  if (key === "bounds" && field in room.bounds) {
    return setDraftGeometry(room, key, { kind: "rect", value: { ...room.bounds, [field]: value as number } });
  }
  if (field === "width" || field === "height") {
    const geometry = getDraftObject(room, key)?.geometry;
    if (geometry?.kind !== "rect") return room;
    const r = geometry.value;
    const edge = field === "width" ? { right: r.left + (value as number) } : { bottom: r.top + (value as number) };
    return setDraftGeometry(room, key, { kind: "rect", value: { ...r, ...edge } });
  }
  if ((key === "entryDoor" || key === "exitDoor") && field === "inward" && room[key]) {
    const next = updateItem(room, key, item => ({ ...item, inward: value }));
    return setDraftGeometry(next, key, { kind: "rect", value: room[key].rect });
  }
  if (field.startsWith("rect.")) {
    const edge = field.slice(5) as RectEdge;
    const item = getDraftObject(room, key); if (!item || item.geometry.kind !== "rect") return room;
    return setDraftGeometry(room, key, { kind: "rect", value: { ...item.geometry.value, [edge]: value as number } });
  }
  if (key === "machine" && field.startsWith("activationCenter.")) {
    const axis = field.endsWith(".x") ? "x" : "y"; return { ...room, machine: { ...room.machine, activationCenter: { ...room.machine.activationCenter, [axis]: value } } };
  }
  if ((key.startsWith("platforms:") && field.startsWith("end.")) || (key.startsWith("portals:") && field.startsWith("output."))) {
    return updateDraftField(room, key + (key.startsWith("platforms:") ? ":endpoint" : ":output"), field, value);
  }
  if (value === "" && ((key.startsWith("plates:") && field === "doorId") || field === "plateId")) value = undefined;
  return updateItem(room, key, item => ({ ...item, [field]: value }));
}
export function removeDraftObject(room: RoomAsset, key: string): RoomAsset {
  const separator = key.indexOf(":"); const collection = separator < 0 ? key : key.slice(0, separator); const rawId = key.slice(separator + 1);
  if (["bounds", "entry", "exit", "machine", "title", "hint", "id"].includes(key) || collection === "movement") return room;
  if (collection === "entryDoor" || collection === "exitDoor") return { ...room, [collection]: undefined } as RoomAsset;
  const vals = ((room as unknown as Record<string, unknown>)[collection!] as unknown[] | undefined) ?? [];
  const index = vals.findIndex((v, i) => JSON.stringify(String(obj(v).id ?? i)) === rawId);
  return replaceCollection(room, collection, vals.filter((_, i) => i !== index));
}
export function createDraftObject(room: RoomAsset, collection: string, geometry?: DraftGeometry): RoomAsset {
  if (collection === "entryDoor" || collection === "exitDoor") {
    if (room[collection] || geometry?.kind !== "rect") return room;
    const usedIds = new Set(listDraftObjects(room).map(object => object.id));
    let id: string = collection;
    for (let i = 2; usedIds.has(id); i++) id = `${collection}-${i}`;
    const inward = collection === "entryDoor" ? "east" : "west";
    return setDraftGeometry({ ...room, [collection]: { id, inward, rect: geometry.value } }, collection, geometry);
  }
  const list = ((room as unknown as Record<string, unknown>)[collection] as unknown[] | undefined) ?? [];
  const id = `${collection}-${list.length + 1}`;
  const used = new Set<string>(["boundary-north", "boundary-south", "boundary-east", "boundary-west"]);
  for (const { values } of collectionEntries(room)) for (const v of values) if (typeof obj(v).id === "string") used.add(obj(v).id as string);
  let unique = id; let suffix = 2; while (used.has(unique)) unique = `${id}-${suffix++}`;
  let base: Record<string, unknown> = { id: unique, rect: { left: TILE, top: TILE, right: TILE * 2, bottom: TILE * 2 } };
  if (collection === "cells") base = { id: unique, type: "cell", initialPosition: { x: TILE * 2, y: TILE * 2 } };
  if (collection === "doors") base = { ...base, initialOpen: false };
  if (collection === "passages") base = { ...base, allowedDirection: "east" };
  if (collection === "shutters") base = { ...base, periodTicks: 120, openTicks: 60, phaseOffsetTicks: 0 };
  if (collection === "platforms") base = { ...base, pitId: "", end: { x: TILE * 2, y: 0 }, speed: 4 };
  if (collection === "sockets") base = { ...base, accepts: "cell", doorId: "" };
  if (collection === "portals") base = { ...base, accepts: "cell", output: { x: TILE * 3, y: TILE * 2 } };
  if (collection === "doorTriggers" || collection === "relays") base = { ...base, doorId: "" };
  if (geometry?.kind === "rect") base.rect = geometry.value;
  if (geometry?.kind === "point" && collection === "cells") base.initialPosition = geometry.value;
  if (collection === "portals" && geometry?.kind === "rect") base.output = { x: geometry.value.right + TILE, y: Math.floor((geometry.value.top + geometry.value.bottom) / 2) };
  return replaceCollection(room, collection, [...list, base]);
}
export function createClosingDoor(room: RoomAsset, door: Rect, trigger: Rect): { room: RoomAsset; key: string } {
  const doorId = freshId(room, "closing-door");
  const triggerId = freshId(room, "closing-door-trigger");
  const next = {
    ...room,
    doors: [...room.doors, { id: doorId, rect: deepCopy(door), initialOpen: true }],
    doorTriggers: [...(room.doorTriggers ?? []), { id: triggerId, rect: deepCopy(trigger), doorId, showConnector: true }],
  };
  return { room: next, key: `doors:${JSON.stringify(doorId)}` };
}

export interface DraftClipboard {
  readonly items: readonly { readonly collection: string; readonly record: Readonly<Record<string, unknown>> }[];
}
export function copyDraftObject(room: RoomAsset, key: string): DraftClipboard | undefined {
  const object = getDraftObject(room, key);
  if (!object?.removable || object.collection === "entryDoor" || object.collection === "exitDoor" || key.endsWith(":endpoint") || key.endsWith(":output")) return undefined;
  const separator = key.indexOf(":");
  if (separator < 0) return undefined;
  const collection = key.slice(0, separator), rawId = key.slice(separator + 1);
  const values = ((room as unknown as Record<string, unknown>)[collection] as readonly unknown[] | undefined) ?? [];
  const source = values.find((value, index) => JSON.stringify(String(obj(value).id ?? index)) === rawId);
  if (!source) return undefined;
  const records: { collection: string; record: Readonly<Record<string, unknown>> }[] = [{ collection, record: deepCopy(obj(source)) }];
  if (collection === "doors") {
    const doorId = obj(source).id;
    const trigger = (room.doorTriggers ?? []).find(item => item.doorId === doorId);
    if (trigger) records.push({ collection: "doorTriggers", record: deepCopy(trigger as unknown as Record<string, unknown>) });
  }
  return { items: records };
}

function shiftRecord(record: Record<string, unknown>, dx: number, dy: number): Record<string, unknown> {
  const next = deepCopy(record);
  if (isRecord(next.rect)) next.rect = { left: next.rect.left as number + dx, right: next.rect.right as number + dx, top: next.rect.top as number + dy, bottom: next.rect.bottom as number + dy };
  if (isRecord(next.initialPosition)) next.initialPosition = { x: next.initialPosition.x as number + dx, y: next.initialPosition.y as number + dy };
  if (isRecord(next.output)) next.output = { x: next.output.x as number + dx, y: next.output.y as number + dy };
  return next;
}
function shiftedRecordFits(record: Record<string, unknown>, bounds: Rect): boolean {
  if (isRecord(record.rect)) {
    const r = record.rect;
    if ((r.left as number) < bounds.left || (r.top as number) < bounds.top || (r.right as number) > bounds.right || (r.bottom as number) > bounds.bottom) return false;
  }
  for (const name of ["initialPosition", "output"]) if (isRecord(record[name])) {
    const point = record[name] as Record<string, number>;
    if (point.x < bounds.left || point.x > bounds.right || point.y < bounds.top || point.y > bounds.bottom) return false;
  }
  if (isRecord(record.rect) && isRecord(record.end)) {
    const rect = record.rect as unknown as Rect;
    const end = record.end as unknown as Vec2;
    if (rect.left + end.x < bounds.left || rect.right + end.x > bounds.right ||
        rect.top + end.y < bounds.top || rect.bottom + end.y > bounds.bottom) return false;
  }
  return true;
}
export function pasteDraftObject(room: RoomAsset, clipboard: DraftClipboard): { room: RoomAsset; key: string } | undefined {
  if (!clipboard.items.length) return undefined;
  const offsets = [[TILE / 4, TILE / 4], [-TILE / 4, TILE / 4], [TILE / 4, -TILE / 4], [-TILE / 4, -TILE / 4]] as const;
  let shifted: { collection: string; record: Record<string, unknown> }[] | undefined;
  for (const [dx, dy] of offsets) {
    const candidate = clipboard.items.map(item => ({ collection: item.collection, record: shiftRecord(item.record as Record<string, unknown>, dx, dy) }));
    if (candidate.every(item => shiftedRecordFits(item.record, room.bounds))) { shifted = candidate; break; }
  }
  if (!shifted) return undefined;
  const remap = new Map<string, string>();
  const reserved = usedIds(room);
  for (const { record } of shifted) if (typeof record.id === "string") {
    const id = freshIdFromSet(reserved, `${record.id}-copy`);
    reserved.add(id);
    remap.set(record.id, id);
  }
  const copies = shifted.map(({ collection, record }) => {
    if (typeof record.id === "string") record.id = remap.get(record.id)!;
    for (const [field, value] of Object.entries(record)) if (field.endsWith("Id") && typeof value === "string" && remap.has(value)) record[field] = remap.get(value)!;
    return { collection, record };
  });
  let next = room;
  for (const { collection, record } of copies) {
    const list = ((next as unknown as Record<string, unknown>)[collection] as readonly unknown[] | undefined) ?? [];
    next = replaceCollection(next, collection, [...list, record]);
  }
  const first = copies[0];
  return { room: next, key: `${first.collection}:${JSON.stringify(first.record.id)}` };
}
export function createEmptyDraft(id = "new-room"): RoomAsset {
  return { id, title: "New Room", hint: "Find the route to the time machine.", bounds: { left: 0, top: 0, right: TILE * 20, bottom: TILE * 12 }, walls: [],
    entry: { x: TILE, y: TILE * 3 }, entryDoor: { id: "entry-door", rect: { left: 0, right: 128, top: TILE * 2, bottom: TILE * 4 }, inward: "east" },
    exit: { id: "exit", rect: { left: TILE * 20 - 128, right: TILE * 20, top: TILE * 8, bottom: TILE * 10 } },
    exitDoor: { id: "exit-door", rect: { left: TILE * 20 - 128, right: TILE * 20, top: TILE * 8, bottom: TILE * 10 }, inward: "west" },
    machine: { id: "machine", rect: { left: TILE, right: TILE * 3, top: TILE * 8, bottom: TILE * 10 }, activationCenter: { x: TILE * 2, y: TILE * 9 }, rewindSeconds: 5 },
    plates: [], doors: [], movement: { speed: 18, halfWidth: 64, halfHeight: 64, pairInset: 16 } };
}
export function serializeDraft(room: RoomAsset): string { return JSON.stringify({ format: DRAFT_FORMAT, version: DRAFT_VERSION, room }, null, 2); }
function isRecord(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
function validRect(value: unknown): boolean { return isRecord(value) && ["left", "top", "right", "bottom"].every(k => Number.isSafeInteger(value[k])); }
function validPoint(value: unknown): boolean { return isRecord(value) && Number.isSafeInteger(value.x) && Number.isSafeInteger(value.y); }
const isText = (value: unknown): boolean => typeof value === "string";
const isBoolean = (value: unknown): boolean => typeof value === "boolean";
const isDirection = (value: unknown): boolean => typeof value === "string" && DIRECTIONS.includes(value);
const optional = (check: (value: unknown) => boolean) => (value: unknown) => value === undefined || check(value);

const objectShape: Record<string, Record<string, (value: unknown) => boolean>> = {
  walls: {}, paintPatches: {}, bridges: {}, pits: {},
  doors: { initialOpen: isBoolean },
  plates: { doorId: optional(isText) },
  passages: { allowedDirection: isDirection, emptyHands: optional(isBoolean) },
  relays: { doorId: isText },
  shutters: { periodTicks: Number.isSafeInteger, openTicks: Number.isSafeInteger, phaseOffsetTicks: Number.isSafeInteger },
  platforms: { pitId: isText, end: validPoint, speed: Number.isSafeInteger, plateId: optional(isText) },
  sockets: { accepts: isText, doorId: isText },
  portals: { accepts: isText, output: validPoint },
  doorTriggers: { doorId: isText, showConnector: optional(isBoolean) },
};

function shapeError(room: unknown): string | undefined {
  if (!isRecord(room)) return "Room must be an object.";
  if (typeof room.id !== "string" || typeof room.title !== "string" || typeof room.hint !== "string") return "Room id, title and hint must be text.";
  if (!validRect(room.bounds) || !validPoint(room.entry)) return "Bounds or entry geometry is malformed.";
  const movement = room.movement;
  if (!isRecord(movement) || !["speed", "halfWidth", "halfHeight", "pairInset"].every(k => Number.isSafeInteger(movement[k]))) return "Movement settings must be safe integers.";
  const rectObject = (x: unknown): x is Record<string, unknown> => isRecord(x) && typeof x.id === "string" && validRect(x.rect);
  for (const [collection, checks] of Object.entries(objectShape)) {
    const values = room[collection];
    if (values === undefined && !["walls", "plates", "doors"].includes(collection)) continue;
    if (!Array.isArray(values)) return `${collection} must be an array.`;
    for (const [index, value] of values.entries()) {
      if (!rectObject(value)) return `${collection}[${index}] has malformed geometry or ID.`;
      for (const [field, check] of Object.entries(checks)) {
        if (!check(value[field])) return `${collection}[${index}].${field} has an invalid value type.`;
      }
    }
  }
  if (!rectObject(room.exit) || !rectObject(room.machine)) return "Exit or machine geometry is malformed.";
  if (!isRecord(room.machine) || !validPoint(room.machine.activationCenter) || !Number.isFinite(room.machine.rewindSeconds)) return "Machine activation or timing is malformed.";
  if (room.cells !== undefined && (!Array.isArray(room.cells) || !(room.cells as unknown[]).every(c => isRecord(c) && typeof c.id === "string" && typeof c.type === "string" && validPoint(c.initialPosition)))) return "Cell definitions are malformed.";
  for (const c of ["entryDoor", "exitDoor"]) {
    const doorway = room[c];
    if (doorway !== undefined && (!rectObject(doorway) || !isDirection(doorway.inward))) return `${c} geometry or direction is malformed.`;
  }
  return undefined;
}
export function parseDraftJson(text: string): { readonly ok: true; readonly value: RoomAsset } | { readonly ok: false; readonly error: Diagnostic } {
  try {
    const envelope: unknown = JSON.parse(text);
    if (!isRecord(envelope) || envelope.format !== DRAFT_FORMAT || envelope.version !== DRAFT_VERSION) return { ok: false, error: { code: "draft-format", message: "Expected a Snapback room file at supported version 1." } };
    const message = shapeError(envelope.room);
    if (message) return { ok: false, error: { code: "draft-shape", message, field: "room" } };
    return { ok: true, value: deepCopy(envelope.room) as unknown as RoomAsset };
  } catch { return { ok: false, error: { code: "draft-json", message: "The file is not valid JSON." } }; }
}

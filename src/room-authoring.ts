import type { RoomAsset } from "./levels.js";
import type { Rect, Vec2 } from "./types.js";

export const TILE = 256;
export const point = (x: number, y: number): Vec2 => ({ x: x * TILE, y: y * TILE });
export const area = (left: number, top: number, right: number, bottom: number): Rect => ({
  left: left * TILE, top: top * TILE, right: right * TILE, bottom: bottom * TILE,
});
export const tileRect = (x: number, y: number): Rect => area(x - .5, y - .5, x + .5, y + .5);
export const standardMovement = { speed: 8, halfWidth: 64, halfHeight: 64, pairInset: 16 };
export const campaignMovement = { ...standardMovement, speed: 18 };
export const CAMPAIGN_SPEED = campaignMovement.speed;
export const machine = (rewindSeconds: number) => ({ id: "machine", rect: tileRect(2, 8), activationCenter: point(2, 8), rewindSeconds });
export const cellDoor = (id: string, top: number, bottom: number) => ({ id, rect: area(10, top, 11, bottom), initialOpen: false });
export const oneWay = (id: string, x: number, y: number, allowedDirection: "north" | "south" | "east" | "west") => ({ id, rect: tileRect(x, y), allowedDirection });
export const passageRect = (id: string, left: number, top: number, right: number, bottom: number,
  allowedDirection: "north" | "south" | "east" | "west") => ({ id, rect: area(left, top, right, bottom), allowedDirection });
export const frame = (id: string, title: string, hint: string, w = 20, h = 12) => ({
  id, title, hint, bounds: area(0, 0, w, h), entry: point(2, 5), machine: { id: "machine", rect: tileRect(2, 8), activationCenter: point(2, 8), rewindSeconds: 12 },
  exit: { id: "exit", rect: tileRect(w - 2, 5) }, movement: campaignMovement,
});
export const wall = (id: string, left: number, top: number, right: number, bottom: number) => ({ id, rect: area(left, top, right, bottom) });
export const gate = (id: string, left: number, top: number, right: number, bottom: number) => ({ id, rect: area(left, top, right, bottom), initialOpen: false });
export const socket = (id: string, x: number, y: number, accepts: string, doorId: string) => ({ id, rect: tileRect(x, y), accepts, doorId });
export const item = (id: string, type: string, x: number, y: number) => ({ id, type, initialPosition: point(x, y) });
export type { RoomAsset } from "./levels.js";

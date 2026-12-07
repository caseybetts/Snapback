import type { RoomDefinition, ValidatedLevelPack } from "./types.js";

type CheckpointStorage = Pick<Storage, "getItem" | "setItem">;
export interface CampaignProgress { readonly activeRoomId?: string; readonly clearedRoomIds: readonly string[] }

/** Path-scoped campaign checkpoint and completion record. Storage is best effort. */
export function createCampaignProgress(
  basePath: string, getStorage: () => CheckpointStorage = () => window.localStorage,
) {
  const key = `snapback:progress:v2:${basePath}`;
  const legacyKey = `snapback:checkpoint:v1:${basePath}`;
  return {
    read(pack: ValidatedLevelPack): CampaignProgress {
      const known = new Set(pack.rooms.map(room => room.id));
      try {
        const stored = getStorage().getItem(key);
        if (stored !== null) {
          const value: unknown = JSON.parse(stored);
          if (typeof value !== "object" || value === null || Array.isArray(value)) return { clearedRoomIds: [] };
          const record = value as Record<string, unknown>;
          if (record.version !== 2 || (record.activeRoomId !== undefined && typeof record.activeRoomId !== "string") ||
              !Array.isArray(record.clearedRoomIds) || !record.clearedRoomIds.every(id => typeof id === "string")) return { clearedRoomIds: [] };
          const clearedRoomIds = [...new Set(record.clearedRoomIds.filter((id: string) => known.has(id)))];
          return { activeRoomId: typeof record.activeRoomId === "string" && known.has(record.activeRoomId) ? record.activeRoomId : undefined,
            clearedRoomIds };
        }
        // Migrate the previous active-room-only checkpoint without claiming any clears.
        const old = getStorage().getItem(legacyKey);
        if (old !== null) {
          const legacy: unknown = JSON.parse(old);
          if (typeof legacy === "object" && legacy !== null && "roomId" in legacy && typeof legacy.roomId === "string" && known.has(legacy.roomId))
            return { activeRoomId: legacy.roomId, clearedRoomIds: [] };
        }
      } catch { /* Missing, corrupt, or denied storage resumes in memory from the first room. */ }
      return { clearedRoomIds: [] };
    },
    save(activeRoomId: string, clearedRoomIds: readonly string[]): void {
      try { getStorage().setItem(key, JSON.stringify({ version: 2, activeRoomId, clearedRoomIds: [...new Set(clearedRoomIds)] })); }
      catch { /* The active session remains usable without browser storage. */ }
    },
  };
}

/** Legacy adapter retained for existing callers and fixtures. */
export function createRoomCheckpoint(basePath: string, getStorage?: () => CheckpointStorage) {
  const key = `snapback:checkpoint:v1:${basePath}`;
  return {
    read(pack: ValidatedLevelPack): RoomDefinition | undefined {
      try {
        const stored = getStorage ? getStorage().getItem(key) : window.localStorage.getItem(key);
        if (stored === null) return undefined;
        const record: unknown = JSON.parse(stored);
        if (typeof record !== "object" || record === null || !("roomId" in record) || typeof record.roomId !== "string") return undefined;
        return pack.rooms.find(room => room.id === record.roomId);
      } catch { return undefined; }
    },
    save(roomId: string): void {
      try { (getStorage ? getStorage() : window.localStorage).setItem(key, JSON.stringify({ roomId })); } catch { /* optional */ }
    },
  };
}

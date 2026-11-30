import type { RoomDefinition, ValidatedLevelPack } from "./types.js";

type CheckpointStorage = Pick<Storage, "getItem" | "setItem">;

export function createRoomCheckpoint(
  basePath: string, getStorage: () => CheckpointStorage = () => window.localStorage,
) {
  const key = `snapback:checkpoint:v1:${basePath}`;
  return {
    read(pack: ValidatedLevelPack): RoomDefinition | undefined {
      try {
        const stored = getStorage().getItem(key);
        if (stored === null) return undefined;
        const record: unknown = JSON.parse(stored);
        if (typeof record !== "object" || record === null ||
          !("roomId" in record) || typeof record.roomId !== "string") return undefined;
        const roomId = record.roomId;
        return pack.rooms.find(room => room.id === roomId);
      } catch {
        return undefined;
      }
    },

    save(roomId: string): void {
      try {
        getStorage().setItem(key, JSON.stringify({ roomId }));
      } catch {
        // Browser storage is optional. The session still owns the active room.
      }
    },
  };
}

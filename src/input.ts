import { TICK_RATE, type Direction, type PlayerCommand, type SessionTransition } from "./types.js";

export type GameplayCode = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight" | "Space" | "KeyR";

export interface KeyboardEventLike {
  readonly code: string;
  readonly type?: "keydown" | "keyup";
  readonly repeat?: boolean;
  readonly timeStamp?: number;
  preventDefault?(): void;
}

export interface KeyEventRecord {
  readonly code: GameplayCode;
  readonly down: boolean;
  readonly repeat: boolean;
  readonly sequence: number;
  readonly timestampUs: number;
}

export interface KeyboardPort {
  enqueueHostEvent(event: KeyEventRecord): void;
  takeRestart(): boolean;
  commandForStep(boundaryIndex: number): PlayerCommand;
  transition(kind: SessionTransition): void;
  focusLost(): void;
  setEpoch(epochUs: number): void;
  captureKey(event: KeyboardEventLike, hostUs: number): KeyEventRecord | null;
}

const CODES = new Set<GameplayCode>(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "KeyR"]);
const ARROWS = new Set<GameplayCode>(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

/** Captures physical keys immediately and assigns them to deterministic simulation boundaries. */
export class KeyboardInput implements KeyboardPort {
  private sequence = 0;
  private readonly physical = new Set<GameplayCode>();
  private readonly scheduled = new Map<GameplayCode, number>();
  private readonly pending: KeyEventRecord[] = [];
  private restartEdge = false;
  private epochUs = 0;
  private spaceNeedsRelease = false;

  captureKey(event: KeyboardEventLike, hostUs: number): KeyEventRecord | null {
    if (!CODES.has(event.code as GameplayCode)) return null;
    event.preventDefault?.();
    return this.record(event.code as GameplayCode, event.type !== "keyup", !!event.repeat, hostUs);
  }

  record(code: GameplayCode, down: boolean, repeat: boolean, timestampUs: number): KeyEventRecord | null {
    const isHeld = this.physical.has(code);
    if (down && (repeat || isHeld)) return null;
    if (!down && !isHeld) return null;
    if (down) this.physical.add(code); else this.physical.delete(code);
    const record: KeyEventRecord = { code, down, repeat, sequence: ++this.sequence, timestampUs };
    return record;
  }

  enqueueHostEvent(event: KeyEventRecord): void {
    if (event.code === "KeyR") {
      if (event.down) this.restartEdge = true;
      return;
    }
    this.pending.push(event);
    this.pending.sort((a, b) => a.timestampUs - b.timestampUs || a.sequence - b.sequence);
  }

  setEpoch(epochUs: number): void {
    this.epochUs = Math.trunc(epochUs);
  }

  takeRestart(): boolean {
    const edge = this.restartEdge;
    this.restartEdge = false;
    return edge;
  }

  commandForStep(boundaryIndex: number): PlayerCommand {
    let actionPressed = false;
    const remaining: KeyEventRecord[] = [];
    for (const event of this.pending) {
      // ceil(event time * 60) chooses the first boundary at or after delivery.
      const eligible = BigInt(boundaryIndex) * 1_000_000n >=
        BigInt(Math.trunc(event.timestampUs - this.epochUs)) * BigInt(TICK_RATE);
      if (!eligible) { remaining.push(event); continue; }
      if (event.code === "Space") {
        if (event.down && !this.spaceNeedsRelease) actionPressed = true;
        if (!event.down) this.spaceNeedsRelease = false;
      } else if (ARROWS.has(event.code)) {
        if (event.down) this.scheduled.set(event.code, event.sequence);
        else this.scheduled.delete(event.code);
      }
    }
    this.pending.splice(0, this.pending.length, ...remaining);
    const direction = this.selectedDirection();
    return { direction, actionPressed };
  }

  transition(_kind: SessionTransition): void {
    this.restartEdge = false;
    this.pending.length = 0;
    this.scheduled.clear();
    this.spaceNeedsRelease = this.physical.has("Space");
    for (const code of this.physical) {
      if (ARROWS.has(code)) this.scheduled.set(code, ++this.sequence);
    }
  }

  focusLost(): void {
    this.physical.clear();
    this.scheduled.clear();
    this.pending.length = 0;
    this.restartEdge = false;
    this.spaceNeedsRelease = false;
  }

  private selectedDirection(): Direction {
    let code: GameplayCode | undefined;
    let newest = -1;
    for (const arrow of ARROWS) {
      const order = this.scheduled.get(arrow) ?? -1;
      if (order > newest) { newest = order; code = arrow; }
    }
    switch (code) {
      case "ArrowUp": return "north";
      case "ArrowDown": return "south";
      case "ArrowLeft": return "west";
      case "ArrowRight": return "east";
      default: return "idle";
    }
  }
}


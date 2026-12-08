import { TICK_RATE, type Direction, type PlayerCommand, type SessionTransition } from "./types.js";

export type GameplayCode = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight" | "Space" | "KeyR" | "KeyW" | "KeyA" | "KeyS" | "KeyD" | "TouchAction" | "TouchRestart";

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
  setTouchDirection?(direction: Direction, timestampUs: number): void;
  captureKey(event: KeyboardEventLike, hostUs: number): KeyEventRecord | null;
}

const CODES = new Set<GameplayCode>(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "KeyR", "KeyW", "KeyA", "KeyS", "KeyD", "TouchAction", "TouchRestart"]);
const ARROWS = new Set<GameplayCode>(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyW", "KeyA", "KeyS", "KeyD"]);

/** Captures physical keys immediately and assigns them to deterministic simulation boundaries. */
export class KeyboardInput implements KeyboardPort {
  private touch: Direction = "idle";
  private readonly touchEvents: { direction: Direction; timestampUs: number }[] = [];
  private sequence = 0;
  private readonly physical = new Set<GameplayCode>();
  private readonly scheduled = new Map<GameplayCode, number>();
  private readonly pending: KeyEventRecord[] = [];
  private restartEdge = false;
  private epochUs = 0;
  private readonly actionNeedsRelease = new Set<GameplayCode>();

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
    if (event.code === "KeyR" || event.code === "TouchRestart") {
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
      if (event.code === "Space" || event.code === "TouchAction") {
        if (event.down && !this.actionNeedsRelease.has(event.code)) actionPressed = true;
        if (!event.down) this.actionNeedsRelease.delete(event.code);
      } else if (ARROWS.has(event.code)) {
        if (event.down) this.scheduled.set(event.code, event.sequence);
        else this.scheduled.delete(event.code);
      }
    }
    this.pending.splice(0, this.pending.length, ...remaining);
    while (this.touchEvents.length && BigInt(boundaryIndex) * 1_000_000n >=
      BigInt(Math.trunc(this.touchEvents[0]!.timestampUs - this.epochUs)) * BigInt(TICK_RATE)) {
      this.touch = this.touchEvents.shift()!.direction;
    }
    const direction = this.selectedDirection();
    return { direction, actionPressed };
  }

  transition(_kind: SessionTransition): void {
    this.restartEdge = false;
    this.pending.length = 0;
    this.scheduled.clear();
    this.touch = "idle"; this.touchEvents.length = 0;
    this.actionNeedsRelease.clear();
    for (const code of ["Space", "TouchAction"] as const) {
      if (this.physical.has(code)) this.actionNeedsRelease.add(code);
    }
    for (const code of this.physical) {
      if (ARROWS.has(code)) this.scheduled.set(code, ++this.sequence);
    }
  }

  focusLost(): void {
    this.physical.clear();
    this.scheduled.clear();
    this.pending.length = 0;
    this.restartEdge = false;
    this.actionNeedsRelease.clear();
    this.touch = "idle"; this.touchEvents.length = 0;
  }

  setTouchDirection(direction: Direction, timestampUs: number): void {
    this.touchEvents.push({ direction, timestampUs });
    this.touchEvents.sort((a, b) => a.timestampUs - b.timestampUs);
  }

  private selectedDirection(): Direction {
    const held = (...codes: GameplayCode[]) => Number(codes.some(code => this.scheduled.has(code)));
    const touchX = this.touch.includes("east") ? 1 : this.touch.includes("west") ? -1 : 0;
    const touchY = this.touch.includes("south") ? 1 : this.touch.includes("north") ? -1 : 0;
    const x = Math.sign(held("ArrowRight", "KeyD") - held("ArrowLeft", "KeyA") + touchX);
    const y = Math.sign(held("ArrowDown", "KeyS") - held("ArrowUp", "KeyW") + touchY);
    const horizontal = x > 0 ? "east" : x < 0 ? "west" : "";
    const vertical = y > 0 ? "south" : y < 0 ? "north" : "";
    return (vertical && horizontal ? vertical + "-" + horizontal : vertical || horizontal || "idle") as Direction;
  }
}

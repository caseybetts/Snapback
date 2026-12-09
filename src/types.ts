export type Tick = number;
export type AvatarId = number;
export type ObjectId = string;

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export interface Rect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface Fraction {
  readonly n: bigint;
  readonly d: bigint;
}

export interface FixedMotion {
  readonly from: Vec2;
  readonly to: Vec2;
  readonly stopFraction: Fraction;
  readonly segments?: readonly MotionSegment[];
  readonly rides?: readonly RideSegment[];
}

export interface MotionSegment { readonly from: Vec2; readonly to: Vec2; readonly start: Fraction; readonly end: Fraction }
export interface RideSegment extends MotionSegment { readonly platformId: ObjectId }

export type CardinalDirection = "north" | "south" | "west" | "east";
export type Direction = CardinalDirection | "north-east" | "north-west" | "south-east" | "south-west" | "idle";
export const POSITION_SCALE = 1024;
export const DIRECTIONS: readonly Direction[] = ["idle", "north", "south", "east", "west", "north-east", "north-west", "south-east", "south-west"];
export type AvatarRole = "live" | "replay";

export interface AvatarPose {
  readonly id: AvatarId;
  readonly role: AvatarRole;
  readonly position: Vec2;
}

export interface AvatarMotion {
  readonly id: AvatarId;
  readonly role: AvatarRole;
  readonly path: FixedMotion;
}

export interface PlayerCommand {
  readonly direction: Direction;
  readonly actionPressed: boolean;
}

export interface Solid {
  readonly id: ObjectId;
  readonly kind: "wall" | "door" | "bridge" | "shutter";
  readonly rect: Rect;
}

export interface MovementConfig {
  readonly speed: number;
  readonly halfWidth: number;
  readonly halfHeight: number;
  readonly pairInset: number;
}

export interface Region {
  readonly id: ObjectId;
  readonly rect: Rect;
}

export interface CellDefinition { readonly id: ObjectId; readonly type: string; readonly initialPosition: Vec2 }
export interface SocketDefinition extends Region { readonly accepts: string; readonly doorId: ObjectId }
export interface ObjectPortal extends Region {
  readonly accepts: string;
  readonly output: Vec2;
}
export interface CellVersion {
  readonly id: ObjectId;
  readonly baseId: ObjectId;
  readonly sourceId: ObjectId;
}
export interface PlatformDefinition extends Region {
  readonly pitId: ObjectId;
  readonly end: Vec2;
  readonly speed: number;
  readonly plateId?: ObjectId;
}
export interface PlatformState { readonly progress: number; readonly direction: 1 | -1; readonly position: Vec2 }
export type CellLocation =
  | { readonly kind: "ground"; readonly position: Vec2 }
  | { readonly kind: "carried"; readonly avatarId: AvatarId }
  | { readonly kind: "installed"; readonly socketId: ObjectId };
export type ItemEvent = { readonly tick: Tick; readonly itemId: ObjectId; readonly contact: Vec2 } & (
  | { readonly kind: "pickup" }
  | { readonly kind: "drop"; readonly position: Vec2 }
  | { readonly kind: "install"; readonly socketId: ObjectId }
  | { readonly kind: "portal"; readonly portalId: ObjectId }
);
export type ReplayItemAction = ItemEvent & { readonly actorId: AvatarId };

export interface RoomDefinition {
  readonly coordinateScale?: number;
  readonly entryDoor?: Region & { readonly inward: CardinalDirection };
  readonly exitDoor?: Region & { readonly inward: CardinalDirection };
  readonly paintPatches?: readonly Region[];
  readonly id: string;
  readonly title: string;
  readonly hint: string;
  readonly bounds: Rect;
  readonly walls: readonly Solid[];
  readonly entry: Vec2;
  readonly machine: Region & { readonly rewindTicks: Tick };
  readonly portals?: readonly ObjectPortal[];
  readonly pits?: readonly Region[];
  readonly platforms?: readonly PlatformDefinition[];
  readonly exit: Region;
  readonly plates: readonly (Region & { readonly doorId?: ObjectId })[];
  readonly doors: readonly (Region & { readonly initialOpen: boolean })[];
  readonly doorTriggers?: readonly DoorTrigger[];
  readonly passages: readonly (Region & { readonly allowedDirection: CardinalDirection; readonly emptyHands?: boolean })[];
  readonly relays: readonly (Region & { readonly doorId: ObjectId })[];
  readonly bridges: readonly Region[];
  readonly shutters: readonly (Region & { readonly periodTicks: Tick; readonly openTicks: Tick; readonly phaseOffsetTicks: Tick })[];
  readonly cells: readonly CellDefinition[];
  readonly sockets: readonly SocketDefinition[];
  readonly movement: MovementConfig;
}

export interface DoorTrigger extends Region {
  readonly doorId: ObjectId;
  readonly showConnector?: boolean;
}

export interface ValidatedLevelPack {
  readonly rooms: readonly RoomDefinition[];
}

export interface DoorState {
  readonly open: boolean;
  readonly deferred: boolean;
}

export interface BridgeState { readonly occupied: boolean; readonly collapsed: boolean }
export interface ShutterState extends DoorState {}

export interface RoomSnapshot {
  readonly cellVersions?: Readonly<Record<ObjectId, CellVersion>>;
  readonly platforms?: Readonly<Record<ObjectId, PlatformState>>;
  readonly rideContacts?: Readonly<Record<number, ObjectId>>;
  readonly paint?: Readonly<Record<number, PaintState>>;
  readonly paintMarks?: PaintMarkBatch;
  readonly tick: Tick;
  readonly heldPlateIds: readonly ObjectId[];
  readonly doors: Readonly<Record<ObjectId, DoorState>>;
  readonly latchedRelayIds: readonly ObjectId[];
  readonly activatedDoorTriggerIds?: readonly ObjectId[];
  readonly bridges: Readonly<Record<ObjectId, BridgeState>>;
  readonly shutters: Readonly<Record<ObjectId, ShutterState>>;
  readonly cells: Readonly<Record<ObjectId, CellLocation>>;
}

export interface PaintState {
  readonly percent: number;
  readonly distance: number;
  readonly rightFoot: boolean;
}
export interface PaintMark {
  readonly ownerId: AvatarId;
  readonly position: Vec2;
  readonly angle: number;
  readonly rightFoot: boolean;
}
export interface PaintMarkBatch {
  readonly previous?: PaintMarkBatch;
  readonly marks: readonly PaintMark[];
}
export interface PresentationTransition {
  readonly phase: "entering" | "exiting";
  readonly generation: number;
  readonly from: Vec2;
  readonly to: Vec2;
  readonly durationMs: number;
}

export interface Activation {
  readonly tick: Tick;
  readonly position: Vec2;
  readonly itemId?: ObjectId;
}

export interface TerminalEvent extends Activation {
  readonly id: AvatarId;
}

export interface ReplayStep {
  readonly motions: readonly AvatarMotion[];
  readonly births: readonly AvatarPose[];
  readonly birthItems?: readonly { readonly avatarId: AvatarId; readonly version: CellVersion }[];
  readonly terminals: readonly TerminalEvent[];
  readonly itemActions: readonly ReplayItemAction[];
}

export interface TimelineBreak {
  readonly tick: Tick;
  readonly fraction: Fraction;
  readonly affectedId: AvatarId;
  readonly affectedRole: AvatarRole;
  readonly blockerKind: "avatar" | "wall" | "door" | "machine" | "passage" | "bridge" | "shutter" | "item" | "socket" | "portal" | "pit" | "platform";
  readonly blockerId: AvatarId | ObjectId;
  readonly targetRect?: Rect;
  readonly reason?: string;
  readonly snapshot: RoomSnapshot;
  readonly avatars: readonly AvatarPose[];
}

export interface Diagnostic {
  readonly code: string;
  readonly message: string;
  readonly roomId?: string;
  readonly field?: string;
  readonly tick?: Tick;
  readonly avatarId?: AvatarId;
}

export type Result<T, E = Diagnostic> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export type StepResult =
  | { readonly kind: "success"; readonly nextSnapshot: RoomSnapshot; readonly motions: readonly AvatarMotion[];
      readonly nextAvatars: readonly AvatarPose[]; readonly liveExit: boolean; readonly liveActivation: Activation | null;
      readonly liveItemEvent?: ItemEvent; readonly interactionNotice?: string }
  | { readonly kind: "break"; readonly failure: TimelineBreak }
  | { readonly kind: "diagnostic"; readonly diagnostic: Diagnostic };

export type LandingResult =
  | { readonly kind: "success"; readonly snapshot: RoomSnapshot; readonly roster: readonly AvatarPose[] }
  | { readonly kind: "break"; readonly failure: TimelineBreak }
  | { readonly kind: "diagnostic"; readonly diagnostic: Diagnostic };

export type SessionMode = "entering" | "exiting" | "playing" | "room-complete" | "game-complete" | "broken" | "diagnostic";
export type SessionTransition = "none" | "rewound" | "restarted" | "room-changed" | Exclude<SessionMode, "playing">;

export interface SessionView {
  readonly rewindPulse?: { readonly attempt: number; readonly sequence: number };
  readonly interactionNotice?: string;
  readonly presentation?: PresentationTransition;
  readonly room: RoomDefinition;
  readonly snapshot: RoomSnapshot;
  readonly mode: SessionMode;
  readonly tick: Tick;
  readonly displayTick?: Tick;
  readonly avatars: readonly AvatarPose[];
  readonly levelIndex: number;
  readonly levelCount: number;
  readonly clearedRoomIds?: readonly string[];
  readonly unlockedRoomIds?: readonly string[];
  readonly playtestAccess?: boolean;
  readonly levelItems?: readonly { readonly id: string; readonly title: string; readonly index: number }[];
  readonly failure?: TimelineBreak;
  readonly diagnostic?: Diagnostic;
}

export interface SessionPort {
  finishPresentation?(phase: "entering" | "exiting", generation: number): SessionTransition;
  step(command: PlayerCommand): SessionTransition;
  restart(): SessionTransition;
  advanceRoom(): SessionTransition;
  selectRoom?(roomId: string): SessionTransition;
  readView(): SessionView;
}

export const TICK_RATE = 60;

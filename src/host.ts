import { buildScene, renderFrame } from "./presentation.js";
import type { KeyboardEventLike, KeyboardPort } from "./input.js";
import { TICK_RATE, type SessionPort, type SessionTransition } from "./types.js";

export interface HostClock { nowUs(): number }

/** Connects timestamped browser input to a deterministic 60 Hz simulation. */
export function installHost(
  canvas: HTMLCanvasElement, hud: HTMLElement, session: SessionPort, input: KeyboardPort, clock: HostClock,
  floorArt?: HTMLImageElement, onRoomChanged?: (roomId: string) => void,
): () => void {
  const context = canvas.getContext("2d");
  if (!context) {
    hud.textContent = "Canvas 2D is unavailable in this browser.";
    return () => undefined;
  }
  let disposed = false;
  let focused = document.visibilityState !== "hidden" && document.hasFocus();
  let resumeEpochPending = false;
  let epochUs = clock.nowUs();
  let stepsInEpoch = 0;
  let frameId = 0;
  let roomCompleteDrawn = false;
  let frameQueued = false;

  const rebase = (nowUs: number): void => {
    epochUs = Math.trunc(nowUs);
    stepsInEpoch = 0;
    input.setEpoch(epochUs);
  };

  const draw = (): void => {
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width || canvas.clientWidth || 640);
    const height = Math.max(1, rect.height || canvas.clientHeight || 480);
    const pixelRatio = Math.max(1, window.devicePixelRatio || 1);
    const backingWidth = Math.round(width * pixelRatio);
    const backingHeight = Math.round(height * pixelRatio);
    if (canvas.width !== backingWidth || canvas.height !== backingHeight) {
      canvas.width = backingWidth;
      canvas.height = backingHeight;
    }
    const view = session.readView();
    const scene = buildScene(view, { width, height, pixelRatio });
    renderFrame(context, hud, scene, 0, floorArt);
  };

  const resetAndDraw = (kind: SessionTransition, nowUs: number): void => {
    input.transition(kind);
    rebase(nowUs);
    draw();
  };

  const schedule = (): void => {
    if (disposed || frameQueued) return;
    frameQueued = true;
    frameId = requestAnimationFrame(frame);
  };

  const frame = (): void => {
    frameQueued = false;
    if (disposed) return;
    const nowUs = Math.trunc(clock.nowUs());
    if (!focused) { rebase(nowUs); schedule(); return; }

    // The focus event can precede the first animation frame by an arbitrary
    // amount. Start the resumed epoch at that frame, without discarding input
    // captured since focus returned or bypassing restart priority.
    if (resumeEpochPending) {
      resumeEpochPending = false;
      rebase(nowUs);
    }

    if (input.takeRestart()) {
      const transition = session.restart();
      roomCompleteDrawn = false;
      resetAndDraw(transition === "none" ? "restarted" : transition, nowUs);
      schedule();
      return;
    }

    const currentMode = session.readView().mode;
    if (currentMode === "room-complete") {
      if (roomCompleteDrawn) {
        const transition = session.advanceRoom();
        if (transition === "room-changed") onRoomChanged?.(session.readView().room.id);
        roomCompleteDrawn = false;
        resetAndDraw(transition, nowUs);
      } else {
        roomCompleteDrawn = true;
        draw();
      }
      schedule();
      return;
    }
    if (currentMode !== "playing") {
      draw();
      schedule();
      return;
    }

    const elapsed = Math.max(0, nowUs - epochUs);
    const dueTotal = Number((BigInt(elapsed) * BigInt(TICK_RATE)) / 1_000_000n);
    let due = dueTotal - stepsInEpoch;
    let interrupted = false;
    while (due > 0) {
      const boundary = stepsInEpoch + 1;
      const transition = session.step(input.commandForStep(boundary));
      stepsInEpoch++;
      due--;
      if (transition !== "none") {
        if (transition === "room-complete") roomCompleteDrawn = true;
        resetAndDraw(transition, nowUs);
        interrupted = true;
        break;
      }
    }
    if (!interrupted) draw();
    schedule();
  };

  const onKey = (event: KeyboardEvent): void => {
    if (!focused) return;
    const normalized: KeyboardEventLike = { code: event.code, type: event.type as "keydown" | "keyup", repeat: event.repeat, timeStamp: event.timeStamp, preventDefault: () => event.preventDefault() };
    const eventUs = Number.isFinite(event.timeStamp) ? Math.round(event.timeStamp * 1000) : clock.nowUs();
    const record = input.captureKey(normalized, eventUs);
    if (record) input.enqueueHostEvent(record);
  };
  const loseFocus = (): void => {
    if (!focused) return;
    focused = false;
    resumeEpochPending = false;
    input.focusLost();
    rebase(clock.nowUs());
  };
  const gainFocus = (): void => {
    if (document.visibilityState === "hidden" || !document.hasFocus() || focused) return;
    focused = true;
    resumeEpochPending = true;
  };
  const onVisibility = (): void => document.visibilityState === "hidden" ? loseFocus() : gainFocus();

  input.setEpoch(epochUs);
  window.addEventListener("keydown", onKey);
  window.addEventListener("keyup", onKey);
  window.addEventListener("blur", loseFocus);
  window.addEventListener("focus", gainFocus);
  document.addEventListener("visibilitychange", onVisibility);
  draw();
  schedule();

  return () => {
    if (disposed) return;
    disposed = true;
    if (frameQueued) cancelAnimationFrame(frameId);
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("keyup", onKey);
    window.removeEventListener("blur", loseFocus);
    window.removeEventListener("focus", gainFocus);
    document.removeEventListener("visibilitychange", onVisibility);
    input.focusLost();
  };
}


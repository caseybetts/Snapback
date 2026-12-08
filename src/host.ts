import { installTouch } from "./touch.js";
import { buildScene, renderFrame } from "./presentation.js";
import type { KeyboardEventLike, KeyboardPort } from "./input.js";
import { TICK_RATE, type SessionPort, type SessionTransition, type SessionView } from "./types.js";
import { formatRoomClock } from "./clock.js";

export interface HostClock { nowUs(): number }
export interface HostProgressPort { save(activeRoomId: string, clearedRoomIds: readonly string[]): void }

/** Connects timestamped browser input to a deterministic 60 Hz simulation. */
export function installHost(
  canvas: HTMLCanvasElement, hud: HTMLElement, session: SessionPort, input: KeyboardPort, clock: HostClock,
  floorArt?: HTMLImageElement, onRoomChanged?: (roomId: string) => void, progressPort?: HostProgressPort,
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
  let animationGeneration = -1;
  let animationElapsedUs = 0;
  let animationLastUs = clock.nowUs();
  let rewindSignal = "";
  let rewindElapsedUs = 0;
  let rewindLastUs = clock.nowUs();
  let gridOpen = false;
  let lastSavedProgress = "";
  let gridSignature = "";
  const touch = installTouch(input, () => clock.nowUs(), () => {
    // A visible touch gesture can establish interaction if window focus has not fired.
    if (!focused && document.visibilityState !== "hidden" && !gridOpen) {
      focused = true;
      resumeEpochPending = true;
    }
  });

  const rebase = (nowUs: number): void => {
    epochUs = Math.trunc(nowUs);
    stepsInEpoch = 0;
    input.setEpoch(epochUs);
  };

  const draw = (progress = 0): void => {
    const current = session.readView();
    const clockDisplay = document.getElementById("room-clock");
    if (clockDisplay) clockDisplay.textContent = formatRoomClock(current.displayTick ?? current.tick);
    const pulse = current.rewindPulse;
    const signal = pulse ? `${pulse.attempt}:${pulse.sequence}` : "";
    if (signal !== rewindSignal) { rewindSignal = signal; rewindElapsedUs = 0; rewindLastUs = clock.nowUs(); }
    const room = current.room;
    canvas.parentElement?.style.setProperty("--room-aspect",
      String((room.bounds.right - room.bounds.left) / (room.bounds.bottom - room.bounds.top)));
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
    let view = current;
    if (view.presentation) {
      const animation = view.presentation;
      const position = { x: animation.from.x + (animation.to.x - animation.from.x) * progress,
        y: animation.from.y + (animation.to.y - animation.from.y) * progress };
      view = { ...view, avatars: view.avatars.map(avatar => avatar.role === "live" ? { ...avatar, position } : avatar) };
    }
    const scene = buildScene(view, { width, height, pixelRatio });
    const pulseProgress = Math.min(1, rewindElapsedUs / 300_000);
    const pulsePeak = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0.08 : 0.18;
    const pulseOpacity = pulseProgress > 0 && pulseProgress < 1
      ? pulsePeak * Math.sin(Math.PI * pulseProgress) ** 2 : 0;
    renderFrame(context, hud, scene, 0, floorArt, pulseOpacity);
    observeProgress(current);
  };

  const resetAndDraw = (kind: SessionTransition, nowUs: number): void => {
    touch.reset();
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
    if (!focused) { animationLastUs = nowUs; rewindLastUs = nowUs; rebase(nowUs); schedule(); return; }

    const view = session.readView();
    const pulse = view.rewindPulse;
    const signal = pulse ? `${pulse.attempt}:${pulse.sequence}` : "";
    if (signal !== rewindSignal) { rewindSignal = signal; rewindElapsedUs = 0; rewindLastUs = nowUs; }
    if (gridOpen) {
      animationLastUs = nowUs; rewindLastUs = nowUs;
      const progress = view.presentation?.generation === animationGeneration
        ? Math.min(1, animationElapsedUs / (view.presentation.durationMs * 1000)) : 0;
      draw(progress); schedule(); return;
    }
    rewindElapsedUs += Math.max(0, nowUs - rewindLastUs);
    rewindLastUs = nowUs;

    // The focus event can precede the first animation frame by an arbitrary
    // amount. Start the resumed epoch at that frame, without discarding input
    // captured since focus returned or bypassing restart priority.
    if (resumeEpochPending) {
      resumeEpochPending = false;
      animationLastUs = nowUs;
      rebase(nowUs);
    }

    if (input.takeRestart()) {
      const transition = session.restart();
      roomCompleteDrawn = false;
      resetAndDraw(transition === "none" ? "restarted" : transition, nowUs);
      schedule();
      return;
    }

    if (view.presentation) {
      const animation = view.presentation;
      if (animationGeneration !== animation.generation) {
        animationGeneration = animation.generation; animationElapsedUs = 0; animationLastUs = nowUs;
        touch.reset();
        input.transition(animation.phase);
      }
      animationElapsedUs += Math.max(0, nowUs - animationLastUs);
      animationLastUs = nowUs;
      const progress = Math.min(1, animationElapsedUs / (animation.durationMs * 1000));
      draw(progress);
      rebase(nowUs);
      if (progress === 1) {
        const transition = session.finishPresentation?.(animation.phase, animation.generation) ?? "none";
        if (transition === "room-changed") onRoomChanged?.(session.readView().room.id);
        touch.reset();
        input.transition(transition); rebase(nowUs);
        draw();
      }
      schedule(); return;
    }
    const currentMode = view.mode;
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
    if (!focused || gridOpen) return;
    const target = event.target as Element | null;
    const editing = !!target?.closest?.("input, select, textarea, [contenteditable='true']");
    const nativeAction = editing || (event.code === "Space" && !!target?.closest?.("button"));
    if (nativeAction && event.type === "keydown") return;
    const normalized: KeyboardEventLike = { code: event.code, type: event.type as "keydown" | "keyup", repeat: event.repeat,
      timeStamp: event.timeStamp, preventDefault: nativeAction ? undefined : () => event.preventDefault() };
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
  const onOrientationChange = (): void => {
    touch.reset();
    const nowUs = Math.trunc(clock.nowUs());
    rebase(nowUs);
  };

  const grid = document.getElementById("levels-dialog") as HTMLDialogElement | null;
  const openLevels = document.getElementById("open-levels");
  const levelButtons = document.getElementById("level-grid");
  const closeLevels = document.getElementById("close-levels");
  const levelsHelp = document.getElementById("levels-help");
  const refreshGrid = (): void => {
    if (!levelButtons) return;
    const current = session.readView();
    if (levelsHelp) levelsHelp.textContent = current.playtestAccess
      ? "Cleared rooms normally unlock the next room. Playtest access lets you open any room."
      : "Clear a room to unlock the next one.";
    levelButtons.replaceChildren();
    const items = current.levelItems ?? [];
    for (const item of items) {
      const button = document.createElement("button");
      const number = item.index + 1;
      const cleared = current.clearedRoomIds?.includes(item.id) ?? false;
      const unlocked = current.unlockedRoomIds?.includes(item.id) ?? number === 1;
      button.type = "button"; button.className = "level-tile";
      button.dataset.locked = String(!unlocked); button.dataset.cleared = String(cleared);
      button.disabled = !unlocked && !current.playtestAccess;
      button.textContent = `${number}. ${item.title} · ${cleared ? "Cleared" : unlocked ? "Unlocked" : "Locked"}`;
      button.setAttribute("aria-label", `Level ${number}: ${item.title}, ${cleared ? "cleared" : unlocked ? "unlocked" : "locked"}`);
      button.addEventListener("click", () => {
        const transition = session.selectRoom?.(item.id) ?? "none";
        if (transition !== "none") {
          onRoomChanged?.(session.readView().room.id);
          closeGrid(); draw();
        }
      });
      levelButtons.append(button);
    }
  };
  const closeGrid = (): void => {
    if (!gridOpen) return;
    gridOpen = false;
    if (grid?.open) grid.close();
    const nowUs = clock.nowUs();
    touch.reset(); input.focusLost(); rebase(nowUs); animationLastUs = nowUs; rewindLastUs = nowUs;
    openLevels?.focus();
  };
  const showGrid = (): void => {
    if (gridOpen) return;
    gridOpen = true; gridSignature = JSON.stringify([session.readView().levelItems, session.readView().clearedRoomIds,
      session.readView().unlockedRoomIds, session.readView().room.id]); touch.reset(); input.focusLost(); refreshGrid();
    if (grid && !grid.open) grid.showModal();
    else grid?.setAttribute("open", "");
  };
  const observeProgress = (current: SessionView): void => {
    const signature = JSON.stringify([current.room.id, current.clearedRoomIds ?? []]);
    if (signature !== lastSavedProgress) {
      lastSavedProgress = signature;
      progressPort?.save(current.room.id, current.clearedRoomIds ?? []);
    }
    const state = JSON.stringify([current.levelItems, current.clearedRoomIds, current.unlockedRoomIds, current.room.id]);
    if (gridOpen && state !== gridSignature) { gridSignature = state; refreshGrid(); }
  };
  openLevels?.addEventListener("click", showGrid);
  closeLevels?.addEventListener("click", closeGrid);
  const cancelGrid = (event: Event): void => { event.preventDefault(); closeGrid(); };
  const onGridClosed = (): void => { if (gridOpen) closeGrid(); };
  grid?.addEventListener("cancel", cancelGrid);
  grid?.addEventListener("close", onGridClosed);

  input.setEpoch(epochUs);
  window.addEventListener("keydown", onKey);
  window.addEventListener("keyup", onKey);
  window.addEventListener("blur", loseFocus);
  window.addEventListener("focus", gainFocus);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("orientationchange", onOrientationChange);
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
    window.removeEventListener("orientationchange", onOrientationChange);
    openLevels?.removeEventListener("click", showGrid);
    closeLevels?.removeEventListener("click", closeGrid);
    grid?.removeEventListener("cancel", cancelGrid);
    grid?.removeEventListener("close", onGridClosed);
    touch.dispose();
    input.focusLost();
  };
}


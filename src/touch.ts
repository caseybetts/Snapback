import type { Direction } from "./types.js";
import type { KeyboardPort } from "./input.js";

export function installTouch(input: KeyboardPort, nowUs: () => number, onTouchStart?: () => void): { reset(): void; dispose(): void } {
  const joystick = document.getElementById("joystick");
  const action = document.getElementById("touch-interact");
  const restart = document.getElementById("touch-restart");
  if (!joystick || !action || !restart) return { reset() {}, dispose() {} };
  const owners = new Map<HTMLElement, number>();
  const disposers: (() => void)[] = [];
  const send = (code: string, down: boolean) => {
    const record = input.captureKey({ code, type: down ? "keydown" : "keyup" }, nowUs());
    if (record) input.enqueueHostEvent(record);
  };
  const move = (event: PointerEvent) => {
    if (owners.get(joystick) !== event.pointerId) return;
    const rect = joystick.getBoundingClientRect();
    const x = event.clientX - rect.left - rect.width / 2;
    const y = event.clientY - rect.top - rect.height / 2;
    const radius = Math.min(rect.width, rect.height) / 2;
    const directions: Direction[] = ["east", "south-east", "south", "south-west", "west", "north-west", "north", "north-east"];
    const sector = (Math.floor(Math.atan2(y, x) / (Math.PI / 4) + 0.5) + 8) % 8;
    const direction = Math.hypot(x, y) < radius * .2 ? "idle" : directions[sector]!;
    input.setTouchDirection?.(direction, nowUs());
    const factor = Math.min(1, radius * .55 / Math.max(1, Math.hypot(x, y)));
    joystick.style.setProperty("--stick-x", x * factor + "px");
    joystick.style.setProperty("--stick-y", y * factor + "px");
  };
  const release = (element: HTMLElement, pointerId: number) => {
    if (owners.get(element) !== pointerId) return;
    owners.delete(element);
    if (element === joystick) {
      input.setTouchDirection?.("idle", nowUs());
      joystick.style.setProperty("--stick-x", "0px");
      joystick.style.setProperty("--stick-y", "0px");
    } else send(element === action ? "TouchAction" : "TouchRestart", false);
    try {
      if (element.hasPointerCapture(pointerId)) element.releasePointerCapture(pointerId);
    } catch {
      // The browser may end the pointer before lifecycle cleanup runs.
    }
  };
  const clear = () => {
    for (const [element, pointerId] of owners) release(element, pointerId);
  };
  const endPointer = (event: PointerEvent) => {
    for (const [element, pointerId] of owners) if (pointerId === event.pointerId) release(element, pointerId);
  };
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", endPointer);
  document.addEventListener("pointercancel", endPointer);
  for (const element of [joystick, action, restart]) {
    const down = (event: PointerEvent) => {
      if (owners.has(element)) return;
      event.preventDefault();
      onTouchStart?.();
      owners.set(element, event.pointerId);
      // The document listeners also observe events if capture is unavailable.
      try { element.setPointerCapture(event.pointerId); } catch {}
      if (element === joystick) move(event); else send(element === action ? "TouchAction" : "TouchRestart", true);
    };
    const listen = (name: string, handler: (event: PointerEvent) => void) => {
      element.addEventListener(name, handler as EventListener);
      disposers.push(() => element.removeEventListener(name, handler as EventListener));
    };
    listen("pointerdown", down);
    listen("lostpointercapture", event => release(element, event.pointerId));
  }
  window.addEventListener("blur", clear);
  const onVisibility = () => { if (document.visibilityState === "hidden") clear(); };
  document.addEventListener("visibilitychange", onVisibility);
  return { reset: clear, dispose() {
    clear(); disposers.forEach(dispose => dispose()); window.removeEventListener("blur", clear);
    document.removeEventListener("visibilitychange", onVisibility);
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", endPointer);
    document.removeEventListener("pointercancel", endPointer);
  } };
}

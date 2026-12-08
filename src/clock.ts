import { TICK_RATE, type Tick } from "./types.js";

/** Formats signed simulation ticks as a room clock (minutes:seconds). */
export function formatRoomClock(tick: Tick, rateHz = TICK_RATE): string {
  const signed = BigInt(tick);
  const rate = BigInt(rateHz);
  if (rate <= 0n) throw new RangeError("Clock rate must be positive.");
  const magnitude = signed < 0n ? -signed : signed;
  const seconds = signed < 0n
    ? (magnitude + rate - 1n) / rate
    : magnitude / rate;
  const minutesPart = seconds / 60n;
  const secondsPart = seconds % 60n;
  const value = `${String(minutesPart).padStart(2, "0")}:${String(secondsPart).padStart(2, "0")}`;
  return signed < 0n ? `-${value}` : value;
}

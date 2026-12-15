// The system clock.
import type { Clock } from "../ports.ts";

export const systemClock: Clock = { now: () => new Date().toISOString() };

// Run events kept in memory, with the lines the real adapter would print.
import { eventLine, type RunEvent } from "../domain/events.ts";
import type { RunEvents } from "../ports.ts";

export type FakeRunEvents = Readonly<{
  events: RunEvents;
  emitted: () => readonly RunEvent[];
  lines: () => readonly string[];
}>;

export function createFakeRunEvents(): FakeRunEvents {
  const emitted: RunEvent[] = [];
  return {
    events: {
      emit: async (event) => {
        emitted.push(event);
      },
    },
    emitted: () => [...emitted],
    lines: () => emitted.map((e) => eventLine(e).slice(0, -1)),
  };
}

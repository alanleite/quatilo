// The contract every RunEvents passes: standard output and the fake.
import { describe, expect, test } from "bun:test";
import { type RunEvent, runEvent } from "../domain/events.ts";

export type RunEventsHarness = Readonly<{
  /**
   * Emits the events through a fresh RunEvents, all at once when
   * `concurrent`, and returns the lines that came out.
   */
  emitAll: (
    events: readonly RunEvent[],
    concurrent: boolean,
  ) => Promise<readonly string[]>;
}>;

const run = { runId: "run-7f3a", attempt: 2 };

const sample = (count: number): readonly RunEvent[] =>
  Array.from({ length: count }, (_, i) =>
    runEvent(
      {
        id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
        time: new Date(Date.UTC(2026, 11, 5, 12, 0, i)).toISOString(),
        run,
      },
      i % 3 === 0
        ? { type: "run.place-taken", place: i }
        : i % 3 === 1
          ? {
              type: "run.folder-left",
              folder: `/runs/run-7f3a-2 "quoted"\nline ${i}`,
            }
          : { type: "run.finished", outcome: "failed", diagnostic: "timeout" },
    ),
  );

export function runEventsSuite(name: string, setup: () => RunEventsHarness) {
  describe(`run events contract: ${name}`, () => {
    test("each event comes out once, in order, as one JSON line", async () => {
      const events = sample(12);
      const lines = await setup().emitAll(events, false);
      expect(lines.length).toBe(events.length);
      expect(lines.map((l) => JSON.parse(l))).toEqual([...events]);
    });

    test("events emitted at once keep their order", async () => {
      const events = sample(50);
      const lines = await setup().emitAll(events, true);
      expect(lines.map((l) => JSON.parse(l))).toEqual([...events]);
    });

    test("nothing comes out before an event is emitted", async () => {
      expect(await setup().emitAll([], false)).toEqual([]);
    });
  });
}

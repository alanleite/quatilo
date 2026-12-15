import { describe, expect, test } from "bun:test";
import type { ArtifactEvents } from "../ports.ts";

type Harness<Tx> = Readonly<{
  events: ArtifactEvents<Tx>;
  transaction: <T>(
    work: (tx: Tx) => Promise<Readonly<{ commit: boolean; result: T }>>,
  ) => Promise<T>;
}>;

export function artifactEventsContract<Tx>(
  name: string,
  setup: () => Promise<Harness<Tx>>,
) {
  describe(`ArtifactEvents contract: ${name}`, () => {
    test("finds only an unambiguous earlier execution for the artifact and work item", async () => {
      const h = await setup();
      await h.transaction(async (tx) => {
        await h.events.save(tx, {
          position: "1",
          artifact: "a",
          type: "execution-step.started",
          workItem: "w",
          executionRun: "run",
        });
        await h.events.save(tx, {
          position: "2",
          artifact: "b",
          type: "execution-step.started",
          workItem: "w",
          executionRun: "other",
        });
        expect(await h.events.executionForWork(tx, "a", "w", "2")).toBe("run");
        expect(await h.events.executionForWork(tx, "a", "w", "1")).toBeNull();
        await h.events.save(tx, {
          position: "3",
          artifact: "a",
          type: "execution-step.started",
          workItem: "w",
          executionRun: "other",
        });
        expect(await h.events.executionForWork(tx, "a", "w", "4")).toBeNull();
        return { commit: true, result: null };
      });
    });
    test("reads only the requested artifact after the position, ordered, and rolls back", async () => {
      const h = await setup();
      const event = (position: string, artifact: string) => ({
        position,
        artifact,
        type: "step.finished",
      });
      await h.transaction(async (tx) => {
        await h.events.save(tx, event("3", "a"));
        await h.events.save(tx, event("1", "a"));
        await h.events.save(tx, event("2", "b"));
        return { commit: true, result: null };
      });
      await h.transaction(async (tx) => {
        await h.events.save(tx, event("4", "a"));
        return { commit: false, result: null };
      });
      expect(await h.events.after("a", "0")).toEqual([
        event("1", "a"),
        event("3", "a"),
      ]);
      expect(await h.events.after("a", "1")).toEqual([event("3", "a")]);
      expect(await h.events.after("b", "0")).toEqual([event("2", "b")]);
    });
  });
}

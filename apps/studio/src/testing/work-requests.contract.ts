// The contract every WorkRequests passes: the fake and the work queue's
// adapter. An enqueued round keeps its attempt limit, and only commits with
// its transaction.
import { describe, expect, test } from "bun:test";
import { startFlowRun } from "../domain/decisions.ts";
import { isRefusal } from "../domain/errors.ts";
import type { WorkRequests } from "../ports.ts";
import { context, flowOf, ideaYaml } from "./fixtures.ts";

export type WorkRequestsHarness<Tx> = Readonly<{
  work: WorkRequests<Tx>;
  transaction: <T>(
    work: (tx: Tx) => Promise<Readonly<{ commit: boolean; result: T }>>,
  ) => Promise<T>;
  /** Every committed item: its id, type and attempt limit. */
  enqueued: () => Promise<
    readonly Readonly<{
      id: string;
      type: string;
      attemptLimit: number | null;
    }>[]
  >;
}>;

/** A round's work item, from a flow whose first step has a start skill. */
function roundEvent() {
  const flow = flowOf({ ...ideaYaml, steps: [ideaYaml.steps[1]] });
  const started = startFlowRun(
    { artifact: null, flow, person: "ana" },
    context(),
  );
  if (isRefusal(started)) throw new Error(started.message);
  return started.work[0]?.event as Readonly<Record<string, unknown>>;
}

export function workRequestsContract<Tx>(
  name: string,
  setup: () => Promise<WorkRequestsHarness<Tx>>,
) {
  describe(`WorkRequests contract: ${name}`, () => {
    test("an enqueued round commits with its transaction and its limit", async () => {
      const h = await setup();
      const event = roundEvent();
      await h.transaction(async (tx) => {
        await h.work.enqueue(tx, event, 2);
        return { commit: true, result: null };
      });
      expect(await h.enqueued()).toEqual([
        { id: event.id as string, type: "session.run", attemptLimit: 2 },
      ]);
    });

    test("a rolled back transaction enqueues nothing", async () => {
      const h = await setup();
      await h.transaction(async (tx) => {
        await h.work.enqueue(tx, roundEvent(), 3);
        return { commit: false, result: null };
      });
      expect(await h.enqueued()).toEqual([]);
    });

    test("an event the contract refuses is a defect", async () => {
      const h = await setup();
      const bad = { ...roundEvent(), payload: {} };
      await expect(
        h.transaction(async (tx) => {
          await h.work.enqueue(tx, bad, 3);
          return { commit: true, result: null };
        }),
      ).rejects.toThrow();
      expect(await h.enqueued()).toEqual([]);
    });
  });
}

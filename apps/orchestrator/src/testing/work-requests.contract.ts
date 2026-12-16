// The contract every WorkRequests passes: the fake and the work queue's
// adapter. A session step's work item commits with its transaction.
import { describe, expect, test } from "bun:test";
import { andThen, dispatch } from "../domain/decisions.ts";
import type { WorkRequests } from "../ports.ts";
import { context, hashOf, started } from "./fixtures.ts";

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

function stepEvent(artifact: string) {
  const d = andThen(started(artifact), (r) =>
    dispatch(
      r,
      {
        approval: {
          versions: [
            {
              name: "change-plan",
              flow: "change",
              step: "plan",
              flowRun: "fr-change",
              version: 1,
              files: [{ path: "fields.json", hash: hashOf(3) }],
            },
          ],
        },
        setup: [],
        models: {
          model: "openrouter/vendor/model-a",
          fallback: { model: "openrouter/vendor/fallback" },
        },
      },
      context(),
      null,
    ),
  );
  const event = d.work[0];
  if (event === undefined) throw new Error("no work");
  return event;
}

export function workRequestsContract<Tx>(
  name: string,
  setup: () => Promise<WorkRequestsHarness<Tx>>,
) {
  describe(`WorkRequests contract: ${name}`, () => {
    test("a session step's work item commits with its transaction, with the Runner's limit", async () => {
      const h = await setup();
      const event = stepEvent("art-work-1");
      await h.transaction(async (tx) => {
        await h.work.enqueue(tx, event);
        return { commit: true, result: null };
      });
      expect(await h.enqueued()).toEqual([
        { id: event.id as string, type: "session.run", attemptLimit: null },
      ]);
    });

    test("a rolled back transaction enqueues nothing", async () => {
      const h = await setup();
      await h.transaction(async (tx) => {
        await h.work.enqueue(tx, stepEvent("art-work-2"));
        return { commit: false, result: null };
      });
      expect(await h.enqueued()).toEqual([]);
    });

    test("an event the contract refuses is a defect", async () => {
      const h = await setup();
      await expect(
        h.transaction(async (tx) => {
          await h.work.enqueue(tx, { ...stepEvent("art-work-3"), payload: {} });
          return { commit: true, result: null };
        }),
      ).rejects.toThrow();
      expect(await h.enqueued()).toEqual([]);
    });
  });
}

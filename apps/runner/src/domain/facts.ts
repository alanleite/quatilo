// The Runner's facts about a work item (spec 005, FR-015, FR-016, FR-018;
// data-model.md, Runner facts): a run event as a fact, and the fact that
// ends an attempt. Each cites the work item and its flow run.
import type { RunEvent } from "./events.ts";
import { actorOf, type RunnerIdentity } from "./identity.ts";
import type { RunResult } from "./result.ts";

/** The work item a run came from, as its facts cite it. */
export type ItemRef = Readonly<{ id: string; flowRun: string }>;

const envelope = (
  header: Readonly<{ id: string; time: string; type: string }>,
  item: ItemRef,
  recorder: string,
) => ({
  id: header.id,
  type: header.type,
  version: 1,
  time: header.time,
  producer: "runner",
  actor: actorOf(recorder),
  flowRun: item.flowRun,
  causedBy: item.id,
});

/**
 * A run event as a fact in the written form, recorded by the Runner named
 * `recorder`; `run.kept` has no fact and gives null.
 */
export function runEventFact(
  event: RunEvent,
  item: ItemRef,
  recorder: string,
): Readonly<Record<string, unknown>> | null {
  if (event.type === "run.kept") return null;
  const { id, time, type, ...payload } = event;
  return { ...envelope({ id, time, type }, item, recorder), payload };
}

export type AttemptEnded = Readonly<{
  id: string;
  time: string;
  item: ItemRef;
  /** The name of the Runner that records the fact, its actor. */
  recorder: string;
  attempt: number;
  /** The Runner that held the ended attempt; null when the queue does not know it. */
  holder: RunnerIdentity | null;
  ending: "result" | "lease-expired";
  result: RunResult | null;
  itemState: "waiting" | "completed" | "given-up";
  attempts:
    | readonly Readonly<{
        attempt: number;
        ending: "completed" | "failed" | "lease-expired";
        diagnostic: string | null;
        holder: RunnerIdentity | null;
      }>[]
    | null;
}>;

const withHolder = (holder: RunnerIdentity | null) =>
  holder === null
    ? {}
    : { holder: { name: holder.name, instance: holder.instance } };

/** The fact written in the transaction that ends an attempt. */
export function attemptEndedFact(
  ended: AttemptEnded,
): Readonly<Record<string, unknown>> {
  return {
    ...envelope(
      { id: ended.id, time: ended.time, type: "run.attempt-ended" },
      ended.item,
      ended.recorder,
    ),
    payload: {
      runId: ended.item.id,
      attempt: ended.attempt,
      ending: ended.ending,
      result: ended.result,
      item: ended.itemState,
      ...withHolder(ended.holder),
      attempts:
        ended.attempts?.map(({ holder, ...rest }) => ({
          ...rest,
          ...withHolder(holder),
        })) ?? null,
    },
  };
}

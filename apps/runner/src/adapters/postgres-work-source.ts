// The work source on the PostgreSQL queue (spec 005, FR-005 to FR-016;
// research R5). It claims `session.run` items with `@quatilo/work-queue`,
// waking on its notification and polling every `pollMs`; it records every
// attempt that ends as a `run.attempt-ended` fact in the same transaction as
// the queue's change, item lock first and fact write lock after (FR-013),
// giving the item up at once when the domain says not to retry;
// and it retries a finish whose answer was lost with the same attempt, which
// the queue answers with `already` once it was stored (FR-009).
import { readEvent } from "@quatilo/contracts";
import {
  type FactStore,
  isFactWriteRefused,
  writeFacts,
} from "@quatilo/fact-log";
import {
  type AttemptEnd,
  claimWork,
  type ExpiredAttempt,
  finishWork,
  renewWork,
  type WorkStore,
} from "@quatilo/work-queue";
import { attemptEndedFact, type ItemRef } from "../domain/facts.ts";
import {
  claimerOf,
  holderOf,
  type RunnerIdentity,
} from "../domain/identity.ts";
import type { ResultWrite, WorkClaim } from "../domain/observed.ts";
import { retries } from "../domain/outcome.ts";
import type { RunResult } from "../domain/result.ts";
import type { Clock, Ids, WorkSource } from "../ports.ts";

const types = ["session.run"];

const reasonOf = (error: unknown): string => {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string" ? message : String(error);
};

export function createPostgresWorkSource<Tx>(
  input: Readonly<{
    work: WorkStore<Tx>;
    facts: FactStore<Tx>;
    /** This Runner: the claimer of every attempt it claims and the actor of its facts. */
    identity: RunnerIdentity;
    clock: Clock;
    ids: Ids;
    leaseMs: number;
    attemptLimit: number;
    pollMs: number;
    report: (message: string) => void;
  }>,
): WorkSource {
  const { work, facts, clock, ids, identity } = input;
  const holdersOf = (attempts: readonly AttemptEnd[] | null) =>
    attempts?.map(({ claimedBy, ...rest }) => ({
      ...rest,
      holder: holderOf(claimedBy),
    })) ?? null;
  /** The latest local deadline of each claim's lease, to bound a finish's retries. */
  const deadlines = new WeakMap<WorkClaim, number>();
  let wake: (() => void) | null = null;
  let listening: Promise<unknown> | null = null;

  const record = async (tx: Tx, events: readonly unknown[]) => {
    const written = await writeFacts(facts, tx, events);
    if (isFactWriteRefused(written))
      throw new Error(
        `a Runner fact was refused: ${JSON.stringify(written.refusal)}`,
      );
  };

  const itemOf = (event: Readonly<Record<string, unknown>>): ItemRef => ({
    id: event.id as string,
    flowRun: (event.flowRun as string | undefined) ?? "",
  });

  const expiredFact = (expired: ExpiredAttempt) =>
    attemptEndedFact({
      id: ids.next(),
      time: clock.now().iso,
      item: itemOf(expired.event),
      recorder: identity.name,
      attempt: expired.attempt,
      holder: holderOf(expired.claimedBy),
      ending: "lease-expired",
      result: null,
      itemState: expired.item,
      attempts: holdersOf(expired.attempts),
    });

  const sleep = (ms: number, cancel: AbortSignal) =>
    new Promise<void>((resolve) => {
      if (cancel.aborted) return resolve();
      const timer = setTimeout(done, ms);
      function done() {
        clearTimeout(timer);
        cancel.removeEventListener("abort", done);
        if (wake === done) wake = null;
        resolve();
      }
      wake = done;
      cancel.addEventListener("abort", done, { once: true });
    });

  const listen = () => {
    listening ??= work
      .listen(() => wake?.())
      .catch((error) => {
        listening = null;
        input.report(`cannot listen for work: ${reasonOf(error)}`);
      });
    return listening;
  };

  return {
    async next(cancel) {
      await listen();
      for (;;) {
        if (cancel.aborted) return "cancelled";
        const startedAt = clock.now().epochMs;
        let claim: Awaited<ReturnType<typeof claimWork>> | null = null;
        try {
          claim = await work.transaction(async (tx) => {
            const c = await claimWork(work, tx, {
              types,
              leaseMs: input.leaseMs,
              attemptLimit: input.attemptLimit,
              claimer: claimerOf(identity),
            });
            if (c.expired.length > 0)
              await record(tx, c.expired.map(expiredFact));
            return { commit: true, result: c };
          });
        } catch (error) {
          input.report(`claiming work failed: ${reasonOf(error)}`);
        }
        const claimed = claim?.claimed ?? null;
        if (claimed !== null) {
          const read = readEvent(claimed.event);
          const event = claimed.event as Record<string, unknown>;
          const result: WorkClaim = {
            step: read.ok
              ? {
                  kind: "read",
                  raw: {
                    runId: claimed.id,
                    attempt: claimed.attempt,
                    ...(read.event.payload as Record<string, unknown>),
                  },
                }
              : {
                  kind: "unreadable",
                  reason: `the work item is refused by its contract: ${read.refusal.category} ${JSON.stringify(read.refusal.issues)}`,
                },
            item: {
              id: claimed.id,
              attempt: claimed.attempt,
              flowRun: (event.flowRun as string | undefined) ?? null,
            },
            lease: { startedAt, leftMs: claimed.leftMs },
          };
          deadlines.set(result, startedAt + claimed.leftMs);
          return result;
        }
        await sleep(input.pollMs, cancel);
      }
    },

    async renew(claim) {
      if (claim.item === null) return { kind: "renewed", leftMs: null };
      const { id, attempt } = claim.item;
      const startedAt = clock.now().epochMs;
      try {
        const renewal = await work.transaction(async (tx) => ({
          commit: true,
          result: await renewWork(work, tx, {
            id,
            attempt,
            leaseMs: input.leaseMs,
          }),
        }));
        if (renewal.kind === "refused") return renewal;
        deadlines.set(claim, startedAt + renewal.leftMs);
        return { kind: "renewed", leftMs: renewal.leftMs };
      } catch (error) {
        return { kind: "failed", reason: reasonOf(error) };
      }
    },

    async finish(claim, result: RunResult) {
      if (claim.item === null)
        return { kind: "failed", reason: "a local step has no work item" };
      const { id, attempt, flowRun } = claim.item;
      const deadline = deadlines.get(claim) ?? clock.now().epochMs;
      for (;;) {
        try {
          return await work.transaction<ResultWrite>(async (tx) => {
            const finished = await finishWork(work, tx, {
              id,
              attempt,
              outcome: result.outcome === "succeeded" ? "succeeded" : "failed",
              diagnostic: result.diagnostic,
              retry: retries(result.diagnostic),
              attemptLimit: input.attemptLimit,
            });
            if (finished.kind === "refused")
              return { commit: false, result: { kind: "refused" } };
            if (finished.kind === "already")
              return { commit: false, result: { kind: "already" } };
            await record(tx, [
              attemptEndedFact({
                id: ids.next(),
                time: clock.now().iso,
                item: { id, flowRun: flowRun ?? "" },
                recorder: identity.name,
                attempt,
                holder: identity,
                ending: "result",
                result,
                itemState: finished.item,
                attempts: holdersOf(finished.attempts),
              }),
            ]);
            return { commit: true, result: { kind: "written" } };
          });
        } catch (error) {
          const reason = reasonOf(error);
          if (!work.isConnectionLost(error) || clock.now().epochMs >= deadline)
            return { kind: "failed", reason };
          input.report(
            `finishing ${id} attempt ${attempt} failed, retrying: ${reason}`,
          );
          // Its own timer: the wake-up belongs to a waiting `next`.
          await clock.sleep(input.pollMs, new AbortController().signal);
        }
      }
    },
  };
}

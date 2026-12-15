// Step requests and their results in memory. Steps are claimed in order; a
// claim with an item has a lease the test controls through `renewals`.
import type { Renewal, StepRead, WorkClaim } from "../domain/observed.ts";
import type { RunResult } from "../domain/result.ts";
import type { WorkSource } from "../ports.ts";

export type FakeWorkSourceInput = Readonly<{
  /** The step file's text; null when it cannot be read. One step, as `run-step` reads it. */
  step?: string | null;
  /** Steps from a queue, each claimed once in order, with an item and a lease. */
  steps?: readonly (string | null)[];
  /** The result file's text already there, if any. */
  existingResult?: string;
  /** Writing the result fails, as on a full disk. */
  failWrite?: boolean;
  /** The lease left at each claim, in milliseconds; 120 000 by default. */
  leaseMs?: number;
  /** The clock the claims read before claiming. */
  now?: () => number;
}>;

export type FakeWorkSource = Readonly<{
  source: WorkSource;
  /** The result file's text, or null when there is none. */
  resultText: () => string | null;
  results: () => readonly RunResult[];
  /** Every claim given, in order. */
  claims: () => readonly WorkClaim[];
  /** How many renewals were asked. */
  renewCalls: () => number;
  /** The answer to the next renewals, in order; then `renewed`. */
  scriptRenewals: (answers: readonly Renewal[]) => void;
  /** Adds a step to claim, waking a waiting `next`. */
  add: (step: string | null) => void;
}>;

const parse = (text: string | null): StepRead => {
  if (text === null)
    return { kind: "unreadable", reason: "the step cannot be read" };
  try {
    return { kind: "read", raw: JSON.parse(text) as unknown };
  } catch {
    return { kind: "unreadable", reason: "the step is not JSON" };
  }
};

export function createFakeWorkSource(
  input: FakeWorkSourceInput,
): FakeWorkSource {
  let text: string | null = input.existingResult ?? null;
  const written: RunResult[] = [];
  const finished = new Set<WorkClaim>();
  const given: WorkClaim[] = [];
  const queued: (string | null)[] = [...(input.steps ?? [])];
  const renewals: Renewal[] = [];
  let wake: (() => void) | null = null;
  let renewCalls = 0;
  let items = 0;
  const local = input.steps === undefined;

  const claim = (step: string | null): WorkClaim => {
    if (local) return { step: parse(step), item: null, lease: null };
    items += 1;
    return {
      step: parse(step),
      item: { id: `item-${items}`, attempt: 1, flowRun: "flow-run-7" },
      lease: {
        startedAt: input.now?.() ?? 0,
        leftMs: input.leaseMs ?? 120_000,
      },
    };
  };

  return {
    source: {
      next: async (cancel) => {
        if (local) {
          const c = claim(input.step ?? null);
          given.push(c);
          return c;
        }
        for (;;) {
          if (cancel.aborted) return "cancelled";
          const step = queued.shift();
          if (step !== undefined) {
            const c = claim(step);
            given.push(c);
            return c;
          }
          await new Promise<void>((resolve) => {
            wake = resolve;
            cancel.addEventListener("abort", () => resolve(), { once: true });
          });
          wake = null;
        }
      },
      renew: async () => {
        renewCalls += 1;
        return (
          renewals.shift() ?? {
            kind: "renewed",
            leftMs: local ? null : (input.leaseMs ?? 120_000),
          }
        );
      },
      finish: async (c, result) => {
        if (local && text !== null) return { kind: "exists" };
        if (finished.has(c)) return { kind: "already" };
        if (input.failWrite === true)
          return { kind: "failed", reason: "the result cannot be written" };
        finished.add(c);
        text = `${JSON.stringify(result, null, 2)}\n`;
        written.push(result);
        return { kind: "written" };
      },
    },
    resultText: () => text,
    results: () => [...written],
    claims: () => [...given],
    renewCalls: () => renewCalls,
    scriptRenewals: (answers) => {
      renewals.push(...answers);
    },
    add: (step) => {
      queued.push(step);
      wake?.();
    },
  };
}

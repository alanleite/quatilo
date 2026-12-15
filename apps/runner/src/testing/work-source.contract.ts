// The contract every WorkSource passes: the local files, the PostgreSQL
// queue and the fake.
import { describe, expect, test } from "bun:test";
import type { RunResult } from "../domain/result.ts";
import type { WorkSource } from "../ports.ts";

export type WorkSourceHarness = Readonly<{
  source: WorkSource;
  /** The results recorded, in order. */
  results: () => Promise<readonly unknown[]>;
}>;

export type WorkSourceSetup = (
  input: Readonly<{
    /**
     * One step to claim, as a step request without `runId` and `attempt`;
     * null for a step that cannot be read.
     */
    step: Readonly<Record<string, unknown>> | null;
  }>,
) => Promise<WorkSourceHarness>;

/** A step request's own part, without `runId` and `attempt`. */
export const sampleStep = (): Readonly<Record<string, unknown>> => ({
  session: {
    instructions: "Write the first version of the spec.",
    skill: "write-spec",
    model: "opencode-go/model-a",
    contextLimit: 200000,
    timeoutSeconds: 1800,
  },
  versions: [],
  input: { comment: "Keep the first release small." },
});

const resultOf = (runId: string, attempt: number): RunResult => ({
  runId,
  attempt,
  outcome: "failed",
  diagnostic: "timeout",
  output: null,
  usage: { inputTokens: 10, outputTokens: 2 },
  evidence: null,
  durationMs: 1200,
});

const never = () => new AbortController().signal;

export function workSourceSuite(name: string, setup: WorkSourceSetup) {
  describe(`work source contract: ${name}`, () => {
    test("gives the step as JSON, with its session, versions and input", async () => {
      const step = sampleStep();
      const h = await setup({ step });
      const claim = await h.source.next(never());
      if (claim === "cancelled") throw new Error("cancelled");
      expect(claim.step.kind).toBe("read");
      if (claim.step.kind === "read")
        expect(claim.step.raw).toMatchObject(step);
    });

    test("a step that cannot be read is reported", async () => {
      const h = await setup({ step: null });
      const claim = await h.source.next(never());
      if (claim === "cancelled") throw new Error("cancelled");
      expect(claim.step.kind).toBe("unreadable");
    });

    test("the claim renews, and records its result once", async () => {
      const h = await setup({ step: sampleStep() });
      const claim = await h.source.next(never());
      if (claim === "cancelled") throw new Error("cancelled");
      expect((await h.source.renew(claim)).kind).toBe("renewed");
      const raw = claim.step.kind === "read" ? claim.step.raw : {};
      const { runId = "run-7f3a", attempt = 1 } = raw as {
        runId?: string;
        attempt?: number;
      };
      const first = resultOf(runId, attempt);
      expect(await h.source.finish(claim, first)).toEqual({ kind: "written" });
      expect(await h.results()).toEqual([first]);
      const again = await h.source.finish(claim, {
        ...first,
        durationMs: 99,
      });
      expect(again.kind).not.toBe("written");
      expect(await h.results()).toEqual([first]);
    });
  });
}

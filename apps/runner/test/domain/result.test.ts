import { describe, expect, test } from "bun:test";
import { stepResultSchema } from "@quatilo/contracts";
import type { Decision } from "../../src/domain/outcome.ts";
import { buildResult, type RunOutput } from "../../src/domain/result.ts";

const run = { runId: "run-7f3a", attempt: 1 };
const output: RunOutput = {
  files: [{ path: "spec.md", hash: `sha256:${"c".repeat(64)}`, size: 5120 }],
};
const usage = { inputTokens: 48210, outputTokens: 6034 };
const evidenceHash = `sha256:${"7".repeat(64)}`;

describe("buildResult", () => {
  test("the page's succeeded result", () => {
    expect(
      buildResult({
        run,
        decision: { outcome: "succeeded", diagnostic: null },
        output,
        usage,
        evidenceHash,
        durationMs: 412000,
        ran: null,
      }),
    ).toEqual({
      runId: "run-7f3a",
      attempt: 1,
      outcome: "succeeded",
      diagnostic: null,
      output,
      usage,
      evidence: { messages: evidenceHash },
      durationMs: 412000,
      ran: null,
    });
  });

  test.each([
    { outcome: "failed", diagnostic: "timeout" },
    { outcome: "interrupted", diagnostic: "cancelled" },
    { outcome: "lost", diagnostic: "container-not-removed" },
  ] as Decision[])(
    "no output on $outcome, usage and evidence kept",
    (decision) => {
      const result = buildResult({
        run,
        decision,
        output,
        usage,
        evidenceHash,
        durationMs: 1804210,
        ran: null,
      });
      expect(result.output).toBeNull();
      expect(result.outcome).toBe(decision.outcome);
      expect(result.diagnostic).toBe(decision.diagnostic);
      expect(result.usage).toEqual(usage);
      expect(result.evidence).toEqual({ messages: evidenceHash });
    },
  );

  test("evidence and usage null when nothing was read", () => {
    const result = buildResult({
      run,
      decision: { outcome: "failed", diagnostic: "out-of-memory" },
      output: null,
      usage: null,
      evidenceHash: null,
      durationMs: 10,
      ran: null,
    });
    expect(result.evidence).toBeNull();
    expect(result.usage).toBeNull();
  });

  test("a code report is kept only on succeeded (spec 015)", () => {
    const code = {
      branch: "quatilo/a",
      repositories: [
        {
          service: "web",
          startCommit: "a".repeat(40),
          endCommit: "b".repeat(40),
          pushed: true,
          pullRequest: { number: 1, url: "u" },
        },
      ],
    };
    const ok = buildResult({
      run,
      decision: { outcome: "succeeded", diagnostic: null },
      output,
      usage,
      evidenceHash,
      durationMs: 1,
      ran: null,
      code,
    });
    expect(ok.code).toEqual(code);
    expect(stepResultSchema.safeParse(ok).success).toBe(true);
    const failed = buildResult({
      run,
      decision: { outcome: "failed", diagnostic: "branch-moved" },
      output,
      usage,
      evidenceHash,
      durationMs: 1,
      ran: null,
      code,
    });
    expect("code" in failed).toBe(false);
    expect(stepResultSchema.safeParse(failed).success).toBe(true);
  });

  test("every result it builds passes the shared contract", () => {
    for (const decision of [
      { outcome: "succeeded", diagnostic: null },
      { outcome: "failed", diagnostic: "runner-failed" },
      { outcome: "interrupted", diagnostic: "cancelled" },
      { outcome: "lost", diagnostic: "prompt-unconfirmed" },
    ] as Decision[])
      expect(
        stepResultSchema.safeParse(
          buildResult({
            run,
            decision,
            output,
            usage: null,
            evidenceHash: null,
            durationMs: 5,
            ran: null,
          }),
        ).success,
      ).toBe(true);
  });

  test("the duration is whole milliseconds, never negative", () => {
    const at = (durationMs: number) =>
      buildResult({
        run,
        decision: { outcome: "failed", diagnostic: "timeout" },
        output: null,
        usage: null,
        evidenceHash: null,
        durationMs,
        ran: null,
      }).durationMs;
    expect(at(10.6)).toBe(11);
    expect(at(-5)).toBe(0);
  });
});

// CI-002: unknown is never done.
import { describe, expect, test } from "bun:test";
import { outcomeOf } from "../../src/domain/outcome.ts";

const text = (value: unknown) =>
  outcomeOf({
    kind: "outcome-text",
    text: typeof value === "string" ? value : JSON.stringify(value),
  });

describe("the outcome file (FR-010, CI-002)", () => {
  test("done, failed with a reason, needs with what it needs", () => {
    expect(text({ outcome: "done" })).toEqual({ outcome: "done" });
    expect(text({ outcome: "failed", reason: "tests fail" })).toEqual({
      outcome: "failed",
      reason: "tests fail",
    });
    expect(
      text({ outcome: "needs", need: "decision", reason: "which currency?" }),
    ).toEqual({
      outcome: "needs",
      need: "decision",
      reason: "which currency?",
    });
  });

  const malformed: [string, unknown][] = [
    ["not JSON", "{done"],
    ["an unknown outcome", { outcome: "ok" }],
    ["done with a reason", { outcome: "done", reason: "x" }],
    ["failed without a reason", { outcome: "failed" }],
    ["failed with an empty reason", { outcome: "failed", reason: "  " }],
    ["needs without a need", { outcome: "needs", reason: "x" }],
    [
      "needs with an unknown need",
      { outcome: "needs", need: "money", reason: "x" },
    ],
    ["an extra key", { outcome: "done", extra: true }],
    ["an array", [{ outcome: "done" }]],
  ];
  for (const [name, value] of malformed)
    test(`${name} is a failure`, () => {
      expect(text(value).outcome).toBe("failed");
    });

  test("no file, an unreadable file, a run that did not succeed and an item given up are failures", () => {
    expect(outcomeOf({ kind: "no-outcome-file" })).toEqual({
      outcome: "failed",
      reason: "the session wrote no outcome.json",
    });
    expect(
      outcomeOf({ kind: "outcome-unreadable", why: "missing" }).outcome,
    ).toBe("failed");
    expect(outcomeOf({ kind: "not-succeeded", diagnostic: "timeout" })).toEqual(
      {
        outcome: "failed",
        reason: "the session did not succeed (timeout)",
      },
    );
    expect(
      outcomeOf({ kind: "given-up", diagnostic: "session-error" }),
    ).toEqual({
      outcome: "failed",
      reason:
        "the session's work item was given up after its attempts (session-error)",
    });
  });
});

import { describe, expect, test } from "bun:test";
import { readEvent } from "@quatilo/contracts";
import {
  decideFact,
  decideHandlerFailure,
  decideNext,
  isReaderName,
} from "../../src/domain/reader.ts";
import { versionApproved } from "../../src/testing/fixtures.ts";

const stored = (
  overrides: Record<string, unknown> = {},
): Record<string, unknown> & { order: number } => ({
  ...versionApproved(),
  order: 4,
  ...overrides,
});

describe("deciding on the next fact (FR-015)", () => {
  test("no fact means idle", () => {
    expect(decideFact(null, readEvent)).toEqual({ action: "idle" });
  });

  test("a valid fact is handled as the contract returns it", () => {
    const fact = stored();
    const decision = decideFact(fact, readEvent);
    expect(decision).toEqual({
      action: "handle",
      fact: fact as never,
      at: {
        order: 4,
        id: fact.id as string,
        type: "version.approved",
        version: 1,
      },
    });
  });

  test("the handler gets the converted fact", () => {
    const decision = decideFact(stored(), () => ({
      ok: true,
      event: { converted: true },
    }));
    expect(decision.action === "handle" && decision.fact).toEqual({
      converted: true,
    });
  });

  for (const [name, overrides, category] of [
    ["unknown type", { type: "plan.rejected" }, "unknown-type"],
    ["unknown version", { version: 2 }, "unknown-version"],
  ] as const)
    test(`an ${name} stops before the fact`, () => {
      const fact = stored(overrides);
      const decision = decideFact(fact, readEvent);
      if (decision.action !== "stop") throw new Error("expected stop");
      expect(decision.refusal.category).toBe(category);
      expect(decision.at).toEqual({
        order: 4,
        id: fact.id as string,
        type: fact.type as string,
        version: fact.version as number,
      });
    });

  test("an unreadable id, type or version is left out of the report", () => {
    const decision = decideFact({ order: 9, type: 3 }, readEvent);
    expect(decision.action === "stop" && decision.at).toEqual({ order: 9 });
  });
});

describe("a failing handler (FR-016)", () => {
  test("reconnects only when the transaction lost its connection too", () => {
    expect(
      decideHandlerFailure({
        looksLikeLostConnection: true,
        transactionAlive: false,
      }),
    ).toBe("reconnect");
  });

  test("stops on a handler's own network error", () => {
    expect(
      decideHandlerFailure({
        looksLikeLostConnection: true,
        transactionAlive: true,
      }),
    ).toBe("stop");
  });

  test("stops on any other error", () => {
    expect(
      decideHandlerFailure({
        looksLikeLostConnection: false,
        transactionAlive: true,
      }),
    ).toBe("stop");
  });
});

describe("what comes after a step (FR-017)", () => {
  const next = (
    outcome: "handled" | "idle" | "lost",
    woken = false,
    stopped = false,
  ) => decideNext({ outcome, woken, stopped });

  test("a stopped reader ends", () => {
    expect(next("handled", false, true)).toEqual({ action: "end" });
  });
  test("a handled fact is followed at once by the next", () => {
    expect(next("handled")).toEqual({ action: "step" });
  });
  test("an idle reader waits, and a notification can end the wait", () => {
    expect(next("idle")).toEqual({ action: "wait", wakeable: true });
  });
  test("a notification during the step skips the wait", () => {
    expect(next("idle", true)).toEqual({ action: "step" });
  });
  test("a lost connection waits the poll interval before reconnecting", () => {
    expect(next("lost", true)).toEqual({ action: "wait", wakeable: false });
  });
});

test("a reader name is a non-empty string (FR-012)", () => {
  expect(isReaderName("a")).toBe(true);
  expect(isReaderName("")).toBe(false);
  expect(isReaderName(undefined)).toBe(false);
});

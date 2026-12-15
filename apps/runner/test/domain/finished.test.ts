import { describe, expect, test } from "bun:test";
import {
  isFinished,
  mainFailed,
  type SessionView,
  type Snapshot,
} from "../../src/domain/finished.ts";

const session = (
  id: string,
  parentId: string | null,
  state: SessionView["state"] = "idle",
): SessionView => ({ id, parentId, state });

const snapshot = (
  sessions: readonly SessionView[],
  extra: Partial<Extract<Snapshot, { complete: true }>> = {},
): Snapshot => ({
  complete: true,
  mainId: "main",
  mainError: false,
  sessions,
  pending: [],
  undelivered: 0,
  runningJobs: 0,
  mainProblem: null,
  ...extra,
});

describe("isFinished", () => {
  test("every session of the run idle", () => {
    expect(
      isFinished(snapshot([session("main", null), session("a", "main")])),
    ).toBe(true);
  });

  test("not while a child is busy, even with the main session idle", () => {
    expect(
      isFinished(
        snapshot([session("main", null), session("a", "main", "busy")]),
      ),
    ).toBe(false);
  });

  test("not while a grandchild is retrying", () => {
    expect(
      isFinished(
        snapshot([
          session("main", null),
          session("a", "main"),
          session("g", "a", "retry"),
        ]),
      ),
    ).toBe(false);
  });

  test("not while the main session is busy", () => {
    expect(isFinished(snapshot([session("main", null, "busy")]))).toBe(false);
  });

  test("not while a session of the run waits for a permission or a question", () => {
    expect(
      isFinished(
        snapshot([session("main", null), session("a", "main")], {
          pending: [{ kind: "question", sessionId: "a", requestId: "q1" }],
        }),
      ),
    ).toBe(false);
  });

  test("not while a report waits undelivered or a subagent job still runs", () => {
    const all = [session("main", null), session("a", "main")];
    expect(isFinished(snapshot(all, { undelivered: 1 }))).toBe(false);
    expect(isFinished(snapshot(all, { runningJobs: 1 }))).toBe(false);
  });

  test("a busy session outside the run does not count", () => {
    expect(
      isFinished(snapshot([session("main", null), session("x", null, "busy")])),
    ).toBe(true);
  });

  test("never on an incomplete snapshot or without the main session", () => {
    expect(isFinished({ complete: false })).toBe(false);
    expect(isFinished(snapshot([session("a", "main")]))).toBe(false);
  });

  test("a main session error is not finished; it is a failure", () => {
    const failed = snapshot([session("main", null)], { mainError: true });
    expect(isFinished(failed)).toBe(false);
    expect(mainFailed(failed)).toBe(true);
    expect(mainFailed({ complete: false })).toBe(false);
  });
});

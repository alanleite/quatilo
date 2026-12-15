import { describe, expect, test } from "bun:test";
import {
  evidenceDocument,
  sessionUsage,
  sumUsage,
} from "../../src/domain/evidence.ts";
import type { SessionRecord } from "../../src/domain/observed.ts";

const record = (
  id: string,
  parentId: string | null,
  extra: Partial<SessionRecord> = {},
): SessionRecord => ({
  id,
  parentId,
  agent: parentId === null ? "build" : "child-a",
  model: "openrouter/anthropic/claude-haiku-5.5",
  usage: { inputTokens: 100, outputTokens: 10 },
  failed: false,
  answersWithoutTokens: 0,
  messages: [{ type: "user" }, { type: "assistant" }],
  ...extra,
});

const run = { runId: "run-7f3a", attempt: 1 };

describe("sumUsage", () => {
  test("the sum over every session", () => {
    expect(
      sumUsage(
        [
          record("main", null),
          record("a", "main", { usage: { inputTokens: 50, outputTokens: 5 } }),
          record("b", "main", { usage: { inputTokens: 7, outputTokens: 3 } }),
        ],
        [],
      ),
    ).toEqual({ inputTokens: 157, outputTokens: 18 });
  });

  test("null when any session lacks usage, never a zero in its place", () => {
    expect(
      sumUsage(
        [record("main", null), record("a", "main", { usage: null })],
        [],
      ),
    ).toBeNull();
  });

  test("null when any session is unreadable", () => {
    expect(sumUsage([record("main", null)], ["a"])).toBeNull();
  });

  test("null when no session was read", () => {
    expect(sumUsage([], [])).toBeNull();
    expect(sumUsage([], ["main"])).toBeNull();
  });

  test("null when an assistant message has no token counts", () => {
    expect(
      sumUsage(
        [
          record("main", null),
          record("a", "main", { answersWithoutTokens: 1 }),
        ],
        [],
      ),
    ).toBeNull();
  });

  test("null when a session failed with zero tokens", () => {
    expect(
      sumUsage(
        [
          record("main", null),
          record("a", "main", {
            failed: true,
            usage: { inputTokens: 0, outputTokens: 0 },
          }),
        ],
        [],
      ),
    ).toBeNull();
  });

  test("a failed session that reported tokens counts", () => {
    expect(
      sumUsage(
        [
          record("main", null, {
            failed: true,
            usage: { inputTokens: 9, outputTokens: 0 },
          }),
        ],
        [],
      ),
    ).toEqual({ inputTokens: 9, outputTokens: 0 });
  });

  test("a successful session reporting zero tokens counts as zero", () => {
    expect(
      sessionUsage(
        record("main", null, { usage: { inputTokens: 0, outputTokens: 0 } }),
      ),
    ).toEqual({ inputTokens: 0, outputTokens: 0 });
  });
});

describe("evidenceDocument", () => {
  test("every session read, with its agent, model, messages and usage", () => {
    const main = record("main", null);
    const child = record("a", "main", { answersWithoutTokens: 2 });
    expect(evidenceDocument(run, [main, child], [])).toEqual({
      runId: "run-7f3a",
      attempt: 1,
      sessions: [
        {
          id: "main",
          parentId: null,
          agent: "build",
          model: main.model,
          messages: main.messages,
          usage: { inputTokens: 100, outputTokens: 10 },
        },
        {
          id: "a",
          parentId: "main",
          agent: "child-a",
          model: child.model,
          messages: child.messages,
          usage: null,
        },
      ],
      unreadable: [],
    });
  });

  test("lists the sessions that could not be read", () => {
    expect(
      evidenceDocument(run, [record("main", null)], ["a", "b"])?.unreadable,
    ).toEqual(["a", "b"]);
  });

  test("null when no session could be read", () => {
    expect(evidenceDocument(run, [], ["main", "a"])).toBeNull();
    expect(evidenceDocument(run, [], [])).toBeNull();
  });
});

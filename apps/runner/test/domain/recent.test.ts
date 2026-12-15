// Which of the main session's recent messages count after the resume message
// (specs/018-workspace-models, data-model.md AgentSession, CI-002): the
// adapter's reading of OpenCode's newest-first list, with no server.
import { describe, expect, test } from "bun:test";
import {
  after,
  mainFailedSince,
  type RecentMessage,
  recentWindow,
} from "../../src/domain/recent.ts";

const message = (id: string, type = "assistant"): RecentMessage => ({
  id,
  type,
});

describe("after", () => {
  const list = [
    message("c"),
    message("resume", "synthetic"),
    message("b", "idle"),
  ];

  test("without since, every message counts", () => {
    expect(after(list, null)).toEqual(list);
  });

  test("only the messages newer than the resume message count", () => {
    expect(after(list, "resume")).toEqual([message("c")]);
  });

  test("a resume message not listed yet leaves nothing, not the primary's failure", () => {
    expect(after([message("old"), message("x", "idle")], "resume")).toEqual([]);
  });

  test("a full window without the resume does not guess the ordering", () => {
    const full = Array.from({ length: recentWindow }, (_, i) =>
      message(`m${i}`),
    );
    expect(after(full, "resume")).toEqual([]);
  });

  test("a full history finds the resume even after the recent window rolls past it", () => {
    const newer = Array.from({ length: recentWindow + 1 }, (_, i) =>
      message(`new${i}`),
    );
    expect(
      after([...newer, message("resume"), message("old", "idle")], "resume"),
    ).toEqual(newer);
  });
});

describe("mainFailedSince", () => {
  test("before a resume, the session record decides", () => {
    expect(mainFailedSince([], null, "failed")).toBe(true);
    expect(mainFailedSince([], null, "succeeded")).toBe(false);
  });

  test("after a resume, an old failed record does not fail a fallback that ended well", () => {
    const ended = [{ id: "i2", type: "idle", outcome: "succeeded" }];
    expect(mainFailedSince(ended, "resume", "failed")).toBe(false);
  });

  test("after a resume, the fallback's own failed end counts", () => {
    const ended = [{ id: "i2", type: "idle", outcome: "failed" }];
    expect(mainFailedSince(ended, "resume", "succeeded")).toBe(true);
    expect(mainFailedSince([], "resume", "failed")).toBe(false);
  });
});

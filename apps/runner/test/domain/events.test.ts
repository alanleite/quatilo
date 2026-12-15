import { describe, expect, test } from "bun:test";
import {
  type EventBody,
  eventLine,
  runEvent,
} from "../../src/domain/events.ts";

const header = {
  id: "00000000-0000-4000-8000-000000000001",
  time: "2026-12-05T12:00:00.000Z",
  run: { runId: "run-7f3a", attempt: 2 },
};

/** One body of every type. */
const bodies: readonly EventBody[] = [
  { type: "run.validated" },
  { type: "run.waiting-for-place" },
  { type: "run.place-taken", place: 1 },
  { type: "run.prepared", files: 3 },
  { type: "run.container-started", container: "quatilo-run-run-7f3a-2" },
  {
    type: "run.instructions-sent",
    sessionId: "ses_1",
    messageId: "msg_1",
    sends: 1,
  },
  {
    type: "run.permission-refused",
    kind: "question",
    sessionId: "ses_2",
    requestId: "req_1",
    refused: true,
  },
  { type: "run.stopping", reason: "timeout" },
  {
    type: "run.evidence-stored",
    evidence: `sha256:${"a".repeat(64)}`,
    sessions: 3,
    unreadable: 0,
  },
  {
    type: "run.container-removed",
    container: "quatilo-run-run-7f3a-2",
    gone: true,
  },
  { type: "run.output-collected", files: 2 },
  { type: "run.kept", path: "/runs/run-7f3a-2" },
  { type: "run.finished", outcome: "failed", diagnostic: "timeout" },
];

describe("runEvent", () => {
  test("carries the id, time, run id, attempt, type and details", () => {
    expect(runEvent(header, { type: "run.place-taken", place: 1 })).toEqual({
      id: header.id,
      time: header.time,
      runId: "run-7f3a",
      attempt: 2,
      type: "run.place-taken",
      place: 1,
    });
  });

  test("covers every type of research R11", () => {
    expect(bodies.map((b) => b.type)).toEqual([
      "run.validated",
      "run.waiting-for-place",
      "run.place-taken",
      "run.prepared",
      "run.container-started",
      "run.instructions-sent",
      "run.permission-refused",
      "run.stopping",
      "run.evidence-stored",
      "run.container-removed",
      "run.output-collected",
      "run.kept",
      "run.finished",
    ]);
  });

  test("no event has a field for a credential or a password", () => {
    const keys = bodies.flatMap((b) => Object.keys(runEvent(header, b)));
    expect(
      keys.filter((k) => /password|credential|secret|token|key|auth/i.test(k)),
    ).toEqual([]);
  });
});

describe("eventLine", () => {
  test("one JSON object on one line, even with a newline in a value", () => {
    const event = runEvent(header, { type: "run.kept", path: "/runs/a\nb" });
    const line = eventLine(event);
    expect(line.endsWith("\n")).toBe(true);
    expect(line.slice(0, -1).includes("\n")).toBe(false);
    expect(JSON.parse(line)).toEqual(event);
  });
});

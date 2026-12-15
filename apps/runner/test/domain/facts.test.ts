// The Runner's facts validate against the shared contracts (spec 005,
// FR-015, FR-016, FR-018) and name their Runner (spec 006, FR-007, FR-008).
import { describe, expect, test } from "bun:test";
import { validateEventForWrite } from "@quatilo/contracts";
import { type EventBody, runEvent } from "../../src/domain/events.ts";
import { attemptEndedFact, runEventFact } from "../../src/domain/facts.ts";

const item = {
  id: "6f1c2a7e-8d34-4b51-9a0e-2c7d9e1f4b38",
  flowRun: "flow-run-7",
};
const runnerA = { name: "runner-a", instance: "instance-1" };
const header = (n: number) => ({
  id: `0b6f2f1e-1111-4c4c-9a9a-00000000000${n}`,
  time: "2026-12-07T12:00:00.000Z",
  run: { runId: item.id, attempt: 2 },
});

const bodies: readonly EventBody[] = [
  { type: "run.validated" },
  { type: "run.refused", problems: ["no skill"] },
  { type: "run.waiting-for-place" },
  { type: "run.place-taken", place: 0 },
  { type: "run.prepared", files: 2 },
  { type: "run.container-started", container: "quatilo-run-x-2" },
  {
    type: "run.instructions-sent",
    sessionId: "ses_1",
    messageId: "msg_1",
    sends: 1,
  },
  {
    type: "run.permission-refused",
    kind: "permission",
    sessionId: "ses_1",
    requestId: "per_1",
    refused: true,
  },
  { type: "run.stopping", reason: "lease-lost" },
  { type: "run.evidence-stored", evidence: null, sessions: 0, unreadable: 1 },
  { type: "run.container-removed", container: "quatilo-run-x-2", gone: true },
  { type: "run.output-collected", files: 1 },
  { type: "run.folder-left", folder: "/runs/x-2" },
  { type: "run.finished", outcome: "failed", diagnostic: "timeout" },
];

describe("runEventFact", () => {
  test.each(bodies.map((b, i) => [b.type, b, i] as const))(
    "%s is a valid Runner fact citing the item",
    (_, body, i) => {
      const fact = runEventFact(
        runEvent(header(i % 10), body),
        item,
        "runner-a",
      );
      expect(fact).toMatchObject({
        producer: "runner",
        actor: { kind: "component", id: "runner/runner-a" },
        causedBy: item.id,
        flowRun: "flow-run-7",
      });
      expect(validateEventForWrite(fact)).toMatchObject({ ok: true });
    },
  );

  test("run.kept has no fact", () => {
    expect(
      runEventFact(
        runEvent(header(1), { type: "run.kept", path: "/x" }),
        item,
        "runner-a",
      ),
    ).toBeNull();
  });
});

describe("attemptEndedFact", () => {
  test("an attempt ended with a result, and one whose lease ran out, are valid facts", () => {
    const result = {
      runId: item.id,
      attempt: 2,
      outcome: "failed" as const,
      diagnostic: "timeout" as const,
      output: null,
      usage: null,
      evidence: null,
      durationMs: 5,
    };
    for (const ended of [
      {
        ending: "result" as const,
        result,
        itemState: "waiting" as const,
        attempts: null,
      },
      {
        ending: "lease-expired" as const,
        result: null,
        itemState: "given-up" as const,
        attempts: [
          {
            attempt: 1,
            ending: "failed" as const,
            diagnostic: "timeout",
            holder: runnerA,
          },
          {
            attempt: 2,
            ending: "lease-expired" as const,
            diagnostic: null,
            holder: null,
          },
        ],
      },
    ])
      expect(
        validateEventForWrite(
          attemptEndedFact({
            id: header(3).id,
            time: header(3).time,
            item,
            recorder: "runner-b",
            attempt: 2,
            holder: runnerA,
            ...ended,
          }),
        ),
      ).toMatchObject({ ok: true });
  });

  test("a lease-expired attempt recorded by another Runner names the recorder as actor and the holder in the payload (CI-003)", () => {
    const fact = attemptEndedFact({
      id: header(4).id,
      time: header(4).time,
      item,
      recorder: "runner-b",
      attempt: 1,
      holder: runnerA,
      ending: "lease-expired",
      result: null,
      itemState: "given-up",
      attempts: [
        {
          attempt: 1,
          ending: "lease-expired",
          diagnostic: null,
          holder: runnerA,
        },
      ],
    });
    expect(fact).toMatchObject({
      actor: { kind: "component", id: "runner/runner-b" },
      payload: {
        holder: runnerA,
        attempts: [{ attempt: 1, holder: runnerA }],
      },
    });
  });

  test("an unknown holder is left out, never invented", () => {
    const fact = attemptEndedFact({
      id: header(5).id,
      time: header(5).time,
      item,
      recorder: "runner-b",
      attempt: 1,
      holder: null,
      ending: "lease-expired",
      result: null,
      itemState: "given-up",
      attempts: [
        { attempt: 1, ending: "lease-expired", diagnostic: null, holder: null },
      ],
    }) as { payload: Record<string, unknown> };
    expect(fact.payload).not.toHaveProperty("holder");
    expect(
      (fact.payload.attempts as Record<string, unknown>[])[0],
    ).not.toHaveProperty("holder");
    expect(validateEventForWrite(fact)).toMatchObject({ ok: true });
  });
});

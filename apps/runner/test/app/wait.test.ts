// Waiting for every session of the run (FR-019 to FR-023, CI-002): never
// finished while a child runs, a report waits, a job runs or a snapshot is
// incomplete; finished only after two finished snapshots one second apart;
// permission requests and questions refused, never granted.
import { describe, expect, test } from "bun:test";
import { pollMs, settleMs } from "../../src/app/run-step.ts";
import { type Harness, harness } from "./harness.ts";

/** The wait read every `pollMs` and ended `settleMs` after the first finished snapshot of its last streak, at call `settledAt`. */
const endedAfter = (h: Harness, settledAt: number) => {
  expect(h.result().outcome).toBe("succeeded");
  expect(h.snapshotCalls()).toBe(settledAt + settleMs / pollMs);
  const times = h.snapshotTimes();
  expect((times.at(-1) ?? 0) - (times[settledAt - 1] ?? 0)).toBe(settleMs);
  expect((times.at(-1) ?? 0) - (times.at(-2) ?? 0)).toBe(pollMs);
};

describe("runStep: wait", () => {
  test("a main session idle while a child runs is not finished", async () => {
    const h = harness();
    h.onSnapshot((call) => {
      if (call === 1) h.agent.addSession("child-a", h.mainId(), "busy");
      if (call === 6) h.agent.setState("child-a", "idle");
    });
    await h.run();
    endedAfter(h, 6);
  });

  test("a report not yet delivered to the main session is not finished", async () => {
    const h = harness();
    h.onSnapshot((call) => {
      if (call === 1) {
        h.agent.addSession("child-a", h.mainId(), "idle");
        h.agent.setUndelivered(1);
      }
      if (call === 5) h.agent.setUndelivered(0);
    });
    await h.run();
    endedAfter(h, 5);
  });

  test("a running subagent job is not finished", async () => {
    const h = harness();
    h.onSnapshot((call) => {
      if (call === 1) h.agent.setRunningJobs(1);
      if (call === 4) h.agent.setRunningJobs(0);
    });
    await h.run();
    endedAfter(h, 4);
  });

  test("a grandchild still running is found and waited for", async () => {
    const h = harness();
    h.onSnapshot((call) => {
      if (call === 1) {
        h.agent.addSession("child-a", h.mainId(), "idle");
        h.agent.addSession("grandchild", "child-a", "busy");
      }
      if (call === 7) h.agent.setState("grandchild", "idle");
    });
    await h.run();
    endedAfter(h, 7);
    const evidence = await h.evidence();
    expect(evidence.sessions.map((s) => s.id)).toContain("grandchild");
  });

  test("an incomplete snapshot is never finished", async () => {
    const h = harness();
    h.onSnapshot((call) => {
      if (call === 3) h.agent.unreachable(true);
      if (call === 6) h.agent.unreachable(false);
    });
    await h.run();
    // Finished at 2, broken by the incomplete 3 to 5, finished again at 6.
    endedAfter(h, 6);
  });

  test("one finished snapshot followed by an unfinished one does not end the wait", async () => {
    const h = harness();
    h.onSnapshot((call) => {
      if (call === 3) h.agent.addSession("late-child", h.mainId(), "busy");
      if (call === 5) h.agent.setState("late-child", "idle");
    });
    await h.run();
    endedAfter(h, 5);
  });

  test("a permission request and a question are refused, never granted, and recorded", async () => {
    const h = harness();
    h.onSnapshot((call) => {
      if (call !== 1) return;
      h.agent.addSession("child-a", h.mainId(), "idle");
      h.agent.addPending({
        kind: "permission",
        sessionId: h.mainId(),
        requestId: "per_1",
      });
      h.agent.addPending({
        kind: "question",
        sessionId: "child-a",
        requestId: "que_1",
      });
    });
    const end = await h.run();
    expect(h.exit(end)).toBe(0);
    expect(h.agent.refused().map((p) => p.requestId)).toEqual([
      "per_1",
      "que_1",
    ]);
    expect(h.eventsOf("run.permission-refused")).toEqual([
      expect.objectContaining({
        kind: "permission",
        sessionId: h.mainId(),
        requestId: "per_1",
        refused: true,
      }),
      expect.objectContaining({
        kind: "question",
        sessionId: "child-a",
        requestId: "que_1",
        refused: true,
      }),
    ]);
  });

  test("a refusal that fails is recorded and tried again on the next snapshot", async () => {
    const h = harness();
    let refusals = 0;
    h.onSnapshot((call) => {
      if (call === 1)
        h.agent.addPending({
          kind: "permission",
          sessionId: h.mainId(),
          requestId: "per_1",
        });
    });
    await h.run((p) => ({
      ...p,
      agentSession: {
        ...p.agentSession,
        refuse: async (c, pending) => {
          refusals += 1;
          return refusals === 1 ? "failed" : p.agentSession.refuse(c, pending);
        },
      },
    }));
    expect(h.result().outcome).toBe("succeeded");
    expect(h.eventsOf("run.permission-refused").map((e) => e.refused)).toEqual([
      false,
      true,
    ]);
  });

  test("a container that disappears while the Runner waits gives container-failed (spec 005, review finding 4)", async () => {
    const h = harness();
    h.onSnapshot((call) => {
      if (call === 2) h.containers.vanish(h.container);
    });
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "container-failed",
      output: null,
    });
  });
});

// Stopping a run (US5, FR-021, FR-024, FR-025): a timeout with children
// running, sessions that do not stop, a stop grace that passes before the
// evidence is read, a cancel at every phase, and a second signal.
import { describe, expect, test } from "bun:test";
import type { RunPorts } from "../../src/app/run-step.ts";
import {
  type Harness,
  harness,
  makeRequest,
  never,
  writesOutput,
} from "./harness.ts";

const waiting = (timeoutSeconds = 1800) =>
  makeRequest({ session: { skill: "wait", timeoutSeconds } });

/** A wait skill whose main session starts two children that never end. */
const withTwoChildren = (h: Harness) => {
  h.onSnapshot((call) => {
    if (call !== 1) return;
    h.agent.addSession("child-a", h.mainId(), "busy", {
      usage: { inputTokens: 5, outputTokens: 1 },
    });
    h.agent.addSession("child-b", h.mainId(), "busy", {
      usage: { inputTokens: 7, outputTokens: 2 },
    });
    h.agent.setRunningJobs(2);
  });
};

const nothingLeft = async (h: Harness) => {
  expect(await h.containerGone()).toBe(true);
  expect(h.folders.names()).toEqual([]);
  expect(h.folders.held()).toBe(0);
};

const cancelled = async (h: Harness) => {
  expect(h.result()).toMatchObject({
    outcome: "interrupted",
    diagnostic: "cancelled",
    output: null,
  });
  await nothingLeft(h);
};

describe("runStep: timeout", () => {
  test("the deadline passing while the second finished snapshot is read: timeout, the sessions stopped, no output", async () => {
    const timeoutSeconds = 60;
    const h = harness({
      request: makeRequest({ session: { timeoutSeconds } }),
    });
    writesOutput(h);
    // The write-output skill finishes at the second snapshot, so the third is
    // the second finished one in a row; the deadline passes while it is read.
    h.onSnapshot((call) => {
      if (call === 3) h.clock.advance(timeoutSeconds * 1000);
    });
    const end = await h.run();
    expect(h.snapshotCalls()).toBe(3);
    expect(h.exit(end)).toBe(1);
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "timeout",
      output: null,
    });
    expect(h.agent.stops()).toBe(1);
    expect(h.eventsOf("run.stopping")).toEqual([
      expect.objectContaining({ reason: "timeout" }),
    ]);
    expect(h.eventTypes()).not.toContain("run.output-collected");
    await nothingLeft(h);
  });

  test("a timeout with children running stops every session, keeps the evidence and gives timeout", async () => {
    const h = harness({ request: waiting(30) });
    withTwoChildren(h);
    writesOutput(h);
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "timeout",
      output: null,
    });
    expect(h.result().durationMs).toBeGreaterThanOrEqual(30_000);
    expect(h.result().durationMs).toBeLessThan(32_000);
    expect(h.agent.stops()).toBe(1);
    expect(h.eventsOf("run.stopping")).toEqual([
      expect.objectContaining({ reason: "timeout" }),
    ]);
    const evidence = await h.evidence();
    expect(evidence.sessions).toHaveLength(3);
    // The output is discarded: nothing of it was stored.
    expect(h.eventTypes()).not.toContain("run.output-collected");
    await nothingLeft(h);
  });

  test("sessions that do not stop: the container goes at once, the evidence is null", async () => {
    const h = harness({
      request: waiting(10),
      config: { stopGraceSeconds: 7 },
    });
    withTwoChildren(h);
    let stopAsked = 0;
    const end = await h.run(
      (p): RunPorts => ({
        ...p,
        agentSession: {
          ...p.agentSession,
          stopAll: () => {
            stopAsked = h.clock.clock.now().epochMs;
            return never();
          },
        },
      }),
    );
    expect(h.exit(end)).toBe(1);
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "timeout",
      evidence: null,
      usage: null,
    });
    // It waited the stop grace for the stop, and read nothing after it.
    expect(h.clock.clock.now().epochMs - stopAsked).toBe(7000);
    expect(h.eventsOf("run.evidence-stored")).toEqual([
      expect.objectContaining({ evidence: null, sessions: 0, unreadable: 3 }),
    ]);
    await nothingLeft(h);
  });

  test("a stop grace that passes before the evidence is read lists the unread sessions", async () => {
    const h = harness({ request: waiting(10) });
    withTwoChildren(h);
    await h.run(
      (p): RunPorts => ({
        ...p,
        agentSession: {
          ...p.agentSession,
          read: (c, id) =>
            id === h.mainId() ? p.agentSession.read(c, id) : never(),
        },
      }),
    );
    expect(h.result()).toMatchObject({ diagnostic: "timeout", usage: null });
    const evidence = await h.evidence();
    expect(evidence.sessions.map((s) => s.id)).toEqual([h.mainId()]);
    expect(evidence.unreadable.toSorted()).toEqual(["child-a", "child-b"]);
    await nothingLeft(h);
  });

  test("when nothing is read within the grace, the evidence is null", async () => {
    const h = harness({ request: waiting(10) });
    await h.run(
      (p): RunPorts => ({
        ...p,
        agentSession: { ...p.agentSession, read: () => never() },
      }),
    );
    expect(h.result()).toMatchObject({
      diagnostic: "timeout",
      evidence: null,
      usage: null,
    });
    await nothingLeft(h);
  });
});

describe("runStep: cancel at every phase", () => {
  test("while waiting for a place: interrupted, nothing started, no folder", async () => {
    const h = harness({ config: { runsAtOnce: 1 } });
    const holder = await h.folders.holdInAnotherProcess();
    const running = h.run();
    await Bun.sleep(5);
    expect(h.eventTypes()).toEqual(["run.validated", "run.waiting-for-place"]);
    h.cancel();
    const end = await running;
    expect(h.exit(end)).toBe(1);
    expect(h.folders.held()).toBe(1);
    await holder.kill();
    await cancelled(h);
    expect(h.result().durationMs).toBe(0);
    expect(h.containers.started()).toEqual([]);
    expect(h.eventTypes()).toEqual([
      "run.validated",
      "run.waiting-for-place",
      "run.finished",
    ]);
  });

  test("while preparing: no container, the folder deleted", async () => {
    const h = harness();
    await h.run(
      (p): RunPorts => ({
        ...p,
        contentStore: {
          ...p.contentStore,
          read: (hash) => {
            h.cancel();
            return p.contentStore.read(hash);
          },
        },
      }),
    );
    await cancelled(h);
    expect(h.containers.started()).toEqual([]);
  });

  test("while checking the image: no container", async () => {
    const h = harness();
    await h.run(
      (p): RunPorts => ({
        ...p,
        containers: {
          ...p.containers,
          imageExists: (image) => {
            h.cancel();
            return p.containers.imageExists(image);
          },
        },
      }),
    );
    await cancelled(h);
    expect(h.containers.started()).toEqual([]);
  });

  test("while starting: the container is removed and proven gone", async () => {
    const h = harness();
    await h.run(
      (p): RunPorts => ({
        ...p,
        containers: {
          ...p.containers,
          start: (spec) => {
            h.cancel();
            return p.containers.start(spec);
          },
        },
      }),
    );
    await cancelled(h);
    expect(h.containers.started()).toHaveLength(1);
    expect(h.agent.sends()).toBe(0);
  });

  test("while OpenCode gets ready: nothing is sent", async () => {
    const h = harness();
    await h.run(
      (p): RunPorts => ({
        ...p,
        agentSession: {
          ...p.agentSession,
          ready: async () => {
            h.cancel();
            return false;
          },
        },
      }),
    );
    await cancelled(h);
    expect(h.agent.sends()).toBe(0);
  });

  test("while sending: the sessions are stopped", async () => {
    const h = harness();
    await h.run(
      (p): RunPorts => ({
        ...p,
        agentSession: {
          ...p.agentSession,
          send: (c, input) => {
            h.cancel();
            return p.agentSession.send(c, input);
          },
        },
      }),
    );
    await cancelled(h);
    expect(h.agent.stops()).toBe(1);
  });

  test("while reading an unknown arrival: the sessions are stopped", async () => {
    const h = harness();
    h.agent.failNextSend(true, true);
    await h.run(
      (p): RunPorts => ({
        ...p,
        agentSession: {
          ...p.agentSession,
          arrival: async () => {
            h.cancel();
            return "unknown";
          },
        },
      }),
    );
    await cancelled(h);
    expect(h.agent.sends()).toBe(1);
    expect(h.agent.stops()).toBe(1);
  });

  test("while waiting, with children running: stopped, evidence kept, output discarded", async () => {
    const h = harness({ request: waiting() });
    withTwoChildren(h);
    writesOutput(h);
    h.onSnapshot((call) => {
      if (call === 3) h.cancel();
    });
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    await cancelled(h);
    expect(h.agent.stops()).toBe(1);
    expect(h.eventsOf("run.stopping")).toEqual([
      expect.objectContaining({ reason: "cancelled" }),
    ]);
    expect((await h.evidence()).sessions).toHaveLength(3);
    expect(h.eventTypes()).not.toContain("run.output-collected");
  });

  test("during the final snapshot: interrupted, the sessions stopped, output discarded", async () => {
    const h = harness();
    writesOutput(h);
    // The write-output skill finishes at the second snapshot, so the third is
    // the second finished one in a row that ends the wait.
    h.onSnapshot((call) => {
      if (call === 3) h.cancel();
    });
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    await cancelled(h);
    expect(h.agent.stops()).toBe(1);
    expect(h.eventsOf("run.stopping")).toEqual([
      expect.objectContaining({ reason: "cancelled" }),
    ]);
    expect((await h.evidence()).sessions).toHaveLength(1);
    expect(h.eventTypes()).not.toContain("run.output-collected");
  });

  test("during the evidence collection of a finished run: interrupted, evidence kept, output discarded", async () => {
    const h = harness();
    writesOutput(h);
    const end = await h.run(
      (p): RunPorts => ({
        ...p,
        agentSession: {
          ...p.agentSession,
          read: (c, id) => {
            h.cancel();
            return p.agentSession.read(c, id);
          },
        },
      }),
    );
    expect(h.exit(end)).toBe(1);
    await cancelled(h);
    expect((await h.evidence()).sessions).toHaveLength(1);
    expect(h.eventsOf("run.container-removed")).toEqual([
      expect.objectContaining({ gone: true }),
    ]);
    expect(h.eventTypes()).not.toContain("run.output-collected");
  });

  test("during the removal of a finished run: removed and proven gone, output discarded", async () => {
    const h = harness();
    writesOutput(h);
    const end = await h.run(
      (p): RunPorts => ({
        ...p,
        containers: {
          ...p.containers,
          remove: (name) => {
            h.cancel();
            return p.containers.remove(name);
          },
        },
      }),
    );
    expect(h.exit(end)).toBe(1);
    await cancelled(h);
    expect(h.eventsOf("run.container-removed")).toEqual([
      expect.objectContaining({ gone: true }),
    ]);
    expect(h.eventTypes()).not.toContain("run.output-collected");
  });

  test("while the main session is created: the instructions are never sent", async () => {
    const h = harness();
    let sends = 0;
    const end = await h.run(
      (p): RunPorts => ({
        ...p,
        agentSession: {
          ...p.agentSession,
          create: (c, input) => {
            h.cancel();
            return p.agentSession.create(c, input);
          },
          send: (c, input) => {
            sends += 1;
            return p.agentSession.send(c, input);
          },
        },
      }),
    );
    expect(h.exit(end)).toBe(1);
    expect(sends).toBe(0);
    expect(h.agent.sends()).toBe(0);
    expect(h.eventTypes()).not.toContain("run.instructions-sent");
    await cancelled(h);
  });

  test("after a send proven not to arrive: never sent again", async () => {
    const h = harness();
    h.agent.failNextSend(false, false);
    let sends = 0;
    const end = await h.run(
      (p): RunPorts => ({
        ...p,
        agentSession: {
          ...p.agentSession,
          send: async (c, input) => {
            sends += 1;
            const sent = await p.agentSession.send(c, input);
            h.cancel();
            return sent;
          },
        },
      }),
    );
    expect(h.exit(end)).toBe(1);
    expect(sends).toBe(1);
    expect(h.eventTypes()).not.toContain("run.instructions-sent");
    await cancelled(h);
  });

  test("during the arrival check that proves the send did not arrive: never sent again", async () => {
    const h = harness();
    h.agent.failNextSend(true, false);
    let sends = 0;
    const end = await h.run(
      (p): RunPorts => ({
        ...p,
        agentSession: {
          ...p.agentSession,
          send: (c, input) => {
            sends += 1;
            return p.agentSession.send(c, input);
          },
          arrival: (c, sessionId, messageId) => {
            h.cancel();
            return p.agentSession.arrival(c, sessionId, messageId);
          },
        },
      }),
    );
    expect(h.exit(end)).toBe(1);
    expect(sends).toBe(1);
    expect(h.eventTypes()).not.toContain("run.instructions-sent");
    await cancelled(h);
  });

  test("a cancel wins over a timeout met at the same time", async () => {
    const h = harness({ request: waiting(3) });
    h.onSnapshot((call) => {
      if (call === 2) h.cancel();
    });
    await h.run();
    await cancelled(h);
  });
});

describe("runStep: a second signal", () => {
  test("a second signal during the stop skips neither the stop grace, the removal nor the result", async () => {
    const h = harness({ request: waiting(), config: { stopGraceSeconds: 10 } });
    withTwoChildren(h);
    h.onSnapshot((call) => {
      if (call === 2) h.cancel();
    });
    const end = await h.run(
      (p): RunPorts => ({
        ...p,
        agentSession: {
          ...p.agentSession,
          // The stop takes three seconds, and a second signal arrives meanwhile.
          stopAll: async (c, main) => {
            h.cancel();
            await h.clock.clock.sleep(3000, new AbortController().signal);
            return p.agentSession.stopAll(c, main);
          },
        },
      }),
    );
    expect(h.exit(end)).toBe(1);
    await cancelled(h);
    expect(h.agent.stops()).toBe(1);
    expect((await h.evidence()).sessions).toHaveLength(3);
    expect(h.eventsOf("run.container-removed")).toEqual([
      expect.objectContaining({ gone: true }),
    ]);
  });
});

describe("runStep: a lost lease (spec 005, FR-023, CI-004)", () => {
  test("a cancel because the lease was lost stops the run, removes everything and records no result", async () => {
    let lost = false;
    const h = harness({ request: waiting(), leaseLost: () => lost });
    withTwoChildren(h);
    h.onSnapshot((call) => {
      if (call === 3) {
        lost = true;
        h.cancel();
      }
    });
    const end = await h.run();
    expect(end).toEqual({ kind: "not-written", reason: "the lease was lost" });
    expect(h.work.results()).toEqual([]);
    expect(h.eventsOf("run.stopping")).toMatchObject([
      { reason: "lease-lost" },
    ]);
    await nothingLeft(h);
  });
});

describe("runStep: a run folder that cannot be deleted (spec 005, T068)", () => {
  test("is reported as run.folder-left, and the outcome does not change", async () => {
    const h = harness();
    writesOutput(h);
    h.folders.fail("remove");
    const end = await h.run();
    expect(end).toMatchObject({
      kind: "written",
      decision: { outcome: "succeeded" },
      folderLeft: "/runs/run-7f3a-1",
    });
    expect(h.eventsOf("run.folder-left")).toMatchObject([
      { folder: "/runs/run-7f3a-1" },
    ]);
    expect(h.result().outcome).toBe("succeeded");
  });
});

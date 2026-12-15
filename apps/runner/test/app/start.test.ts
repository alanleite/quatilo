// Starting the container (FR-012, FR-015, FR-017): a missing image, a start
// that fails, OpenCode never ready, the container exiting or killed for
// memory, and Docker not answering.
import { describe, expect, test } from "bun:test";
import { type RunPorts, readyPollMs } from "../../src/app/run-step.ts";
import { type Harness, harness, makeRequest } from "./harness.ts";

const failedWith = (h: Harness, diagnostic: string) => {
  expect(h.result()).toMatchObject({
    outcome: "failed",
    diagnostic,
    output: null,
  });
};

const nothingLeft = async (h: Harness) => {
  expect(await h.containerGone()).toBe(true);
  expect(h.folders.names()).toEqual([]);
  expect(h.folders.held()).toBe(0);
};

describe("runStep: start", () => {
  test("a missing image gives image-missing; nothing is started or pulled", async () => {
    const h = harness({ imagePresent: false });
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    failedWith(h, "image-missing");
    expect(h.containers.started()).toEqual([]);
    await nothingLeft(h);
  });

  test("a start that fails gives container-failed, and the absence is still proven", async () => {
    const h = harness();
    let listed = 0;
    const end = await h.run(
      (p): RunPorts => ({
        ...p,
        containers: {
          ...p.containers,
          start: async () => ({ kind: "start-failed", reason: "refused" }),
          list: (name) => {
            listed += 1;
            return p.containers.list(name);
          },
        },
      }),
    );
    expect(h.exit(end)).toBe(1);
    failedWith(h, "container-failed");
    // At validation, again once the place is held, and to prove the absence.
    expect(listed).toBe(3);
    expect(h.eventsOf("run.container-removed")).toEqual([
      expect.objectContaining({ gone: true }),
    ]);
    await nothingLeft(h);
  });

  test("OpenCode never ready within the unreachable grace gives container-failed", async () => {
    const h = harness({ config: { unreachableGraceSeconds: 20 } });
    h.agent.unreachable(true);
    const before = h.clock.clock.now().epochMs;
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    failedWith(h, "container-failed");
    expect(h.clock.clock.now().epochMs - before).toBeGreaterThanOrEqual(20_000);
    expect(h.agent.sends()).toBe(0);
    await nothingLeft(h);
  });

  test("the start asks OpenCode whether it is ready every readyPollMs (spec 012, FR-005)", async () => {
    const h = harness();
    const asked: number[] = [];
    let calls = 0;
    const end = await h.run(
      (p): RunPorts => ({
        ...p,
        agentSession: {
          ...p.agentSession,
          ready: async (c) => {
            asked.push(h.clock.clock.now().epochMs);
            calls += 1;
            return calls >= 4 ? p.agentSession.ready(c) : false;
          },
        },
      }),
    );
    expect(h.exit(end)).toBe(0);
    expect(asked.length).toBe(4);
    expect(asked.slice(1).map((t, i) => t - (asked[i] ?? 0))).toEqual([
      readyPollMs,
      readyPollMs,
      readyPollMs,
    ]);
    expect(readyPollMs).toBe(100);
  });

  test("a main session that cannot be created gives container-failed, with nothing sent", async () => {
    const h = harness();
    const end = await h.run(
      (p): RunPorts => ({
        ...p,
        agentSession: { ...p.agentSession, create: async () => "failed" },
      }),
    );
    expect(h.exit(end)).toBe(1);
    failedWith(h, "container-failed");
    expect(h.agent.sends()).toBe(0);
    await nothingLeft(h);
  });

  test("a container that exits during the wait gives container-failed", async () => {
    const h = harness({ request: makeRequest({ session: { skill: "wait" } }) });
    h.onSnapshot((call) => {
      if (call === 3) h.containers.exit(h.container);
    });
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    failedWith(h, "container-failed");
    expect(h.result().evidence).toBeNull();
    await nothingLeft(h);
  });

  test("a container that exits before OpenCode is ready gives container-failed", async () => {
    const h = harness();
    h.agent.unreachable(true);
    const end = await h.run(
      (p): RunPorts => ({
        ...p,
        containers: {
          ...p.containers,
          start: async (spec) => {
            const started = await p.containers.start(spec);
            h.containers.exit(spec.name);
            return started;
          },
        },
      }),
    );
    expect(h.exit(end)).toBe(1);
    failedWith(h, "container-failed");
    await nothingLeft(h);
  });

  test("a container killed for memory gives out-of-memory, with no evidence or usage", async () => {
    const h = harness({ request: makeRequest({ session: { skill: "wait" } }) });
    h.onSnapshot((call) => {
      if (call === 2) h.containers.exit(h.container, true);
    });
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    failedWith(h, "out-of-memory");
    expect(h.result()).toMatchObject({ evidence: null, usage: null });
    await nothingLeft(h);
  });

  test("a process killed for memory inside a container that runs on gives out-of-memory", async () => {
    const h = harness();
    h.onSnapshot((call) => {
      if (call === 1) h.containers.oomKillInside(h.container);
    });
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    failedWith(h, "out-of-memory");
    expect(h.agent.stops()).toBe(0);
    await nothingLeft(h);
  });

  test("Docker not answering gives container-failed and leaves nothing", async () => {
    const h = harness();
    h.containers.dockerDown();
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    failedWith(h, "container-failed");
    expect(h.containers.started()).toEqual([]);
    expect(h.folders.names()).toEqual([]);
    expect(h.folders.held()).toBe(0);
  });
});

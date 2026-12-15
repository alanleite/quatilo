// The Runner as a process on the queue (spec 005, FR-020 to FR-024, CI-004,
// SC-005), with every port faked and a fake clock: a claim runs and is
// finished, the limit on runs holds, a request that cannot run fails with
// request-invalid, a lost lease stops the run without a result, and a stop
// cancels every run.

import { describe, expect, test } from "bun:test";
import { type ServePorts, serve } from "../../src/app/serve.ts";
import { cancellationFrom } from "../../src/domain/cancellation.ts";
import type { Service } from "../../src/domain/code.ts";
import type { Renewal } from "../../src/domain/observed.ts";
import type { StepRequest } from "../../src/domain/request.ts";
import type { RunResult } from "../../src/domain/result.ts";
import { createFakeWorkSource } from "../../src/testing/work-source.fake.ts";
import { testOwner } from "../fixtures/requests.ts";
import { harness, makeRequest, writesOutput } from "./harness.ts";

type Options = Readonly<{
  steps: readonly (string | null)[];
  config?: Record<string, unknown>;
  problems?: readonly string[];
  renewals?: readonly Renewal[];
  /** Stop once this many results are recorded; never when 0. */
  stopAfter?: number;
  request?: ReturnType<typeof makeRequest>;
  /** The services the workspace check gives a code request (spec 015). */
  services?: readonly Service[];
  onClaim?: () => void;
  waitAfterDrain?: () => Promise<void>;
}>;

function served(options: Options) {
  const h = harness({
    config: { runsAtOnce: 2, ...options.config },
    ...(options.request === undefined ? {} : { request: options.request }),
  });
  const queue = createFakeWorkSource({
    steps: options.steps,
    now: () => h.clock.clock.now().epochMs,
  });
  queue.scriptRenewals(options.renewals ?? []);
  const stop = new AbortController();
  const drain = new AbortController();
  const reports: string[] = [];
  const results: RunResult[] = [];
  const workSource = {
    ...queue.source,
    next: async (signal: AbortSignal) => {
      const claim = await queue.source.next(signal);
      if (claim !== "cancelled") options.onClaim?.();
      return claim;
    },
    finish: async (
      claim: Parameters<typeof queue.source.finish>[0],
      result: RunResult,
    ) => {
      const written = await queue.source.finish(claim, result);
      results.push(result);
      if (
        options.stopAfter !== undefined &&
        results.length >= options.stopAfter
      )
        stop.abort();
      return written;
    },
  };
  const ports: ServePorts = {
    ...h.ports,
    workSource,
    runEventsFor: () => h.ports.runEvents,
  };
  const go = () =>
    serve({
      ports,
      config: h.config,
      workspace: "/ws",
      user: { uid: 501, gid: 20 },
      owner: testOwner("serve"),
      stop: cancellationFrom(stop.signal),
      drain: cancellationFrom(drain.signal),
      ...(options.waitAfterDrain === undefined
        ? {}
        : { waitAfterDrain: options.waitAfterDrain }),
      checkWorkspace: async (request) =>
        (request.code === undefined && request.readCode === undefined) ||
        options.services === undefined
          ? { problems: options.problems ?? [] }
          : { problems: options.problems ?? [], services: options.services },
      report: (message) => {
        reports.push(message);
      },
    });
  return { h, queue, stop, drain, reports, results, go };
}

const stepOf = (request: ReturnType<typeof makeRequest>) =>
  JSON.stringify(request);

describe("serve", () => {
  test("a claim already in flight when drain arrives is finished", async () => {
    let drain = () => {};
    const s = served({
      steps: [stepOf(makeRequest()), stepOf(makeRequest({ runId: "run-b" }))],
      config: { runsAtOnce: 1 },
      onClaim: () => drain(),
    });
    drain = () => s.drain.abort();
    writesOutput(s.h);
    await s.go();
    expect(s.results).toMatchObject([{ outcome: "succeeded" }]);
    expect(s.queue.claims()).toHaveLength(1);
    expect(s.reports).toContain("runner draining for upgrade");
  });

  test("drain finishes the active attempt without claiming another", async () => {
    const s = served({
      steps: [stepOf(makeRequest()), stepOf(makeRequest({ runId: "run-b" }))],
      config: { runsAtOnce: 1 },
    });
    writesOutput(s.h);
    const containers = s.h.ports.containers as {
      start: typeof s.h.ports.containers.start;
    };
    const start = containers.start;
    containers.start = async (spec) => {
      s.drain.abort();
      return start(spec);
    };
    await s.go();
    expect(s.results).toMatchObject([{ outcome: "succeeded" }]);
    expect(s.queue.claims()).toHaveLength(1);
  });

  test("a drained runner can stay held until its supervisor stops it", async () => {
    let held!: () => void;
    const holding = new Promise<void>((resolve) => {
      held = resolve;
    });
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let drain = () => {};
    const s = served({
      steps: [stepOf(makeRequest()), stepOf(makeRequest({ runId: "run-b" }))],
      config: { runsAtOnce: 1 },
      onClaim: () => drain(),
      waitAfterDrain: async () => {
        held();
        await released;
      },
    });
    drain = () => s.drain.abort();
    writesOutput(s.h);
    let exited = false;
    const running = s.go().then(() => {
      exited = true;
    });
    await holding;
    expect(s.results).toMatchObject([{ outcome: "succeeded" }]);
    expect(s.queue.claims()).toHaveLength(1);
    expect(exited).toBe(false);
    release();
    await running;
    expect(exited).toBe(true);
  });

  test("a claimed step runs and its result is recorded through the queue", async () => {
    const s = served({ steps: [stepOf(makeRequest())], stopAfter: 1 });
    writesOutput(s.h);
    await s.go();
    expect(s.results).toMatchObject([
      { outcome: "succeeded", runId: "run-7f3a" },
    ]);
    expect(s.queue.results()).toHaveLength(1);
    expect(await s.h.containerGone()).toBe(true);
    expect(s.h.folders.names()).toEqual([]);
  });

  test("it claims only while a place is free under runsAtOnce", async () => {
    const s = served({
      steps: [stepOf(makeRequest()), stepOf(makeRequest({ runId: "run-b" }))],
      config: { runsAtOnce: 1 },
      stopAfter: 2,
    });
    const claimsAtStart: number[] = [];
    const containers = s.h.ports.containers as {
      start: typeof s.h.ports.containers.start;
    };
    const start = containers.start;
    containers.start = async (spec) => {
      claimsAtStart.push(s.queue.claims().length);
      return start(spec);
    };
    await s.go();
    expect(claimsAtStart).toEqual([1, 2]);
    expect(s.results).toHaveLength(2);
  });

  test("a request the workspace cannot run starts nothing and fails with request-invalid (FR-024)", async () => {
    const s = served({
      steps: [stepOf(makeRequest())],
      problems: ["the skill write-output is not in the workspace"],
      stopAfter: 1,
    });
    await s.go();
    expect(s.results).toMatchObject([
      {
        outcome: "failed",
        diagnostic: "request-invalid",
        runId: "item-1",
        attempt: 1,
        output: null,
        usage: null,
        evidence: null,
      },
    ]);
    expect(s.h.containers.started()).toEqual([]);
    expect(s.h.eventsOf("run.refused")).toMatchObject([
      { problems: ["the skill write-output is not in the workspace"] },
    ]);
  });

  test("an unreadable step and an invalid request fail with request-invalid too", async () => {
    const s = served({
      steps: [null, JSON.stringify({ ...makeRequest(), expectFields: true })],
      stopAfter: 2,
    });
    await s.go();
    expect(s.results.map((r) => r.diagnostic)).toEqual([
      "request-invalid",
      "request-invalid",
    ]);
    expect(s.h.containers.started()).toEqual([]);
  });

  test("a refused renewal stops the run with lease-lost, removes everything and records no result (CI-004)", async () => {
    const s = served({
      steps: [stepOf(makeRequest({ session: { skill: "wait" } }))],
      renewals: [{ kind: "refused" }],
    });
    s.h.onSnapshot(async () => {
      if (s.h.eventsOf("run.finished").length === 0 && s.queue.renewCalls() > 0)
        await Bun.sleep(0);
    });
    const running = s.go();
    for (let i = 0; i < 500 && s.h.eventsOf("run.finished").length === 0; i++)
      await Bun.sleep(1);
    s.stop.abort();
    await running;
    expect(s.queue.renewCalls()).toBe(1);
    expect(s.results).toEqual([]);
    expect(s.h.eventsOf("run.stopping")).toMatchObject([
      { reason: "lease-lost" },
    ]);
    expect(await s.h.containerGone()).toBe(true);
    expect(s.h.folders.names()).toEqual([]);
  });

  test("renewals that keep failing until the lease runs short stop the run without a result (CI-004)", async () => {
    const failing: Renewal[] = Array.from({ length: 200 }, () => ({
      kind: "failed",
      reason: "the database does not answer",
    }));
    const s = served({
      steps: [stepOf(makeRequest({ session: { skill: "wait" } }))],
      renewals: failing,
    });
    const running = s.go();
    for (let i = 0; i < 1000 && s.h.eventsOf("run.finished").length === 0; i++)
      await Bun.sleep(1);
    s.stop.abort();
    await running;
    expect(s.queue.renewCalls()).toBeGreaterThan(1);
    expect(s.results).toEqual([]);
    expect(s.h.eventsOf("run.stopping")).toMatchObject([
      { reason: "lease-lost" },
    ]);
    expect(s.reports.some((r) => r.includes("ran short"))).toBe(true);
  });

  test("renewals that succeed keep the run going past the first lease", async () => {
    const s = served({
      steps: [
        stepOf(
          makeRequest({ session: { skill: "wait", timeoutSeconds: 600 } }),
        ),
      ],
      stopAfter: 1,
    });
    await s.go();
    // The run went on until its own timeout, well past one lease of 120 s.
    expect(s.results).toMatchObject([
      { outcome: "failed", diagnostic: "timeout" },
    ]);
    expect(s.queue.renewCalls()).toBeGreaterThan(4);
  });

  test("a stop cancels the run in progress, records its interrupted result, and returns", async () => {
    const s = served({
      steps: [stepOf(makeRequest({ session: { skill: "wait" } }))],
    });
    s.h.onSnapshot((call) => {
      if (call === 3) s.stop.abort();
    });
    await s.go();
    expect(s.results).toMatchObject([
      { outcome: "interrupted", diagnostic: "cancelled" },
    ]);
    expect(await s.h.containerGone()).toBe(true);
  });

  test("a forced stop during drain cancels the active run", async () => {
    const s = served({
      steps: [stepOf(makeRequest({ session: { skill: "wait" } }))],
    });
    s.h.onSnapshot((call) => {
      if (call === 2) s.drain.abort();
      if (call === 3) s.stop.abort();
    });
    await s.go();
    expect(s.results).toMatchObject([
      { outcome: "interrupted", diagnostic: "cancelled" },
    ]);
    expect(await s.h.containerGone()).toBe(true);
  });

  test("a Runner idle for longer than a lease measures a new claim's lease from the claim, not from when it began waiting", async () => {
    const s = served({ steps: [], stopAfter: 1 });
    writesOutput(s.h);
    const running = s.go();
    await Bun.sleep(5);
    s.h.clock.advance(10 * 60_000);
    s.queue.add(stepOf(makeRequest()));
    await running;
    expect(s.results).toMatchObject([{ outcome: "succeeded" }]);
    expect(s.h.eventsOf("run.stopping")).toEqual([]);
  });

  test("the lease is kept while a refusal is recorded, so a slow run.refused still gets request-invalid recorded (FR-024)", async () => {
    const s = served({
      steps: [stepOf(makeRequest())],
      problems: ["the skill write-output is not in the workspace"],
      config: { leaseSeconds: 3, renewSeconds: 1 },
      stopAfter: 1,
    });
    const slow = s.h.ports.runEvents as {
      emit: typeof s.h.ports.runEvents.emit;
    };
    const emit = slow.emit;
    slow.emit = async (event) => {
      if (event.type === "run.refused")
        await s.h.clock.clock.sleep(10_000, new AbortController().signal);
      return emit(event);
    };
    await s.go();
    expect(s.queue.renewCalls()).toBeGreaterThan(0);
    expect(s.results).toMatchObject([{ diagnostic: "request-invalid" }]);
  });

  test("a refusal whose lease was lost records no result", async () => {
    const s = served({
      steps: [stepOf(makeRequest())],
      problems: ["the skill write-output is not in the workspace"],
      config: { leaseSeconds: 3, renewSeconds: 1 },
      renewals: [{ kind: "refused" }],
    });
    const slow = s.h.ports.runEvents as {
      emit: typeof s.h.ports.runEvents.emit;
    };
    const emit = slow.emit;
    slow.emit = async (event) => {
      if (event.type === "run.refused")
        await s.h.clock.clock.sleep(10_000, new AbortController().signal);
      return emit(event);
    };
    const running = s.go();
    for (let i = 0; i < 500 && s.h.eventsOf("run.finished").length === 0; i++)
      await Bun.sleep(1);
    s.stop.abort();
    await running;
    expect(s.results).toEqual([]);
    expect(
      s.reports.some((r) =>
        r.includes("request-invalid result is not recorded"),
      ),
    ).toBe(true);
  });
});

describe("serve: code sessions (spec 015)", () => {
  test("the services the workspace check gives reach the run, which publishes the branch", async () => {
    const request = makeRequest({
      code: { branch: "quatilo/art-1", prepare: "continue" },
    } as Partial<StepRequest>);
    // The fake names its first remote fake://remote-1.
    const remote = "fake://remote-1";
    const s = served({
      steps: [JSON.stringify(request)],
      stopAfter: 1,
      request,
      services: [
        {
          version: 1,
          id: "web",
          repository: remote,
          branch: "main",
          dependsOn: [],
        },
      ],
    });
    expect(await s.h.repositories.remote({ "a.txt": "a\n" })).toBe(remote);
    s.h.onSnapshot(async (call) => {
      if (call === 1)
        await s.h.repositories.tree.write(
          "/runs/run-7f3a-1",
          "web",
          "a.txt",
          "b\n",
        );
    });
    await s.go();
    expect(s.results).toMatchObject([
      {
        outcome: "succeeded",
        code: { repositories: [{ service: "web", pushed: true }] },
      },
    ]);
  });

  test("a code request whose workspace check refuses it fails with request-invalid and prepares nothing", async () => {
    const request = makeRequest({
      code: { branch: "quatilo/art-1", prepare: "continue" },
    } as Partial<StepRequest>);
    const s = served({
      steps: [JSON.stringify(request)],
      stopAfter: 1,
      request,
      problems: ["the workspace's services/web.yaml: version: Invalid input"],
    });
    await s.go();
    expect(s.results).toMatchObject([
      { outcome: "failed", diagnostic: "request-invalid" },
    ]);
    expect(s.h.repositories.prepared()).toEqual([]);
  });

  test("an unknown read service is given up as request-invalid", async () => {
    const request = makeRequest({ readCode: { services: ["missing"] } });
    const s = served({
      steps: [JSON.stringify(request)],
      stopAfter: 1,
      request,
      services: [
        {
          version: 1,
          id: "web",
          repository: "/repo",
          branch: "main",
          dependsOn: [],
        },
      ],
    });
    await s.go();
    expect(s.results).toMatchObject([
      { outcome: "failed", diagnostic: "request-invalid" },
    ]);
    expect(s.h.eventsOf("run.refused")).toMatchObject([
      { problems: ["readCode: unknown service missing"] },
    ]);
    expect(s.h.containers.started()).toEqual([]);
  });
});

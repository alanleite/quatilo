// The merge watcher on the fakes (US4, FR-013 to FR-018, CI-003, CI-004).
import { describe, expect, test } from "bun:test";
import {
  apiRepository,
  context,
  implementYaml,
  studioFlowFacts,
  webRepository,
} from "../../src/testing/fixtures.ts";
import { finishRun, withTaker } from "../../src/domain/decisions.ts";
import { createFakeCapabilityPlugins } from "../../src/testing/capability-plugins.fake.ts";
import { done, orchestrator } from "./harness.ts";

/** A run whose implement and validate ended done, with a pull request in each repository. */
async function inMerge(artifact = "art-m") {
  const o = orchestrator();
  await o.approve(artifact);
  await o.endWaiting(done);
  await o.endWaiting(done);
  const branch = `quatilo/${artifact}`;
  const api = o.code.control.open(apiRepository, {
    branch,
    base: "main",
    head: "a1",
  });
  const web = o.code.control.open(webRepository, {
    branch,
    base: "main",
    head: "w1",
  });
  return { o, api, web };
}

const mergeCalls = (o: ReturnType<typeof orchestrator>) =>
  o.code.control.calls().filter((c) => c === "merge").length;

async function rolloutMerge(existence: "present" | "absent" = "present") {
  const o = orchestrator();
  o.workspace.content.executions["implement.yaml"] = {
    ...implementYaml,
    rollout: { flow: "change", step: "spec" },
  };
  const specHash = await o.content.put(new TextEncoder().encode("# Spec"));
  const rolloutHash = await o.content.put(
    new TextEncoder().encode(
      JSON.stringify({
        version: 1,
        area: "checkout",
        service: "api",
        environment: "production",
        flag: "flag",
        experiment: {
          name: "experiment",
          variants: ["control", "treatment"],
          allocations: [50, 50],
          treatment: "treatment",
        },
        productMetric: { name: "orders", minimumSample: 1, anomalyRules: [] },
        protectionMetrics: [
          {
            name: "errors",
            minimumSample: 1,
            anomalyRules: [],
            worseWhen: "higher",
            absoluteLimit: 1,
          },
        ],
        minimumWindowDays: 1,
        checkEveryHours: 1,
        decisionCriteria: "Compare",
        irreversibleEffects: [],
      }),
    ),
  );
  const artifact = "art-rollout-merge";
  const events = studioFlowFacts({
    artifact,
    flowRun: `fr-${artifact}`,
    flow: "change",
    steps: [
      {
        step: "spec",
        files: [
          { path: "spec.md", hash: specHash },
          { path: "rollout.json", hash: rolloutHash },
        ],
      },
      { step: "plan" },
    ],
  }).map((event) =>
    event.type === "step.finished" &&
    (event.payload as { step?: string }).step === "spec"
      ? { ...event, payload: { ...(event.payload as object), rollout: true } }
      : event,
  );
  const calls: string[] = [];
  const handler = async (request: {
    capability: string;
    operation: string;
    data: unknown;
  }) => {
    calls.push(`${request.capability}:${request.operation}`);
    return {
      capability: request.capability,
      version: 1,
      operation: request.operation,
      data: {
        ...(request.data as object),
        existence,
        observedAt: o.clock.now(),
      },
    };
  };
  const plugins = createFakeCapabilityPlugins(
    { flags: handler, metrics: handler },
    o.clock,
  );
  o.setCapabilities(plugins);
  await o.approve(artifact, events);
  await o.endWaiting(done);
  await o.endWaiting(done);
  const branch = `quatilo/${artifact}`;
  const api = o.code.control.open(apiRepository, {
    branch,
    base: "main",
    head: "a1",
  });
  const web = o.code.control.open(webRepository, {
    branch,
    base: "main",
    head: "w1",
  });
  return { o, api, web, calls };
}

describe("approved rollout merge gate", () => {
  test("finishing without every checked intent cannot admit a launch", async () => {
    const { o } = await rolloutMerge();
    await o.watch();
    const run = o.run();
    if (run.merge === null) throw new Error("missing merge");
    const first = run.merge.pulls[0];
    if (first === undefined) throw new Error("missing pull");
    const { checked: _, ...unchecked } = first;
    const result = finishRun(
      {
        ...run,
        merge: {
          ...run.merge,
          pulls: [unchecked, ...run.merge.pulls.slice(1)],
        },
      },
      withTaker(context()),
    );
    expect(result.run.state).toBe("stopped");
    expect(result.facts.map((fact) => fact.type)).not.toContain(
      "launch.admission-requested",
    );
  });

  test("checks the flag and all metrics again for each pull request", async () => {
    const { o, calls } = await rolloutMerge();
    await o.watch();
    expect(o.code.control.merges()).toHaveLength(2);
    expect(calls.filter((call) => call === "flags:exists")).toHaveLength(2);
    expect(calls.filter((call) => call === "metrics:exists")).toHaveLength(4);
    expect(o.run().state).toBe("finished");
    expect(o.factTypes()).toContain("launch.admission-requested");
  });

  test("a confirmed absent resource never merges", async () => {
    const { o } = await rolloutMerge("absent");
    await o.watch();
    expect(o.code.control.merges()).toEqual([]);
    expect(o.run().state).not.toBe("finished");
  });

  test("a lost checked merge answer is reconciled before checking the next pull", async () => {
    const { o, calls } = await rolloutMerge();
    o.code.control.loseNextMerge();
    await o.watch();
    expect(o.run().merge?.pulls[0]?.state).toBe("merging");
    expect(mergeCalls(o)).toBe(1);
    await o.watch();
    expect(o.code.control.merges()).toHaveLength(2);
    expect(calls.filter((call) => call === "flags:exists")).toHaveLength(2);
    expect(
      o.factTypes().filter((type) => type === "launch.admission-requested"),
    ).toHaveLength(1);
    await o.watch();
    expect(
      o.factTypes().filter((type) => type === "launch.admission-requested"),
    ).toHaveLength(1);
  });

  test("failure writing admission rolls the final merge record back for reconciliation", async () => {
    const { o } = await rolloutMerge();
    const facts = o.ports.facts;
    let refused = false;
    const ports = {
      ...o.ports,
      facts: {
        ...facts,
        write: async (
          tx: Parameters<typeof facts.write>[0],
          events: Parameters<typeof facts.write>[1],
        ) => {
          if (
            !refused &&
            events.some((event) => event.type === "launch.admission-requested")
          ) {
            refused = true;
            throw new Error("simulated fact write failure");
          }
          await facts.write(tx, events);
        },
      },
    };
    const { watchMerges, watchRun } = await import(
      "../../src/app/watch-merges.ts"
    );
    await expect(watchRun(ports, o.run().id)).rejects.toThrow(
      "simulated fact write failure",
    );
    expect(o.code.control.merges()).toHaveLength(2);
    expect(o.factTypes()).not.toContain("launch.admission-requested");
    expect(o.run().merge?.pulls[1]?.state).toBe("merging");
    await watchMerges(o.ports);
    expect(o.run().state).toBe("finished");
    expect(
      o.factTypes().filter((type) => type === "launch.admission-requested"),
    ).toHaveLength(1);
  });

  test("an expired approval after a lost final merge answer cannot admit a launch", async () => {
    const { o } = await rolloutMerge();
    o.code.control.loseNextMerge();
    await o.watch();
    const facts = studioFlowFacts({
      artifact: "art-rollout-merge",
      flowRun: "fr-art-rollout-merge",
      flow: "change",
      steps: [{ step: "spec", versions: 2, finished: 1 }],
      from: 5000,
      finishedFlow: false,
    });
    const later = facts.find(
      (event) =>
        event.type === "version.recorded" &&
        (event.payload as { number?: number }).number === 2,
    );
    if (!later) throw new Error("missing later version");
    await o.seed([later]);
    await o.watch();
    expect(o.factTypes()).not.toContain("launch.admission-requested");
  });

  test("a different head merged while a checked answer is lost cannot admit a launch", async () => {
    const { o, api } = await rolloutMerge();
    o.code.control.loseNextMerge();
    await o.watch();
    o.code.control.patch(apiRepository, api, {
      head: "other-head",
      state: "merged",
      mergeCommit: "external-commit",
    });
    await o.watch();
    expect(o.run().state).toBe("stopped");
    expect(o.code.control.merges()).toHaveLength(1);
    expect(o.factTypes()).not.toContain("launch.admission-requested");
  });

  test("a delayed merge answer from an older attempt is ignored", async () => {
    const { o, api } = await rolloutMerge();
    const original = o.code.host.merge;
    let release: ((value: { refused: string }) => void) | undefined;
    let releaseSecond: ((value: { merged: string }) => void) | undefined;
    let called: (() => void) | undefined;
    let calledSecond: (() => void) | undefined;
    const entered = new Promise<void>((resolve) => {
      called = resolve;
    });
    const enteredSecond = new Promise<void>((resolve) => {
      calledSecond = resolve;
    });
    let count = 0;
    o.setCodeHost({
      ...o.code.host,
      merge: async (repository, number, head) => {
        count += 1;
        if (count === 1) {
          called?.();
          return new Promise((resolve) => {
            release = resolve;
          });
        }
        if (count === 2) {
          calledSecond?.();
          return new Promise((resolve) => {
            releaseSecond = resolve;
          });
        }
        return original(repository, number, head);
      },
    });
    const old = o.watch();
    await entered;
    expect(o.run().merge?.pulls[0]?.state).toBe("merging");
    const newer = o.watch();
    await enteredSecond;
    release?.({ refused: "late refusal" });
    await old;
    expect(o.run().merge?.pulls[0]?.state).toBe("merging");
    const answer = await original(apiRepository, api, "a1");
    if (!("merged" in answer)) throw new Error("expected merge");
    releaseSecond?.(answer);
    await newer;
    expect(o.run().state).toBe("finished");
    expect(o.code.control.pull(apiRepository, api)?.state).toBe("merged");
  });

  test("an external merge before discovery cannot authorize the other pull or a launch", async () => {
    const { o, api } = await rolloutMerge();
    await o.code.host.merge(apiRepository, api, "a1");
    await o.watch();
    expect(o.code.control.merges()).toHaveLength(1);
    expect(o.run().state).not.toBe("finished");
    expect(o.factTypes()).not.toContain("launch.admission-requested");
  });

  test("a discovered external merge is held even if another service is unreadable", async () => {
    const { o, api } = await rolloutMerge();
    await o.code.host.merge(apiRepository, api, "a1");
    const discover = o.code.host.discover;
    o.setCodeHost({
      ...o.code.host,
      discover: async (repository, branch, base) =>
        repository === webRepository
          ? { unreachable: "unavailable" }
          : discover(repository, branch, base),
    });
    await o.watch();
    expect(o.run().state).toBe("stopped");
    expect(o.code.control.merges()).toHaveLength(1);
    expect(o.factTypes()).not.toContain("launch.admission-requested");
  });

  test("reconciliation stops if a different pull was externally merged concurrently", async () => {
    const { o, api, web } = await rolloutMerge();
    const original = o.code.host.merge;
    let release: ((answer: { merged: string }) => void) | undefined;
    let entered: (() => void) | undefined;
    const pending = new Promise<void>((resolve) => {
      entered = resolve;
    });
    o.setCodeHost({
      ...o.code.host,
      merge: async (repository, number, head) => {
        if (repository !== apiRepository)
          return original(repository, number, head);
        const answer = await original(repository, number, head);
        if (!("merged" in answer)) throw new Error("expected merge");
        entered?.();
        return new Promise((resolve) => {
          release = resolve;
        });
      },
    });
    const first = o.watch();
    await pending;
    await original(webRepository, web, "w1");
    const read = o.code.host.read;
    o.setCodeHost({
      ...o.code.host,
      read: async (repository, number) =>
        repository === apiRepository
          ? { unreachable: "unavailable" }
          : read(repository, number),
    });
    await o.watch();
    release?.({ merged: "merge-api-1" });
    await first;
    expect(o.run().state).toBe("stopped");
    expect(o.run().ended?.kind).toBe("external-merge");
    expect(o.run().merge?.pulls).toMatchObject([
      {
        number: api,
        state: "merged",
        commit: "merge-api-1",
        checked: expect.any(Object),
      },
      { number: web, state: "merged", commit: expect.any(String) },
    ]);
    expect(o.factTypes()).toContain("execution-rollout.wait-changed");
    expect(o.factTypes()).not.toContain("execution-run.stopped");
    expect(o.factTypes()).not.toContain("launch.admission-requested");
  });
});

describe("merging in order (CI-004)", () => {
  test("a request for a missing run is rejected once", async () => {
    const o = orchestrator();
    const request = {
      id: "40000000-0000-4000-8000-000000000004",
      type: "execution-run.resolution-requested",
      version: 1,
      time: "2026-12-14T00:00:00Z",
      producer: "studio",
      actor: { kind: "person", id: "caio" },
      artifact: "art-missing",
      payload: {
        executionRun: "40000000-0000-4000-8000-000000000005",
        execution: "implement",
        roles: ["engineering"],
        note: "Checked.",
      },
    };
    await o.seed([request]);
    await o.handle(request);
    await o.handle(request);
    expect(o.orchestratorFacts()).toHaveLength(1);
    expect(o.orchestratorFacts()[0]).toMatchObject({
      type: "execution-run.resolution-rejected",
      artifact: "art-missing",
      payload: { request: request.id },
    });
  });
  test("an invalid historical fact stops before any merge", async () => {
    const { o } = await inMerge("art-invalid");
    const event = studioFlowFacts({
      artifact: "art-invalid",
      flowRun: "fr-art-invalid",
      flow: "change",
      steps: [{ step: "plan", versions: 1, finished: 0 }],
      from: 1200,
      finishedFlow: false,
    })[0];
    if (!event) throw new Error("missing fixture");
    await o.seedRaw([{ ...event, version: 999 }]);
    const before = o.factTypes();
    const calls = o.code.control.calls().length;
    const result = await o.watch();
    expect(result).toMatchObject({
      kind: "fact-read-refused",
      refusal: { category: "unknown-version" },
    });
    expect(o.code.control.merges()).toEqual([]);
    expect(o.code.control.calls()).toHaveLength(calls);
    expect(o.factTypes()).toEqual(before);
  });
  test("both ready: api then web merge, and the run finishes", async () => {
    const { o } = await inMerge();
    await o.watch();
    expect(o.code.control.merges().map((m) => m.repository)).toEqual([
      apiRepository,
      webRepository,
    ]);
    expect(o.run().state).toBe("finished");
    const types = o.factTypes();
    expect(types.slice(-4)).toEqual([
      "pull-request.merged",
      "pull-request.merged",
      "execution-step.ended",
      "execution-run.finished",
    ]);
  });

  test("one pull request not ready holds both, until it is", async () => {
    const { o, web } = await inMerge();
    o.code.control.patch(webRepository, web, {
      checks: [{ name: "ci", state: "pending" }],
    });
    await o.watch();
    expect(o.code.control.merges()).toEqual([]);
    expect(o.run().state).toBe("going");
    o.code.control.patch(webRepository, web, {
      checks: [{ name: "ci", state: "passed" }],
    });
    await o.watch();
    expect(o.code.control.merges()).toHaveLength(2);
  });

  test("the approval is checked again before merging (FR-008)", async () => {
    const { o } = await inMerge("art-ma");
    await o.seed(
      studioFlowFacts({
        artifact: "art-ma",
        flowRun: "fr-art-ma",
        flow: "change",
        steps: [{ step: "plan", versions: 2, finished: 0 }],
        from: 950,
        finishedFlow: false,
      }).filter(
        (e) =>
          e.type === "version.recorded" &&
          (e.payload as { number: number }).number === 2,
      ),
    );
    await o.watch();
    expect(o.code.control.merges()).toEqual([]);
    expect(o.run().ended?.kind).toBe("approval");
  });
});

describe("waits and failures (FR-014 to FR-018)", () => {
  test("a branch only behind is updated once, recorded, and merged after", async () => {
    const { o, api } = await inMerge();
    o.code.control.patch(apiRepository, api, { behind: true });
    await o.watch();
    expect(
      o.code.control.calls().filter((c) => c === "updateBranch"),
    ).toHaveLength(1);
    expect(o.factTypes()).toContain("pull-request.branch-updated");
    await o.watch();
    expect(o.run().state).toBe("finished");
  });

  test("a conflict sends the run back to implement asking the Runner to bring the base in", async () => {
    const { o, web } = await inMerge();
    o.code.control.patch(webRepository, web, { mergeable: false });
    await o.watch();
    expect(o.code.control.merges()).toEqual([]);
    const last = o.work().at(-1);
    expect(last?.payload.code).toMatchObject({
      branch: "quatilo/art-m",
      prepare: "update",
    });
    expect(last?.payload.input).toMatchObject({
      sentBack: { from: "merge", returns: 1, max: 3 },
    });
    expect(o.run().returns).toEqual({ implement: 1 });
  });

  test("a merge whose answer is lost is read before anything else, and never merged twice (CI-003)", async () => {
    const { o } = await inMerge();
    o.code.control.loseNextMerge();
    await o.watch();
    expect(o.run().merge?.pulls[0]?.state).toBe("merging");
    expect(mergeCalls(o)).toBe(1);
    await o.watch();
    expect(mergeCalls(o)).toBe(2);
    expect(o.code.control.merges().map((m) => m.repository)).toEqual([
      apiRepository,
      webRepository,
    ]);
    expect(o.run().state).toBe("finished");
    const merged = o
      .orchestratorFacts()
      .filter((f) => f.type === "pull-request.merged");
    expect(merged[0]?.payload.commit).toBe(o.code.control.merges()[0]?.commit);
  });

  test("a lost answer that cannot be checked stops the run for a person", async () => {
    const { o } = await inMerge();
    o.code.control.loseNextMerge();
    await o.watch();
    o.code.control.setDown(true);
    await o.watch();
    expect(o.run().state).toBe("stopped");
    expect(o.run().ended?.kind).toBe("merge-unknown");
    expect(mergeCalls(o)).toBe(1);
    const stopped = o.run();
    const request = {
      id: "40000000-0000-4000-8000-000000000001",
      type: "execution-run.resolution-requested",
      version: 1,
      time: "2026-12-14T00:00:00Z",
      producer: "studio",
      actor: { kind: "person", id: "caio" },
      artifact: stopped.artifact,
      payload: {
        executionRun: stopped.id,
        execution: stopped.execution.id,
        roles: ["engineering"],
        note: "Checked the pull request.",
      },
    };
    const wrongArtifact = {
      ...request,
      id: "40000000-0000-4000-8000-000000000011",
      artifact: "other-artifact",
    };
    const wrongExecution = {
      ...request,
      id: "40000000-0000-4000-8000-000000000012",
      payload: { ...request.payload, execution: "other" },
    };
    for (const wrong of [wrongArtifact, wrongExecution]) {
      await o.seed([wrong]);
      await o.handle(wrong);
      await o.handle(wrong);
      expect(o.run().state).toBe("stopped");
      expect(o.orchestratorFacts().at(-1)?.type).toBe(
        "execution-run.resolution-rejected",
      );
      expect(
        o
          .orchestratorFacts()
          .filter((fact) => fact.payload.request === wrong.id),
      ).toHaveLength(1);
    }
    await o.seed([request]);
    await o.handle(request);
    expect(o.run().state).toBe("cancelled");
    expect(o.orchestratorFacts().at(-1)).toMatchObject({
      type: "execution-run.resolved",
      payload: { executionRun: stopped.id, request: request.id },
    });
    await o.handle(request);
    expect(
      o
        .orchestratorFacts()
        .filter((fact) => fact.type === "execution-run.resolved"),
    ).toHaveLength(1);
    expect(mergeCalls(o)).toBe(1);
  });

  test("a partial merge: web refused three times stops the run for a person; api stays merged", async () => {
    const { o } = await inMerge();
    o.code.control.refuseMergesIn(webRepository, "405 protected branch");
    for (let i = 0; i < 3; i += 1) await o.watch();
    expect(mergeCalls(o)).toBe(4);
    expect(o.run().state).toBe("stopped");
    expect(o.run().ended?.kind).toBe("partial-merge");
    expect(o.run().ended?.reason).toContain("405 protected branch");
    expect(o.code.control.merges().map((m) => m.repository)).toEqual([
      apiRepository,
    ]);
    expect(o.orchestratorFacts().at(-1)?.payload).toMatchObject({
      merged: ["api"],
    });
    const stopped = o.run();
    const request = {
      id: "40000000-0000-4000-8000-000000000002",
      type: "execution-run.resolution-requested",
      version: 1,
      time: "2026-12-14T00:00:00Z",
      producer: "studio",
      actor: { kind: "person", id: "caio" },
      artifact: stopped.artifact,
      payload: {
        executionRun: stopped.id,
        execution: stopped.execution.id,
        roles: ["engineering"],
        note: "Reconciled.",
      },
    };
    await o.seed([request]);
    const executions = o.workspace.content.executions;
    o.workspace.content.executions = {
      "implement.yaml": { ...implementYaml, restart: { roles: ["product"] } },
    };
    await o.handle(request);
    expect(o.run().state).toBe("stopped");
    expect(o.orchestratorFacts().at(-1)?.type).toBe(
      "execution-run.resolution-rejected",
    );
    const retry = {
      ...request,
      id: "40000000-0000-4000-8000-000000000003",
      payload: { ...request.payload, roles: ["product"] },
    };
    await o.seed([retry]);
    await o.handle(retry);
    expect(o.run().state).toBe("cancelled");
    expect(o.orchestratorFacts().at(-1)?.type).toBe("execution-run.resolved");
    expect(mergeCalls(o)).toBe(4);
    o.workspace.content.executions = executions;
  });

  test("an unreachable code host waits; past the wait time the run is cancelled", async () => {
    const { o } = await inMerge();
    o.code.control.setDown(true);
    await o.watch();
    expect(o.run().state).toBe("going");
    o.clock.advance(61 * 60_000);
    await o.watch();
    expect(o.run().ended?.kind).toBe("merge-timeout");
  });

  test("services or options made invalid during the wait hold the merge until corrected", async () => {
    const { o, web } = await inMerge();
    o.code.control.patch(webRepository, web, {
      checks: [{ name: "ci", state: "pending" }],
    });
    await o.watch();
    expect(o.run().merge?.observed).toBe(true);
    const services = o.workspace.content.services;
    o.workspace.content.services = { "api.yaml": { version: 1 } };
    o.code.control.patch(webRepository, web, {
      checks: [{ name: "ci", state: "passed" }],
    });
    await o.watch();
    expect(o.code.control.merges()).toEqual([]);
    o.workspace.content.services = services;
    o.workspace.content.options = { unknown: true };
    await o.watch();
    expect(o.code.control.merges()).toEqual([]);
    expect(o.run().state).toBe("going");
    o.workspace.content.options = null;
    await o.watch();
    expect(o.code.control.merges()).toHaveLength(2);
  });

  test("no open pull request at all cancels: nothing to merge", async () => {
    const o = orchestrator();
    await o.approve("art-none");
    await o.endWaiting(done);
    await o.endWaiting(done);
    await o.watch();
    expect(o.run().ended?.kind).toBe("nothing-to-merge");
  });

  test("a token removed before the merge step cancels it at its start (setup)", async () => {
    const o = orchestrator();
    await o.approve("art-tok");
    await o.endWaiting(done);
    o.code.control.setToken(null);
    await o.endWaiting(done);
    expect(o.run().ended?.kind).toBe("setup");
  });

  test("a restart in the middle of a merge resumes from the store", async () => {
    const { o } = await inMerge();
    o.code.control.loseNextMerge();
    await o.watch();
    await o.watch();
    expect(o.run().state).toBe("finished");
    expect(o.code.control.merges()).toHaveLength(2);
  });
});

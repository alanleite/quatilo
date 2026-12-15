import { describe, expect, test } from "bun:test";
import type { FactRead } from "../../src/app/handle-fact.ts";
import type { PluginInvocation } from "../../src/domain/capability-plugins.ts";
import { createFakeCapabilityPlugins } from "../../src/testing/capability-plugins.fake.ts";
import {
  apiRepository,
  implementYaml,
  studioFlowFacts,
  webRepository,
} from "../../src/testing/fixtures.ts";
import { done, orchestrator } from "./harness.ts";

const artifact = "art-rollout-races";
const flowRun = `fr-${artifact}`;
const bytes = (value: unknown) =>
  new TextEncoder().encode(JSON.stringify(value));

async function inMerge() {
  const o = orchestrator();
  o.workspace.content.executions["implement.yaml"] = {
    ...implementYaml,
    rollout: { flow: "change", step: "spec" },
  };
  const specHash = await o.content.put(new TextEncoder().encode("# Spec"));
  const rolloutHash = await o.content.put(
    bytes({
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
  );
  const events = studioFlowFacts({
    artifact,
    flowRun,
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
  return { o, api, web, specHash, rolloutHash };
}

type Harness = Awaited<ReturnType<typeof inMerge>>;
type Answer = (request: PluginInvocation) => Promise<unknown>;

function providers(
  o: Harness["o"],
  answer?: (request: PluginInvocation) => Promise<Record<string, unknown>>,
) {
  const calls: PluginInvocation[] = [];
  const handler: Answer = async (request) => {
    calls.push(request);
    const data = answer === undefined ? {} : await answer(request);
    return {
      capability: request.capability,
      version: 1,
      operation: request.operation,
      data: {
        ...(request.data as object),
        existence: "present",
        observedAt: o.clock.now(),
        ...data,
      },
    };
  };
  const handlers = { flags: handler, metrics: handler };
  o.setCapabilities(createFakeCapabilityPlugins(handlers, o.clock));
  return { calls, handlers };
}

function noAdmission(o: Harness["o"]) {
  expect(o.factTypes()).not.toContain("launch.admission-requested");
}

function resolveHold(o: Harness["o"]): FactRead {
  const hold = o
    .orchestratorFacts()
    .findLast((fact) => fact.type === "execution-rollout.wait-changed");
  if (typeof hold?.id !== "string") throw new Error("there is no rollout hold");
  return {
    id: "40000000-0000-4000-8000-000000000096",
    type: "execution-run.resolution-requested",
    artifact,
    causedBy: hold.id,
    actor: { kind: "person", id: "caio" },
    payload: {
      executionRun: o.run().id,
      execution: "implement",
      roles: ["engineering"],
      note: "Close the held execution",
    },
  };
}

async function staleApproval(o: Harness["o"]) {
  const later = studioFlowFacts({
    artifact,
    flowRun,
    flow: "change",
    steps: [{ step: "spec", versions: 2, finished: 1 }],
    from: 5000,
    finishedFlow: false,
  }).find(
    (event) =>
      event.type === "version.recorded" &&
      (event.payload as { number?: number }).number === 2,
  );
  if (!later) throw new Error("missing later version");
  await o.seed([later]);
}

describe("rollout resource gate", () => {
  test("checks the exact flag and every metric before each PR", async () => {
    const { o } = await inMerge();
    const { calls } = providers(o);
    await o.watch();
    expect(
      calls.map(({ capability, operation, data }) => ({
        capability,
        operation,
        data,
      })),
    ).toEqual(
      Array.from({ length: 2 }, () => [
        {
          capability: "flags" as const,
          operation: "exists",
          data: { flag: "flag", environment: "production" },
        },
        {
          capability: "metrics" as const,
          operation: "exists",
          data: { metric: "orders", service: "api", environment: "production" },
        },
        {
          capability: "metrics" as const,
          operation: "exists",
          data: { metric: "errors", service: "api", environment: "production" },
        },
      ]).flat(),
    );
    expect(o.code.control.merges().map((merge) => merge.repository)).toEqual([
      apiRepository,
      webRepository,
    ]);
    expect(
      o.factTypes().filter((type) => type === "launch.admission-requested"),
    ).toHaveLength(1);
  });

  for (const [name, answer] of [
    [
      "absent flag",
      (r: PluginInvocation) =>
        r.capability === "flags" ? { existence: "absent" } : {},
    ],
    [
      "absent product metric",
      (r: PluginInvocation) =>
        (r.data as { metric?: string }).metric === "orders"
          ? { existence: "absent" }
          : {},
    ],
    [
      "absent protection metric",
      (r: PluginInvocation) =>
        (r.data as { metric?: string }).metric === "errors"
          ? { existence: "absent" }
          : {},
    ],
    ["unknown", () => ({ existence: "unknown" })],
    ["invalid", () => ({ existence: "perhaps" })],
    [
      "wrong flag",
      (r: PluginInvocation) =>
        r.capability === "flags" ? { flag: "another" } : {},
    ],
    [
      "wrong metric",
      (r: PluginInvocation) =>
        r.capability === "metrics" ? { metric: "another" } : {},
    ],
    [
      "wrong service",
      (r: PluginInvocation) =>
        r.capability === "metrics" ? { service: "another" } : {},
    ],
    ["wrong environment", () => ({ environment: "staging" })],
    ["invalid time", () => ({ observedAt: "not-a-date" })],
    ["future time", () => ({ observedAt: "2099-01-01T00:00:00.000Z" })],
    ["stale time", () => ({ observedAt: "2026-12-08T11:58:59.000Z" })],
  ] as const) {
    test(`${name} cannot authorize a merge`, async () => {
      const { o } = await inMerge();
      providers(o, async (request) => answer(request));
      await o.watch();
      expect(o.code.control.merges()).toEqual([]);
      noAdmission(o);
      expect(o.run().state).not.toBe("finished");
    });
  }

  test("a missing capability or failed provider cannot authorize a merge", async () => {
    for (const mode of ["missing", "failed"] as const) {
      const { o } = await inMerge();
      if (mode === "failed")
        providers(o, async () => {
          throw new Error("offline");
        });
      await o.watch();
      expect(o.code.control.merges()).toEqual([]);
      noAdmission(o);
    }
  });

  test("an inventory timeout remains pending and never authorizes a merge", async () => {
    const { o } = await inMerge();
    providers(o);
    const original = o.ports.capabilities;
    if (!original) throw new Error("missing capabilities");
    o.setCapabilities({
      ...original,
      invoke: async () => ({
        kind: "hold",
        reason: "timeout",
        effectMayHaveHappened: false,
      }),
    });
    await o.watch();
    expect(o.code.control.merges()).toEqual([]);
    expect(o.run().ended).toMatchObject({
      kind: "resource-check",
      reason: expect.stringContaining("timeout"),
    });
    noAdmission(o);
  });

  test("a transient resource hold resumes the same run only after a valid check", async () => {
    const { o } = await inMerge();
    const id = o.run().id;
    providers(o, async () => ({ existence: "absent" }));
    await o.watch();
    expect(o.run().ended?.kind).toBe("resource-check");
    await o.watch();
    expect(
      o.factTypes().filter((type) => type === "execution-rollout.wait-changed"),
    ).toHaveLength(1);
    expect(o.code.control.merges()).toEqual([]);
    providers(o);
    await o.watch();
    expect(o.run().id).toBe(id);
    expect(o.run().state).toBe("going");
    expect(o.code.control.merges()).toEqual([]);
    await o.watch();
    expect(o.run().state).toBe("finished");
    expect(
      o
        .orchestratorFacts()
        .filter(
          (fact) =>
            fact.type === "execution-rollout.wait-changed" &&
            fact.payload.pending === null,
        ),
    ).toHaveLength(1);
    expect(o.code.control.merges()).toHaveLength(2);
  });

  test("a resource hold becomes a manual hold if a pull is merged externally", async () => {
    const { o, api } = await inMerge();
    providers(o, async () => ({ existence: "absent" }));
    await o.watch();
    await o.code.host.merge(apiRepository, api, "a1");
    await o.watch();
    expect(o.run().ended?.kind).toBe("external-merge");
    providers(o);
    await o.watch();
    expect(o.code.control.merges()).toHaveLength(1);
    expect(
      o
        .orchestratorFacts()
        .filter((fact) => fact.type === "execution-rollout.wait-changed")
        .map((fact) => fact.payload.pending),
    ).toEqual([
      expect.objectContaining({ kind: "resource-check" }),
      expect.objectContaining({ kind: "external-merge" }),
    ]);
    noAdmission(o);
  });

  test("acknowledgement wins over in-flight evidence and replay adds no effect", async () => {
    const { o } = await inMerge();
    await o.watch();
    expect(o.run().ended?.reason).toContain("not configured");
    const request = resolveHold(o);
    providers(o, async () => {
      await o.handle(request);
      return {};
    });
    await o.watch();
    await o.watch();
    expect(o.code.control.merges()).toEqual([]);
    noAdmission(o);
    expect(o.run().state).toBe("cancelled");
    expect(
      o.factTypes().filter((type) => type === "execution-run.resolved"),
    ).toHaveLength(1);
  });

  test("evidence can clear a hold, and a later hold cannot use the stale request", async () => {
    const { o } = await inMerge();
    await o.watch();
    const request = resolveHold(o);
    providers(o);
    await o.watch();
    expect(o.run().state).toBe("going");
    providers(o, async () => ({ existence: "absent" }));
    await o.watch();
    expect(o.run().ended?.kind).toBe("resource-check");
    await o.handle(request);
    expect(o.run().state).toBe("stopped");
    expect(o.factTypes()).toContain("execution-run.resolution-rejected");
    expect(o.code.control.merges()).toEqual([]);
    noAdmission(o);
  });
});

describe("rollout checks under concurrent changes", () => {
  test("a provider configuration change while checking cannot authorize a merge", async () => {
    const { o } = await inMerge();
    let changed = false;
    const configured = providers(o, async () => {
      if (!changed) {
        changed = true;
        configured.handlers.metrics = async () => ({});
      }
      return {};
    });
    await o.watch();
    expect(changed).toBe(true);
    expect(o.code.control.merges()).toEqual([]);
    noAdmission(o);
  });

  test("a generation change after all provider answers but before the decision blocks the merge", async () => {
    const { o } = await inMerge();
    providers(o);
    const original = o.ports.capabilities;
    if (!original) throw new Error("missing capabilities");
    let calls = 0;
    o.setCapabilities({
      ...original,
      generation: async () => {
        calls += 1;
        const generation = await original.generation();
        return calls >= 3 ? "changed-generation" : generation;
      },
    });
    await o.watch();
    expect(calls).toBeGreaterThanOrEqual(3);
    expect(o.code.control.merges()).toEqual([]);
    noAdmission(o);
  });

  test("evidence expiring during the last generation check cannot authorize a merge", async () => {
    const { o } = await inMerge();
    providers(o);
    const original = o.ports.capabilities;
    if (!original) throw new Error("missing capabilities");
    let calls = 0;
    o.setCapabilities({
      ...original,
      generation: async () => {
        calls += 1;
        if (calls === 3) o.clock.advance(60_001);
        return original.generation();
      },
    });
    await o.watch();
    expect(calls).toBeGreaterThanOrEqual(3);
    expect(o.code.control.merges()).toEqual([]);
    noAdmission(o);
  });

  test("approval changing during a provider call blocks the first merge", async () => {
    const { o } = await inMerge();
    let changed = false;
    providers(o, async () => {
      if (!changed) {
        changed = true;
        await staleApproval(o);
      }
      return {};
    });
    await o.watch();
    expect(changed).toBe(true);
    expect(o.code.control.merges()).toEqual([]);
    noAdmission(o);
  });

  test("a changed run revision discards a successful batch before merging", async () => {
    const { o } = await inMerge();
    let batches = 0;
    providers(o, async (request) => {
      if (request.capability !== "flags") return {};
      batches += 1;
      if (batches !== 1) return { existence: "absent" };
      await o.ports.store.transaction(async (tx) => {
        const run = o.run();
        await o.ports.store.saveRun(tx, { ...run, revision: run.revision + 1 });
        return { commit: true, result: null };
      });
      return {};
    });
    await o.watch();
    expect(batches).toBe(2);
    expect(o.code.control.merges()).toEqual([]);
    noAdmission(o);
  });

  test("a required approved file disappearing during a provider call blocks the merge", async () => {
    const { o, specHash } = await inMerge();
    let missing = false;
    o.setContent({
      read: async (hash) =>
        missing && hash === specHash
          ? { kind: "missing" }
          : o.content.read(hash),
    });
    providers(o, async () => {
      missing = true;
      return {};
    });
    await o.watch();
    expect(missing).toBe(true);
    expect(o.code.control.merges()).toEqual([]);
    noAdmission(o);
  });

  test("an unexpected content read error is held without exposing its message", async () => {
    const { o } = await inMerge();
    providers(o);
    o.setContent({
      read: async () => {
        throw new Error("provider secret");
      },
    });
    await o.watch();
    expect(o.code.control.merges()).toEqual([]);
    expect(o.run().state).toBe("stopped");
    expect(JSON.stringify(o.orchestratorFacts())).not.toContain(
      "provider secret",
    );
    noAdmission(o);
  });

  test("an unexpected provider error is held without exposing its message", async () => {
    const { o } = await inMerge();
    providers(o);
    const original = o.ports.capabilities;
    if (!original) throw new Error("missing capabilities");
    o.setCapabilities({
      ...original,
      invoke: async () => {
        throw new Error("provider secret");
      },
    });
    await o.watch();
    expect(o.code.control.merges()).toEqual([]);
    expect(o.run().state).toBe("stopped");
    expect(JSON.stringify(o.orchestratorFacts())).not.toContain(
      "provider secret",
    );
    expect(o.reports.join(" ")).not.toContain("provider secret");
    noAdmission(o);
  });

  test("a required resource disappearing between PRs stops before the second", async () => {
    const { o } = await inMerge();
    let checks = 0;
    providers(o, async (request) => {
      if (request.capability === "flags") checks += 1;
      return checks === 2 && request.capability === "metrics"
        ? { existence: "absent" }
        : {};
    });
    await o.watch();
    expect(checks).toBe(2);
    expect(o.code.control.merges().map((merge) => merge.repository)).toEqual([
      apiRepository,
    ]);
    noAdmission(o);
  });

  test("approval changing between PRs prevents the second merge and admission", async () => {
    const { o } = await inMerge();
    providers(o);
    const merge = o.code.host.merge;
    o.setCodeHost({
      ...o.code.host,
      merge: async (repository, number, head) => {
        const answer = await merge(repository, number, head);
        if (repository === apiRepository) await staleApproval(o);
        return answer;
      },
    });
    await o.watch();
    expect(o.code.control.merges().map((entry) => entry.repository)).toEqual([
      apiRepository,
    ]);
    noAdmission(o);
  });

  test("approval changing while the final merge is in flight prevents admission", async () => {
    const { o } = await inMerge();
    providers(o);
    const merge = o.code.host.merge;
    o.setCodeHost({
      ...o.code.host,
      merge: async (repository, number, head) => {
        const answer = await merge(repository, number, head);
        if (repository === webRepository) await staleApproval(o);
        return answer;
      },
    });
    await o.watch();
    expect(o.code.control.merges()).toHaveLength(2);
    noAdmission(o);
    expect(o.run().state).not.toBe("finished");
  });

  test("a fresh watcher reconciles a lost answer before rechecking the next PR", async () => {
    const { o } = await inMerge();
    const { calls } = providers(o);
    o.code.control.loseNextMerge();
    await o.watch();
    expect(o.run().merge?.pulls[0]?.state).toBe("merging");
    expect(calls).toHaveLength(3);
    const { watchMerges } = await import("../../src/app/watch-merges.ts");
    await watchMerges({ ...o.ports });
    expect(o.code.control.merges().map((merge) => merge.repository)).toEqual([
      apiRepository,
      webRepository,
    ]);
    expect(calls).toHaveLength(6);
    expect(
      o.factTypes().filter((type) => type === "launch.admission-requested"),
    ).toHaveLength(1);
  });

  test("approval changing after a lost final merge answer prevents admission on restart", async () => {
    const { o } = await inMerge();
    providers(o);
    const merge = o.code.host.merge;
    o.setCodeHost({
      ...o.code.host,
      merge: async (repository, number, head) => {
        if (repository === webRepository) o.code.control.loseNextMerge();
        return merge(repository, number, head);
      },
    });
    await o.watch();
    expect(o.code.control.merges()).toHaveLength(2);
    expect(o.run().merge?.pulls[1]?.state).toBe("merging");
    await staleApproval(o);
    const { watchMerges } = await import("../../src/app/watch-merges.ts");
    await watchMerges({ ...o.ports });
    expect(o.code.control.merges()).toHaveLength(2);
    noAdmission(o);
    expect(o.run().state).not.toBe("finished");
  });
});

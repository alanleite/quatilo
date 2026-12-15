import { expect, test } from "bun:test";
import {
  type LaunchChoice,
  readEvent,
  rolloutSchema,
} from "@quatilo/contracts";
import { handleLaunchFact } from "../../src/app/managed-launch.ts";
import {
  watchLaunchAlerts,
  watchLaunches,
} from "../../src/app/watch-launches.ts";
import {
  addMinutes,
  type ManagedLaunch,
  queuedLaunch,
} from "../../src/domain/managed-launch.ts";
import type { Pull } from "../../src/domain/run.ts";
import { createFakeCapabilityPlugins } from "../../src/testing/capability-plugins.fake.ts";
import { hashOf, started } from "../../src/testing/fixtures.ts";
import { orchestrator } from "./harness.ts";

test("a complete checked admission starts at most one launch when replayed", async () => {
  const o = orchestrator();
  const run = started().run;
  const rollout = {
    flowRun: run.flowRun,
    flow: "change",
    step: "spec",
    version: 1,
    specHash: hashOf(1),
    rolloutHash: hashOf(2),
  };
  const pull: Pull = {
    service: "api",
    repository: "example/api",
    number: 1,
    url: "https://example.com/pr/1",
    head: "head",
    commit: "merged",
    state: "merged",
    updateAskedAt: null,
    checked: {
      head: "head",
      attempt: "attempt",
      generation: "generation",
      observed: [],
    },
  };
  const event = readEvent({
    order: 40,
    id: "10000000-0000-4000-8000-000000000040",
    type: "launch.admission-requested",
    version: 1,
    time: o.clock.now(),
    producer: "orchestrator",
    actor: { kind: "component", id: "orchestrator" },
    artifact: run.artifact,
    flowRun: run.flowRun,
    payload: {
      executionRun: run.id,
      approved: rollout,
      pulls: [
        {
          service: pull.service,
          repository: pull.repository,
          number: 1,
          head: "head",
          commit: "merged",
        },
      ],
    },
  });
  if (!event.ok) throw new Error("invalid launch fixture");
  const read = () =>
    o.ports.store.transaction(async (tx) => {
      await handleLaunchFact(o.ports, event.event, tx);
      return { commit: true, result: null };
    });
  const merge = {
    startedAt: o.clock.now(),
    reviewPausedAt: null,
    refusals: 0,
    observed: true,
    pulls: [pull],
  };
  const save = (state: "going" | "finished") =>
    o.ports.store.transaction(async (tx) => {
      await o.ports.store.saveRun(tx, { ...run, rollout, state, merge });
      return { commit: true, result: null };
    });
  await save("going");
  await read();
  expect(o.factTypes()).toEqual([]);
  await save("finished");
  await read();
  await read();
  expect(o.factTypes()).toEqual(["launch.progress-changed"]);
  await o.db.transaction(async (tx) => {
    tx.state.knownArtifacts.add(run.artifact);
    tx.state.archivedArtifacts.add(run.artifact);
    return { commit: true, result: null };
  });
  await watchLaunches(o.ports);
  expect(o.orchestratorFacts().at(-1)?.payload).toMatchObject({
    stage: "queued",
    reason: "The artifact is archived.",
  });
  await o.db.transaction(async (tx) => {
    tx.state.archivedArtifacts.delete(run.artifact);
    return { commit: true, result: null };
  });
  o.clock.advance(60_000);
  await watchLaunches(o.ports);
  expect(o.orchestratorFacts().at(-1)?.payload).toMatchObject({
    stage: "held",
    reason: "The approved rollout files cannot be verified.",
  });
});

test("a service breach holds its other area, while only the group breach disables and ends", async () => {
  const o = orchestrator();
  const due = o.clock.now();
  const exposedAt = addMinutes(due, -60);
  const windowEnd = addMinutes(due, 23 * 60);
  if (exposedAt === null || windowEnd === null)
    throw new Error("invalid clock");
  const admitted = ["checkout", "payment", "search"].map((area, index) => {
    const service = area === "search" ? "web" : "api";
    const launch = `10000000-0000-4000-8000-00000000000${index + 1}`;
    const initial = queuedLaunch({
      artifact: area,
      launch,
      execution: "implement",
      order: index + 1,
      now: due,
    });
    const policy = rolloutSchema.parse({
      version: 1,
      area,
      service,
      environment: "test",
      flag: `${area}-flag`,
      experiment: {
        name: area,
        variants: ["a", "b"],
        allocations: [50, 50],
        treatment: "b",
      },
      productMetric: { name: "clicks", minimumSample: 1, anomalyRules: [] },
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
    });
    return {
      ...initial,
      policy,
      claimed: true,
      effects: { configure: "confirmed", target: "confirmed" },
      guardrail: {
        metric: "all-errors",
        minimumSample: 1,
        anomalyRules: [],
        worseWhen: "higher",
        limit: 5,
      },
      verifiedThrough: exposedAt,
      view: {
        ...initial.view,
        area,
        service,
        environment: "test",
        stage: "observing",
        exposedAt,
        windowEnd,
        nextCheckAt: due,
      },
    } satisfies ManagedLaunch;
  });
  await o.ports.store.transaction(async (tx) => {
    for (const launch of admitted) {
      tx.state.knownArtifacts.add(launch.artifact);
      await o.ports.store.saveManagedLaunch(tx, launch);
    }
    return { commit: true, result: null };
  });
  const effects: unknown[] = [];
  let serviceBreach = true;
  o.setCapabilities(
    createFakeCapabilityPlugins(
      {
        metrics: async (request) => {
          const {
            minimumSample: _minimumSample,
            rules: _rules,
            ...identity
          } = request.data as Record<string, unknown>;
          return {
            capability: "metrics",
            operation: "observeEvidence",
            version: 1,
            data: {
              ...identity,
              source: "synthetic",
              observedAt: due,
              sampleCount: 20,
              anomalies: [],
              value:
                serviceBreach &&
                identity.metric === "all-errors" &&
                identity.service === "api"
                  ? 7
                  : identity.experiment === "checkout" &&
                      identity.variant === "b"
                    ? 2
                    : 0,
            },
          };
        },
        flags: async (request) => {
          effects.push(request.data);
          return {
            capability: "flags",
            operation: "set",
            version: 1,
            data: {
              ...(request.data as object),
              observedAt: due,
              state: "applied",
            },
          };
        },
        experiments: async (request) => {
          effects.push(request.data);
          return {
            capability: "experiments",
            operation: "end",
            version: 1,
            data: {
              ...(request.data as object),
              observedAt: due,
              state: "ended",
            },
          };
        },
      },
      o.clock,
    ),
  );
  const state = () =>
    o.ports.store.transaction(async (tx) => ({
      commit: false,
      result: await Promise.all(
        admitted.map((run) => o.ports.store.managedLaunch(tx, run.view.launch)),
      ),
    }));
  await watchLaunches(o.ports);
  expect((await state()).map((run) => run?.view.stage)).toEqual([
    "protecting",
    "held",
    "observing",
  ]);
  await Promise.all([watchLaunches(o.ports), watchLaunchAlerts(o.ports)]);
  await watchLaunches(o.ports);
  expect((await state()).map((run) => run?.view.stage)).toEqual([
    "protected",
    "held",
    "observing",
  ]);
  expect(effects).toEqual([
    expect.objectContaining({ flag: "checkout-flag", percentage: 0 }),
    expect.objectContaining({ experiment: "checkout" }),
  ]);

  const held = (await state())[1];
  if (!held?.view.pending) throw new Error("service hold has no request");
  const answer = () =>
    o
      .orchestratorFacts()
      .findLast(({ type }) => type === "launch.decision-answered")?.payload;
  const decision = (
    request: string,
    action: LaunchChoice,
    roles = ["engineering"],
  ) => {
    const parsed = readEvent({
      order: 41,
      id: o.ports.ids.next(),
      type: "launch.decision-requested",
      version: 1,
      time: due,
      producer: "studio",
      actor: { kind: "person", id: "ana" },
      artifact: held.artifact,
      payload: { launch: held.view.launch, request, action, roles, note: "" },
    });
    if (!parsed.ok) throw new Error("invalid decision fixture");
    return () =>
      o.ports.store.transaction(async (tx) => {
        await handleLaunchFact(o.ports, parsed.event, tx);
        return { commit: true, result: null };
      });
  };
  await decision(o.ports.ids.next(), "disable")();
  await watchLaunches(o.ports);
  expect(answer()).toMatchObject({
    accepted: false,
    reason: "This launch request is no longer current.",
  });
  expect((await state())[1]?.view).toEqual(held.view);
  const request = held.view.pending.id;
  await decision(request, "disable", ["product"])();
  expect(answer()).toMatchObject({
    accepted: false,
    reason: "The recorded roles do not authorize this decision.",
  });
  await o.db.transaction(async (tx) => {
    tx.state.archivedArtifacts.add(held.artifact);
    return { commit: true, result: null };
  });
  await decision(request, "disable")();
  expect(answer()).toMatchObject({
    accepted: false,
    reason: "This artifact is archived.",
  });
  await o.db.transaction(async (tx) => {
    tx.state.archivedArtifacts.delete(held.artifact);
    return { commit: true, result: null };
  });
  const handoff = decision(request, "service-reversal");
  await handoff();
  expect(answer()).toMatchObject({ accepted: true });
  const count = o.factTypes(held.artifact).length;
  await handoff();
  expect(o.factTypes(held.artifact)).toHaveLength(count);
  const pending = (await state())[1]?.view.pending;
  expect(pending).toMatchObject({
    kind: "service-handoff",
    actions: ["recheck", "disable"],
  });
  if (!pending) throw new Error("the handoff request was lost");
  expect(pending.id).not.toBe(request);
  serviceBreach = false;
  await decision(pending.id, "recheck")();
  o.clock.advance(1_000);
  await watchLaunches(o.ports);
  expect((await state())[1]?.view).toMatchObject({
    stage: "observing",
    pending: null,
  });
  expect(effects).toHaveLength(2);
});

test("a legacy comparison wait keeps its window, holds on overflow and opens only one eligible request", async () => {
  const o = orchestrator();
  const now = o.clock.now();
  const exposedAt = addMinutes(now, -25 * 60);
  const windowEnd = addMinutes(now, -60);
  const launch = "10000000-0000-4000-8000-000000000001";
  const initial = queuedLaunch({
    artifact: "a",
    launch,
    execution: "implement",
    order: 1,
    now,
  });
  const policy = rolloutSchema.parse({
    version: 1,
    area: "checkout",
    service: "api",
    environment: "test",
    flag: "checkout",
    experiment: {
      name: "checkout",
      variants: ["a", "b"],
      allocations: [50, 50],
      treatment: "b",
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
    decisionCriteria: "Review orders.",
    irreversibleEffects: [],
  });
  const legacy: ManagedLaunch = {
    ...initial,
    policy,
    claimed: true,
    verifiedThrough: windowEnd,
    guardrail: {
      metric: "service-errors",
      minimumSample: 1,
      anomalyRules: [],
      worseWhen: "higher",
      limit: 1,
    },
    effects: { configure: "confirmed", target: "confirmed" },
    view: {
      ...initial.view,
      stage: "awaiting-comparison",
      exposedAt,
      windowEnd,
      nextCheckAt: now,
      pending: {
        id: o.ports.ids.next(),
        kind: "comparison",
        actions: ["disable"],
        reason: "Waiting for the product metric comparison.",
      },
    },
  };
  await o.ports.store.transaction(async (tx) => {
    await o.ports.store.saveManagedLaunch(tx, legacy);
    return { commit: true, result: null };
  });
  let overflow = true;
  o.setCapabilities(
    createFakeCapabilityPlugins(
      {
        metrics: async (request) => {
          const {
            minimumSample: _,
            rules: __,
            ...identity
          } = request.data as Record<string, unknown>;
          return {
            capability: request.capability,
            operation: request.operation,
            version: 1,
            data: {
              ...identity,
              source: "test",
              value: 0,
              sampleCount: 10,
              anomalies: [],
              observedAt: o.clock.now(),
            },
          };
        },
        experiments: async (request) => {
          const {
            minimumSample: _,
            rules: __,
            ...identity
          } = request.data as Record<string, unknown>;
          expect(identity).toMatchObject({ windowStart: exposedAt, windowEnd });
          return {
            capability: request.capability,
            operation: request.operation,
            version: 1,
            data: {
              ...identity,
              source: "test",
              observedAt: o.clock.now(),
              groups: [
                {
                  variant: "a",
                  value: overflow ? -Number.MAX_VALUE : -1,
                  sampleCount: 10,
                  anomalies: [],
                },
                {
                  variant: "b",
                  value: overflow ? Number.MAX_VALUE : 0,
                  sampleCount: 10,
                  anomalies: [],
                },
              ],
            },
          };
        },
      },
      o.clock,
    ),
  );
  const state = () =>
    o.ports.store.transaction(async (tx) => ({
      commit: false,
      result: await o.ports.store.managedLaunch(tx, launch),
    }));
  await watchLaunches(o.ports);
  expect(await state()).toMatchObject({
    comparison: { status: "unavailable", reason: "invalid" },
    view: { stage: "held", pending: { actions: ["recheck", "disable"] } },
  });
  overflow = false;
  o.clock.advance(3_600_000);
  await Promise.all([watchLaunches(o.ports), watchLaunches(o.ports)]);
  const ready = await state();
  expect(ready).toMatchObject({
    comparison: { status: "ready", difference: 1 },
    view: {
      stage: "awaiting-comparison",
      pending: { actions: ["promote", "disable", "recheck"] },
    },
  });
  expect(o.factTypes()).toEqual([
    "launch.protection-checked",
    "launch.comparison-recorded",
    "launch.progress-changed",
    "launch.protection-checked",
    "launch.comparison-recorded",
    "launch.progress-changed",
  ]);
  o.clock.advance(3_600_000);
  await watchLaunches(o.ports);
  expect((await state())?.view.pending?.id).toBe(ready?.view.pending?.id);
});

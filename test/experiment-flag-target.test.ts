import { expect, test } from "bun:test";
import { createFakeCapabilityPlugins } from "../apps/orchestrator/src/testing/capability-plugins.fake.ts";
import { createFakeExperimentSimulator } from "../apps/orchestrator/src/testing/experiment-simulator.fake.ts";
import { createFakeFlags } from "../packages/orchestrator-plugin-flags/src/testing";

const now = "2026-12-12T00:00:00Z";

test("split assignments carry the observed flag target identity", async () => {
  const experiments = createFakeExperimentSimulator();
  const flags = createFakeFlags(() => now);
  const host = createFakeCapabilityPlugins(
    {
      experiments: async (request) => ({
        capability: request.capability,
        version: 1,
        operation: request.operation,
        data: await experiments.invoke(
          {
            operation: request.operation,
            ...(request.data as object),
          } as Parameters<typeof experiments.invoke>[0],
          now,
        ),
      }),
      flags: async (request) =>
        flags({
          capability: request.capability,
          version: 1,
          operation: request.operation,
          data: request.data,
        }),
    },
    { now: () => now },
  );
  const common = { now, maxAgeMs: 1000 };
  const split = {
    experiment: "checkout",
    operationId: "split",
    variants: ["control", "treatment"],
    allocations: [50, 50],
    flag: "checkout-flag",
    treatment: "treatment",
  };
  expect(
    await host.invoke({
      capability: "experiments",
      operation: "configureSplit",
      data: split,
      experimentHistory: { kind: "known", unresolved: [] },
      ...common,
    }),
  ).toMatchObject({ kind: "ok", data: split });

  const target = {
    flag: split.flag,
    environment: "stage",
    operationId: "target",
    experiment: split.experiment,
    variant: split.treatment,
  };
  expect(
    await host.invoke({
      capability: "flags",
      operation: "setTarget",
      data: target,
      ...common,
    }),
  ).toMatchObject({ kind: "ok", data: target });
  const observed = await host.invoke({
    capability: "flags",
    operation: "observeTarget",
    data: {
      flag: target.flag,
      environment: target.environment,
      operationId: target.operationId,
    },
    ...common,
  });
  expect(observed).toMatchObject({ kind: "ok", data: target });
  if (observed.kind !== "ok") throw new Error("target observation failed");
  const observedTarget = observed.data as typeof target;

  const seen = new Set<string>();
  for (let index = 0; index < 100; index++) {
    const request = {
      capability: "experiments" as const,
      operation: "assignSplit",
      data: { experiment: split.experiment, subject: `subject-${index}` },
      ...common,
    };
    const assignment = await host.invoke(request);
    expect(await host.invoke(request)).toEqual(assignment);
    expect(assignment).toMatchObject({
      kind: "ok",
      data: { ...split, subject: request.data.subject },
    });
    if (assignment.kind !== "ok") throw new Error("assignment failed");
    const assigned = assignment.data as typeof split & { variant: string };
    seen.add(assigned.variant);
    expect({
      flag: assigned.flag,
      experiment: assigned.experiment,
      variant: assigned.treatment,
    }).toEqual({
      flag: observedTarget.flag,
      experiment: observedTarget.experiment,
      variant: observedTarget.variant,
    });
  }
  expect(seen).toEqual(new Set(split.variants));

  for (const mismatch of [{ experiment: "other" }, { variant: "control" }]) {
    const wrong = { ...target, ...mismatch };
    expect(
      await host.invoke({
        capability: "flags",
        operation: "setTarget",
        data: wrong,
        ...common,
      }),
    ).toMatchObject({ kind: "hold" });
    expect({
      flag: observedTarget.flag,
      experiment: observedTarget.experiment,
      variant: observedTarget.variant,
    }).not.toEqual({
      flag: wrong.flag,
      experiment: wrong.experiment,
      variant: wrong.variant,
    });
  }
});

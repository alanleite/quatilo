import { expect, test } from "bun:test";
import { simulateExperiment } from "../src/domain/experiment-simulation.ts";

test("configuration is idempotent and assignments use the known configuration", () => {
  const now = "2026-12-12T00:00:00Z";
  const configure = {
    operation: "configure" as const,
    experiment: "checkout",
    operationId: "one",
    variants: ["control", "candidate"],
  };
  const result = simulateExperiment({ operations: [] }, configure, now);
  expect(result).not.toBeNull();
  if (!result) return;
  expect(simulateExperiment(result.state, configure, now)?.state).toEqual(
    result.state,
  );
  expect(
    simulateExperiment(
      result.state,
      { ...configure, variants: ["control", "different"] },
      now,
    ),
  ).toBeNull();
  const assign = {
    operation: "assign" as const,
    experiment: "checkout",
    subject: "person",
    variants: configure.variants,
  };
  const first = simulateExperiment(result.state, assign, now);
  expect(first).toEqual(simulateExperiment(result.state, assign, now));
  expect(first).not.toBeNull();
  if (!first) return;
  expect(configure.variants).toContain(
    (first.data as { variant: string }).variant,
  );
  expect(
    simulateExperiment(
      result.state,
      { ...assign, variants: ["candidate", "control"] },
      now,
    ),
  ).toBeNull();
});

test("supplementary Unicode characters use both UTF-16 code units", () => {
  const now = "2026-12-12T00:00:00Z";
  const variants = ["a", "b", "c", "d"];
  const result = simulateExperiment(
    { operations: [] },
    { operation: "configure", experiment: "x", operationId: "i", variants },
    now,
  );
  expect(result).not.toBeNull();
  if (!result) return;
  const assign = (subject: string) =>
    simulateExperiment(
      result.state,
      { operation: "assign", experiment: "x", subject, variants },
      now,
    )?.data;
  expect(assign("😀")).toMatchObject({ variant: "c" });
  expect(assign("😁")).toMatchObject({ variant: "b" });
});

test("split assignments use the configured weights and an unknown end stays unknown", () => {
  const now = "2026-12-12T00:00:00Z";
  const configure = {
    operation: "configureSplit" as const,
    experiment: "checkout",
    operationId: "split",
    variants: ["control", "treatment"],
    allocations: [25, 75],
    flag: "checkout-flag",
    treatment: "treatment",
  };
  const configured = simulateExperiment({ operations: [] }, configure, now);
  expect(configured).not.toBeNull();
  if (!configured) return;
  let control = 0;
  for (let index = 0; index < 400; index++) {
    const assignment = simulateExperiment(
      configured.state,
      {
        operation: "assignSplit",
        experiment: "checkout",
        subject: `subject-${index}`,
      },
      now,
    );
    if (
      assignment &&
      (assignment.data as { variant: string }).variant === "control"
    )
      control++;
  }
  expect(control).toBeGreaterThan(50);
  expect(control).toBeLessThan(150);
  const end = {
    operation: "end" as const,
    experiment: "missing",
    operationId: "end",
  };
  expect(simulateExperiment(configured.state, end, now)).toBeNull();
  expect(
    simulateExperiment(
      configured.state,
      { ...configure, experiment: "missing", operationId: "new" },
      now,
    )?.data,
  ).toMatchObject({ state: "applied" });
  const uncertainState = {
    operations: [
      ...configured.state.operations,
      {
        kind: "end" as const,
        experiment: "missing",
        operationId: "previous-end",
        state: "unknown" as const,
        observedAt: now,
      },
    ],
  };
  const unknown = simulateExperiment(uncertainState, end, now);
  expect(unknown?.data).toEqual({
    experiment: "missing",
    operationId: "end",
    state: "unknown",
    observedAt: now,
  });
  if (!unknown) return;
  expect(
    simulateExperiment(
      unknown.state,
      {
        operation: "observe",
        experiment: "missing",
        operationId: "end",
      },
      now,
    )?.data,
  ).toEqual(unknown.data);
  const anotherEnd = simulateExperiment(
    unknown.state,
    { ...end, operationId: "another-end" },
    now,
  );
  expect(anotherEnd?.data).toMatchObject({ state: "unknown" });
  if (!anotherEnd) return;
  expect(
    simulateExperiment(
      anotherEnd.state,
      { ...configure, experiment: "missing", operationId: "new" },
      now,
    ),
  ).toBeNull();
  expect(
    simulateExperiment(
      unknown.state,
      {
        ...configure,
        experiment: "missing",
        operationId: "new",
      },
      now,
    ),
  ).toBeNull();
});

test("legacy requests cannot alter an active split", () => {
  const now = "2026-12-12T00:00:00Z";
  const configured = simulateExperiment(
    { operations: [] },
    {
      operation: "configureSplit",
      experiment: "checkout",
      operationId: "split",
      variants: ["control", "treatment"],
      allocations: [25, 75],
      flag: "flag",
      treatment: "treatment",
    },
    now,
  );
  expect(configured).not.toBeNull();
  if (!configured) return;
  expect(
    simulateExperiment(
      configured.state,
      {
        operation: "configure",
        experiment: "checkout",
        operationId: "legacy",
        variants: ["control", "treatment"],
      },
      now,
    ),
  ).toBeNull();
  expect(
    simulateExperiment(
      configured.state,
      {
        operation: "assign",
        experiment: "checkout",
        subject: "person",
        variants: ["control", "treatment"],
      },
      now,
    ),
  ).toBeNull();
});

import { expect, test } from "bun:test";
import { productionRegistry } from "../src/domain/production";
import { launchFactTypes } from "../src/domain/types/launch-facts";
import { orchestratorFactTypes } from "../src/domain/types/orchestrator-facts";
import { validateEventForWrite } from "../src/index";

test("only a person in Studio can record a decision for a current launch request", () => {
  const id = "6f1c2a7e-8d34-4b51-9a0e-2c7d9e1f4b38";
  const event = {
    type: "launch.decision-requested",
    version: 1,
    id,
    time: "2026-12-15T00:00:00.000Z",
    artifact: "artifact",
    producer: "studio",
    actor: { kind: "person", id: "ana" },
    payload: {
      launch: id,
      request: id,
      action: "recheck",
      roles: ["engineering"],
      note: "",
    },
  };
  expect(validateEventForWrite(event).ok).toBe(true);
  expect(validateEventForWrite({ ...event, producer: "orchestrator" }).ok).toBe(
    false,
  );
  expect(
    validateEventForWrite({
      ...event,
      actor: { kind: "component", id: "studio" },
    }).ok,
  ).toBe(false);
  expect(
    validateEventForWrite({
      ...event,
      payload: { ...event.payload, action: "rollback" },
    }).ok,
  ).toBe(false);
  expect(
    validateEventForWrite({
      ...event,
      payload: {
        ...event.payload,
        action: "promote",
        note: "Meets the criteria.",
      },
    }).ok,
  ).toBe(true);
});

test("admission intent requires an approved identity and merged pulls", () => {
  const schema = orchestratorFactTypes.find(
    (entry) => entry.type === "launch.admission-requested",
  )?.versions[0].payload;
  const payload = {
    executionRun: "6f1c2a7e-8d34-4b51-9a0e-2c7d9e1f4b38",
    approved: {
      flowRun: "flow-run",
      flow: "change",
      step: "spec",
      version: 1,
      specHash: `sha256:${"a".repeat(64)}`,
      rolloutHash: `sha256:${"b".repeat(64)}`,
    },
    pulls: [
      {
        service: "api",
        repository: "company/api",
        number: 1,
        head: "a",
        commit: "b",
      },
    ],
  };
  expect(schema?.safeParse(payload).success).toBe(true);
  expect(schema?.safeParse({ ...payload, pulls: [] }).success).toBe(false);
  expect(
    schema?.safeParse({
      ...payload,
      approved: { ...payload.approved, rolloutHash: "bad" },
    }).success,
  ).toBe(false);
  expect(schema?.safeParse({ ...payload, secret: "secret" }).success).toBe(
    false,
  );
});

test("action facts use strict versioned payloads", () => {
  expect(productionRegistry.types.has("launch.action-requested")).toBe(true);
  const requested = launchFactTypes.find(
    (entry) => entry.type === "launch.action-requested",
  )?.versions[0].payload;
  const payload = {
    launch: "6f1c2a7e-8d34-4b51-9a0e-2c7d9e1f4b38",
    policyVersion: "approved-v1",
    key: "deploy",
    request: {
      capability: "deploy",
      operation: "deploy",
      data: {
        service: "shop",
        environment: "test",
        version: "v2",
        operationId: "op-1",
      },
    },
  };
  expect(requested?.safeParse(payload).success).toBe(true);
  expect(requested?.safeParse({ ...payload, secret: "token" }).success).toBe(
    false,
  );
  expect(
    requested?.safeParse({
      ...payload,
      request: { ...payload.request, capability: "other" },
    }).success,
  ).toBe(false);
});

test("observations reject a response for another capability", () => {
  const schema = launchFactTypes.find(
    (entry) => entry.type === "launch.observed",
  )?.versions[0].payload;
  const payload = {
    launch: "6f1c2a7e-8d34-4b51-9a0e-2c7d9e1f4b38",
    policyVersion: "v1",
    key: "metric:10",
    operation: "observe",
    observation: {
      capability: "metrics",
      result: {
        service: "shop",
        environment: "test",
        version: "v2",
        operationId: "op",
        state: "applied",
        observedAt: "2026-12-12T12:00:00Z",
      },
    },
  };
  expect(schema?.safeParse(payload).success).toBe(false);
  expect(
    schema?.safeParse({
      ...payload,
      observation: {
        capability: "metrics",
        request: {
          metric: "errors",
          service: "shop",
          environment: "test",
          windowStart: "2026-12-12T11:59:00Z",
          windowEnd: "2026-12-12T12:00:00Z",
        },
        result: { unavailable: "missing" },
      },
    }).success,
  ).toBe(true);
});

test("a launch snapshot requires its approval and declared irreversible effects", () => {
  const schema = launchFactTypes.find(
    (entry) => entry.type === "launch.started",
  )?.versions[0].payload;
  const policy = {
    service: "shop",
    environment: "test",
    version: "v2",
    previousVersion: "v1",
    flag: "checkout",
    metric: "errors",
    alertId: "guardrail",
    alertMessage: "threshold breached",
    stages: [10, 100],
    threshold: 5,
    maxAgeMs: 1000,
    windowMs: 1000,
    experiment: null,
    irreversibleEffects: [],
    responsible: "ana",
  };
  const payload = {
    launch: "6f1c2a7e-8d34-4b51-9a0e-2c7d9e1f4b38",
    policyVersion: "v1",
    approvedVersion: "flow/plan/1",
    policyFile: "launch.json",
    policy,
  };
  expect(schema?.safeParse(payload).success).toBe(true);
  expect(schema?.safeParse({ ...payload, approvedVersion: "" }).success).toBe(
    false,
  );
  expect(
    schema?.safeParse({
      ...payload,
      policy: { ...policy, irreversibleEffects: undefined },
    }).success,
  ).toBe(false);
});

test("recorded decisions preserve their replayable actions", () => {
  const schema = launchFactTypes.find(
    (entry) => entry.type === "launch.decision-made",
  )?.versions[0].payload;
  const payload = {
    launch: "6f1c2a7e-8d34-4b51-9a0e-2c7d9e1f4b38",
    policyVersion: "v1",
    inputs: [],
    evaluatedAt: "2026-12-12T12:00:00Z",
    decision: {
      kind: "action",
      key: "deploy",
      action: { kind: "observe", operationId: "op-1" },
    },
  };
  expect(schema?.safeParse(payload).success).toBe(true);
  expect(
    schema?.safeParse({
      ...payload,
      decision: { ...payload.decision, action: { kind: "observe" } },
    }).success,
  ).toBe(false);
});

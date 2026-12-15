import { expect, test } from "bun:test";
import { route } from "../../src/domain/api.ts";
import { launchDecision, launchesOf } from "../../src/domain/launch.ts";

const launch = "10000000-0000-4000-8000-000000000001";
const request = "10000000-0000-4000-8000-000000000002";
const older = "10000000-0000-4000-8000-000000000003";

test.each(["\u0000", "\ud800"])(
  "a decision note must be representable in PostgreSQL",
  (note) => {
    expect(
      route({
        method: "POST",
        path: `/artifacts/${older}/launches/${launch}/decisions`,
        body: { request, action: "disable", note },
      }),
    ).toMatchObject({ code: "invalid-request" });
  },
);
const progress = {
  type: "launch.progress-changed",
  payload: {
    launch,
    execution: "implementation",
    area: "checkout",
    stage: "held",
    service: "api",
    environment: "test",
    reason: "Metrics missing",
    exposedAt: null,
    nextCheckAt: null,
    windowEnd: null,
    pending: {
      id: request,
      actions: ["recheck"],
      reason: "Metrics missing",
      kind: "evidence",
    },
  },
};
const input = {
  facts: [progress],
  artifact: "artifact",
  launch,
  request,
  person: "bea",
  roles: ["engineering"],
  restartRoles: new Map([["implementation", ["engineering"]]]),
  action: "recheck" as const,
  note: "",
  id: older,
  now: "2026-12-15T00:00:00Z",
};

test("only the latest launch request can record a decision", () => {
  expect(launchDecision(input)).toHaveProperty(
    "type",
    "launch.decision-requested",
  );
  expect(launchDecision({ ...input, request: older })).toMatchObject({
    kind: "refusal",
  });
  expect(launchDecision({ ...input, roles: ["product"] })).toMatchObject({
    code: "role-required",
  });
});

test("promotion requires the recorded comparison and a decision note", () => {
  const ready = {
    ...progress,
    payload: {
      ...progress.payload,
      stage: "awaiting-comparison",
      pending: {
        id: request,
        kind: "comparison",
        reason: "Review comparison",
        actions: ["promote", "disable"],
      },
    },
  };
  const record = {
    type: "launch.comparison-recorded",
    payload: {
      launch,
      comparison: {
        status: "ready",
        experiment: "checkout",
        metric: "orders",
        windowStart: "2026-12-14T00:00:00Z",
        windowEnd: input.now,
        criteria: "Compare orders.",
        observedAt: input.now,
        difference: 3,
        groups: [
          { variant: "a", value: 0, sampleCount: 42 },
          { variant: "b", value: 3, sampleCount: 43 },
        ],
      },
    },
  };
  const promote = {
    ...input,
    facts: [ready, record],
    action: "promote" as const,
    note: "Meets the criteria.",
  };
  expect(launchDecision(promote)).toHaveProperty(
    "type",
    "launch.decision-requested",
  );
  expect(launchDecision({ ...promote, note: " " })).toMatchObject({
    code: "invalid-request",
  });
  const malformed = {
    ...record,
    payload: {
      ...record.payload,
      comparison: {
        ...record.payload.comparison,
        source: "provider diagnostic",
      },
    },
  };
  expect(launchesOf([ready, malformed])[0]?.comparison).toBeNull();
  expect(
    launchDecision({ ...promote, facts: [ready, malformed] }),
  ).toMatchObject({ kind: "refusal" });
});

test("an answer pending with the Orchestrator cannot be submitted twice, but rejection permits retry", () => {
  const decision = launchDecision(input);
  const facts = [progress, decision];
  expect(launchesOf(facts)[0]?.decisionPending).toBe(true);
  expect(launchDecision({ ...input, facts })).toMatchObject({
    kind: "refusal",
  });
  const rejected = {
    type: "launch.decision-answered",
    payload: {
      launch,
      request,
      decision: older,
      reason: "Role changed",
      accepted: false,
    },
  };
  expect(
    launchDecision({ ...input, facts: [...facts, rejected] }),
  ).toHaveProperty("type", "launch.decision-requested");
});

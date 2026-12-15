import { expect, test } from "bun:test";
import {
  decideMetric,
  decideLaunch,
  nextLaunchAction,
  replayActions,
  replayDecisions,
} from "../src/domain/launch.ts";

const policy = { threshold: 5, maxAgeMs: 1_000 };
const now = "2026-12-12T12:00:01.000Z";

test("a fresh metric advances or triggers a breach", () => {
  expect(decideMetric(policy, { value: 5, observedAt: now }, now)).toBe(
    "advance",
  );
  expect(decideMetric(policy, { value: 6, observedAt: now }, now)).toBe(
    "breach",
  );
});

test("a later decision holds for stale evidence but preserves a recorded breach", () => {
  const policy = {
    stages: [10, 100],
    experiment: false,
    threshold: 5,
    maxAgeMs: 1000,
  };
  const actions = replayActions([
    { kind: "requested", key: "deploy", operationId: "d" },
    { kind: "answered", key: "deploy", operationId: "d", outcome: "confirmed" },
    { kind: "requested", key: "flag:10", operationId: "f" },
    {
      kind: "answered",
      key: "flag:10",
      operationId: "f",
      outcome: "confirmed",
    },
  ]);
  const later = "2026-12-12T12:00:03.000Z";
  expect(
    decideLaunch(
      policy,
      actions,
      { 10: { value: 1, observedAt: now, evaluatedAt: now } },
      later,
    ),
  ).toEqual({ kind: "hold", reason: "metric" });
  expect(
    decideLaunch(
      policy,
      actions,
      { 10: { value: 10, observedAt: now, evaluatedAt: now } },
      later,
    ).kind,
  ).toBe("protect");
});

test("any recorded stage breach takes priority over earlier stale or later healthy data", () => {
  const rollout = {
    stages: [10, 100],
    experiment: false,
    threshold: 5,
    maxAgeMs: 1000,
  };
  const actions = replayActions([
    { kind: "requested", key: "deploy", operationId: "d" },
    { kind: "answered", key: "deploy", operationId: "d", outcome: "confirmed" },
    { kind: "requested", key: "flag:10", operationId: "f1" },
    {
      kind: "answered",
      key: "flag:10",
      operationId: "f1",
      outcome: "confirmed",
    },
    { kind: "requested", key: "flag:100", operationId: "f2" },
    {
      kind: "answered",
      key: "flag:100",
      operationId: "f2",
      outcome: "confirmed",
    },
  ]);
  const healthy = { value: 1, observedAt: now, evaluatedAt: now };
  const breached = { ...healthy, value: 10 };
  const later = "2026-12-12T12:00:03.000Z";
  expect(
    decideLaunch(
      rollout,
      actions,
      { 10: healthy, 100: [healthy, breached] },
      later,
    ).kind,
  ).toBe("protect");
  expect(
    decideLaunch(
      rollout,
      actions,
      { 10: healthy, 100: [breached, healthy] },
      later,
    ).kind,
  ).toBe("protect");
  expect(decideLaunch(rollout, actions, { 10: [healthy, null] }, now)).toEqual({
    kind: "hold",
    reason: "metric",
  });
  for (const observedAt of [
    "invalid",
    "2026-12-12T12:00:05.000Z",
    "2026-12-12T11:59:00.000Z",
  ])
    expect(
      decideLaunch(
        rollout,
        actions,
        {
          10: { value: 10, observedAt, evaluatedAt: now },
        },
        now,
      ).kind,
    ).toBe("hold");
});

test("replay verifies decisions against facts and never calls providers", () => {
  const policy = {
    stages: [100],
    experiment: false,
    threshold: 5,
    maxAgeMs: 1000,
  };
  const records = [
    { kind: "requested", key: "deploy", operationId: "d" },
    { kind: "answered", key: "deploy", operationId: "d", outcome: "confirmed" },
    { kind: "requested", key: "flag:100", operationId: "f" },
    {
      kind: "answered",
      key: "flag:100",
      operationId: "f",
      outcome: "confirmed",
    },
    {
      kind: "metric",
      stage: 100,
      metric: { value: 2, observedAt: now, evaluatedAt: now },
    },
    { kind: "decision", decision: { kind: "finished" } },
  ] as const;
  expect(replayDecisions(policy, records).decisions).toEqual([
    { kind: "finished" },
  ]);
  expect(() =>
    replayDecisions(policy, [
      ...records.slice(0, -1),
      { kind: "decision", decision: { kind: "rolled-back" } },
    ]),
  ).toThrow();
});

test("a launch advances only after confirmed actions and healthy evidence", () => {
  const policy = {
    stages: [10, 100],
    experiment: true,
    threshold: 5,
    maxAgeMs: 1000,
  };
  const metrics = {};
  const empty = replayActions([]);
  expect(decideLaunch(policy, empty, metrics)).toEqual({
    kind: "action",
    key: "experiment",
    action: { kind: "request" },
  });
  const actions = replayActions([
    { kind: "requested", key: "experiment", operationId: "e" },
    {
      kind: "answered",
      key: "experiment",
      operationId: "e",
      outcome: "confirmed",
    },
    { kind: "requested", key: "deploy", operationId: "d" },
    { kind: "answered", key: "deploy", operationId: "d", outcome: "confirmed" },
    { kind: "requested", key: "flag:10", operationId: "f" },
    {
      kind: "answered",
      key: "flag:10",
      operationId: "f",
      outcome: "confirmed",
    },
  ]);
  expect(decideLaunch(policy, actions, metrics)).toEqual({
    kind: "metric",
    stage: 10,
  });
  expect(decideLaunch(policy, actions, { 10: null })).toEqual({
    kind: "hold",
    reason: "metric",
  });
  expect(
    decideLaunch(policy, actions, {
      10: { value: 2, observedAt: now, evaluatedAt: now },
    }),
  ).toEqual({
    kind: "action",
    key: "flag:100",
    action: { kind: "request" },
  });
});

test("a breach requests independent protective actions despite a failed alert", () => {
  const policy = {
    stages: [10, 100],
    experiment: false,
    threshold: 5,
    maxAgeMs: 1000,
  };
  const actions = replayActions([
    { kind: "requested", key: "deploy", operationId: "d" },
    { kind: "answered", key: "deploy", operationId: "d", outcome: "confirmed" },
    { kind: "requested", key: "flag:10", operationId: "f" },
    {
      kind: "answered",
      key: "flag:10",
      operationId: "f",
      outcome: "confirmed",
    },
    { kind: "requested", key: "alert", operationId: "a" },
    { kind: "answered", key: "alert", operationId: "a", outcome: "failed" },
  ]);
  expect(
    decideLaunch(policy, actions, {
      10: { value: 6, observedAt: now, evaluatedAt: now },
    }),
  ).toEqual({
    kind: "protect",
    actions: [
      { key: "disable", action: { kind: "request" } },
      { key: "rollback", action: { kind: "request" } },
    ],
    needsPerson: true,
  });
});

test("healthy stages finish only after the last metric is observed", () => {
  const policy = {
    stages: [100],
    experiment: false,
    threshold: 5,
    maxAgeMs: 1000,
  };
  const actions = replayActions([
    { kind: "requested", key: "deploy", operationId: "d" },
    { kind: "answered", key: "deploy", operationId: "d", outcome: "confirmed" },
    { kind: "requested", key: "flag:100", operationId: "f" },
    {
      kind: "answered",
      key: "flag:100",
      operationId: "f",
      outcome: "confirmed",
    },
  ]);
  expect(decideLaunch(policy, actions, {})).toEqual({
    kind: "metric",
    stage: 100,
  });
  expect(
    decideLaunch(policy, actions, {
      100: { value: 2, observedAt: now, evaluatedAt: now },
    }),
  ).toEqual({ kind: "finished" });
});

test("a breached launch finishes rollback only after every protection is confirmed", () => {
  const policy = {
    stages: [10, 100],
    experiment: false,
    threshold: 5,
    maxAgeMs: 1000,
  };
  const actions = replayActions([
    ...["deploy", "flag:10", "alert", "disable", "rollback"].flatMap((key) => [
      { kind: "requested" as const, key, operationId: key },
      {
        kind: "answered" as const,
        key,
        operationId: key,
        outcome: "confirmed" as const,
      },
    ]),
  ]);
  expect(
    decideLaunch(policy, actions, {
      10: { value: 6, observedAt: now, evaluatedAt: now },
    }),
  ).toEqual({ kind: "rolled-back" });
});

test("replay never dispatches a recorded but unresolved action again", () => {
  const facts = [
    { kind: "requested", key: "deploy", operationId: "op-1" },
  ] as const;
  expect(replayActions(facts)).toEqual({
    actions: { deploy: { operationId: "op-1", outcome: "pending" } },
  });
  expect(nextLaunchAction(replayActions(facts), "deploy")).toEqual({
    kind: "observe",
    operationId: "op-1",
  });
});

test("duplicate action facts do not create a second dispatch", () => {
  const requested = {
    kind: "requested",
    key: "deploy",
    operationId: "op-1",
  } as const;
  const state = replayActions([requested, requested]);
  expect(nextLaunchAction(state, "deploy")).toEqual({
    kind: "observe",
    operationId: "op-1",
  });
  expect(() =>
    replayActions([
      requested,
      { kind: "requested", key: "deploy", operationId: "op-2" },
    ]),
  ).toThrow();
});

test("confirmed action is not sent again and unknown action stays held", () => {
  const requested = {
    kind: "requested",
    key: "deploy",
    operationId: "op-1",
  } as const;
  const confirmed = replayActions([
    requested,
    {
      kind: "answered",
      key: "deploy",
      operationId: "op-1",
      outcome: "confirmed",
    },
  ]);
  expect(nextLaunchAction(confirmed, "deploy")).toEqual({ kind: "done" });
  const unknown = replayActions([
    requested,
    {
      kind: "answered",
      key: "deploy",
      operationId: "op-1",
      outcome: "unknown",
    },
  ]);
  expect(nextLaunchAction(unknown, "deploy")).toEqual({
    kind: "observe",
    operationId: "op-1",
  });
});

test("a definite failure holds and unrelated safety actions remain eligible", () => {
  const state = replayActions([
    { kind: "requested", key: "alert", operationId: "alert-1" },
    {
      kind: "answered",
      key: "alert",
      operationId: "alert-1",
      outcome: "failed",
    },
  ]);
  expect(nextLaunchAction(state, "alert")).toEqual({ kind: "hold" });
  expect(nextLaunchAction(state, "disable")).toEqual({ kind: "request" });
  expect(nextLaunchAction(state, "rollback")).toEqual({ kind: "request" });
});

test("an answer without its matching intent is refused", () => {
  expect(() =>
    replayActions([
      {
        kind: "answered",
        key: "deploy",
        operationId: "op-1",
        outcome: "confirmed",
      },
    ]),
  ).toThrow();
});

test("missing, invalid, stale and future metrics hold", () => {
  for (const metric of [
    null,
    { value: Number.NaN, observedAt: now },
    { value: 1, observedAt: "invalid" },
    { value: 1, observedAt: "2026-12-12T11:59:59.999Z" },
    { value: 1, observedAt: "2026-12-12T12:00:01.001Z" },
  ]) {
    expect(decideMetric(policy, metric, now)).toBe("hold");
  }
});

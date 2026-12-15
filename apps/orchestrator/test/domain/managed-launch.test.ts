import { expect, test } from "bun:test";
import type {
  LaunchComparison,
  ProtectionReading,
  Rollout,
} from "@quatilo/contracts";
import {
  applyLaunchChoice,
  applyLaunchEffect,
  applyProtectionCheck,
  holdLaunchForService,
  launchSchedule,
  nextSafetyEffect,
  protectionOutcome,
  queueBlock,
  queuedLaunch,
  sameComparison,
  scheduledCheck,
} from "../../src/domain/managed-launch.ts";

test.each([
  ["configure", "requested"],
  ["configure", "unknown"],
  ["target", "unknown"],
  ["promote", "unknown"],
] as const)(
  "disable retains ownership until the outstanding %s result is known",
  (effect, outcome) => {
    const now = "2026-12-15T01:00:00.000Z";
    const initial = queuedLaunch({
      artifact: "a",
      launch: "launch",
      execution: "implement",
      order: 1,
      now,
    });
    const held = {
      ...initial,
      claimed: true,
      effects: { [effect]: outcome },
      view: { ...initial.view, stage: "held" as const },
    };
    const protecting = applyLaunchChoice(
      held,
      "disable",
      now,
      "disable-request",
    );
    expect(nextSafetyEffect(protecting)).toBe(effect);
    const notSent = applyLaunchEffect(
      protecting,
      effect,
      "failed",
      "not-configured",
      now,
      "not-sent",
    );
    expect(notSent.dueAt).toBe(now);
    expect(nextSafetyEffect(notSent)).toBe("disable");
    const waiting = applyLaunchEffect(
      protecting,
      effect,
      "unknown",
      "unknown",
      now,
      "observe-request",
    );
    expect(waiting).toMatchObject({
      claimed: true,
      view: { stage: "protecting" },
    });
    const rechecking = applyLaunchChoice(
      waiting,
      "recheck",
      now,
      "recheck-request",
    );
    expect(nextSafetyEffect(rechecking)).toBe(effect);
    const reconciled = applyLaunchEffect(
      rechecking,
      effect,
      "confirmed",
      null,
      now,
      "observed",
    );
    expect(nextSafetyEffect(reconciled)).toBe("disable");
    expect(reconciled).toMatchObject({
      dueAt: now,
      claimed: true,
      view: { stage: "protecting", exposedAt: null },
    });
    const disabled = applyLaunchEffect(
      reconciled,
      "disable",
      "confirmed",
      null,
      now,
      "disabled",
    );
    expect(nextSafetyEffect(disabled)).toBe("end");
    expect(disabled.claimed).toBe(true);
    const ended = applyLaunchEffect(
      disabled,
      "end",
      "confirmed",
      null,
      now,
      "ended",
    );
    expect(ended).toMatchObject({
      dueAt: null,
      claimed: false,
      view: { stage: "protected" },
    });
  },
);

test("service protection pauses the experiment end and retains ownership until a healthy recheck", () => {
  const now = "2026-12-15T01:00:00.000Z";
  const initial = queuedLaunch({
    artifact: "a",
    launch: "launch",
    execution: "implement",
    order: 1,
    now,
  });
  const promoting = {
    ...initial,
    policy: { minimumWindowDays: 1, checkEveryHours: 1 } as Rollout,
    claimed: true,
    effects: { promote: "requested" as const },
    view: {
      ...initial.view,
      stage: "promoting" as const,
      exposedAt: now,
      nextCheckAt: now,
    },
  };
  const held = holdLaunchForService(promoting, "service-hold");
  expect(nextSafetyEffect(held)).toBe("promote");
  const reconciled = applyLaunchEffect(
    held,
    "promote",
    "confirmed",
    null,
    now,
    "confirmed",
  );
  expect(reconciled.claimed).toBe(true);
  expect(reconciled.view.pending?.id).toBe("service-hold");
  expect(nextSafetyEffect(reconciled)).toBeNull();
  const healthy = { invalid: false, groupBreach: false, serviceBreach: false };
  expect(
    applyProtectionCheck(reconciled, reconciled, now, now, healthy, "automatic")
      .serviceHold,
  ).toBe(true);
  const rechecking = applyLaunchChoice(reconciled, "recheck", now, "recheck");
  const ready = applyProtectionCheck(
    rechecking,
    rechecking,
    now,
    now,
    healthy,
    "check",
  );
  expect(nextSafetyEffect(ready)).toBe("end");
  expect(
    applyLaunchEffect(ready, "end", "confirmed", null, now, "end"),
  ).toMatchObject({ claimed: false, view: { stage: "promoted" } });
});

test("an in-flight promotion cannot override a proven group breach", () => {
  const now = "2026-12-15T01:00:00.000Z";
  const initial = queuedLaunch({
    artifact: "a",
    launch: "launch",
    execution: "implement",
    order: 1,
    now,
  });
  const fixedSplit = {
    ...initial,
    policy: { checkEveryHours: 1 } as Rollout,
    claimed: true,
    view: {
      ...initial.view,
      stage: "awaiting-comparison" as const,
      exposedAt: now,
      nextCheckAt: now,
    },
  };
  const promoting = {
    ...applyLaunchChoice(fixedSplit, "promote", now, "promotion"),
    effects: { promote: "requested" as const },
  };
  const verdict = { groupBreach: true, serviceBreach: false, invalid: false };
  const protecting = applyProtectionCheck(
    promoting,
    fixedSplit,
    now,
    now,
    verdict,
    "breach",
  );
  expect(protecting).toMatchObject({
    alertDueAt: now,
    claimed: true,
    view: { stage: "protecting" },
  });
  expect(nextSafetyEffect(protecting)).toBe("promote");
  expect(
    nextSafetyEffect(
      applyLaunchEffect(
        protecting,
        "promote",
        "confirmed",
        null,
        now,
        "confirmed",
      ),
    ),
  ).toBe("disable");
});

test("a promotion known not to have been sent keeps its decision when rechecked", () => {
  const now = "2026-12-15T01:00:00.000Z";
  const initial = queuedLaunch({
    artifact: "a",
    launch: "launch",
    execution: "implement",
    order: 1,
    now,
  });
  const pending = applyLaunchChoice(
    initial,
    "promote",
    now,
    "accepted-decision",
  );
  const failed = applyLaunchEffect(
    pending,
    "promote",
    "failed",
    "not-configured",
    now,
    "effect-request",
  );
  const rechecking = applyLaunchChoice(
    failed,
    "recheck",
    now,
    "recheck-request",
  );
  expect(rechecking.promotionDecision).toBe("accepted-decision");
  expect(nextSafetyEffect(rechecking)).toBe("promote");
  expect(rechecking.effects.promote).toBe("failed");
});

test("a service hold before exposure has no due work until a decision", () => {
  const initial = queuedLaunch({
    artifact: "a",
    launch: "launch",
    execution: "implement",
    order: 1,
    now: "2026-12-15T01:00:00.000Z",
  });
  const starting = {
    ...initial,
    claimed: true,
    view: { ...initial.view, stage: "starting" as const },
  };
  expect(holdLaunchForService(starting, "request")).toMatchObject({
    serviceHold: true,
    dueAt: null,
    view: { stage: "held", pending: { id: "request" } },
  });
});

const reading: ProtectionReading = {
  metric: "errors",
  variant: "control",
  worseWhen: "higher",
  limit: 1,
  minimumSample: 1,
  anomalyRules: [],
  value: 0,
  sampleCount: 10,
  observedAt: "2026-12-15T01:00:00.000Z",
  problem: null,
};

test("zero is evidence and a service-only breach is never a group breach", () => {
  expect(
    protectionOutcome(
      [
        reading,
        { ...reading, variant: "treatment", value: 1 },
        { ...reading, variant: null, value: 2 },
      ],
      ["control", "treatment"],
    ),
  ).toEqual({
    groupBreach: false,
    serviceBreach: true,
    invalid: false,
  });
});

test("a fresh observation can confirm the same result but late samples replace it", () => {
  const result = {
    status: "ready",
    experiment: "checkout",
    metric: "orders",
    windowStart: "2026-12-14T00:00:00Z",
    windowEnd: "2026-12-15T00:00:00Z",
    criteria: "Compare orders",
    groups: [
      { variant: "control", value: 0, sampleCount: 100 },
      { variant: "treatment", value: 3, sampleCount: 100 },
    ],
    difference: 3,
    observedAt: "2026-12-15T00:00:00Z",
  } satisfies LaunchComparison;
  const fresh = { ...result, observedAt: "2026-12-15T01:00:00Z" };
  expect(sameComparison(result, fresh)).toBe(true);
  expect(
    sameComparison(result, {
      ...fresh,
      groups: [fresh.groups[0], { ...fresh.groups[1], sampleCount: 101 }],
    }),
  ).toBe(false);
});

test("a group can breach while other evidence is unavailable", () => {
  expect(
    protectionOutcome(
      [
        reading,
        { ...reading, variant: "treatment", value: 2 },
        { ...reading, variant: null, value: null, problem: "stale" },
      ],
      ["control", "treatment"],
    ),
  ).toEqual({
    groupBreach: true,
    serviceBreach: false,
    invalid: true,
  });
});

test("the final check is due at the end of the minimum window", () => {
  expect(
    scheduledCheck("2026-12-15T16:00:00Z", 12 * 60, "2026-12-16T00:00:00Z"),
  ).toBe("2026-12-16T00:00:00.000Z");
  expect(
    scheduledCheck("2026-12-16T00:00:00Z", 12 * 60, "2026-12-16T00:00:00Z"),
  ).toBe("2026-12-16T12:00:00.000Z");
});

test.each([10, 15])(
  "a %i-minute interval schedules exactly one check at the end of a 10-minute window",
  (interval) => {
    const end = "2026-12-15T00:10:00.000Z";
    expect(scheduledCheck("2026-12-15T00:00:00.000Z", interval, end)).toBe(end);
    expect(scheduledCheck(end, interval, end)).not.toBe(end);
  },
);

test("stored legacy windows keep their duration and interval when converted to minutes", () => {
  const legacy = { minimumWindowDays: 7, checkEveryHours: 24 } as Rollout;
  const short = { minimumWindowMinutes: 10, checkEveryMinutes: 2 } as Rollout;
  expect(launchSchedule(legacy)).toEqual({
    window: 7 * 24 * 60,
    interval: 24 * 60,
  });
  expect(launchSchedule(short)).toEqual({ window: 10, interval: 2 });
});

test("a cross-area resource conflict cannot let the second launch in an area jump the queue", () => {
  const launch = (area: string, flag: string, order: number) => {
    const initial = queuedLaunch({
      artifact: `${order}`,
      launch: `${order}`,
      execution: "implement",
      order,
      now: "2026-12-15T00:00:00Z",
    });
    return {
      ...initial,
      view: { ...initial.view, area, service: "api" },
      policy: {
        area,
        flag,
        service: "api",
        environment: "test",
        experiment: { name: flag },
      } as Rollout,
    };
  };
  const owner = { ...launch("payments", "shared", 1), claimed: true };
  const first = launch("checkout", "shared", 2);
  const next = launch("checkout", "other", 3);
  expect(queueBlock(first, [owner, first, next])).toContain("owns");
  expect(queueBlock(next, [owner, first, next])).toContain("earlier launch");
  expect(queueBlock(first, [first, next])).toBeNull();
  expect(queueBlock(next, [next])).toBeNull();
});

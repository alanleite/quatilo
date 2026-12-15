import {
  type LaunchChoice,
  type LaunchComparison,
  type LaunchEffect,
  type LaunchEffectOutcome,
  launchComparison,
  launchEffect,
  launchEffectOutcome,
  launchGuardrail,
  launchProgress,
  type ProtectionReading,
  type Rollout,
  rolloutSchema,
} from "@quatilo/contracts";
import { z } from "zod";

export const managedLaunchSchema = z.strictObject({
  view: launchProgress,
  artifact: z.string(),
  order: z.number().int().positive(),
  policy: rolloutSchema.nullable(),
  guardrail: launchGuardrail.nullable(),
  claimed: z.boolean(),
  serviceHold: z.boolean(),
  breached: z.boolean(),
  verifiedThrough: z.iso.datetime().nullable(),
  dueAt: z.iso.datetime().nullable(),
  alertDueAt: z.iso.datetime().nullable(),
  effects: z.partialRecord(launchEffect, launchEffectOutcome),
  comparison: launchComparison.optional(),
  promotionDecision: z.uuid().optional(),
});

export type ManagedLaunch = Readonly<z.infer<typeof managedLaunchSchema>>;
export const observationMaxAgeMs = 60_000;
const minute = 60_000;

export function queuedLaunch(
  input: Readonly<{
    artifact: string;
    launch: string;
    execution: string;
    order: number;
    now: string;
  }>,
): ManagedLaunch {
  return {
    artifact: input.artifact,
    order: input.order,
    view: {
      launch: input.launch,
      execution: input.execution,
      stage: "queued",
      area: null,
      service: null,
      environment: null,
      reason: "Waiting to verify launch inputs.",
      exposedAt: null,
      nextCheckAt: null,
      windowEnd: null,
      pending: null,
    },
    policy: null,
    guardrail: null,
    claimed: false,
    serviceHold: false,
    breached: false,
    verifiedThrough: null,
    dueAt: input.now,
    alertDueAt: null,
    effects: {},
  };
}

export const launchSchedule = (policy: Rollout) =>
  "minimumWindowMinutes" in policy
    ? {
        window: policy.minimumWindowMinutes,
        interval: policy.checkEveryMinutes,
      }
    : {
        window: policy.minimumWindowDays * 1440,
        interval: policy.checkEveryHours * 60,
      };

export function addMinutes(at: string, minutes: number): string | null {
  const date = new Date(Date.parse(at) + minutes * minute);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

export function scheduledCheck(
  at: string,
  minutes: number,
  end: string,
): string | null {
  const next = addMinutes(at, minutes);
  return next !== null &&
    Date.parse(at) < Date.parse(end) &&
    Date.parse(end) < Date.parse(next)
    ? new Date(end).toISOString()
    : next;
}

export const retryLaunchAt = (now: string) => addMinutes(now, 1);

export const terminalLaunch = (run: ManagedLaunch) =>
  run.view.stage === "protected" || run.view.stage === "promoted";

export const promotionStarted = (run: ManagedLaunch) =>
  run.effects.promote !== undefined && run.effects.promote !== "failed";

const promotionUnsettled = (run: ManagedLaunch) =>
  run.effects.promote === "requested" || run.effects.promote === "unknown";

const promotionHeld = (run: ManagedLaunch) =>
  run.serviceHold || run.view.pending?.kind === "evidence";

export function sameComparison(
  a: LaunchComparison | undefined,
  b: LaunchComparison,
) {
  if (
    a?.status !== b.status ||
    a.experiment !== b.experiment ||
    a.metric !== b.metric ||
    a.windowStart !== b.windowStart ||
    a.windowEnd !== b.windowEnd ||
    a.criteria !== b.criteria
  )
    return false;
  if (a.status === "unavailable")
    return b.status === "unavailable" && a.reason === b.reason;
  return (
    b.status === "ready" &&
    a.groups.every((row, index) => {
      const other = b.groups[index];
      return (
        row.variant === other?.variant &&
        row.value === other.value &&
        row.sampleCount === other.sampleCount
      );
    })
  );
}

export function protectionOutcome(
  readings: readonly ProtectionReading[],
  [control, treatment]: readonly [string, string],
) {
  const groupBreach = readings.some((reading) => {
    if (reading.variant !== treatment || reading.value === null) return false;
    const baseline = readings.find(
      (item) => item.metric === reading.metric && item.variant === control,
    );
    if (baseline?.value == null) return false;
    const difference = reading.value - baseline.value;
    return (
      (reading.worseWhen === "higher" ? difference : -difference) >
      reading.limit
    );
  });
  const serviceBreach = readings.some(
    (reading) =>
      reading.variant === null &&
      reading.value !== null &&
      (reading.worseWhen === "higher"
        ? reading.value > reading.limit
        : reading.value < reading.limit),
  );
  return {
    groupBreach,
    serviceBreach,
    invalid: readings.some((reading) => reading.value === null),
  };
}

export function queueBlock(
  run: ManagedLaunch,
  current: readonly ManagedLaunch[],
): string | null {
  const policy = run.policy;
  if (policy === null) return "The approved rollout is unavailable.";
  const others = current.filter((item) => item.view.launch !== run.view.launch);
  if (
    others.some(
      (item) =>
        item.view.area === policy.area &&
        !terminalLaunch(item) &&
        (item.claimed || item.order < run.order),
    )
  )
    return "An earlier launch is holding this area.";
  if (
    others.some(
      (item) =>
        item.claimed &&
        item.serviceHold &&
        item.view.service === policy.service,
    )
  )
    return "An unresolved protection check is holding this service.";
  if (
    others.some(
      ({ claimed, policy: active }) =>
        claimed &&
        active !== null &&
        (active.experiment.name === policy.experiment.name ||
          (active.flag === policy.flag &&
            active.environment === policy.environment)),
    )
  )
    return "Another launch owns this flag or experiment.";
  return null;
}

const unsettledExposureEffect = (run: ManagedLaunch) =>
  (["configure", "target", "promote"] as const).find(
    (effect) =>
      run.effects[effect] === "requested" || run.effects[effect] === "unknown",
  );

export function nextSafetyEffect(run: ManagedLaunch): LaunchEffect | null {
  if (run.view.stage === "starting" && !run.serviceHold) {
    if (run.effects.configure !== "confirmed") return "configure";
    if (run.effects.target !== "confirmed") return "target";
  }
  if (run.view.stage === "protecting") {
    const unsettled = unsettledExposureEffect(run);
    if (unsettled !== undefined) return unsettled;
    if (run.effects.disable !== "confirmed") return "disable";
    if (run.effects.end !== "confirmed") return "end";
  }
  if (run.view.stage === "promoting") {
    if (promotionHeld(run)) {
      return (
        unsettledExposureEffect(run) ??
        (run.effects.end === "requested" || run.effects.end === "unknown"
          ? "end"
          : null)
      );
    }
    if (run.effects.promote !== "confirmed") return "promote";
    if (run.effects.end !== "confirmed") return "end";
  }
  return null;
}

export function withPending(
  run: ManagedLaunch,
  id: string,
  kind: NonNullable<ManagedLaunch["view"]["pending"]>["kind"],
  reason: string,
  actions: LaunchChoice[],
): ManagedLaunch {
  const current = run.view.pending;
  return {
    ...run,
    view: {
      ...run.view,
      reason,
      pending:
        current?.kind === kind &&
        current.reason === reason &&
        current.actions.join(",") === actions.join(",")
          ? current
          : { id, kind, reason, actions },
    },
  };
}

export function withComparison(
  run: ManagedLaunch,
  comparison: LaunchComparison,
  request: string,
): ManagedLaunch {
  const unchanged = sameComparison(run.comparison, comparison);
  const next = {
    ...run,
    comparison,
    view: {
      ...run.view,
      stage:
        comparison.status === "ready"
          ? ("awaiting-comparison" as const)
          : ("held" as const),
      pending: unchanged ? run.view.pending : null,
    },
  };
  return comparison.status === "ready"
    ? withPending(
        next,
        request,
        "comparison",
        "Review the product metric comparison.",
        ["promote", "disable", "recheck"],
      )
    : withPending(
        next,
        request,
        "comparison",
        "The product metric comparison could not be verified.",
        ["recheck", "disable"],
      );
}

export function applyLaunchChoice(
  run: ManagedLaunch,
  action: LaunchChoice,
  now: string,
  request: string,
): ManagedLaunch {
  if (action === "service-reversal")
    return withPending(
      {
        ...run,
        view: {
          ...run.view,
          stage: run.view.stage === "promoting" ? "promoting" : "held",
        },
      },
      request,
      "service-handoff",
      "A person requested a manual review of the service deployment reversal.",
      ["recheck", "disable"],
    );
  if (action === "promote")
    return {
      ...run,
      promotionDecision: request,
      dueAt: now,
      view: { ...run.view, stage: "promoting", pending: null, reason: null },
    };
  const resumingProtection = run.view.stage === "protecting";
  const resumingPromotion =
    run.view.stage === "promoting" && action === "recheck";
  const stage =
    action === "disable" || resumingProtection
      ? "protecting"
      : resumingPromotion
        ? "promoting"
        : !run.claimed
          ? "queued"
          : run.view.exposedAt === null && !run.serviceHold
            ? "starting"
            : "held";
  const nextCheckAt =
    stage !== "held" && !(resumingPromotion && promotionHeld(run))
      ? resumingPromotion
        ? run.view.nextCheckAt
        : null
      : run.verifiedThrough !== null &&
          Date.parse(now) <= Date.parse(run.verifiedThrough)
        ? addMinutes(run.verifiedThrough, 1 / 60)
        : now;
  return {
    ...run,
    dueAt: nextCheckAt ?? now,
    view: {
      ...run.view,
      stage,
      pending: null,
      nextCheckAt,
      reason:
        stage === "protecting" && promotionUnsettled(run)
          ? "Flag-off is waiting for the prior promotion to be confirmed."
          : null,
    },
  };
}

function finishLaunch(run: ManagedLaunch, now: string): ManagedLaunch {
  const stage =
    run.view.stage === "protecting" && run.effects.disable === "confirmed"
      ? "protected"
      : run.view.stage === "promoting" &&
          run.effects.promote === "confirmed" &&
          !promotionHeld(run) &&
          run.view.nextCheckAt !== null &&
          Date.parse(run.view.nextCheckAt) > Date.parse(now)
        ? "promoted"
        : null;
  if (
    stage === null ||
    run.effects.end !== "confirmed" ||
    unsettledExposureEffect(run) !== undefined
  )
    return run;
  return {
    ...run,
    claimed: false,
    serviceHold: false,
    dueAt: null,
    view: {
      ...run.view,
      stage,
      pending: null,
      reason: null,
      nextCheckAt: null,
    },
  };
}

export function applyLaunchEffect(
  run: ManagedLaunch,
  effect: LaunchEffect,
  outcome: LaunchEffectOutcome,
  reason: string | null,
  now: string,
  request: string,
): ManagedLaunch {
  const next = { ...run, effects: { ...run.effects, [effect]: outcome } };
  if (effect === "alert")
    return {
      ...next,
      alertDueAt: outcome === "confirmed" ? null : retryLaunchAt(now),
    };
  const startingEffect = effect === "configure" || effect === "target";
  const reconcilingExposure =
    (startingEffect || effect === "promote") && run.view.stage === "protecting";
  const heldPromotion = run.view.stage === "promoting" && promotionHeld(run);
  if (
    outcome !== "confirmed" &&
    !(reconcilingExposure && outcome === "failed")
  ) {
    if (startingEffect && run.serviceHold && !reconcilingExposure) return next;
    if (heldPromotion) return { ...next, dueAt: retryLaunchAt(now) };
    return withPending(
      {
        ...next,
        dueAt: retryLaunchAt(now),
        view: {
          ...next.view,
          stage: run.view.stage === "starting" ? "held" : run.view.stage,
        },
      },
      request,
      "effect",
      effect === "promote" && reconcilingExposure
        ? "Flag-off is waiting for the prior promotion to be confirmed."
        : `Cannot confirm ${effect}: ${reason ?? "unknown"}.`,
      reconcilingExposure ? ["recheck"] : ["recheck", "disable"],
    );
  }
  if (
    effect === "target" &&
    run.policy &&
    (run.view.stage === "starting" || run.view.stage === "held")
  ) {
    const { window, interval } = launchSchedule(run.policy);
    const windowEnd = addMinutes(now, window);
    const nextCheckAt =
      windowEnd === null ? null : scheduledCheck(now, interval, windowEnd);
    return {
      ...next,
      dueAt: nextCheckAt,
      verifiedThrough: now,
      view: {
        ...run.view,
        exposedAt: now,
        windowEnd,
        nextCheckAt,
        stage: run.serviceHold ? "held" : "observing",
        pending: run.serviceHold ? run.view.pending : null,
        reason: run.serviceHold ? run.view.reason : null,
      },
    };
  }
  if (run.view.stage === "protecting" || run.view.stage === "promoting")
    return finishLaunch(
      {
        ...next,
        dueAt: heldPromotion ? null : now,
        view: heldPromotion
          ? next.view
          : { ...next.view, pending: null, reason: null },
      },
      now,
    );
  return startingEffect && run.serviceHold ? next : { ...next, dueAt: now };
}

export function holdLaunchForService(
  run: ManagedLaunch,
  request: string,
): ManagedLaunch {
  if (
    !run.claimed ||
    run.view.stage === "protecting" ||
    terminalLaunch(run) ||
    run.view.pending?.kind === "service-handoff"
  )
    return run;
  return withPending(
    {
      ...run,
      serviceHold: true,
      dueAt: promotionStarted(run) ? run.dueAt : run.view.nextCheckAt,
      view: {
        ...run.view,
        stage:
          run.view.stage === "promoting" && promotionStarted(run)
            ? "promoting"
            : "held",
      },
    },
    request,
    "service",
    "The service-wide protection limit was breached.",
    ["recheck", "disable", "service-reversal"],
  );
}

export function applyProtectionCheck(
  run: ManagedLaunch,
  snapshot: ManagedLaunch,
  end: string,
  now: string,
  verdict: ReturnType<typeof protectionOutcome>,
  request: string,
): ManagedLaunch {
  if (run.policy === null) return run;
  const nextCheckAt = scheduledCheck(
    end,
    launchSchedule(run.policy).interval,
    run.view.windowEnd ?? end,
  );
  const next = {
    ...run,
    verifiedThrough: verdict.invalid ? run.verifiedThrough : end,
    dueAt: run.view.stage === "promoting" ? run.dueAt : nextCheckAt,
    view: { ...run.view, nextCheckAt },
  };
  if (verdict.groupBreach)
    return {
      ...next,
      breached: true,
      dueAt: now,
      alertDueAt: now,
      view: {
        ...next.view,
        stage: "protecting",
        nextCheckAt: null,
        pending: null,
        reason: "Treatment breached its approved protection limit.",
      },
    };
  if (verdict.serviceBreach) return holdLaunchForService(next, request);
  if (
    run.serviceHold &&
    (verdict.invalid ||
      run.view.pending !== null ||
      snapshot.view.pending !== null)
  )
    return next;
  if (verdict.invalid) {
    const reconcilingPromotion =
      run.view.stage === "promoting" && promotionStarted(run);
    return withPending(
      {
        ...next,
        dueAt: reconcilingPromotion ? next.dueAt : nextCheckAt,
        view: {
          ...next.view,
          stage: reconcilingPromotion ? "promoting" : "held",
        },
      },
      request,
      "evidence",
      "Required protection evidence could not be verified.",
      ["recheck", "disable"],
    );
  }
  if (run.view.stage === "promoting") {
    if (run.view.pending?.kind === "evidence") return next;
    return finishLaunch(
      { ...next, serviceHold: false, dueAt: next.dueAt ?? now },
      now,
    );
  }
  if (run.view.exposedAt === null)
    return {
      ...next,
      serviceHold: false,
      dueAt: now,
      view: {
        ...next.view,
        stage: "starting",
        pending: null,
        reason: null,
        nextCheckAt: null,
      },
    };
  if (
    run.view.windowEnd !== null &&
    Date.parse(end) >= Date.parse(run.view.windowEnd)
  )
    return {
      ...next,
      serviceHold: false,
      view: { ...next.view, stage: "awaiting-comparison" },
    };
  return {
    ...next,
    serviceHold: false,
    view: { ...next.view, stage: "observing", pending: null, reason: null },
  };
}

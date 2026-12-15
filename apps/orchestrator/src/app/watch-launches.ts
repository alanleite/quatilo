import {
  experimentResults,
  type LaunchComparison,
  type LaunchEffect,
  type LaunchEffectOutcome,
  type ProtectionReading,
  type Rollout,
} from "@quatilo/contracts";
import {
  type PluginInvocation,
  type PluginResult,
  pluginFailure,
} from "../domain/capability-plugins.ts";
import {
  addMinutes,
  applyLaunchEffect,
  applyProtectionCheck,
  holdLaunchForService,
  launchSchedule,
  type ManagedLaunch,
  nextSafetyEffect,
  observationMaxAgeMs,
  promotionStarted,
  protectionOutcome,
  retryLaunchAt,
  sameComparison,
  terminalLaunch,
  withComparison,
  withPending,
} from "../domain/managed-launch.ts";
import type { OrchestratorPorts } from "./context.ts";
import {
  launchControllerLock,
  launchEvent,
  prepareLaunch,
  saveLaunch,
  verifiedPolicy,
} from "./managed-launch.ts";

function effectRequest(
  policy: Rollout,
  launch: string,
  effect: LaunchEffect,
  observe: boolean,
  now: string,
): PluginInvocation {
  const operationId = `${launch}:${effect}`;
  const { flag, environment, experiment } = policy;
  const call = { now, maxAgeMs: observationMaxAgeMs };
  const flagIdentity = { flag, environment, operationId };
  switch (effect) {
    case "configure":
      return {
        ...call,
        capability: "experiments",
        operation: observe ? "observeSplit" : "configureSplit",
        data: {
          experiment: experiment.name,
          flag,
          operationId,
          variants: experiment.variants,
          allocations: experiment.allocations,
          treatment: experiment.treatment,
        },
        experimentHistory: { kind: "known", unresolved: [] },
      };
    case "target":
      return {
        ...call,
        capability: "flags",
        operation: observe ? "observeTarget" : "setTarget",
        data: {
          ...flagIdentity,
          experiment: experiment.name,
          variant: experiment.treatment,
        },
      };
    case "promote":
    case "disable":
      return {
        ...call,
        capability: "flags",
        operation: observe ? "observe" : "set",
        data: observe
          ? flagIdentity
          : { ...flagIdentity, percentage: effect === "promote" ? 100 : 0 },
      };
    case "end":
      return {
        ...call,
        capability: "experiments",
        operation: observe ? "observeEnd" : "end",
        data: { experiment: experiment.name, operationId },
      };
    case "alert":
      return {
        ...call,
        capability: "alerts",
        operation: observe ? "observe" : "send",
        data: {
          alertId: launch,
          operationId,
          ...(observe
            ? {}
            : { message: `Launch protection breached for ${policy.area}.` }),
        },
      };
  }
}

async function invoke<Tx>(
  ports: OrchestratorPorts<Tx>,
  request: PluginInvocation,
): Promise<PluginResult> {
  return (
    ports.capabilities
      ?.invoke(request)
      .catch(() => pluginFailure("failed", true)) ??
    pluginFailure("not-configured", false)
  );
}

function recordEffect<Tx>(
  ports: OrchestratorPorts<Tx>,
  run: ManagedLaunch,
  effect: LaunchEffect,
  outcome: LaunchEffectOutcome,
  reason: string | null,
) {
  return launchEvent(ports, run, "launch.effect-recorded", {
    effect,
    operationId: `${run.view.launch}:${effect}`,
    outcome,
    reason,
  });
}

async function observeEffect<Tx>(
  ports: OrchestratorPorts<Tx>,
  run: ManagedLaunch,
  effect: LaunchEffect,
  observe: boolean,
) {
  if (!run.policy) return;
  const response = await invoke(
    ports,
    effectRequest(
      run.policy,
      run.view.launch,
      effect,
      observe,
      ports.clock.now(),
    ),
  );
  const data =
    response.kind === "ok"
      ? (response.data as { state?: string; percentage?: number })
      : null;
  const confirmed =
    effect === "alert"
      ? data?.state === "sent"
      : effect === "end"
        ? data?.state === "ended"
        : data?.state === "applied" &&
          (effect !== "disable" || data.percentage === 0) &&
          (effect !== "promote" || data.percentage === 100);
  const reason =
    response.kind === "ok" ? (confirmed ? null : "unknown") : response.reason;
  const outcome = confirmed
    ? "confirmed"
    : !observe && response.kind !== "ok" && !response.effectMayHaveHappened
      ? "failed"
      : "unknown";
  await ports.store.transaction(async (tx) => {
    await ports.store.lockLaunch(tx, launchControllerLock);
    const current = await ports.store.managedLaunch(tx, run.view.launch);
    if (current === null || current.effects[effect] === "confirmed")
      return { commit: false, result: null };
    await saveLaunch(
      ports,
      tx,
      current,
      applyLaunchEffect(
        current,
        effect,
        outcome,
        reason,
        ports.clock.now(),
        ports.ids.next(),
      ),
      [recordEffect(ports, current, effect, outcome, reason)],
    );
    return { commit: true, result: null };
  });
}

async function readingsOf<Tx>(
  ports: OrchestratorPorts<Tx>,
  run: ManagedLaunch,
  windowStart: string,
  windowEnd: string,
): Promise<readonly ProtectionReading[]> {
  const { policy, guardrail } = run;
  if (policy === null || guardrail === null) return [];
  const group =
    run.view.exposedAt === null || promotionStarted(run)
      ? []
      : policy.protectionMetrics.flatMap((metric) =>
          policy.experiment.variants.map((variant) => ({
            metric: metric.name,
            variant,
            limit: metric.absoluteLimit,
            worseWhen: metric.worseWhen,
            minimumSample: metric.minimumSample,
            anomalyRules: metric.anomalyRules,
          })),
        );
  return Promise.all(
    [...group, { ...guardrail, variant: null }].map(async (reading) => {
      const now = ports.clock.now();
      const result = await invoke(ports, {
        capability: "metrics",
        operation: "observeEvidence",
        now,
        maxAgeMs: observationMaxAgeMs,
        data: {
          metric: reading.metric,
          service: policy.service,
          environment: policy.environment,
          windowStart,
          windowEnd,
          minimumSample: reading.minimumSample,
          rules: reading.anomalyRules,
          ...(reading.variant === null
            ? {}
            : { experiment: policy.experiment.name, variant: reading.variant }),
        },
      });
      if (result.kind !== "ok")
        return {
          ...reading,
          value: null,
          sampleCount: null,
          observedAt: null,
          problem: result.reason,
        };
      const { value, sampleCount, observedAt } = result.data as {
        value: number;
        sampleCount: number;
        observedAt: string;
      };
      return { ...reading, value, sampleCount, observedAt, problem: null };
    }),
  );
}

async function observeComparison<Tx>(
  ports: OrchestratorPorts<Tx>,
  run: ManagedLaunch,
): Promise<LaunchComparison | null> {
  const { policy, view } = run;
  if (policy === null || view.exposedAt === null || view.windowEnd === null)
    return null;
  const identity = {
    experiment: policy.experiment.name,
    metric: policy.productMetric.name,
    windowStart: view.exposedAt,
    windowEnd: view.windowEnd,
  };
  const description = { ...identity, criteria: policy.decisionCriteria };
  const response = await invoke(ports, {
    capability: "experiments",
    operation: "observeResults",
    now: ports.clock.now(),
    maxAgeMs: observationMaxAgeMs,
    data: {
      ...identity,
      service: policy.service,
      environment: policy.environment,
      variants: policy.experiment.variants,
      minimumSample: policy.productMetric.minimumSample,
      rules: policy.productMetric.anomalyRules,
    },
  });
  if (response.kind !== "ok")
    return {
      ...description,
      status: "unavailable",
      reason:
        response.reason === "stale"
          ? "stale"
          : response.reason === "invalid-response"
            ? "invalid"
            : "unavailable",
    };
  const parsed = experimentResults.safeParse(response.data);
  if (!parsed.success)
    return { ...description, status: "unavailable", reason: "invalid" };
  const {
    observedAt,
    groups: [control, treatment],
  } = parsed.data;
  const difference = treatment.value - control.value;
  if (!Number.isFinite(difference))
    return { ...description, status: "unavailable", reason: "invalid" };
  return {
    ...description,
    status: "ready",
    observedAt,
    difference,
    groups: [
      {
        variant: control.variant,
        value: control.value,
        sampleCount: control.sampleCount,
      },
      {
        variant: treatment.variant,
        value: treatment.value,
        sampleCount: treatment.sampleCount,
      },
    ],
  };
}

function freshComparison(
  comparison: LaunchComparison,
  now: string,
): LaunchComparison {
  if (comparison.status === "unavailable") return comparison;
  const {
    status: _status,
    observedAt,
    groups: _groups,
    difference: _difference,
    ...identity
  } = comparison;
  const age = Date.parse(now) - Date.parse(observedAt);
  return age >= 0 && age <= observationMaxAgeMs
    ? comparison
    : { ...identity, status: "unavailable", reason: "stale" };
}

const isDue = (at: string | null, now: string) =>
  at !== null && Date.parse(at) <= Date.parse(now);

async function observeProtection<Tx>(
  ports: OrchestratorPorts<Tx>,
  snapshot: ManagedLaunch,
) {
  const { policy } = snapshot;
  const end = snapshot.view.nextCheckAt;
  if (policy === null || end === null) return;
  const start =
    snapshot.verifiedThrough ??
    addMinutes(end, -launchSchedule(policy).interval);
  if (start === null) return;
  const values = await readingsOf(ports, snapshot, start, end);
  const initial = protectionOutcome(values, policy.experiment.variants);
  const measured =
    snapshot.view.stage !== "promoting" &&
    (snapshot.view.stage !== "awaiting-comparison" ||
      snapshot.comparison?.status !== "ready") &&
    isDue(snapshot.view.windowEnd, end) &&
    !initial.groupBreach &&
    !initial.serviceBreach &&
    !initial.invalid
      ? await observeComparison(ports, snapshot)
      : null;
  await ports.store.transaction(async (tx) => {
    await ports.store.lockLaunch(tx, launchControllerLock);
    const run = await ports.store.managedLaunch(tx, snapshot.view.launch);
    if (
      run === null ||
      run.view.nextCheckAt !== end ||
      run.verifiedThrough !== snapshot.verifiedThrough ||
      run.view.stage === "protecting" ||
      terminalLaunch(run)
    )
      return { commit: false, result: null };
    const now = ports.clock.now();
    const readings = values.map((reading) => {
      if (reading.observedAt === null) return reading;
      const age = Date.parse(now) - Date.parse(reading.observedAt);
      return age >= 0 && age <= observationMaxAgeMs
        ? reading
        : { ...reading, value: null, problem: "stale" };
    });
    const verdict = protectionOutcome(readings, policy.experiment.variants);
    const progress = applyProtectionCheck(
      run,
      snapshot,
      end,
      now,
      verdict,
      ports.ids.next(),
    );
    const comparison =
      progress.view.stage === "awaiting-comparison"
        ? measured === null
          ? run.comparison
          : freshComparison(measured, now)
        : undefined;
    const decided =
      comparison === undefined
        ? progress
        : withComparison(progress, comparison, ports.ids.next());
    const comparisonFact =
      comparison !== undefined &&
      measured !== null &&
      !sameComparison(run.comparison, comparison)
        ? [
            launchEvent(ports, run, "launch.comparison-recorded", {
              comparison,
            }),
          ]
        : [];
    await saveLaunch(ports, tx, run, decided, [
      launchEvent(ports, run, "launch.protection-checked", {
        windowStart: start,
        windowEnd: end,
        readings,
        groupBreach: verdict.groupBreach,
        serviceBreach: verdict.serviceBreach,
      }),
      ...comparisonFact,
    ]);
    if (verdict.serviceBreach) {
      for (const other of await ports.store.managedLaunches(tx)) {
        if (
          other.view.launch === run.view.launch ||
          other.view.service !== policy.service
        )
          continue;
        const held = holdLaunchForService(other, ports.ids.next());
        if (held !== other) await saveLaunch(ports, tx, other, held);
      }
    }
    return { commit: true, result: null };
  });
}

type Due =
  | Readonly<{ run: ManagedLaunch; kind: "check" }>
  | Readonly<{ run: ManagedLaunch; kind: "verify-promotion" }>
  | Readonly<{
      run: ManagedLaunch;
      kind: "effect";
      effect: LaunchEffect;
      observe: boolean;
    }>;

async function takeDue<Tx>(
  ports: OrchestratorPorts<Tx>,
  id: string,
  check: boolean,
) {
  return ports.store.transaction<Due | null>(async (tx) => {
    await ports.store.lockLaunch(tx, launchControllerLock);
    const run = await ports.store.managedLaunch(tx, id);
    const now = ports.clock.now();
    if (!run) return { commit: false, result: null };
    const checkDue = isDue(run.view.nextCheckAt, now);
    if (check)
      return {
        commit: false,
        result: checkDue ? { kind: "check", run } : null,
      };
    if (checkDue || !isDue(run.dueAt, now))
      return { commit: false, result: null };
    if (run.view.stage === "queued") {
      await saveLaunch(ports, tx, run, await prepareLaunch(ports, tx, run));
      return { commit: true, result: null };
    }
    const recoveringStart =
      run.view.stage === "held" &&
      run.view.exposedAt === null &&
      !run.serviceHold &&
      run.view.pending?.kind === "effect";
    const starting = recoveringStart
      ? { ...run, view: { ...run.view, stage: "starting" as const } }
      : run;
    const effect = nextSafetyEffect(starting);
    if (effect !== null) {
      const observe =
        run.effects[effect] !== undefined && run.effects[effect] !== "failed";
      if (effect === "promote" && !observe) {
        await saveLaunch(ports, tx, run, { ...run, dueAt: retryLaunchAt(now) });
        return { commit: true, result: { kind: "verify-promotion", run } };
      }
      if (
        !observe &&
        (effect === "configure" || effect === "target") &&
        !(await verifiedPolicy(ports, tx, run))
      ) {
        const held = withPending(
          { ...run, dueAt: null, view: { ...run.view, stage: "held" } },
          ports.ids.next(),
          "configuration",
          "The approved rollout files cannot be verified.",
          ["recheck", "disable"],
        );
        await saveLaunch(ports, tx, run, held);
        return { commit: true, result: null };
      }
      const next = observe
        ? starting
        : {
            ...starting,
            effects: { ...starting.effects, [effect]: "requested" as const },
          };
      await saveLaunch(
        ports,
        tx,
        run,
        { ...next, dueAt: retryLaunchAt(now) },
        observe ? [] : [recordEffect(ports, run, effect, "requested", null)],
      );
      return {
        commit: true,
        result: { kind: "effect", run: next, effect, observe },
      };
    }
    return { commit: false, result: null };
  });
}

async function verifyPromotion<Tx>(
  ports: OrchestratorPorts<Tx>,
  snapshot: ManagedLaunch,
): Promise<void> {
  const measured = await observeComparison(ports, snapshot);
  const claimed = await ports.store.transaction(async (tx) => {
    await ports.store.lockLaunch(tx, launchControllerLock);
    const current = await ports.store.managedLaunch(tx, snapshot.view.launch);
    if (
      current === null ||
      current.promotionDecision !== snapshot.promotionDecision ||
      nextSafetyEffect(current) !== "promote" ||
      promotionStarted(current)
    )
      return { commit: false, result: null };
    if (measured === null || !(await verifiedPolicy(ports, tx, current))) {
      const held = withPending(
        {
          ...current,
          dueAt: current.view.nextCheckAt,
          view: { ...current.view, stage: "held" },
        },
        ports.ids.next(),
        "configuration",
        measured === null
          ? "The approved comparison window is unavailable."
          : "The approved rollout files cannot be verified.",
        ["recheck", "disable"],
      );
      await saveLaunch(ports, tx, current, held);
      return { commit: true, result: null };
    }
    const now = ports.clock.now();
    if (isDue(current.view.nextCheckAt, now)) {
      await saveLaunch(ports, tx, current, { ...current, dueAt: now });
      return { commit: true, result: null };
    }
    const comparison = freshComparison(measured, now);
    const evidence = launchEvent(ports, current, "launch.comparison-recorded", {
      comparison,
    });
    if (
      comparison.status !== "ready" ||
      !sameComparison(current.comparison, comparison)
    ) {
      await saveLaunch(
        ports,
        tx,
        current,
        withComparison(
          { ...current, dueAt: current.view.nextCheckAt },
          comparison,
          ports.ids.next(),
        ),
        [evidence],
      );
      return { commit: true, result: null };
    }
    const next = {
      ...current,
      comparison,
      dueAt: retryLaunchAt(now),
      effects: { ...current.effects, promote: "requested" as const },
    };
    await saveLaunch(ports, tx, current, next, [
      evidence,
      recordEffect(ports, current, "promote", "requested", null),
    ]);
    return { commit: true, result: next };
  });
  if (claimed !== null) await observeEffect(ports, claimed, "promote", false);
}

export async function watchLaunches<Tx>(
  ports: OrchestratorPorts<Tx>,
): Promise<void> {
  const current = await ports.store.transaction(async (tx) => ({
    commit: false,
    result: await ports.store.managedLaunches(tx),
  }));
  const now = ports.clock.now();
  const checks = current.filter((row) => isDue(row.view.nextCheckAt, now));
  await Promise.all(
    checks.map(async (row) => {
      const due = await takeDue(ports, row.view.launch, true);
      if (due?.kind === "check") await observeProtection(ports, due.run);
    }),
  );
  const work: Due[] = [];
  for (const row of current) {
    if (!isDue(row.dueAt, now)) continue;
    const due = await takeDue(ports, row.view.launch, false);
    if (due !== null) work.push(due);
  }
  await Promise.all(
    work.map((due) =>
      due.kind === "effect"
        ? observeEffect(ports, due.run, due.effect, due.observe)
        : due.kind === "verify-promotion"
          ? verifyPromotion(ports, due.run)
          : observeProtection(ports, due.run),
    ),
  );
}

export async function watchLaunchAlerts<Tx>(
  ports: OrchestratorPorts<Tx>,
): Promise<void> {
  const current = await ports.store.transaction(async (tx) => {
    await ports.store.lockLaunch(tx, launchControllerLock);
    const now = ports.clock.now();
    const due = (await ports.store.managedLaunches(tx)).filter(
      (run) =>
        run.alertDueAt !== null &&
        Date.parse(run.alertDueAt) <= Date.parse(now),
    );
    for (const run of due) {
      const fresh =
        run.effects.alert === undefined || run.effects.alert === "failed";
      await saveLaunch(
        ports,
        tx,
        run,
        {
          ...run,
          alertDueAt: retryLaunchAt(now),
          effects: {
            ...run.effects,
            alert: fresh ? "requested" : run.effects.alert,
          },
        },
        fresh ? [recordEffect(ports, run, "alert", "requested", null)] : [],
      );
    }
    return { commit: due.length > 0, result: due };
  });
  await Promise.all(
    current.map((run) =>
      observeEffect(
        ports,
        run,
        "alert",
        run.effects.alert !== undefined && run.effects.alert !== "failed",
      ),
    ),
  );
}

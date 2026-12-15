import { validateEventForWrite } from "@quatilo/contracts";
import type { Event } from "./facts.ts";

export function validateLaunchFact(launch: string, event: Event): void {
  const checked = validateEventForWrite(event);
  const payload = event.payload;
  if (
    !checked.ok ||
    event.producer !== "orchestrator" ||
    typeof event.type !== "string" ||
    !event.type.startsWith("launch.") ||
    typeof payload !== "object" ||
    payload === null ||
    !("launch" in payload) ||
    payload.launch !== launch
  )
    throw new Error("invalid launch projection fact");
}

export function decideMetric(
  policy: Readonly<{ threshold: number; maxAgeMs: number }>,
  metric: Readonly<{ value: number; observedAt: string }> | null,
  now: string,
): "advance" | "breach" | "hold" {
  if (
    !metric ||
    !Number.isFinite(metric.value) ||
    !Number.isFinite(policy.threshold) ||
    !Number.isFinite(policy.maxAgeMs) ||
    policy.maxAgeMs < 0
  )
    return "hold";
  const age = Date.parse(now) - Date.parse(metric.observedAt);
  if (!Number.isFinite(age) || age < 0 || age > policy.maxAgeMs) return "hold";
  return metric.value > policy.threshold ? "breach" : "advance";
}

type Outcome = "pending" | "confirmed" | "failed" | "unknown";
type Action = Readonly<{ operationId: string; outcome: Outcome }>;
type LaunchFact =
  | Readonly<{ kind: "requested"; key: string; operationId: string }>
  | Readonly<{
      kind: "answered";
      key: string;
      operationId: string;
      outcome: Exclude<Outcome, "pending">;
    }>;
type LaunchState = Readonly<{ actions: Readonly<Record<string, Action>> }>;

export function replayActions(facts: readonly LaunchFact[]): LaunchState {
  let actions: Readonly<Record<string, Action>> = {};
  for (const fact of facts) {
    const previous = Object.hasOwn(actions, fact.key)
      ? actions[fact.key]
      : undefined;
    if (fact.kind === "requested") {
      if (previous && previous.operationId !== fact.operationId)
        throw new Error("conflicting operation identity");
      if (!previous)
        actions = {
          ...actions,
          [fact.key]: { operationId: fact.operationId, outcome: "pending" },
        };
    } else {
      if (!previous || previous.operationId !== fact.operationId)
        throw new Error("answer without matching request");
      if (previous.outcome === "confirmed" && fact.outcome !== "confirmed")
        throw new Error("conflicting confirmed action");
      actions = {
        ...actions,
        [fact.key]: { operationId: fact.operationId, outcome: fact.outcome },
      };
    }
  }
  return { actions };
}

export function nextLaunchAction(
  state: LaunchState,
  key: string,
):
  | Readonly<{ kind: "request" | "done" | "hold" }>
  | Readonly<{ kind: "observe"; operationId: string }> {
  const action = Object.hasOwn(state.actions, key)
    ? state.actions[key]
    : undefined;
  if (!action) return { kind: "request" };
  if (action.outcome === "confirmed") return { kind: "done" };
  if (action.outcome === "failed") return { kind: "hold" };
  return { kind: "observe", operationId: action.operationId };
}

export type LaunchPolicy = Readonly<{
  stages: readonly number[];
  experiment: boolean;
  threshold: number;
  maxAgeMs: number;
}>;
export type LaunchConfig = Readonly<{
  service: string;
  environment: string;
  version: string;
  previousVersion: string;
  flag: string;
  metric: string;
  alertId: string;
  alertMessage: string;
  stages: readonly number[];
  threshold: number;
  maxAgeMs: number;
  windowMs: number;
  experiment: Readonly<{ name: string; variants: readonly string[] }> | null;
  responsible: string;
}>;

export function launchRequest(
  config: LaunchConfig,
  key: string,
  operationId: string,
) {
  if (key === "experiment" && config.experiment)
    return {
      capability: "experiments",
      operation: "configure",
      data: {
        experiment: config.experiment.name,
        variants: config.experiment.variants,
        operationId,
      },
    };
  if (key === "deploy" || key === "rollback")
    return {
      capability: "deploy",
      operation: key,
      data: {
        service: config.service,
        environment: config.environment,
        version: key === "deploy" ? config.version : config.previousVersion,
        operationId,
      },
    };
  if (key === "alert")
    return {
      capability: "alerts",
      operation: "send",
      data: {
        alertId: config.alertId,
        message: config.alertMessage,
        operationId,
      },
    };
  const percentage = key === "disable" ? 0 : Number(key.slice(5));
  if (
    key === "disable" ||
    (key.startsWith("flag:") && config.stages.includes(percentage))
  )
    return {
      capability: "flags",
      operation: "set",
      data: {
        flag: config.flag,
        environment: config.environment,
        percentage,
        operationId,
      },
    };
  return null;
}
type Metric = Readonly<{
  value: number;
  observedAt: string;
  evaluatedAt: string;
}>;
type Metrics = Readonly<
  Record<number, Metric | null | readonly (Metric | null)[] | undefined>
>;
type ActionStep = Readonly<{
  key: string;
  action: ReturnType<typeof nextLaunchAction>;
}>;
type LaunchDecision =
  | Readonly<{
      kind: "action";
      key: string;
      action: ReturnType<typeof nextLaunchAction>;
    }>
  | Readonly<{ kind: "metric"; stage: number }>
  | Readonly<{ kind: "hold"; reason: "metric" | "policy" }>
  | Readonly<{
      kind: "protect";
      actions: readonly ActionStep[];
      needsPerson: boolean;
    }>
  | Readonly<{ kind: "finished" }>
  | Readonly<{ kind: "rolled-back" }>;

export function decideLaunch(
  policy: LaunchPolicy,
  state: LaunchState,
  metrics: Metrics,
  evaluatedAt?: string,
): LaunchDecision {
  if (
    policy.stages.length === 0 ||
    policy.stages[policy.stages.length - 1] !== 100 ||
    policy.stages.some(
      (stage, index) =>
        !Number.isFinite(stage) ||
        stage < 0 ||
        stage > 100 ||
        (index > 0 && stage <= (policy.stages[index - 1] ?? stage)),
    ) ||
    !Number.isFinite(policy.threshold) ||
    !Number.isFinite(policy.maxAgeMs) ||
    policy.maxAgeMs < 0
  )
    return { kind: "hold", reason: "policy" };

  for (const key of policy.experiment ? ["experiment", "deploy"] : ["deploy"]) {
    const action = nextLaunchAction(state, key);
    if (action.kind !== "done") return { kind: "action", key, action };
  }
  const breach = policy.stages.some((stage) => {
    const entry = metrics[stage];
    const observations = Array.isArray(entry) ? entry : [entry];
    return observations.some(
      (metric) =>
        metric != null &&
        decideMetric(policy, metric, metric.evaluatedAt) === "breach",
    );
  });
  if (breach) {
    const safety = ["alert", "disable", "rollback"].map((key) => ({
      key,
      action: nextLaunchAction(state, key),
    }));
    if (safety.every(({ action }) => action.kind === "done"))
      return { kind: "rolled-back" };
    return {
      kind: "protect",
      actions: safety.filter(
        ({ action }) => action.kind === "request" || action.kind === "observe",
      ),
      needsPerson: safety.some(
        ({ action }) => action.kind === "hold" || action.kind === "observe",
      ),
    };
  }
  for (const stage of policy.stages) {
    const key = `flag:${stage}`;
    const action = nextLaunchAction(state, key);
    if (action.kind !== "done") return { kind: "action", key, action };
    const entry = metrics[stage];
    const metric = Array.isArray(entry) ? entry.at(-1) : entry;
    if (metric === undefined) return { kind: "metric", stage };
    const originally = decideMetric(policy, metric, metric?.evaluatedAt ?? "");
    const decision =
      originally === "breach"
        ? "breach"
        : decideMetric(
            policy,
            metric,
            evaluatedAt ?? metric?.evaluatedAt ?? "",
          );
    if (decision === "hold") return { kind: "hold", reason: "metric" };
  }
  return { kind: "finished" };
}

export type ReplayRecord =
  | LaunchFact
  | Readonly<{ kind: "metric"; stage: number; metric: Metric | null }>
  | Readonly<{
      kind: "decision";
      decision: LaunchDecision;
      evaluatedAt?: string;
    }>;

export function equalLaunchValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (
    typeof a !== "object" ||
    a === null ||
    typeof b !== "object" ||
    b === null
  )
    return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = Object.entries(a);
  const right = Object.entries(b);
  return (
    left.length === right.length &&
    left.every(
      ([key, value]) =>
        Object.hasOwn(b, key) &&
        equalLaunchValue(value, (b as Record<string, unknown>)[key]),
    )
  );
}

export function replayDecisions(
  policy: LaunchPolicy,
  records: readonly ReplayRecord[],
) {
  let actions: readonly LaunchFact[] = [];
  let metrics: Metrics = {};
  let decisions: readonly LaunchDecision[] = [];
  for (const record of records) {
    if (record.kind === "requested" || record.kind === "answered") {
      actions = [...actions, record];
    } else if (record.kind === "metric") {
      const previous = metrics[record.stage];
      metrics = {
        ...metrics,
        [record.stage]: [
          ...(previous === undefined
            ? []
            : Array.isArray(previous)
              ? previous
              : [previous]),
          record.metric,
        ],
      };
    } else {
      const expected = decideLaunch(
        policy,
        replayActions(actions),
        metrics,
        record.evaluatedAt,
      );
      if (!equalLaunchValue(expected, record.decision))
        throw new Error("decision does not match recorded inputs");
      decisions = [...decisions, expected];
    }
  }
  return { state: replayActions(actions), metrics, decisions };
}

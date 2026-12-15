import {
  type LaunchChoice,
  launchComparison,
  launchEffect,
  launchEffectOutcome,
  launchProgress,
  protectionReading,
} from "@quatilo/contracts";
import { z } from "zod";
import { refusal } from "./errors.ts";

type Fact = Readonly<Record<string, unknown>>;
const payload = (fact: Fact) => (fact.payload ?? fact) as Fact;
const readingsSchema = z.array(protectionReading);

export function launchesOf(facts: readonly Fact[]) {
  return [
    ...new Set(
      facts
        .filter((fact) => fact.type === "launch.progress-changed")
        .map((fact) => payload(fact).launch),
    ),
  ].flatMap((id) => {
    const history = facts.filter((fact) => payload(fact).launch === id);
    const latest = history.findLast(
      (fact) => fact.type === "launch.progress-changed",
    );
    if (!latest) return [];
    const selected = payload(latest);
    const progress = launchProgress.safeParse({
      launch: selected.launch,
      execution: selected.execution,
      stage: selected.stage,
      area: selected.area,
      service: selected.service,
      environment: selected.environment,
      reason: selected.reason,
      exposedAt: selected.exposedAt,
      nextCheckAt: selected.nextCheckAt,
      windowEnd: selected.windowEnd,
      pending: selected.pending,
    });
    if (!progress.success) return [];
    const state = progress.data;
    const latestCheck = history.findLast(
      (fact) => fact.type === "launch.protection-checked",
    );
    const readings = readingsSchema.safeParse(
      latestCheck && payload(latestCheck).readings,
    );
    const latestComparison = history.findLast(
      (fact) => fact.type === "launch.comparison-recorded",
    );
    const comparison = launchComparison.safeParse(
      latestComparison && payload(latestComparison).comparison,
    );
    const submitted =
      state.pending === null
        ? undefined
        : history.findLast(
            (fact) =>
              fact.type === "launch.decision-requested" &&
              payload(fact).request === state.pending?.id,
          );
    const answer =
      submitted === undefined
        ? undefined
        : history.findLast(
            (fact) =>
              fact.type === "launch.decision-answered" &&
              payload(fact).decision === (submitted.id ?? submitted.factId),
          );
    return [
      {
        ...state,
        readings: readings.success ? readings.data : [],
        comparison: comparison.success ? comparison.data : null,
        decisionPending: submitted !== undefined && answer === undefined,
        decisionRejection:
          answer && payload(answer).accepted === false
            ? String(payload(answer).reason)
            : null,
        effects: launchEffect.options.flatMap((effect) => {
          const event = history.findLast(
            (fact) =>
              fact.type === "launch.effect-recorded" &&
              payload(fact).effect === effect,
          );
          const outcome = launchEffectOutcome.safeParse(
            event && payload(event).outcome,
          );
          return outcome.success ? [{ effect, outcome: outcome.data }] : [];
        }),
      },
    ];
  });
}

export function launchDecision(
  input: Readonly<{
    facts: readonly Fact[];
    artifact: string;
    launch: string;
    request: string;
    action: LaunchChoice;
    person: string;
    roles: readonly string[];
    restartRoles: ReadonlyMap<string, readonly string[]>;
    note: string;
    id: string;
    now: string;
  }>,
) {
  const launch = launchesOf(input.facts).find(
    (item) => item.launch === input.launch,
  );
  if (!launch) return refusal("not-found", "no such launch");
  if (
    !input.roles.some((role) =>
      input.restartRoles.get(launch.execution)?.includes(role),
    )
  )
    return refusal(
      "role-required",
      "a launch decision requires an execution restart role",
    );
  if (
    launch.pending?.id !== input.request ||
    !launch.pending.actions.includes(input.action) ||
    (input.action === "promote" &&
      (launch.stage !== "awaiting-comparison" ||
        launch.comparison?.status !== "ready")) ||
    launch.decisionPending
  )
    return refusal(
      "execution-run-going",
      "the launch request is no longer answerable",
    );
  if (input.action === "promote" && input.note.trim() === "")
    return refusal("invalid-request", "a promotion requires a decision note");
  return {
    id: input.id,
    type: "launch.decision-requested",
    version: 1,
    time: input.now,
    artifact: input.artifact,
    producer: "studio",
    actor: { kind: "person", id: input.person },
    payload: {
      launch: input.launch,
      request: input.request,
      action: input.action,
      roles: input.roles,
      note: input.note.trim(),
    },
  };
}

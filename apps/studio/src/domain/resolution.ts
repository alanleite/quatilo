import { type Refusal, refusal } from "./errors.ts";

type Fact = Readonly<Record<string, unknown>>;

export function resolutionRequest(
  input: Readonly<{
    facts: readonly Fact[];
    artifact: string;
    run: string;
    person: string;
    roles: readonly string[];
    restartRoles: ReadonlyMap<string, readonly string[]>;
    note: string;
    now: string;
    id: string;
  }>,
): Fact | Refusal {
  const payload = (fact: Fact) =>
    (fact.payload ?? {}) as Readonly<Record<string, unknown>>;
  const facts = input.facts.filter(
    (fact) => payload(fact).executionRun === input.run,
  );
  const start = facts.find((fact) => fact.type === "execution-run.started");
  const execution = (payload(start ?? {}).execution ?? {}) as {
    id?: unknown;
  };
  const stop = facts.findLast(
    (fact) =>
      fact.type === "execution-run.stopped" ||
      fact.type === "execution-rollout.wait-changed" ||
      fact.type === "execution-run.finished" ||
      fact.type === "execution-run.cancelled" ||
      fact.type === "execution-run.resolved",
  );
  const rolloutHold =
    stop?.type === "execution-rollout.wait-changed" &&
    payload(stop).pending != null &&
    typeof stop.id === "string"
      ? stop.id
      : undefined;
  const manualStop =
    stop?.type === "execution-run.stopped" &&
    (payload(stop).kind === "partial-merge" ||
      payload(stop).kind === "merge-unknown");
  if (
    (rolloutHold === undefined && !manualStop) ||
    typeof execution.id !== "string"
  )
    return refusal("execution-run-going", "the execution run is not stopped");
  const previous = facts.findLast(
    (fact) => fact.type === "execution-run.resolution-requested",
  );
  if (
    previous !== undefined &&
    !facts.some(
      (fact) =>
        fact.type === "execution-run.resolution-rejected" &&
        payload(fact).request === previous.id,
    )
  )
    return refusal("execution-run-going", "resolution is already pending");
  const permitted = input.restartRoles.get(execution.id);
  if (!permitted || !input.roles.some((role) => permitted.includes(role)))
    return refusal("role-required", "a restart role is required");
  const note = input.note.trim();
  if (!note || note.length > 10_000)
    return refusal("invalid-request", "a resolution note is required");
  return {
    id: input.id,
    type: "execution-run.resolution-requested",
    version: 1,
    time: input.now,
    producer: "studio",
    actor: { kind: "person", id: input.person },
    artifact: input.artifact,
    ...(rolloutHold === undefined ? {} : { causedBy: rolloutHold }),
    payload: {
      executionRun: input.run,
      execution: execution.id,
      roles: input.roles,
      note,
    },
  };
}

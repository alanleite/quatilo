import { runFact } from "./facts.ts";
import type { ExecutionRun } from "./run.ts";

export function resolveRun(
  run: ExecutionRun,
  request: Readonly<{
    id: string;
    artifact?: string;
    actorKind?: string;
    causedBy?: string;
    currentRolloutHold?: string;
    execution: unknown;
    roles: unknown;
  }>,
  restartRoles: readonly string[] | undefined,
  at: Readonly<{ id: string; time: string }>,
) {
  const rolloutHold =
    run.ended?.kind === "resource-check" ||
    run.ended?.kind === "external-merge";
  const reason =
    request.actorKind !== "person"
      ? "The request was not made by a person."
      : request.artifact !== run.artifact ||
          request.execution !== run.execution.id
        ? "The request does not match the execution run."
        : run.state !== "stopped"
          ? "The execution run is no longer stopped."
          : rolloutHold
            ? request.causedBy !== undefined &&
              request.causedBy === request.currentRolloutHold
              ? null
              : "The request no longer matches the rollout hold."
            : request.causedBy === undefined &&
                (run.ended?.kind === "partial-merge" ||
                  run.ended?.kind === "merge-unknown")
              ? null
              : "The request does not match a manual merge stop.";
  const roleRefusal =
    restartRoles === undefined
      ? "The execution is missing or invalid in the workspace."
      : !Array.isArray(request.roles) ||
          !request.roles.some((role) => restartRoles.includes(role))
        ? "The recorded roles no longer include a restart role."
        : null;
  const refusal = reason ?? roleRefusal;
  const valid = refusal === null;
  return {
    run: valid ? { ...run, state: "cancelled" as const } : run,
    facts: [
      runFact(
        run,
        valid ? "execution-run.resolved" : "execution-run.resolution-rejected",
        { ...at, causedBy: request.id },
        valid
          ? { request: request.id }
          : {
              request: request.id,
              reason: refusal,
            },
      ),
    ],
    work: [],
  };
}

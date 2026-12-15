// Running an execution again (docs/architecture/orchestrator.md, "Running
// again"; specs/036-rerun-execution): whether a person's request may start a
// new execution run, and the notes every request on the artifact carries.
// Only `from-scratch` is delivered; the run it names never changes.
import type { ArtifactFact } from "./approval.ts";
import type { ExecutionRun, Note } from "./run.ts";
import type { Execution } from "./workspace.ts";

/** The request as Studio recorded it in `execution-run.restart-requested`. */
export type RestartRequest = Readonly<{
  fact: string;
  artifact: string;
  executionRun: string;
  execution: string;
  mode: string;
  person: string;
  roles: readonly string[];
  note: string | null;
}>;

export const restartRequested = "execution-run.restart-requested";

/** The request read from a fact, or why it cannot be read. */
export function requestOf(
  fact: Readonly<{
    id: string;
    artifact?: string;
    actor?: Readonly<{ kind?: string; id?: string }>;
    payload: Readonly<Record<string, unknown>>;
  }>,
): RestartRequest | Readonly<{ unreadable: string }> {
  const p = fact.payload;
  const roles = p.roles;
  if (
    fact.artifact === undefined ||
    fact.actor?.kind !== "person" ||
    typeof fact.actor.id !== "string" ||
    typeof p.executionRun !== "string" ||
    typeof p.execution !== "string" ||
    typeof p.mode !== "string" ||
    !(p.note === null || typeof p.note === "string") ||
    !Array.isArray(roles) ||
    !roles.every((r) => typeof r === "string")
  )
    return { unreadable: `the request ${fact.id} is malformed` };
  return {
    fact: fact.id,
    artifact: fact.artifact,
    executionRun: p.executionRun,
    execution: p.execution,
    mode: p.mode,
    person: fact.actor.id,
    roles,
    note: p.note,
  };
}

/**
 * Why the request starts nothing, or null when it starts a new run: the
 * mode must be `from-scratch`, the run it names must be this artifact's and
 * of this execution, the execution must still be valid in the workspace, the
 * person must have held one of the roles it names under `restart`, and no
 * run may hold the artifact.
 */
export function restartRefusal(
  request: RestartRequest,
  source: ExecutionRun | null,
  execution: Execution | undefined,
  holding: string | null,
): string | null {
  if (request.mode !== "from-scratch")
    return `the way ${request.mode} is not available yet; only from-scratch is`;
  if (source === null || source.artifact !== request.artifact)
    return `the artifact ${request.artifact} has no execution run ${request.executionRun}`;
  if (source.execution.id !== request.execution)
    return `the execution run ${source.id} is of the execution ${source.execution.id}, not ${request.execution}`;
  if (execution === undefined)
    return `the execution ${source.execution.id} is missing or invalid in the workspace`;
  if (!request.roles.some((r) => execution.restartRoles.includes(r)))
    return `${request.person} holds none of the roles the execution ${execution.id} names under restart (${execution.restartRoles.join(", ")})`;
  if (holding !== null)
    return `the artifact ${request.artifact} has the execution run ${holding} going or stopped`;
  return null;
}

/** The notes of every request to run again on the artifact, in order. */
export const notesOf = (facts: readonly ArtifactFact[]): readonly Note[] =>
  facts
    .filter((f) => f.type === restartRequested)
    .toSorted((a, b) => a.order - b.order)
    .flatMap((f) =>
      typeof f.payload.note === "string" && f.payload.note.length > 0
        ? [{ by: f.actorId, text: f.payload.note }]
        : [],
    );

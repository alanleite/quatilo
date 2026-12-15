// Whether a flow can start on an artifact, and the flows that ran on it
// (docs/architecture/studio.md, "The parts"; specs/009-flow-requires). The
// start and the artifact's read both use startRefusal, so a client offers
// only what Studio accepts.
import { type Refusal, refusal } from "./errors.ts";
import type { Flow } from "./flow.ts";
import type { Artifact } from "./run.ts";

/** Why `flow` cannot start on `artifact`, a new one when null; null when it can. */
export function startRefusal(
  flow: Flow,
  artifact: Artifact | null,
): Refusal | null {
  if (artifact !== null && artifact.archivedAt !== null)
    return refusal(
      "artifact-archived",
      "the artifact is archived; unarchive it to start a flow on it",
    );
  if (artifact !== null && artifact.currentFlowRun !== null)
    return refusal(
      "flow-run-going",
      "the artifact already has a flow run going",
    );
  if (artifact?.runs.some((r) => r.flow.id === flow.id))
    return refusal(
      "flow-already-ran",
      `the flow ${flow.id} already ran on this artifact; a flow runs once on an artifact`,
    );
  if (artifact === null)
    return flow.requires.length === 0
      ? null
      : refusal(
          "requirements-unmet",
          `the flow ${flow.id} requires ${flow.requires.join(", ")} to finish on an artifact first, so it cannot start on a new artifact`,
          flow.requires,
        );
  const missing = flow.requires.filter(
    (id) =>
      !artifact.runs.some((r) => r.flow.id === id && r.state === "finished"),
  );
  return missing.length === 0
    ? null
    : refusal(
        "requirements-unmet",
        `the flow ${flow.id} requires ${missing.join(", ")} to finish on this artifact first`,
        missing,
      );
}

/** Each flow that has a flow run on the artifact, in the order it first ran. */
export function artifactFlows(artifact: Artifact) {
  const ids = [...new Set(artifact.runs.map((r) => r.flow.id))];
  return ids.map((id) => {
    const runs = artifact.runs.filter((r) => r.flow.id === id);
    return {
      id,
      name: runs.at(-1)?.flow.name ?? id,
      finished: runs.some((r) => r.state === "finished"),
    };
  });
}

/** Every flow, with whether it can start on the artifact now and why not. */
export const startable = (flows: readonly Flow[], artifact: Artifact) =>
  flows.map((flow) => {
    const refused = startRefusal(flow, artifact);
    return refused === null
      ? { id: flow.id, name: flow.name, canStart: true }
      : {
          id: flow.id,
          name: flow.name,
          canStart: false,
          reason: {
            code: refused.code,
            message: refused.message,
            ...(refused.code === "requirements-unmet"
              ? { missing: [...(refused.problems ?? [])] }
              : {}),
          },
        };
  });

// Archiving an artifact and bringing it back (docs/architecture/studio.md,
// "Archiving an artifact"): any signed-in person may do either, archiving
// only while no flow run is going. Only the artifact's archive state changes;
// its flow runs, versions, files, comments and approvals stay as they are.
import { type Refusal, refusal } from "./errors.ts";
import type { Artifact, Decided } from "./run.ts";

export type ArchiveInput = Readonly<{
  artifact: Artifact;
  person: string;
  now: string;
  /** The fact's id. */
  id: string;
}>;

type Fact = Readonly<Record<string, unknown>>;

export function hasArchiveBlockers(
  artifact: string,
  work: readonly Readonly<{ id: string; state: string }>[],
  facts: readonly Fact[],
  studio: readonly Fact[],
  activity: readonly Fact[],
  orchestrator: readonly Fact[],
): boolean {
  const ids = work.map((item) => item.id);
  const runId = (fact: Fact) =>
    (fact.payload as { executionRun?: unknown } | null)?.executionRun;
  return (
    work.some((item) => item.state === "waiting" || item.state === "claimed") ||
    facts.some(
      (fact) =>
        fact.type === "launch.admission-requested" &&
        !facts.some(
          (end) =>
            end.type === "launch.progress-changed" &&
            (end.payload as { launch?: unknown; stage?: unknown }).launch ===
              runId(fact) &&
            ["protected", "promoted"].includes(
              String((end.payload as { stage?: unknown }).stage),
            ),
        ),
    ) ||
    facts.some(
      (fact) =>
        fact.type === "execution-run.started" &&
        !facts.some(
          (end) =>
            (end.type === "execution-run.finished" ||
              end.type === "execution-run.cancelled" ||
              end.type === "execution-run.resolved") &&
            typeof runId(fact) === "string" &&
            runId(end) === runId(fact),
        ),
    ) ||
    studio.some(
      (fact) =>
        ids.includes(String(fact.causedBy)) &&
        (fact.type === "run.validated" || fact.type === "run.attempt-ended"),
    ) ||
    activity.some(
      (fact) =>
        ids.includes(String(fact.causedBy)) &&
        fact.type === "run.pull-request-ready",
    ) ||
    orchestrator.some(
      (fact) =>
        fact.artifact === artifact &&
        (fact.type === "flow-run.finished" ||
          fact.type === "execution-run.restart-requested" ||
          fact.type === "execution-run.resolution-requested"),
    )
  );
}

const fact = (type: string, input: ArchiveInput) => ({
  id: input.id,
  type,
  version: 1,
  time: input.now,
  producer: "studio",
  actor: { kind: "person", id: input.person },
  artifact: input.artifact.id,
  payload: {},
});

export function archiveArtifact(input: ArchiveInput): Decided | Refusal {
  const { artifact } = input;
  if (artifact.archivedAt !== null)
    return refusal("artifact-archived", "the artifact is already archived");
  const current = artifact.runs.find(
    (run) => run.id === artifact.currentFlowRun,
  );
  const step = current?.steps.find(
    (item) => item.index === current.currentStep,
  );
  if (
    artifact.currentFlowRun !== null &&
    step?.state !== "open" &&
    step?.state !== "failed"
  )
    return refusal(
      "artifact-busy",
      "work or processing remains on the artifact",
    );
  return {
    changes: [
      {
        kind: "set-artifact-archived",
        artifact: artifact.id,
        archivedAt: input.now,
        by: input.person,
      },
    ],
    facts: [fact("artifact.archived", input)],
    work: [],
  };
}

export function unarchiveArtifact(input: ArchiveInput): Decided | Refusal {
  if (input.artifact.archivedAt === null)
    return refusal("artifact-not-archived", "the artifact is not archived");
  return {
    changes: [
      {
        kind: "set-artifact-archived",
        artifact: input.artifact.id,
        archivedAt: null,
        by: null,
      },
    ],
    facts: [fact("artifact.unarchived", input)],
    work: [],
  };
}

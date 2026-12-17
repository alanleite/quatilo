type Fact = Readonly<Record<string, unknown>>;

const fields: Readonly<Record<string, readonly string[]>> = {
  "artifact.title-changed": ["title"],
  "artifact.tags-changed": ["flow", "step", "added", "removed", "tags"],
  "artifact.file-changed": ["file", "name", "action"],
  "artifact-file.added": ["file", "name", "step", "round"],
  // Who and when are the actor and the time.
  "artifact.archived": [],
  "artifact.unarchived": [],
  "flow-run.started": ["flow"],
  "version.recorded": ["step", "number"],
  "version.approved": ["step", "number"],
  "version.revision-requested": ["step", "number"],
  "round.failed": ["step"],
  "step.finished": ["step", "number"],
  "flow-run.finished": ["flow"],
  // The reason is free text and stays out; the artifact read shows it.
  "step.reopened": ["step", "number", "newFlowRun"],
  "version.approval-lost": ["step", "number", "reopenedStep", "approvals"],
  "execution-run.started": ["executionRun", "execution"],
  "execution-step.started": ["executionRun", "step", "start", "workItem"],
  "execution-step.ended": ["executionRun", "step", "start", "outcome", "need"],
  "execution-step.sent-back": ["executionRun", "from", "to", "returns", "max"],
  "execution-review.wait-changed": ["executionRun", "waiting"],
  "execution-rollout.wait-changed": ["executionRun", "pending"],
  "launch.progress-changed": [
    "launch",
    "execution",
    "stage",
    "area",
    "service",
    "environment",
    "reason",
    "exposedAt",
    "nextCheckAt",
    "windowEnd",
    "pending",
  ],
  "launch.comparison-recorded": ["launch", "comparison"],
  "launch.protection-checked": [
    "launch",
    "windowStart",
    "windowEnd",
    "readings",
    "groupBreach",
    "serviceBreach",
  ],
  "launch.effect-recorded": ["launch", "effect", "outcome", "reason"],
  "launch.decision-requested": ["launch", "request", "action"],
  "launch.decision-answered": [
    "launch",
    "request",
    "decision",
    "accepted",
    "reason",
  ],
  "run.pull-request-ready": ["runId", "service", "number", "url", "opened"],
  "pull-request.branch-updated": [
    "executionRun",
    "service",
    "repository",
    "number",
    "url",
  ],
  "pull-request.merged": [
    "executionRun",
    "service",
    "repository",
    "number",
    "url",
    "commit",
    "outside",
  ],
  "pull-request.closed-outside": [
    "executionRun",
    "service",
    "repository",
    "number",
    "url",
    "by",
    "at",
  ],
  "pull-request.closed": [
    "executionRun",
    "service",
    "repository",
    "number",
    "url",
    "branchDeleted",
  ],
  "execution-run.cancelled": ["executionRun", "kind", "need"],
  "execution-run.stopped": ["executionRun", "kind", "reason", "merged"],
  "execution-run.resolution-requested": ["executionRun", "execution", "note"],
  "execution-run.resolution-rejected": ["executionRun", "request", "reason"],
  "execution-run.resolved": ["executionRun", "request"],
  "execution-run.finished": ["executionRun", "merged"],
  // A person asked to run again; the note is free text and stays out.
  "execution-run.restart-requested": ["executionRun", "execution", "mode"],
};

export type ArtifactEvent = Readonly<Record<string, unknown>>;

export function projectArtifactEvent(fact: Fact): ArtifactEvent | null {
  const type = fact.type;
  const allowed =
    typeof type === "string" && Object.hasOwn(fields, type)
      ? fields[type]
      : undefined;
  if (
    typeof type !== "string" ||
    allowed === undefined ||
    typeof fact.artifact !== "string" ||
    typeof fact.order !== "number" ||
    !Number.isSafeInteger(fact.order) ||
    fact.order <= 0 ||
    typeof fact.time !== "string"
  )
    return null;
  const payload = fact.payload as Readonly<Record<string, unknown>>;
  const actor = fact.actor as Readonly<{ kind?: string; id?: string }>;
  const selected = Object.fromEntries(
    allowed.map((key) => {
      const value = payload[key];
      if (
        (key === "flow" || key === "execution") &&
        typeof value === "object" &&
        value !== null
      ) {
        const named = value as Readonly<Record<string, unknown>>;
        return [
          key,
          { id: named.id, name: named.name, version: named.version },
        ];
      }
      return [key, value];
    }),
  );
  return {
    position: String(fact.order),
    type,
    time: fact.time,
    artifact: fact.artifact,
    ...(type === "execution-run.resolution-requested" ||
    type === "launch.decision-requested"
      ? { factId: fact.id }
      : {}),
    ...(type === "run.pull-request-ready" &&
    typeof fact.executionRun === "string"
      ? { executionRun: fact.executionRun }
      : {}),
    ...(type === "execution-run.restart-requested" ||
    type === "execution-run.resolution-requested"
      ? actor?.kind === "person"
        ? { person: actor.id }
        : {}
      : type.startsWith("execution-") || type.startsWith("pull-request.")
        ? {}
        : {
            flowRun: fact.flowRun,
            ...(actor?.kind === "person" ? { person: actor.id } : {}),
          }),
    ...selected,
  };
}

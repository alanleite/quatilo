// What the use case saw during a run, the only input of the outcome decision
// (data-model.md Observation, FR-030). Each phase has its value or `unknown`
// when it was not observed; failures keep the order they were met in.

export type Observation = Readonly<{
  contentCheck: "ok" | "missing" | "mismatch" | "storeFailed" | "unknown";
  folderWrite: "ok" | "failed" | "unknown";
  /** The repositories of a code run (spec 015); `notNeeded` for an artifact session. */
  repositories: "prepared" | "failed" | "notNeeded" | "unknown";
  /** `unknown` when Docker does not answer. */
  image: "present" | "missing" | "unknown";
  containerStart: "started" | "failed" | "unknown";
  ready: "ready" | "never" | "unknown";
  send: "sent" | "arrived" | "notArrived" | "unknown";
  end:
    | "finished"
    | "error"
    | "timeout"
    | "cancelled"
    | "containerExited"
    | "oomKilled"
    | "unreachable"
    | "providerFailed"
    | "integrationUnavailable"
    | "unknown";
  /** Whether the last snapshot read was finished. */
  lastSnapshot: "finished" | "notFinished" | "unknown";
  /** `notNeeded` when the main session finished on its own. */
  stop: "notNeeded" | "stopped" | "failed" | "unknown";
  evidence: "stored" | "storeFailed" | "unreadable" | "unknown";
  /** `notStarted` only when no container start was ever attempted. */
  removal: "gone" | "notStarted" | "notGone" | "unknown";
  output:
    | "collected"
    | "invalid"
    | "readFailed"
    | "storeFailed"
    | "skipped"
    | "unknown";
  /**
   * Committing, pushing and the pull requests of a code run (spec 015);
   * `notNeeded` for an artifact session, `skipped` when the run did not reach it.
   */
  publish:
    | "published"
    | "invalid"
    | "moved"
    | "repositoryFailed"
    | "codeHostFailed"
    | "skipped"
    | "notNeeded"
    | "unknown";
  /** `met` when a port threw during the run: a defect, concluded as runner-failed. */
  defect: "none" | "met";
  failures: readonly Failure[];
}>;

export type ObservationField = Exclude<keyof Observation, "failures">;

export type Failure = {
  readonly [F in ObservationField]: Readonly<{
    field: F;
    value: Observation[F];
  }>;
}[ObservationField];

/** Phases in the order a run meets them. */
export const observationFields: readonly ObservationField[] = [
  "contentCheck",
  "folderWrite",
  "repositories",
  "image",
  "containerStart",
  "ready",
  "send",
  "end",
  "lastSnapshot",
  "stop",
  "evidence",
  "removal",
  "output",
  "publish",
  "defect",
];

/** Nothing observed yet. */
export const initialObservation = (): Observation => ({
  contentCheck: "unknown",
  folderWrite: "unknown",
  repositories: "unknown",
  image: "unknown",
  containerStart: "unknown",
  ready: "unknown",
  send: "unknown",
  end: "unknown",
  lastSnapshot: "unknown",
  stop: "unknown",
  evidence: "unknown",
  removal: "unknown",
  output: "unknown",
  publish: "unknown",
  defect: "none",
  failures: [],
});

/** The values that make a run fail when the use case records them. */
const failureValues: {
  readonly [F in ObservationField]: readonly Observation[F][];
} = {
  contentCheck: ["missing", "mismatch", "storeFailed"],
  folderWrite: ["failed"],
  repositories: ["failed"],
  image: ["missing", "unknown"],
  containerStart: ["failed"],
  ready: ["never"],
  send: ["unknown"],
  end: [
    "error",
    "timeout",
    "cancelled",
    "containerExited",
    "oomKilled",
    "unreachable",
    "providerFailed",
    "integrationUnavailable",
  ],
  lastSnapshot: [],
  stop: [],
  evidence: ["storeFailed"],
  removal: ["notGone", "unknown"],
  output: ["invalid", "readFailed", "storeFailed"],
  publish: ["invalid", "moved", "repositoryFailed", "codeHostFailed"],
  defect: ["met"],
};

export const isFailure = <F extends ObservationField>(
  field: F,
  value: Observation[F],
): boolean =>
  (failureValues[field] as readonly Observation[F][]).includes(value);

/** Records what a phase observed; a failing value joins the failures in order. */
export function observe<F extends ObservationField>(
  observation: Observation,
  field: F,
  value: Observation[F],
): Observation {
  const failure = { field, value } as Failure;
  return {
    ...observation,
    [field]: value,
    failures: isFailure(field, value)
      ? [...observation.failures, failure]
      : observation.failures,
  };
}

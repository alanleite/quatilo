// The outcome and diagnostic of a run, decided from the observation alone
// (data-model.md Outcome, FR-030, FR-031, CI-001). Precedence:
// `container-not-removed`, then `cancelled`, then the first failure met.
// `succeeded` needs every phase at its good value; anything missing or
// unknown gives `failed` or `lost`.
import { diagnosticOutcome, type RunDiagnostic } from "@quatilo/contracts";
import {
  type Failure,
  type Observation,
  type ObservationField,
  observationFields,
} from "./observation.ts";

export type Diagnostic = RunDiagnostic;

export type Decision =
  | Readonly<{ outcome: "succeeded"; diagnostic: null }>
  | Readonly<{
      outcome: "failed" | "interrupted" | "lost";
      diagnostic: Diagnostic;
    }>;

const outcomeOf = (diagnostic: Diagnostic): Decision => ({
  outcome: diagnosticOutcome[diagnostic],
  diagnostic,
});

/** The diagnostic of a phase that did not reach its good value. */
function diagnosticOf(failure: Failure): Diagnostic {
  switch (failure.field) {
    case "contentCheck":
      if (failure.value === "missing") return "content-missing";
      if (failure.value === "mismatch") return "content-mismatch";
      return "runner-failed";
    case "folderWrite":
      return "runner-failed";
    case "repositories":
      return "repository-failed";
    case "image":
      return failure.value === "missing" ? "image-missing" : "container-failed";
    case "containerStart":
    case "ready":
      return "container-failed";
    case "send":
      // Proven not arrived: nothing of the step ran, as when never ready.
      return failure.value === "notArrived"
        ? "container-failed"
        : "prompt-unconfirmed";
    case "end":
      switch (failure.value) {
        case "error":
          return "session-error";
        case "timeout":
          return "timeout";
        case "cancelled":
          return "cancelled";
        case "containerExited":
          return "container-failed";
        case "oomKilled":
          return "out-of-memory";
        case "providerFailed":
          return "provider-failed";
        case "integrationUnavailable":
          return "integration-unavailable";
        default:
          return "session-unreachable";
      }
    case "lastSnapshot":
    case "stop":
      return "session-unreachable";
    case "evidence":
      return "runner-failed";
    case "removal":
      return "container-not-removed";
    case "output":
      return failure.value === "invalid" ? "output-invalid" : "runner-failed";
    case "publish":
      switch (failure.value) {
        case "invalid":
          return "output-invalid";
        case "moved":
          return "branch-moved";
        case "repositoryFailed":
          return "repository-failed";
        case "codeHostFailed":
          return "code-host-failed";
        default:
          return "runner-failed";
      }
    case "defect":
      return "runner-failed";
  }
}

const good: { readonly [F in ObservationField]: readonly Observation[F][] } = {
  contentCheck: ["ok"],
  folderWrite: ["ok"],
  repositories: ["prepared", "notNeeded"],
  image: ["present"],
  containerStart: ["started"],
  ready: ["ready"],
  send: ["sent", "arrived"],
  end: ["finished"],
  lastSnapshot: ["finished"],
  stop: ["notNeeded"],
  evidence: ["stored", "unreadable"],
  removal: ["gone"],
  output: ["collected"],
  publish: ["published", "notNeeded"],
  defect: ["none"],
};

const isGood = (observation: Observation, field: ObservationField): boolean =>
  (good[field] as readonly string[]).includes(observation[field]);

const removalProven = (observation: Observation): boolean =>
  observation.removal === "gone" ||
  (observation.removal === "notStarted" &&
    observation.containerStart === "unknown");

export function decideOutcome(observation: Observation): Decision {
  if (!removalProven(observation)) return outcomeOf("container-not-removed");
  if (
    observation.end === "cancelled" ||
    observation.failures.some(
      (f) => f.field === "end" && f.value === "cancelled",
    )
  )
    return outcomeOf("cancelled");
  const first = observation.failures.find(
    (f) => !(f.field === "removal" && removalProven(observation)),
  );
  if (first !== undefined) return outcomeOf(diagnosticOf(first));
  const bad = observationFields.find((field) => !isGood(observation, field));
  if (bad === undefined) return { outcome: "succeeded", diagnostic: null };
  return outcomeOf(
    diagnosticOf({ field: bad, value: observation[bad] } as Failure),
  );
}

/**
 * Whether a work item whose attempt did not succeed goes back to the queue
 * for another attempt, up to the attempt limit: every diagnostic does except
 * `request-invalid`, which gives the item up after that attempt.
 */
export const retries = (diagnostic: Diagnostic | null): boolean =>
  diagnostic !== "request-invalid";

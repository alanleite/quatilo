// Plain words for each refusal code of the API contract
// (specs/007-studio/contracts/api.md), so a person reads why Studio refused.
import type { ApiRefusal } from "./api.ts";

const sentences: Readonly<Record<string, string>> = {
  unreachable: "Studio does not answer. Check that Quatilo is running.",
  "invalid-request": "Studio could not read this request.",
  unauthenticated: "Your session ended. Sign in again.",
  "not-found": "This no longer exists, or never did.",
  "stale-version":
    "A newer version arrived while you were working. The page now shows it.",
  "stale-selection":
    "The considered files changed. Review the current selection before reacting.",
  "file-too-large": "This file exceeds the 10 MB limit.",
  "library-full": "The library has reached its file or storage limit.",
  "invalid-file-name":
    "Choose a valid file name without a path or control characters.",
  "unsupported-file":
    "This file is not a supported type or its contents are invalid.",
  "operation-conflict":
    "This operation ID was already used for a different request.",
  "round-writing": "AI is writing a new version; wait until it arrives.",
  "round-failed":
    "AI could not write this version. Ask again before doing anything else.",
  "step-finished": "This step is finished and can no longer change.",
  "step-waiting": "This step waits for the previous one to finish.",
  "not-an-input": "AI fills this field; only inputs can be changed.",
  "required-input": "Fill every required input before you react.",
  "no-revision-skill":
    "This step takes no revision request: correct your own inputs and approve.",
  "round-not-failed": "There is no failed round to ask again.",
  "flow-run-going":
    "This artifact already has a flow running; finish it before starting another.",
  "flow-already-ran":
    "This flow already ran on this artifact; a flow runs once on an artifact.",
  "requirements-unmet":
    "This flow needs other flows to finish on the artifact first:",
  "invalid-value": "This value does not fit the field.",
  "workspace-invalid": "The workspace's catalog or flow is invalid.",
  "artifact-archived":
    "This artifact is archived. Choose Unarchive before starting a flow on it.",
  "artifact-not-archived": "This artifact is not archived.",
  "artifact-busy":
    "Work or processing remains on this artifact. Wait until it finishes before archiving.",
  "flow-run-superseded":
    "This flow run was superseded by a reopening; it no longer changes. Open the newer run.",
  "flow-run-not-newest":
    "Only a step of the artifact's newest flow run can be reopened.",
  "step-not-finished": "Only a finished step can be reopened.",
  "artifact-frozen":
    "A pull request of this artifact merged, so the artifact is frozen; a further change is a new artifact.",
};

/**
 * What the page says when Studio refused to archive: a flow run going is
 * the one reason a person can act on (specs/037-artifact-archive).
 */
export function archiveRefusalText(refusal: ApiRefusal): string {
  return refusal.code === "flow-run-going"
    ? "This artifact has a flow running. It can be archived once the flow run finishes."
    : refusal.code === "artifact-archived"
      ? "This artifact is already archived."
      : refusalText(refusal);
}

/** What the page says when Studio refused something. */
export function refusalText(refusal: ApiRefusal): string {
  const sentence = sentences[refusal.code];
  const base =
    sentence ??
    (refusal.message === ""
      ? `Studio refused this (${refusal.code}).`
      : refusal.message);
  return refusal.problems.length > 0
    ? `${base} ${refusal.problems.join("; ")}`
    : base;
}

/** The sign-in form's words: a wrong password is not Studio being away. */
export function signInRefusalText(refusal: ApiRefusal): string {
  return refusal.code === "unauthenticated"
    ? "The username or password is wrong."
    : refusalText(refusal);
}

// Reopening a finished step (specs/110-reopen-step): whether the step page
// offers it and why not, the reason form, and how a superseded flow run and
// the run that replaced it read. Studio decides again when the reopening
// arrives; the page only explains what Studio said.
import {
  type ApiRefusal,
  type Artifact,
  apiRefusal,
  type FlowRun,
  type ReopenOption,
  type Step,
} from "./api.ts";
import { currentStep, moment, type Tone } from "./artifacts.ts";
import { refusalText } from "./refusal.ts";

/** The most characters a reason has after trimming, as Studio checks it. */
export const reasonLimit = 10_000;

/** What reopening does, said where a person chooses it. */
export const reopenExplanation =
  "A new flow run starts from this step. This step and every step after it lose their approval and run again; people approve them again under the same rule. This flow run stays as it is, marked superseded.";

/** The codes whose general wording (./refusal.ts) does not fit a reopening. */
const reopenSentences: Readonly<Record<string, string>> = {
  "artifact-archived":
    "This artifact is archived. Choose Unarchive before reopening a step.",
  "execution-run-going":
    "An execution holds this artifact: it is running, waits for a person, or is about to start. Reopen once it ends.",
  "role-required": "You hold none of the roles this flow lets reopen a step.",
};

/** What the page says when Studio refused a reopening, or why a step cannot be reopened now. */
export function reopenRefusalText(refusal: ApiRefusal): string {
  return reopenSentences[refusal.code] ?? refusalText(refusal);
}

export type ReopenOffer =
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "can"; explanation: string }>
  | Readonly<{ kind: "cannot"; note: string }>;

/**
 * Whether the step page offers Reopen: only on a step Studio gave `reopen`,
 * a finished step of the artifact's newest flow run; else why not.
 */
export function reopenOffer(reopen: ReopenOption | undefined): ReopenOffer {
  if (reopen === undefined) return { kind: "none" };
  if (reopen.canReopen) return { kind: "can", explanation: reopenExplanation };
  return {
    kind: "cannot",
    note: reopenRefusalText(
      apiRefusal(0, reopen.reason.code, reopen.reason.message),
    ),
  };
}

/** The step page's offer, from the step Studio answered. */
export const stepReopenOffer = (step: Step): ReopenOffer =>
  reopenOffer(step.reopen);

/** What is wrong with a reason before it is sent, or null. */
export function reasonProblem(reason: string): string | null {
  const trimmed = reason.trim();
  if (trimmed === "") return "Write why you reopen this step.";
  if (trimmed.length > reasonLimit)
    return `Keep the reason within ${reasonLimit.toLocaleString("en-US")} characters; it has ${trimmed.length.toLocaleString("en-US")}.`;
  return null;
}

export type ReopenForm = Readonly<{
  open: boolean;
  reason: string;
  sending: boolean;
  error: string | null;
}>;

export const reopenClosed: ReopenForm = {
  open: false,
  reason: "",
  sending: false,
  error: null,
};

export const reopenOpened = (form: ReopenForm): ReopenForm => ({
  ...form,
  open: true,
  error: null,
});

export const reopenCancelled = (form: ReopenForm): ReopenForm => ({
  ...form,
  open: false,
  sending: false,
  error: null,
});

export const reopenTyped = (form: ReopenForm, reason: string): ReopenForm => ({
  ...form,
  reason,
});

/** Sending the reason: refused here when it is empty or too long, and never twice at once. */
export function reopenConfirmed(
  form: ReopenForm,
): Readonly<{ form: ReopenForm; send: string | null }> {
  if (!form.open || form.sending) return { form, send: null };
  const problem = reasonProblem(form.reason);
  if (problem !== null)
    return { form: { ...form, error: problem }, send: null };
  return {
    form: { ...form, sending: true, error: null },
    send: form.reason.trim(),
  };
}

/** Studio's answer: closed once it reopened, else the form again with why not. */
export const reopenAnswered = (
  form: ReopenForm,
  refusal: ApiRefusal | null,
): ReopenForm =>
  refusal === null
    ? reopenClosed
    : { ...form, sending: false, error: reopenRefusalText(refusal) };

/** A flow run's state as its tag shows it. */
export function runTag(run: FlowRun): Readonly<{ label: string; tone: Tone }> {
  switch (run.state) {
    case "finished":
      return { label: "Finished", tone: "green" };
    case "superseded":
      return { label: "Superseded", tone: "neutral" };
    default:
      return { label: "Going", tone: "purple" };
  }
}

const runOf = (artifact: Artifact | null, id: string): FlowRun | null =>
  artifact?.flowRuns.find((run) => run.id === id) ?? null;

/** Where a superseded run went: the run that replaced it, opened at its current step. */
export type SupersededBy = Readonly<{
  text: string;
  /** The newer run's current step, when the artifact lists that run; else nothing to open. */
  open: Readonly<{ flowRun: string; step: string; label: string }> | null;
}>;

/** What a superseded run says about the run that replaced it; null on any other run. */
export function supersededBy(
  run: FlowRun,
  artifact: Artifact | null,
): SupersededBy | null {
  if (run.state !== "superseded") return null;
  const next = run.supersededBy ?? null;
  const newer = next === null ? null : runOf(artifact, next);
  const step = newer === null ? null : currentStep(newer);
  return {
    text: "Superseded by a reopening; it no longer changes.",
    open:
      newer === null || step === null
        ? null
        : {
            flowRun: newer.id,
            step: step.id,
            label: `Open flow run ${newer.ordinal}`,
          },
  };
}

/** Where a run a reopening started came from, as the artifact shows it. */
export type ReopenedFrom = Readonly<{
  /** `Reopened from Plan by ana on 2026-12-16 10:00 UTC`. */
  text: string;
  /** The person's reason, shown as text. */
  reason: string;
  /** The superseded run and the reopened step, to open it there. */
  flowRun: string;
  step: string;
}>;

/** On a run a reopening started, from which step, by whom and why; null on any other run. */
export function reopenedFrom(
  run: FlowRun,
  artifact: Artifact | null,
): ReopenedFrom | null {
  const reopened = run.reopened ?? null;
  if (reopened === null) return null;
  const from = runOf(artifact, reopened.flowRun);
  const name =
    from?.steps.find((s) => s.id === reopened.step)?.name ??
    run.steps.find((s) => s.id === reopened.step)?.name ??
    reopened.step;
  const at = reopened.at === "" ? "" : ` on ${moment(reopened.at)} UTC`;
  return {
    text: `Reopened from ${name} by ${reopened.by}${at}`,
    reason: reopened.reason,
    flowRun: reopened.flowRun,
    step: reopened.step,
  };
}

/** One reopening of the artifact: the run it started and the run it superseded. */
export type Reopening = Readonly<{
  flowName: string;
  run: Readonly<{ id: string; ordinal: number }>;
  /** The superseded run, when the artifact still lists it. */
  superseded: Readonly<{ id: string; ordinal: number }> | null;
  from: ReopenedFrom;
}>;

/** The artifact's reopenings, the newest first. */
export function reopenings(artifact: Artifact): readonly Reopening[] {
  return artifact.flowRuns
    .toSorted((a, b) => b.ordinal - a.ordinal)
    .flatMap((run) => {
      const from = reopenedFrom(run, artifact);
      if (from === null) return [];
      const old = runOf(artifact, from.flowRun);
      return [
        {
          flowName: run.flow.name,
          run: { id: run.id, ordinal: run.ordinal },
          superseded:
            old === null ? null : { id: old.id, ordinal: old.ordinal },
          from,
        },
      ];
    });
}

/** The step page's notice on a superseded run, with where the step continues. */
export type SupersededNotice = Readonly<{
  text: string;
  /** The same step in the newer run, when Studio named that run. */
  open: Readonly<{ flowRun: string; step: string }> | null;
}>;

export function supersededNotice(
  run: FlowRun | null,
  step: string,
): SupersededNotice | null {
  if (run?.state !== "superseded") return null;
  const next = run.supersededBy ?? null;
  return {
    text: "This flow run was superseded by a reopening; it no longer changes.",
    open: next === null ? null : { flowRun: next, step },
  };
}

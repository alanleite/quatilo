// The artifacts list, one artifact's flow runs, and which flows a person may
// start where. Studio decides again when the start arrives.
import type { Artifact, Flow, FlowRun, Flows, StepState } from "./api.ts";

export const stateLabel: Readonly<Record<StepState, string>> = {
  waiting: "Waiting",
  writing: "AI is writing",
  open: "Open",
  failed: "Round failed",
  finished: "Finished",
};

export type Tone = "neutral" | "purple" | "green" | "amber" | "red" | "blue";

export const stateTone: Readonly<Record<StepState, Tone>> = {
  waiting: "neutral",
  writing: "blue",
  open: "purple",
  failed: "red",
  finished: "green",
};

/** The step a flow run is on: its first unfinished step, else its last. */
export function currentStep(run: FlowRun): FlowRun["steps"][number] | null {
  return (
    run.steps.find((s) => s.state !== "finished") ?? run.steps.at(-1) ?? null
  );
}

/** The first eight characters of the artifact's id, after its first flow's name when it has one. */
export function artifactName(artifact: Artifact): string {
  if (artifact.title?.trim()) return artifact.title;
  const short = artifact.id.slice(0, 8);
  const first = artifact.flowRuns.toSorted((a, b) => a.ordinal - b.ordinal)[0];
  return first === undefined ? short : `${first.flow.name} · ${short}`;
}

export const runningRun = (artifact: Artifact): FlowRun | null =>
  artifact.flowRuns.find((r) => r.state === "running") ?? null;

export type ArtifactRow = Readonly<{
  id: string;
  name: string;
  createdBy: string;
  createdAt: string;
  status: string;
  tone: Tone;
  /** Where opening the row goes: the running flow run's current step, else the artifact. */
  open: Readonly<{ flowRun: string; step: string }> | null;
}>;

export function artifactRow(artifact: Artifact): ArtifactRow {
  const running = runningRun(artifact);
  const step = running === null ? null : currentStep(running);
  const last = artifact.flowRuns.toSorted((a, b) => b.ordinal - a.ordinal)[0];
  const status =
    running !== null && step !== null
      ? `${running.flow.name}: ${step.name} · ${stateLabel[step.state]}`
      : last === undefined
        ? "No flow run"
        : `${last.flow.name}: finished`;
  return {
    id: artifact.id,
    name: artifactName(artifact),
    createdBy: artifact.createdBy,
    createdAt: artifact.createdAt,
    status,
    tone:
      running !== null && step !== null
        ? stateTone[step.state]
        : last === undefined
          ? "neutral"
          : "green",
    open:
      running !== null && step !== null
        ? { flowRun: running.id, step: step.id }
        : null,
  };
}

/** Every artifact, newest first. */
export const artifactRows = (
  artifacts: readonly Artifact[],
): readonly ArtifactRow[] =>
  artifacts
    .toSorted((a, b) =>
      a.createdAt === b.createdAt
        ? b.id.localeCompare(a.id)
        : b.createdAt.localeCompare(a.createdAt),
    )
    .map(artifactRow);

export type StartOptions = Readonly<{
  flows: readonly Flow[];
  /** Why no flow is offered, when none is. */
  reason: string | null;
  /** A note on the flows left out, when some are. */
  note: string | null;
  /** The flows that cannot start here, each with why. */
  blocked: readonly Readonly<{ id: string; name: string; why: string }>[];
  refused: Flows["refused"];
}>;

/** A list of names: `A`, `A and B`, `A, B and C`. */
const names = (items: readonly string[]): string =>
  items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/**
 * The flows a person may start on a new artifact (`artifact` null): those
 * without requirements; or on an existing one: those its `startable` says
 * can start, the others with why. Studio decides; the page only shows it.
 */
export function startOptions(
  flows: Flows,
  artifact: Artifact | null,
): StartOptions {
  const nameOf = (id: string) =>
    flows.flows.find((f) => f.id === id)?.name ?? id;
  const empty =
    flows.refused.length > 0
      ? "Every flow of the workspace was refused; see the problems below."
      : "The workspace has no flow.";
  if (artifact === null) {
    const free = flows.flows.filter((f) => f.requires.length === 0);
    const needing = flows.flows.filter((f) => f.requires.length > 0);
    return {
      flows: free,
      reason:
        free.length > 0
          ? null
          : needing.length > 0
            ? "Every flow needs another flow to finish first; open an artifact to start one there."
            : empty,
      note:
        needing.length === 0
          ? null
          : needing
              .map(
                (f) =>
                  `${f.name} starts only on an artifact where ${names(f.requires.map(nameOf))} finished; open that artifact to start it.`,
              )
              .join(" "),
      blocked: [],
      refused: flows.refused,
    };
  }
  const options = artifact.startable ?? [];
  const startable = flows.flows.filter((f) =>
    options.some((o) => o.id === f.id && o.canStart),
  );
  const blocked = options
    .filter((o) => !o.canStart)
    .map((o) => ({
      id: o.id,
      name: o.name,
      why:
        o.reason?.code === "requirements-unmet"
          ? `${names((o.reason.missing ?? []).map(nameOf))} must finish on this artifact first.`
          : o.reason?.code === "flow-already-ran"
            ? "Already ran on this artifact; a flow runs once on an artifact."
            : o.reason?.code === "flow-run-going"
              ? "A flow run is going on this artifact."
              : (o.reason?.message ?? "Studio does not allow it now."),
    }));
  const going = runningRun(artifact) !== null;
  const archived = artifact.archived === true;
  return {
    flows: archived ? [] : startable,
    reason: archived
      ? "This artifact is archived; choose Unarchive to start a flow on it."
      : going
        ? "A flow run is going on this artifact; it must finish before another starts."
        : startable.length > 0
          ? null
          : flows.flows.length === 0
            ? empty
            : "No flow can start on this artifact now.",
    note: null,
    blocked: going || archived ? [] : blocked,
    refused: flows.refused,
  };
}

/** The flow to start: the person's choice while it is still offered, else the first offered. */
export const chosenFlow = (
  options: StartOptions,
  chosen: string | null,
): string | null =>
  options.flows.some((f) => f.id === chosen)
    ? chosen
    : (options.flows[0]?.id ?? null);

/** The names of the flows that finished on an artifact, in the order they first ran. */
export const finishedFlows = (artifact: Artifact): readonly string[] =>
  (artifact.flows ?? []).filter((f) => f.finished).map((f) => f.name);

export type StepNavItem = Readonly<{
  id: string;
  title: string;
  state: "done" | "active" | "waiting";
  label: string;
}>;

/** The steps of a flow run for the step navigation, with the open one active. */
export const stepNav = (run: FlowRun, active: string): readonly StepNavItem[] =>
  run.steps.map((s) => ({
    id: s.id,
    title: s.name,
    state:
      s.id === active ? "active" : s.state === "finished" ? "done" : "waiting",
    label: stateLabel[s.state],
  }));

/** The step after `step` in its flow run, or null after the last one. */
export const nextStep = (run: FlowRun, step: string): string | null => {
  const index = run.steps.findIndex((s) => s.id === step);
  return index < 0 ? null : (run.steps[index + 1]?.id ?? null);
};

/** The flow run of `id` in an artifact. */
export const flowRunOf = (artifact: Artifact, id: string): FlowRun | null =>
  artifact.flowRuns.find((r) => r.id === id) ?? null;

/** Initials for an avatar: the first two letters of the username's parts. */
export function initials(username: string): string {
  const parts = username.split(/[._-]+/).filter((p) => p !== "");
  const letters =
    parts.length > 1
      ? `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`
      : username.slice(0, 2);
  return letters.toUpperCase();
}

/** A time as the page shows it, in UTC so tests and screens agree: `2026-12-08 14:32`. */
export const moment = (iso: string): string =>
  iso.length >= 16 ? `${iso.slice(0, 10)} ${iso.slice(11, 16)}` : iso;

/**
 * Whether the artifact is archived, and whether a person can archive it now
 * and why not; Studio decides whether work still holds an active artifact.
 */
export type ArchiveState =
  | Readonly<{ archived: true; text: string }>
  | Readonly<{ archived: false; canArchive: boolean; reason: string | null }>;

export function archiveState(artifact: Artifact): ArchiveState {
  if (artifact.archived === true) {
    const by = artifact.archivedBy ? ` by ${artifact.archivedBy}` : "";
    const at = artifact.archivedAt
      ? ` on ${moment(artifact.archivedAt)} UTC`
      : "";
    return {
      archived: true,
      text: `${by || at ? `Archived${by}${at}. ` : ""}It stays out of the artifacts list until someone chooses Unarchive.`,
    };
  }
  return { archived: false, canArchive: true, reason: null };
}

export type Rename = Readonly<{
  editing: boolean;
  draft: string;
  sending: boolean;
  error: string | null;
}>;

export const renameClosed: Rename = {
  editing: false,
  draft: "",
  sending: false,
  error: null,
};

export const renameOpened = (title: string): Rename => ({
  editing: true,
  draft: title,
  sending: false,
  error: null,
});

export function renameSubmitted(
  state: Rename,
): Readonly<{ state: Rename; send: string | null }> {
  const title = state.draft.trim();
  if (title === "")
    return {
      state: { ...state, error: "Write a title before you save." },
      send: null,
    };
  return { state: { ...state, sending: true, error: null }, send: title };
}

export const renameAnswered = (
  state: Rename,
  refusal: string | null,
): Rename =>
  refusal === null
    ? renameClosed
    : { ...state, sending: false, error: refusal };

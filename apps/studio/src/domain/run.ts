// The artifact as Studio decides on it: its flow runs, each with its steps,
// versions, inputs, comments, reactions and rounds (specs/007-studio/
// research.md R1, data-model.md). A decision takes it and returns the changes
// to store, the facts to write and the work to enqueue.
import type { Ran } from "@quatilo/contracts";
import type { Json } from "./catalog.ts";
import type { Field } from "./fields.ts";
import type { Flow } from "./flow.ts";
import type { JsonObject } from "./json.ts";
import type { ArtifactFile, Library, LibraryAction } from "./library.ts";
import type { ReactionKind } from "./rule.ts";

export type StepState = "waiting" | "writing" | "open" | "failed" | "finished";

export type StepRow = Readonly<{
  index: number;
  state: StepState;
  currentVersion: number | null;
  currentRound: string | null;
}>;

export type FileRef = Readonly<{ path: string; hash: string; size: number }>;
export type GenerationFile = Pick<
  ArtifactFile,
  "id" | "name" | "mediaType" | "size" | "hash"
>;
export type VersionManifest = Readonly<{
  name: string;
  files: readonly FileRef[];
}>;

export type Version = Readonly<{
  stepIndex: number;
  number: number;
  round: string | null;
  fields: readonly Field[];
  files: readonly FileRef[];
  generationFiles?: readonly GenerationFile[] | null;
  recordedAt: string;
  /** The model and thinking the round's session ran on, null for a version no round wrote or a result that did not say. */
  ran: Ran | null;
}>;

export type Input = Readonly<{
  stepIndex: number;
  number: number;
  field: string;
  person: string;
  value: Json;
  savedAt: string;
}>;

export type CommentAnchor = Readonly<{ data: JsonObject; file?: string }>;

export type Comment = Readonly<{
  id: string;
  stepIndex: number;
  number: number;
  field: string;
  person: string;
  text: string;
  at: string;
  anchor?: CommentAnchor;
}>;

export type Snapshot = Readonly<Record<string, Json>>;

export type Reaction = Readonly<{
  id: string;
  stepIndex: number;
  number: number;
  person: string;
  kind: ReactionKind;
  roles: readonly string[];
  counts: boolean;
  snapshot: Snapshot;
  selectionRevision: number;
  selectionHashes: readonly string[];
  at: string;
}>;

export type RoundItem = Readonly<{
  workItem: string;
  attemptLimit: number;
  ending: "recorded" | "invalid" | "given-up" | null;
  attempts: number | null;
  problems: readonly string[] | null;
  /** The queue's attempt a Runner started on this item, from its `run.validated` fact; null until one does (spec 012, FR-006). */
  attempt: number | null;
  /** The name of the Runner that started that attempt. */
  runner: string | null;
}>;

export type RoundKind = "start" | "revision";

export type Round = Readonly<{
  id: string;
  stepIndex: number;
  kind: RoundKind;
  state: "writing" | "recorded" | "failed";
  attemptsUsed: number;
  createdAt: string;
  generationFiles?: readonly GenerationFile[] | null;
  versionManifests?: readonly VersionManifest[] | null;
  items: readonly RoundItem[];
}>;

export type FlowRunState = "running" | "finished" | "superseded";

/** Where a flow run a reopening started came from (specs/110-reopen-step). */
export type Reopened = Readonly<{
  /** The flow run it superseded. */
  flowRun: string;
  /** The index of the reopened step. */
  step: number;
  reason: string;
}>;

export type FlowRun = Readonly<{
  id: string;
  artifact: string;
  ordinal: number;
  flow: Flow;
  state: FlowRunState;
  /** Null for a run a person started; set for a run a reopening started. */
  reopened: Reopened | null;
  currentStep: number;
  startedBy: string;
  startedAt: string;
  finishedAt: string | null;
  steps: readonly StepRow[];
  versions: readonly Version[];
  inputs: readonly Input[];
  comments: readonly Comment[];
  /** In the order they were recorded. */
  reactions: readonly Reaction[];
  rounds: readonly Round[];
}>;

export type Artifact = Readonly<{
  id: string;
  createdBy: string;
  createdAt: string;
  title: string | null;
  titleEditedByPerson: boolean;
  /** The artifact's tags, sorted; only its flow runs' flows change them. */
  tags: readonly string[];
  currentFlowRun: string | null;
  /** When a person archived the artifact, null while it is active. */
  archivedAt: string | null;
  /** Who archived it, null while it is active. */
  archivedBy: string | null;
  library: Library;
  /** In the order they started. */
  runs: readonly FlowRun[];
}>;

/** What to store, in order, in the decision's transaction. */
export type Change =
  | Readonly<{
      kind: "insert-artifact";
      id: string;
      createdBy: string;
      createdAt: string;
    }>
  | Readonly<{
      kind: "set-artifact-title";
      artifact: string;
      title: string;
      human: boolean;
    }>
  | Readonly<{
      kind: "set-artifact-tags";
      artifact: string;
      tags: readonly string[];
    }>
  | Readonly<{
      kind: "put-library-file";
      artifact: string;
      file: ArtifactFile;
      revision: number;
    }>
  | Readonly<{ kind: "add-library-action"; action: LibraryAction }>
  | Readonly<{
      kind: "set-artifact-archived";
      artifact: string;
      /** Null brings the artifact back to the active ones. */
      archivedAt: string | null;
      by: string | null;
    }>
  | Readonly<{
      kind: "set-artifact-run";
      artifact: string;
      flowRun: string | null;
    }>
  | Readonly<{
      kind: "insert-flow-run";
      id: string;
      artifact: string;
      ordinal: number;
      flow: Flow;
      startedBy: string;
      startedAt: string;
      reopened?: Reopened;
    }>
  | Readonly<{
      kind: "set-flow-run";
      id: string;
      state: FlowRunState;
      currentStep: number;
      finishedAt: string | null;
    }>
  | Readonly<{ kind: "set-step"; flowRun: string; step: StepRow }>
  | Readonly<{ kind: "insert-version"; flowRun: string; version: Version }>
  | Readonly<{ kind: "upsert-input"; flowRun: string; input: Input }>
  | Readonly<{ kind: "insert-comment"; flowRun: string; comment: Comment }>
  | Readonly<{ kind: "insert-reaction"; flowRun: string; reaction: Reaction }>
  | Readonly<{ kind: "insert-round"; flowRun: string; round: Round }>
  | Readonly<{
      kind: "set-round";
      id: string;
      state: Round["state"];
      attemptsUsed: number;
    }>
  | Readonly<{ kind: "insert-round-item"; round: string; item: RoundItem }>
  | Readonly<{ kind: "set-round-item"; item: RoundItem }>;

/** A `session.run` event in the written form, with its round's attempt limit. */
export type Work = Readonly<{
  event: Readonly<Record<string, unknown>>;
  attemptLimit: number;
}>;

export type Decided = Readonly<{
  changes: readonly Change[];
  facts: readonly Readonly<Record<string, unknown>>[];
  work: readonly Work[];
}>;

export const nothing: Decided = { changes: [], facts: [], work: [] };

export const combine = (...all: readonly Decided[]): Decided => ({
  changes: all.flatMap((d) => d.changes),
  facts: all.flatMap((d) => d.facts),
  work: all.flatMap((d) => d.work),
});

/**
 * The artifact after its own changes, so a later part of one decision sees
 * what an earlier part did. The store applies the same changes.
 */
export function applyChanges(
  artifact: Artifact,
  changes: readonly Change[],
): Artifact {
  return changes.reduce(applyOne, artifact);
}

const mapRun = (
  artifact: Artifact,
  id: string,
  update: (run: FlowRun) => FlowRun,
): Artifact => ({
  ...artifact,
  runs: artifact.runs.map((run) => (run.id === id ? update(run) : run)),
});

const mapRounds = (
  artifact: Artifact,
  update: (round: Round) => Round,
): Artifact => ({
  ...artifact,
  runs: artifact.runs.map((run) => ({
    ...run,
    rounds: run.rounds.map(update),
  })),
});

function applyOne(artifact: Artifact, change: Change): Artifact {
  switch (change.kind) {
    case "add-library-action":
      return artifact;
    case "put-library-file":
      return {
        ...artifact,
        library: {
          files: [
            ...artifact.library.files.filter(
              (file) => file.id !== change.file.id,
            ),
            change.file,
          ].toSorted((a, b) => a.id.localeCompare(b.id)),
          revision: change.revision,
        },
      };
    case "insert-artifact":
      return {
        id: change.id,
        createdBy: change.createdBy,
        createdAt: change.createdAt,
        title: null,
        titleEditedByPerson: false,
        tags: [],
        currentFlowRun: null,
        archivedAt: null,
        archivedBy: null,
        library: { files: [], revision: 0 },
        runs: [],
      };
    case "set-artifact-archived":
      return {
        ...artifact,
        archivedAt: change.archivedAt,
        archivedBy: change.by,
      };
    case "set-artifact-title":
      return {
        ...artifact,
        title: change.title,
        titleEditedByPerson: change.human,
      };
    case "set-artifact-tags":
      return { ...artifact, tags: change.tags };
    case "set-artifact-run":
      return { ...artifact, currentFlowRun: change.flowRun };
    case "insert-flow-run":
      return {
        ...artifact,
        runs: [
          ...artifact.runs,
          {
            id: change.id,
            artifact: change.artifact,
            ordinal: change.ordinal,
            flow: change.flow,
            state: "running",
            reopened: change.reopened ?? null,
            currentStep: 0,
            startedBy: change.startedBy,
            startedAt: change.startedAt,
            finishedAt: null,
            steps: change.flow.steps.map((_, index) => ({
              index,
              state: "waiting" as const,
              currentVersion: null,
              currentRound: null,
            })),
            versions: [],
            inputs: [],
            comments: [],
            reactions: [],
            rounds: [],
          },
        ],
      };
    case "set-flow-run":
      return mapRun(artifact, change.id, (run) => ({
        ...run,
        state: change.state,
        currentStep: change.currentStep,
        finishedAt: change.finishedAt,
      }));
    case "set-step":
      return mapRun(artifact, change.flowRun, (run) => ({
        ...run,
        steps: run.steps.map((s) =>
          s.index === change.step.index ? change.step : s,
        ),
      }));
    case "insert-version":
      return mapRun(artifact, change.flowRun, (run) => ({
        ...run,
        versions: [...run.versions, change.version],
      }));
    case "upsert-input":
      return mapRun(artifact, change.flowRun, (run) => ({
        ...run,
        inputs: [
          ...run.inputs.filter(
            (i) =>
              !(
                i.stepIndex === change.input.stepIndex &&
                i.number === change.input.number &&
                i.field === change.input.field &&
                i.person === change.input.person
              ),
          ),
          change.input,
        ],
      }));
    case "insert-comment":
      return mapRun(artifact, change.flowRun, (run) => ({
        ...run,
        comments: [...run.comments, change.comment],
      }));
    case "insert-reaction":
      return mapRun(artifact, change.flowRun, (run) => ({
        ...run,
        reactions: [...run.reactions, change.reaction],
      }));
    case "insert-round":
      return mapRun(artifact, change.flowRun, (run) => ({
        ...run,
        rounds: [...run.rounds, change.round],
      }));
    case "set-round":
      return mapRounds(artifact, (round) =>
        round.id === change.id
          ? { ...round, state: change.state, attemptsUsed: change.attemptsUsed }
          : round,
      );
    case "insert-round-item":
      return mapRounds(artifact, (round) =>
        round.id === change.round
          ? { ...round, items: [...round.items, change.item] }
          : round,
      );
    case "set-round-item":
      return mapRounds(artifact, (round) => ({
        ...round,
        items: round.items.map((item) =>
          item.workItem === change.item.workItem ? change.item : item,
        ),
      }));
  }
}

/** The run, step and version a write names, and the run's step declaration. */
export const findRun = (artifact: Artifact, id: string): FlowRun | undefined =>
  artifact.runs.find((run) => run.id === id);

export const versionOf = (
  run: FlowRun,
  stepIndex: number,
  number: number | null,
): Version | undefined =>
  number === null
    ? undefined
    : run.versions.find(
        (v) => v.stepIndex === stepIndex && v.number === number,
      );

/** The artifact's newest flow run, the only one a person may reopen. */
export const newestRun = (artifact: Artifact): FlowRun | undefined =>
  artifact.runs.reduce<FlowRun | undefined>(
    (newest, run) =>
      newest === undefined || run.ordinal > newest.ordinal ? run : newest,
    undefined,
  );

/** `<flow run>/<step id>/<number>`: a version in a fact's envelope. */
export const artifactVersion = (
  run: FlowRun,
  stepIndex: number,
  number: number,
): string => `${run.id}/${run.flow.steps[stepIndex]?.id}/${number}`;

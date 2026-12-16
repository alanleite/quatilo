// Every decision Studio takes on an artifact: start a flow run, save an
// input, comment, react, ask again and record how a round's work ended
// (docs/architecture/studio.md, "A step, start to finish"). Each returns the
// changes, facts and work to perform in one transaction, or a refusal.
import {
  isModelProblems,
  type ModelsFile,
  type Ran,
  type SessionModels,
  sessionModels,
} from "@quatilo/contracts";
import {
  type Catalog,
  isEmpty,
  isProblems,
  type Json,
  type Problems,
  valueProblems,
} from "./catalog.ts";
import { type Refusal, refusal } from "./errors.ts";
import {
  type Actor,
  approvalLost,
  flowRunFinished,
  flowRunStarted,
  personActor,
  reacted,
  roundFailed,
  stepFinished,
  stepReopened,
  studioActor,
  versionRecorded,
} from "./facts.ts";
import { checkFields, declaredFields, type Field, sameJson } from "./fields.ts";
import type { Flow, StepDecl } from "./flow.ts";
import { admitGeneratedLibraryFiles, generatedLibraryFact } from "./library.ts";
import { type ExecutionHold, reopenOption } from "./reopen.ts";
import { startRefusal } from "./requires.ts";
import { captureManifests, finishedContent, roundWork } from "./round.ts";
import { counts, progress, type ReactionKind } from "./rule.ts";
import {
  type Artifact,
  applyChanges,
  type CommentAnchor,
  combine,
  type Decided,
  type FileRef,
  type FlowRun,
  findRun,
  nothing,
  type Round,
  type RoundItem,
  type RoundKind,
  type StepRow,
  type Version,
  newestRun,
  versionOf,
} from "./run.ts";
import { retag } from "./tags.ts";
import type { StudioOptions } from "./workspace.ts";

/** A round's attempts in all, across its work items. */
export const roundAttempts = 3;

export function renameArtifact(
  artifact: Artifact,
  title: string,
  person: string,
  ctx: Context,
): Decided {
  if (artifact.titleEditedByPerson && artifact.title === title) return nothing;
  return {
    changes: [
      { kind: "set-artifact-title", artifact: artifact.id, title, human: true },
    ],
    facts: [
      {
        id: ctx.ids[0],
        type: "artifact.title-changed",
        version: 1,
        time: ctx.now,
        producer: "studio",
        actor: { kind: "person", id: person },
        artifact: artifact.id,
        payload: { title },
      },
    ],
    work: [],
  };
}

/** The workspace's `models.yaml`, validated, with the providers its `opencode.json` declares. */
export type WorkspaceModels = Readonly<{
  file: ModelsFile;
  providers: readonly string[];
}>;

/** What every decision may need from outside: the time, fresh ids and the workspace as it is now. */
export type Context = Readonly<{
  now: string;
  ids: readonly string[];
  catalog: Catalog | Problems;
  options: StudioOptions | Problems;
  models: WorkspaceModels | Problems;
}>;

/** Takes the context's ids one at a time; running out is a defect. */
function idTaker(ids: readonly string[]): () => string {
  let next = 0;
  return () => {
    const id = ids[next];
    if (id === undefined) throw new Error("a decision ran out of ids");
    next += 1;
    return id;
  };
}

type Part = (artifact: Artifact) => Decided;

/** Runs parts in order, each seeing the artifact after the parts before it. */
function inOrder(artifact: Artifact, parts: readonly Part[]): Decided {
  let state = artifact;
  let all = nothing;
  for (const part of parts) {
    const decided = part(state);
    state = applyChanges(state, decided.changes);
    all = combine(all, decided);
  }
  return all;
}

const runOf = (artifact: Artifact, id: string): FlowRun =>
  findRun(artifact, id) as FlowRun;

const stepRow = (run: FlowRun, index: number): StepRow =>
  run.steps[index] as StepRow;

const stepDecl = (run: FlowRun, index: number): StepDecl =>
  run.flow.steps[index] as StepDecl;

type Ctx = Context & Readonly<{ take: () => string }>;

/** Records a version and opens the step on it. */
function recordVersion(
  artifact: Artifact,
  runId: string,
  stepIndex: number,
  input: Readonly<{
    fields: readonly Field[];
    files: readonly FileRef[];
    round: string | null;
    ran: Ran | null;
    actor: Actor;
  }>,
  ctx: Ctx,
): Decided {
  const run = runOf(artifact, runId);
  const row = stepRow(run, stepIndex);
  const number = (row.currentVersion ?? 0) + 1;
  const version: Version = {
    stepIndex,
    number,
    round: input.round,
    fields: input.fields,
    files: input.files,
    recordedAt: ctx.now,
    ran: input.ran,
    generationFiles:
      input.round === null
        ? artifact.library.files
            .filter((file) => file.considered)
            .map(({ id, name, mediaType, size, hash }) => ({
              id,
              name,
              mediaType,
              size,
              hash,
            }))
        : (run.rounds.find((round) => round.id === input.round)
            ?.generationFiles ?? null),
  };
  const source = run.flow.title;
  const title =
    source?.step === stepDecl(run, stepIndex).id
      ? input.fields.find(
          (field) => field.name === source.field && field.readOnly,
        )?.value
      : undefined;
  return {
    changes: [
      { kind: "insert-version", flowRun: run.id, version },
      ...(typeof title === "string" &&
      title.trim() !== "" &&
      !artifact.titleEditedByPerson
        ? [
            {
              kind: "set-artifact-title" as const,
              artifact: artifact.id,
              title,
              human: false,
            },
          ]
        : []),
      {
        kind: "set-step",
        flowRun: run.id,
        step: { ...row, state: "open", currentVersion: number },
      },
    ],
    facts: [
      versionRecorded(
        { id: ctx.take(), time: ctx.now, actor: input.actor, run },
        {
          stepIndex,
          number,
          round: input.round,
          fields: input.fields.length,
          files: input.files.length,
        },
      ),
    ],
    work: [],
  };
}

/** Fails a round: the step waits for a person to ask again. */
function failRound(
  artifact: Artifact,
  runId: string,
  round: Round,
  attemptsUsed: number,
  problems: readonly string[],
  ctx: Ctx,
): Decided {
  const run = runOf(artifact, runId);
  const row = stepRow(run, round.stepIndex);
  return {
    changes: [
      { kind: "set-round", id: round.id, state: "failed", attemptsUsed },
      {
        kind: "set-step",
        flowRun: run.id,
        step: { ...row, state: "failed", currentRound: round.id },
      },
    ],
    facts: [
      roundFailed(
        { id: ctx.take(), time: ctx.now, actor: studioActor, run },
        {
          stepIndex: round.stepIndex,
          round: round.id,
          attempts: attemptsUsed,
          problems,
        },
      ),
    ],
    work: [],
  };
}

/**
 * Enqueues a work item for a round: a new round, or the same round again
 * after an invalid result, with the attempts it has left as its limit. A
 * workspace that cannot be read fails the round at once, spending nothing.
 */
function beginRound(
  artifact: Artifact,
  runId: string,
  stepIndex: number,
  kind: RoundKind,
  ctx: Ctx,
  again?: Readonly<{
    round: Round;
    attemptsUsed: number;
    problems: readonly string[];
  }>,
): Decided {
  const run = runOf(artifact, runId);
  const round: Round = again?.round ?? {
    id: ctx.take(),
    stepIndex,
    kind,
    state: "writing",
    attemptsUsed: 0,
    createdAt: ctx.now,
    generationFiles: artifact.library.files
      .filter((file) => file.considered)
      .map(({ id, name, mediaType, size, hash }) => ({
        id,
        name,
        mediaType,
        size,
        hash,
      })),
    versionManifests: captureManifests(artifact),
    items: [],
  };
  const inserted: Decided =
    again === undefined
      ? {
          changes: [{ kind: "insert-round", flowRun: run.id, round }],
          facts: [],
          work: [],
        }
      : nothing;
  if (round.generationFiles == null || round.versionManifests == null)
    return inOrder(artifact, [
      () => inserted,
      (a) =>
        failRound(
          a,
          runId,
          round,
          again?.attemptsUsed ?? 0,
          ["the original round selection or version manifests are unknown"],
          ctx,
        ),
    ]);
  const models = isProblems(ctx.models)
    ? ctx.models
    : sessionModels(
        ctx.models.file,
        stepDecl(run, stepIndex).session,
        ctx.models.providers,
      );
  const workspace = [
    ...(isProblems(ctx.catalog) ? ctx.catalog.problems : []),
    ...(isProblems(ctx.options) ? ctx.options.problems : []),
    ...(isModelProblems(models) ? models.problems : []),
  ];
  if (workspace.length > 0)
    return inOrder(artifact, [
      () => inserted,
      (a) =>
        failRound(a, runId, round, again?.attemptsUsed ?? 0, workspace, ctx),
    ]);
  const workItem = ctx.take();
  const attemptsUsed = again?.attemptsUsed ?? 0;
  const attemptLimit = roundAttempts - attemptsUsed;
  const item: RoundItem = {
    workItem,
    attemptLimit,
    ending: null,
    attempts: null,
    problems: null,
    attempt: null,
    runner: null,
  };
  const event = roundWork({
    artifact,
    run,
    stepIndex,
    kind: round.kind,
    catalog: ctx.catalog as Catalog,
    options: ctx.options as StudioOptions,
    models: models as SessionModels,
    problems: again?.problems ?? null,
    workItem,
    time: ctx.now,
    generationFiles: round.generationFiles,
    versionManifests: round.versionManifests,
  });
  return combine(inserted, {
    changes: [
      ...(again === undefined
        ? []
        : [
            {
              kind: "set-round" as const,
              id: round.id,
              state: "writing" as const,
              attemptsUsed,
            },
          ]),
      { kind: "insert-round-item", round: round.id, item },
      {
        kind: "set-step",
        flowRun: run.id,
        step: {
          ...stepRow(run, stepIndex),
          state: "writing",
          currentRound: round.id,
        },
      },
    ],
    facts: [],
    work: [{ event, attemptLimit }],
  });
}

/** Starts a step: a round with its start skill, or version 1 from its declared fields. */
function startStep(
  artifact: Artifact,
  runId: string,
  stepIndex: number,
  actor: Actor,
  ctx: Ctx,
): Decided {
  const run = runOf(artifact, runId);
  const step = stepDecl(run, stepIndex);
  // A run a reopening started revises the step's earlier version when it
  // can, so the round takes it and the new upstream versions as input.
  if (
    run.reopened !== null &&
    stepRow(run, stepIndex).currentVersion !== null &&
    step.skills.revision !== undefined
  )
    return beginRound(artifact, runId, stepIndex, "revision", ctx);
  if (step.skills.start !== undefined)
    return beginRound(artifact, runId, stepIndex, "start", ctx);
  const fields = isProblems(ctx.catalog)
    ? ctx.catalog
    : declaredFields(step.fields, ctx.catalog);
  if (isProblems(fields)) {
    const round: Round = {
      id: ctx.take(),
      stepIndex,
      kind: "start",
      state: "writing",
      attemptsUsed: 0,
      createdAt: ctx.now,
      items: [],
    };
    return inOrder(artifact, [
      () => ({
        changes: [{ kind: "insert-round", flowRun: run.id, round }],
        facts: [],
        work: [],
      }),
      (a) => failRound(a, runId, round, 0, fields.problems, ctx),
    ]);
  }
  return recordVersion(
    artifact,
    runId,
    stepIndex,
    { fields, files: [], round: null, ran: null, actor },
    ctx,
  );
}

/** Finishes a step and starts the next one, or finishes the flow run. */
function finishStep(
  artifact: Artifact,
  runId: string,
  stepIndex: number,
  actor: Actor,
  ctx: Ctx,
): Decided {
  const run = runOf(artifact, runId);
  const row = stepRow(run, stepIndex);
  const finished: Decided = {
    changes: [
      {
        kind: "set-step",
        flowRun: run.id,
        step: { ...row, state: "finished" },
      },
    ],
    facts: [
      stepFinished(
        { id: ctx.take(), time: ctx.now, actor, run },
        {
          stepIndex,
          number: row.currentVersion as number,
          files:
            run.versions.find(
              (v) =>
                v.stepIndex === stepIndex && v.number === row.currentVersion,
            )?.files ?? [],
          selection: {
            revision: artifact.library.revision,
            files: artifact.library.files
              .filter((file) => file.considered)
              .map((file) => ({
                path: `library/${file.id}/${file.name}`,
                hash: file.hash,
              })),
          },
        },
      ),
    ],
    work: [],
  };
  const tagged = (a: Artifact) =>
    retag(a, runId, stepIndex, {
      id: ctx.take,
      time: ctx.now,
      actor: studioActor,
    });
  const next = stepIndex + 1;
  if (next < run.flow.steps.length)
    return inOrder(artifact, [
      () => finished,
      tagged,
      () => ({
        changes: [
          {
            kind: "set-flow-run",
            id: run.id,
            state: "running",
            currentStep: next,
            finishedAt: null,
          },
        ],
        facts: [],
        work: [],
      }),
      (a) => startStep(a, runId, next, actor, ctx),
    ]);
  return inOrder(artifact, [
    () => finished,
    tagged,
    (a) => ({
      changes: [
        {
          kind: "set-flow-run",
          id: run.id,
          state: "finished",
          currentStep: stepIndex,
          finishedAt: ctx.now,
        },
        { kind: "set-artifact-run", artifact: artifact.id, flowRun: null },
      ],
      facts: [
        flowRunFinished({ id: ctx.take(), time: ctx.now, actor, run }, a.title),
      ],
      work: [],
    }),
  ]);
}

const withTaker = (ctx: Context): Ctx => ({ ...ctx, take: idTaker(ctx.ids) });

export type Started = Decided & Readonly<{ artifact: string; flowRun: string }>;

/**
 * Starts a flow on a new artifact (`artifact` null) or on one with no flow
 * run going; the run keeps a copy of the flow to its end.
 */
export function startFlowRun(
  input: Readonly<{ artifact: Artifact | null; flow: Flow; person: string }>,
  context: Context,
): Started | Refusal {
  const ctx = withTaker(context);
  const refused = startRefusal(input.flow, input.artifact);
  if (refused !== null) return refused;
  const created: Decided =
    input.artifact === null
      ? {
          changes: [
            {
              kind: "insert-artifact",
              id: ctx.take(),
              createdBy: input.person,
              createdAt: ctx.now,
            },
          ],
          facts: [],
          work: [],
        }
      : nothing;
  const base = applyChanges(
    input.artifact ?? {
      id: "",
      createdBy: "",
      createdAt: "",
      title: null,
      titleEditedByPerson: false,
      tags: [],
      archivedAt: null,
      archivedBy: null,
      library: { files: [], revision: 0 },
      currentFlowRun: null,
      runs: [],
    },
    created.changes,
  );
  const runId = ctx.take();
  const actor = personActor(input.person);
  const decided = inOrder(base, [
    () => created,
    (a) => ({
      changes: [
        {
          kind: "insert-flow-run",
          id: runId,
          artifact: a.id,
          ordinal: a.runs.length + 1,
          flow: input.flow,
          startedBy: input.person,
          startedAt: ctx.now,
        },
        { kind: "set-artifact-run", artifact: a.id, flowRun: runId },
      ],
      facts: [],
      work: [],
    }),
    (a) => ({
      changes: [],
      facts: [
        flowRunStarted({
          id: ctx.take(),
          time: ctx.now,
          actor,
          run: runOf(a, runId),
        }),
      ],
      work: [],
    }),
    (a) =>
      retag(a, runId, null, {
        id: ctx.take,
        time: ctx.now,
        actor: studioActor,
      }),
    (a) => startStep(a, runId, 0, actor, ctx),
  ]);
  return { ...decided, artifact: base.id, flowRun: runId };
}

const superseded = refusal(
  "flow-run-superseded",
  "the flow run was superseded by a reopening; it no longer changes",
);

/** The step a write names, after the checks every write passes (FR-009, in its order). */
function writable(
  artifact: Artifact,
  target: Readonly<{ flowRun: string; step: string; version: number }>,
):
  | Refusal
  | Readonly<{ run: FlowRun; index: number; row: StepRow; version: Version }> {
  const run = findRun(artifact, target.flowRun);
  const index = run?.flow.steps.findIndex((s) => s.id === target.step) ?? -1;
  if (run === undefined || index < 0)
    return refusal("not-found", "no such flow run or step");
  if (run.state === "superseded") return superseded;
  const row = stepRow(run, index);
  if (row.state === "finished")
    return refusal("step-finished", "the step is finished; it never changes");
  if (row.state === "waiting")
    return refusal("step-waiting", "the step has not started");
  if (row.state === "writing")
    return refusal("round-writing", "a round is writing the next version");
  if (row.state === "failed")
    return refusal("round-failed", "the round failed; ask again first");
  if (row.currentVersion !== target.version)
    return refusal(
      "stale-version",
      `version ${target.version} is not the current version ${row.currentVersion}`,
    );
  return {
    run,
    index,
    row,
    version: versionOf(run, index, row.currentVersion) as Version,
  };
}

export type Target = Readonly<{
  flowRun: string;
  step: string;
  version: number;
  person: string;
}>;

/** Saves the person's own value of an input of the current version; null clears it. */
export function saveInput(
  artifact: Artifact,
  input: Target & Readonly<{ field: string; value: Json }>,
  context: Context,
): Decided | Refusal {
  const target = writable(artifact, input);
  if ("kind" in target) return target;
  const field = target.version.fields.find((f) => f.name === input.field);
  if (field === undefined)
    return refusal("not-found", `the version has no field ${input.field}`);
  if (field.readOnly)
    return refusal("not-an-input", `${input.field} is read-only`);
  if (input.value !== null) {
    const problems = valueProblems(field.valueType, input.value, "value");
    if (problems.length > 0)
      return refusal("invalid-value", problems.join("; "), problems);
  }
  return {
    changes: [
      {
        kind: "upsert-input",
        flowRun: target.run.id,
        input: {
          stepIndex: target.index,
          number: target.version.number,
          field: field.name,
          person: input.person,
          value: input.value,
          savedAt: context.now,
        },
      },
    ],
    facts: [],
    work: [],
  };
}

/** A comment on a field of the current version. */
export function addComment(
  artifact: Artifact,
  input: Target &
    Readonly<{ field: string; text: string; anchor?: CommentAnchor }>,
  context: Context,
): (Decided & Readonly<{ id: string }>) | Refusal {
  const target = writable(artifact, input);
  if ("kind" in target) return target;
  if (!target.version.fields.some((f) => f.name === input.field))
    return refusal("not-found", `the version has no field ${input.field}`);
  const file = input.anchor?.file;
  if (
    file !== undefined &&
    !target.version.files.some((entry) => entry.path === file)
  )
    return refusal("not-found", `the version has no file ${file}`);
  const id = idTaker(context.ids)();
  return {
    id,
    changes: [
      {
        kind: "insert-comment",
        flowRun: target.run.id,
        comment: {
          id,
          stepIndex: target.index,
          number: target.version.number,
          field: input.field,
          person: input.person,
          text: input.text,
          at: context.now,
          ...(input.anchor === undefined ? {} : { anchor: input.anchor }),
        },
      },
    ],
    facts: [],
    work: [],
  };
}

/** The person's own non-empty input values on a version, by field. */
export function snapshotOf(
  run: FlowRun,
  stepIndex: number,
  number: number,
  person: string,
): Readonly<Record<string, Json>> {
  return Object.fromEntries(
    run.inputs
      .filter(
        (i) =>
          i.stepIndex === stepIndex &&
          i.number === number &&
          i.person === person &&
          !isEmpty(i.value),
      )
      .map((i) => [i.field, i.value]),
  );
}

export type Reacted = Decided & Readonly<{ state: StepRow["state"] }>;

/**
 * Records a reaction with the person's roles and snapshot, then counts the
 * rule: once it is met, a counted revision request starts a round and all
 * approvals finish the step (FR-012 to FR-015). The same kind, roles and
 * snapshot as the person's latest reaction on the version change nothing
 * (specs/011-reaction-feedback FR-001).
 */
export function react(
  artifact: Artifact,
  input: Target &
    Readonly<{
      kind: ReactionKind;
      roles: readonly string[];
      selectionRevision?: number;
    }>,
  context: Context,
): Reacted | Refusal {
  const target = writable(artifact, input);
  if ("kind" in target) return target;
  if ((input.selectionRevision ?? 0) !== artifact.library.revision)
    return refusal("stale-selection", "the considered files have changed");
  const ctx = withTaker(context);
  const step = stepDecl(target.run, target.index);
  if (
    input.kind === "approve" &&
    (step.skills.start !== undefined || step.skills.revision !== undefined) &&
    target.version.fields.some((f) => !f.readOnly)
  )
    return refusal(
      "inputs-require-review",
      "send answers for review before approving",
    );
  if (input.kind === "request-revision" && step.skills.revision === undefined)
    return refusal("no-revision-skill", "this step has no revision skill");
  const snapshot = snapshotOf(
    target.run,
    target.index,
    target.version.number,
    input.person,
  );
  const unfilled = target.version.fields.filter(
    (f) => f.required && !f.readOnly && !Object.hasOwn(snapshot, f.name),
  );
  if (unfilled.length > 0)
    return refusal(
      "required-input",
      `fill ${unfilled.map((f) => f.name).join(", ")} before reacting`,
    );
  const latest = target.run.reactions.findLast(
    (r) =>
      r.stepIndex === target.index &&
      r.number === target.version.number &&
      r.person === input.person,
  );
  if (
    latest !== undefined &&
    latest.kind === input.kind &&
    latest.selectionRevision === artifact.library.revision &&
    sameJson(latest.roles.toSorted(), input.roles.toSorted()) &&
    sameJson(latest.snapshot, snapshot)
  )
    return {
      ...nothing,
      state: stepRow(target.run, target.index).state,
    };
  const counted = counts(step.rule, input.roles);
  const reaction = {
    id: ctx.take(),
    stepIndex: target.index,
    number: target.version.number,
    person: input.person,
    kind: input.kind,
    roles: [...input.roles],
    counts: counted,
    snapshot,
    selectionRevision: artifact.library.revision,
    selectionHashes: artifact.library.files
      .filter((file) => file.considered)
      .map((file) => file.hash)
      .toSorted(),
    at: ctx.now,
  };
  const actor = personActor(input.person);
  const runId = target.run.id;
  const decided = inOrder(artifact, [
    () => ({
      changes: [{ kind: "insert-reaction", flowRun: runId, reaction }],
      facts: [
        reacted(
          { id: ctx.take(), time: ctx.now, actor, run: target.run },
          { ...reaction, kind: input.kind },
        ),
      ],
      work: [],
    }),
    (a) => {
      const run = runOf(a, runId);
      const result = progress(
        step.rule,
        run.reactions.filter(
          (r) =>
            r.stepIndex === target.index &&
            r.number === target.version.number &&
            r.selectionRevision === artifact.library.revision,
        ),
      );
      if (result.outcome === "finished")
        return finishStep(a, runId, target.index, actor, ctx);
      if (result.outcome === "revision")
        return beginRound(a, runId, target.index, "revision", ctx);
      return nothing;
    },
  ]);
  const after = runOf(applyChanges(artifact, decided.changes), runId);
  return { ...decided, state: stepRow(after, target.index).state };
}

/** Asks again for a failed round: a new round with three attempts (FR-022). */
export function retryRound(
  artifact: Artifact,
  input: Readonly<{ flowRun: string; step: string; person: string }>,
  context: Context,
): Reacted | Refusal {
  const run = findRun(artifact, input.flowRun);
  const index = run?.flow.steps.findIndex((s) => s.id === input.step) ?? -1;
  if (run === undefined || index < 0)
    return refusal("not-found", "no such flow run or step");
  if (run.state === "superseded") return superseded;
  const row = stepRow(run, index);
  if (row.state !== "failed")
    return refusal("round-not-failed", "only a failed round is asked again");
  const failed = run.rounds.find((r) => r.id === row.currentRound);
  const ctx = withTaker(context);
  const decided =
    failed?.kind === "revision"
      ? beginRound(artifact, run.id, index, "revision", ctx)
      : startStep(artifact, run.id, index, personActor(input.person), ctx);
  const after = runOf(applyChanges(artifact, decided.changes), run.id);
  return { ...decided, state: stepRow(after, index).state };
}

/** How one attempt of a round's work item ended, from `run.attempt-ended`. */
export type AttemptEnded = Readonly<{
  workItem: string;
  item: "waiting" | "completed" | "given-up";
  /** The completed attempt's number, when the item completed. */
  attempt: number | null;
  /** The output files, when the item completed. */
  files: readonly FileRef[] | null;
  /** The model and thinking the completed attempt's session ran on, when its result says. */
  ran: Ran | null;
  /** Every attempt's ending, when the item ended. */
  attempts:
    | readonly Readonly<{
        attempt: number;
        ending: string;
        diagnostic: string | null;
      }>[]
    | null;
}>;

/** The round and its run for a work item, or nothing when it is not a round's. */
export function roundOfItem(
  artifact: Artifact,
  workItem: string,
): Readonly<{ run: FlowRun; round: Round; item: RoundItem }> | undefined {
  for (const run of artifact.runs)
    for (const round of run.rounds) {
      const item = round.items.find((i) => i.workItem === workItem);
      if (item !== undefined) return { run, round, item };
    }
  return undefined;
}

/** A Runner started an attempt of a work item: its `run.validated` fact. */
export type AttemptStarted = Readonly<{
  workItem: string;
  attempt: number;
  runner: string;
}>;

/**
 * Records which Runner holds a writing round's current work item, and on
 * which attempt (spec 012, FR-006). An older attempt, an ended or earlier
 * item, a round no longer writing, or an item that is not a round's changes
 * nothing.
 */
export function recordAttemptStart(
  artifact: Artifact,
  started: AttemptStarted,
): Decided {
  const found = roundOfItem(artifact, started.workItem);
  if (found === undefined) return nothing;
  const { round, item } = found;
  if (
    round.state !== "writing" ||
    item.ending !== null ||
    round.items.at(-1)?.workItem !== item.workItem ||
    started.attempt <= (item.attempt ?? 0)
  )
    return nothing;
  return {
    changes: [
      {
        kind: "set-round-item",
        item: { ...item, attempt: started.attempt, runner: started.runner },
      },
    ],
    facts: [],
    work: [],
  };
}

/** What Studio read of a completed result: hashes not stored, and `fields.json`. */
export type Observed = Readonly<{
  missing: readonly string[];
  fields: Readonly<{ parsed: unknown }> | Readonly<{ problem: string }>;
  generated?: Readonly<{
    files: readonly (FileRef & Readonly<{ name: string; mediaType: string }>)[];
    problems: readonly string[];
  }>;
  rolloutProblems?: readonly string[];
}>;

/**
 * Records how a round's work item ended (FR-019 to FR-023): a valid result
 * becomes the next version; an invalid one enqueues the round again with the
 * attempts left and what was wrong; a round with no attempts left fails. An
 * item already handled, or not a round's, changes nothing.
 */
export function recordAttemptEnd(
  artifact: Artifact,
  ended: AttemptEnded,
  observed: Observed | null,
  context: Context,
): Decided {
  const found = roundOfItem(artifact, ended.workItem);
  if (found === undefined || found.item.ending !== null) return nothing;
  if (ended.item === "waiting") return nothing;
  const ctx = withTaker(context);
  const { run, round, item } = found;
  const row = stepRow(run, round.stepIndex);
  const current =
    run.state !== "superseded" &&
    round.state === "writing" &&
    row.state === "writing" &&
    row.currentRound === round.id;
  if (ended.item === "given-up") {
    const attempts = ended.attempts?.length ?? item.attemptLimit;
    const used = round.attemptsUsed + attempts;
    const problems = (ended.attempts ?? []).map(
      (a) =>
        `attempt ${a.attempt} ended ${a.ending}${a.diagnostic === null ? "" : ` with ${a.diagnostic}`}`,
    );
    const marked: Decided = {
      changes: [
        {
          kind: "set-round-item",
          item: { ...item, ending: "given-up", attempts, problems },
        },
      ],
      facts: [],
      work: [],
    };
    return current
      ? inOrder(artifact, [
          () => marked,
          (a) => failRound(a, run.id, round, used, problems, ctx),
        ])
      : marked;
  }
  const attempts = ended.attempt ?? item.attemptLimit;
  const used = round.attemptsUsed + attempts;
  if (!current)
    return {
      changes: [
        {
          kind: "set-round-item",
          item: {
            ...item,
            ending: "invalid",
            attempts,
            problems: [
              run.state === "superseded"
                ? "the flow run was superseded by a reopening"
                : "the round is no longer the step's current round",
            ],
          },
        },
      ],
      facts: [],
      work: [],
    };
  const files = ended.files ?? [];
  const missing = new Set(observed?.missing ?? []);
  const step = stepDecl(run, round.stepIndex);
  const catalogProblems = isProblems(ctx.catalog)
    ? ctx.catalog.problems.map((p) => `the catalog cannot be used: ${p}`)
    : [];
  const fieldsFiles = files.filter((f) => f.path === "fields.json");
  const fieldsFile = fieldsFiles.length === 1 ? fieldsFiles[0] : undefined;
  const fieldsProblems =
    fieldsFiles.length > 1
      ? ["the output lists fields.json more than once"]
      : fieldsFile === undefined
        ? ["the output has no fields.json"]
        : observed === null || "problem" in observed.fields
          ? [
              `fields.json cannot be read: ${observed === null ? "not read" : (observed.fields as { problem: string }).problem}`,
            ]
          : [];
  const contentProblems = files
    .filter((f) => missing.has(f.hash))
    .map((f) => `the content of ${f.path} is not stored`);
  const early = [
    ...new Set([
      ...contentProblems,
      ...fieldsProblems,
      ...catalogProblems,
      ...(observed?.generated?.problems ?? []),
      ...(round.generationFiles == null || round.versionManifests == null
        ? ["the original round selection or version manifests are unknown"]
        : []),
    ]),
  ];
  const fieldsChecked =
    early.length > 0 || observed === null || "problem" in observed.fields
      ? { ok: false as const, problems: early }
      : checkFields(
          observed.fields.parsed,
          step.fields,
          ctx.catalog as Catalog,
        );
  const admission = admitGeneratedLibraryFiles(
    artifact.library,
    (observed?.generated?.files ?? []).map((file) => ({
      id: file.hash,
      artifact: artifact.id,
      hash: file.hash,
      name: file.name,
      mediaType: file.mediaType,
      size: file.size,
      considered: true,
    })),
  );
  const libraryChecked =
    fieldsChecked.ok && admission.kind === "refused"
      ? { ok: false as const, problems: [admission.reason] }
      : fieldsChecked;
  const hasInputs =
    fieldsChecked.ok && fieldsChecked.fields.some((field) => !field.readOnly);
  const rolloutProblems =
    step.rollout === true && fieldsChecked.ok && !hasInputs
      ? (observed?.rolloutProblems ?? ["the rollout files were not checked"])
      : [];
  const checked =
    rolloutProblems.length === 0
      ? libraryChecked
      : {
          ok: false as const,
          problems: [
            ...(libraryChecked.ok ? [] : libraryChecked.problems),
            ...rolloutProblems,
          ],
        };
  if (checked.ok)
    return inOrder(artifact, [
      () => ({
        changes: [
          {
            kind: "set-round-item",
            item: { ...item, ending: "recorded", attempts },
          },
          {
            kind: "set-round",
            id: round.id,
            state: "recorded",
            attemptsUsed: used,
          },
        ],
        facts: [],
        work: [],
      }),
      (a) =>
        recordVersion(
          a,
          run.id,
          round.stepIndex,
          {
            fields: checked.fields,
            files,
            round: round.id,
            ran: ended.ran,
            actor: studioActor,
          },
          ctx,
        ),
      () => {
        const admitted =
          admission.kind === "refused"
            ? []
            : admission.admitted.map((file) => ({ ...file, id: ctx.take() }));
        const version = (row.currentVersion ?? 0) + 1;
        const revision =
          artifact.library.revision + (admitted.length > 0 ? 1 : 0);
        const actions = admitted.map((file) => ({
          artifact: artifact.id,
          file: file.id,
          person: null,
          action: "added" as const,
          round: round.id,
          flowRun: run.id,
          stepIndex: round.stepIndex,
          version,
          at: ctx.now,
        }));
        return {
          changes: [
            ...admitted.map((file) => ({
              kind: "put-library-file" as const,
              artifact: artifact.id,
              file,
              revision,
            })),
            ...actions.map((action) => ({
              kind: "add-library-action" as const,
              action,
            })),
          ],
          facts: actions.map((action, index) =>
            generatedLibraryFact(
              ctx.take(),
              action,
              admitted[index]?.name ?? "",
              step.id,
            ),
          ),
          work: [],
        };
      },
    ]);
  const problems = checked.problems;
  const invalid: Decided = {
    changes: [
      {
        kind: "set-round-item",
        item: {
          ...item,
          ending: "invalid",
          attempts,
          problems,
        },
      },
    ],
    facts: [],
    work: [],
  };
  return inOrder(artifact, [
    () => invalid,
    (a) =>
      used < roundAttempts
        ? beginRound(a, run.id, round.stepIndex, round.kind, ctx, {
            round: { ...round, attemptsUsed: used },
            attemptsUsed: used,
            problems,
          })
        : failRound(a, run.id, round, used, problems, ctx),
  ]);
}

/**
 * Reopens a finished step of the artifact's newest flow run with a reason
 * (docs/architecture/studio.md, "Reopening a step"; specs/110-reopen-step).
 * History is never edited: a new flow run, with the reopened run's copy of
 * the flow, copies every version with its inputs, comments and reactions;
 * the steps before the reopened one are finished there on their approved
 * versions, and the reopened step and the later ones wait on their last
 * version. The reopened run is superseded, each finished step from the
 * reopened one on loses its approval, and the reopened step starts at once.
 */
export function reopenStep(
  artifact: Artifact,
  input: Readonly<{
    flowRun: string;
    step: string;
    person: string;
    roles: readonly string[];
    reopenRoles: readonly string[] | undefined;
    hold: ExecutionHold;
    reason: string;
  }>,
  context: Context,
): Started | Refusal {
  const run = findRun(artifact, input.flowRun);
  const k = run?.flow.steps.findIndex((s) => s.id === input.step) ?? -1;
  if (run === undefined || k < 0)
    return refusal("not-found", "no such flow run or step");
  const option = reopenOption({ artifact, run, stepIndex: k, ...input });
  if (!option.canReopen)
    return refusal(option.reason.code, option.reason.message);
  const ctx = withTaker(context);
  const actor = personActor(input.person);
  const newId = ctx.take();
  const reason = input.reason.trim();
  const reopened = stepRow(run, k);
  const lost = run.steps.filter(
    (row) => row.index >= k && row.state === "finished",
  );
  const decided = inOrder(artifact, [
    () => ({
      changes: [
        {
          kind: "set-flow-run",
          id: run.id,
          state: "superseded",
          currentStep: run.currentStep,
          finishedAt: run.finishedAt,
        },
        {
          kind: "insert-flow-run",
          id: newId,
          artifact: artifact.id,
          ordinal: (newestRun(artifact)?.ordinal ?? 0) + 1,
          flow: run.flow,
          startedBy: input.person,
          startedAt: ctx.now,
          reopened: { flowRun: run.id, step: k, reason },
        },
        { kind: "set-artifact-run", artifact: artifact.id, flowRun: newId },
        ...run.versions.map((version) => ({
          kind: "insert-version" as const,
          flowRun: newId,
          version,
        })),
        ...run.inputs.map((saved) => ({
          kind: "upsert-input" as const,
          flowRun: newId,
          input: saved,
        })),
        ...run.comments.map((comment) => ({
          kind: "insert-comment" as const,
          flowRun: newId,
          comment: { ...comment, id: ctx.take() },
        })),
        ...run.reactions.map((reaction) => ({
          kind: "insert-reaction" as const,
          flowRun: newId,
          reaction: { ...reaction, id: ctx.take() },
        })),
        ...run.steps.map((row) => ({
          kind: "set-step" as const,
          flowRun: newId,
          step: {
            index: row.index,
            state: row.index < k ? ("finished" as const) : ("waiting" as const),
            currentVersion: row.currentVersion,
            currentRound: null,
          },
        })),
        {
          kind: "set-flow-run",
          id: newId,
          state: "running",
          currentStep: k,
          finishedAt: null,
        },
      ],
      facts: [
        stepReopened(
          { id: ctx.take(), time: ctx.now, actor, run },
          {
            stepIndex: k,
            number: reopened.currentVersion as number,
            reason,
            roles: input.roles,
            newFlowRun: newId,
          },
        ),
        ...lost.map((row) =>
          approvalLost(
            { id: ctx.take(), time: ctx.now, actor: studioActor, run },
            {
              stepIndex: row.index,
              number: row.currentVersion as number,
              reopenedStep: k,
              approvals: finishedContent(run, row.index)
                .approvals.filter((approval) => approval.counts)
                .map(({ person, roles }) => ({ person, roles })),
            },
          ),
        ),
      ],
      work: [],
    }),
    (a) => ({
      changes: [],
      facts: [
        flowRunStarted({
          id: ctx.take(),
          time: ctx.now,
          actor,
          run: runOf(a, newId),
        }),
      ],
      work: [],
    }),
    (a) =>
      retag(a, newId, null, {
        id: ctx.take,
        time: ctx.now,
        actor: studioActor,
      }),
    (a) => startStep(a, newId, k, actor, ctx),
  ]);
  return { ...decided, artifact: artifact.id, flowRun: newId };
}

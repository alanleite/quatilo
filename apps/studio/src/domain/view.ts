// What a person reads: artifacts, a step with the actions they may take now,
// and a version (specs/007-studio/contracts/api.md). Others' inputs of an
// open version never appear, and no content hash leaves this module.
import { isEmpty, type Json } from "./catalog.ts";
import { roundAttempts } from "./decisions.ts";
import type { Field } from "./fields.ts";
import type { Library } from "./library.ts";
import { artifactFlows } from "./requires.ts";
import { finishedContent } from "./round.ts";
import { progress } from "./rule.ts";
import type { ReopenOption } from "./reopen.ts";
import type { Artifact, Comment, FlowRun, Reaction, Version } from "./run.ts";

const fieldView = (f: Field) => ({
  name: f.name,
  component: f.component,
  props: f.props,
  readOnly: f.readOnly,
  required: f.required,
  ...(f.readOnly && f.value !== undefined ? { value: f.value } : {}),
});

const filesView = (v: Version) =>
  v.files.map((f) => ({ path: f.path, size: f.size }));
const generationFilesView = (v: Version) =>
  v.generationFiles?.map(({ id, name, size, mediaType }) => ({
    id,
    name,
    size,
    mediaType,
  })) ?? null;

/**
 * The artifact as everyone reads it; `reopen` gives whether the caller may
 * reopen a step, asked only for the finished steps of the newest flow run.
 */
export function artifactView(
  artifact: Artifact,
  reopen?: (run: FlowRun, stepIndex: number) => ReopenOption | undefined,
) {
  return {
    id: artifact.id,
    title: artifact.title,
    tags: [...artifact.tags],
    createdBy: artifact.createdBy,
    createdAt: artifact.createdAt,
    archived: artifact.archivedAt !== null,
    archivedAt: artifact.archivedAt,
    archivedBy: artifact.archivedBy,
    flows: artifactFlows(artifact),
    flowRuns: artifact.runs.map((run) => ({
      id: run.id,
      ordinal: run.ordinal,
      flow: { id: run.flow.id, name: run.flow.name, version: run.flow.version },
      state: run.state,
      startedBy: run.startedBy,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      reopened:
        run.reopened === null
          ? null
          : {
              flowRun: run.reopened.flowRun,
              step: run.flow.steps[run.reopened.step]?.id ?? "",
              reason: run.reopened.reason,
              by: run.startedBy,
              at: run.startedAt,
            },
      supersededBy:
        artifact.runs.find((other) => other.reopened?.flowRun === run.id)?.id ??
        null,
      steps: run.flow.steps.map((step, index) => {
        const option = reopen?.(run, index);
        return {
          id: step.id,
          name: step.name,
          state: run.steps[index]?.state,
          version: run.steps[index]?.currentVersion ?? null,
          ...(option === undefined ? {} : { reopen: option }),
        };
      }),
    })),
  };
}

const reactionView = (r: Reaction, withSnapshot: boolean) => ({
  person: r.person,
  reaction: r.kind,
  roles: [...r.roles],
  counts: r.counts,
  at: r.at,
  ...(withSnapshot ? { snapshot: r.snapshot as Json } : {}),
});

const lastPerPerson = (reactions: readonly Reaction[]) =>
  reactions.filter(
    (r, i) => !reactions.slice(i + 1).some((l) => l.person === r.person),
  );

export type Action =
  | "save-input"
  | "comment"
  | "approve"
  | "request-revision"
  | "retry"
  | "reopen";

/** A step as `person` reads it; undefined when the run has no such step. */
export function stepView(
  run: FlowRun,
  stepId: string,
  person: string,
  callerRoles?: readonly string[],
  library: Library = { files: [], revision: 0 },
  reopen?: ReopenOption,
) {
  const index = run.flow.steps.findIndex((s) => s.id === stepId);
  const step = run.flow.steps[index];
  const row = run.steps[index];
  if (step === undefined || row === undefined) return undefined;
  const number = row.currentVersion;
  const ofVersion = <T extends { stepIndex: number; number: number }>(
    items: readonly T[],
    n: number,
  ) => items.filter((i) => i.stepIndex === index && i.number === n);
  const current = run.versions.find(
    (v) => v.stepIndex === index && v.number === number,
  );
  const superseded = run.state === "superseded";
  const open = row.state === "open" && !superseded;
  const own = (field: string) =>
    run.inputs.find(
      (i) =>
        i.stepIndex === index &&
        i.number === number &&
        i.field === field &&
        i.person === person,
    )?.value ?? null;
  const reactions = number === null ? [] : ofVersion(run.reactions, number);
  const approvedSelection =
    row.state === "finished" ? reactions.at(-1) : undefined;
  const selectionRevision =
    row.state === "finished"
      ? (approvedSelection?.selectionRevision ?? 0)
      : library.revision;
  const currentReactions = open
    ? reactions.filter((r) => r.selectionRevision === library.revision)
    : approvedSelection
      ? reactions.filter(
          (r) => r.selectionRevision === approvedSelection.selectionRevision,
        )
      : reactions;
  const rule = progress(step.rule, currentReactions);
  const round = run.rounds.find((r) => r.id === row.currentRound);
  const lastItem = round?.items.at(-1);
  const lastProblems = round?.items
    .toReversed()
    .find((i) => i.problems !== null)?.problems;
  const finished = row.state === "finished";
  /** A required input the caller has not filled: they cannot react yet. */
  const unfilled =
    current?.fields.some(
      (f) => f.required && !f.readOnly && isEmpty(own(f.name)),
    ) ?? false;
  const actions: readonly Action[] = open
    ? [
        ...(current?.fields.some((f) => !f.readOnly)
          ? ["save-input" as const]
          : []),
        "comment",
        ...(unfilled
          ? []
          : [
              ...(current?.fields.some((f) => !f.readOnly) &&
              (step.skills.start !== undefined ||
                step.skills.revision !== undefined)
                ? []
                : ["approve" as const]),
              ...(step.skills.revision === undefined
                ? []
                : ["request-revision" as const]),
            ]),
      ]
    : row.state === "failed" && !superseded
      ? ["retry"]
      : reopen?.canReopen === true
        ? ["reopen"]
        : [];
  const finishedStep = finished ? finishedContent(run, index) : undefined;
  return {
    artifact: run.artifact,
    flowRun: run.id,
    flowRunState: run.state,
    selectionRevision,
    consideredFiles: library.files
      .filter((file) =>
        row.state === "finished"
          ? (approvedSelection?.selectionHashes.includes(file.hash) ?? false)
          : file.considered,
      )
      .map((file) => ({ id: file.id, name: file.name, size: file.size })),
    step: {
      id: step.id,
      name: step.name,
      state: row.state,
      fields: step.fields.map((f) => f.name),
      skills: { ...step.skills },
    },
    current:
      current === undefined || finished || row.state === "waiting"
        ? null
        : {
            number: current.number,
            ran: current.ran,
            fields: current.fields.map((f) => ({
              ...fieldView(f),
              ...(f.readOnly ? {} : { input: own(f.name) }),
            })),
            files: filesView(current),
            generationFiles: generationFilesView(current),
            comments: ofVersion(run.comments, current.number).map(commentView),
            reactions: lastPerPerson(currentReactions).map((r) =>
              reactionView(r, r.person === person),
            ),
          },
    round:
      round === undefined || (row.state !== "writing" && row.state !== "failed")
        ? null
        : {
            state: round.state,
            attempts: round.attemptsUsed,
            startedAt: round.createdAt,
            attempt:
              round.state === "writing"
                ? round.attemptsUsed + (lastItem?.attempt ?? 1)
                : round.attemptsUsed,
            attemptLimit: roundAttempts,
            runner: lastItem?.runner ?? null,
            ...(row.state === "failed" && lastProblems
              ? { problems: [...lastProblems] }
              : {}),
          },
    rule: {
      minPeople: step.rule.minPeople,
      roles: [...step.rule.roles],
      counted: [...rule.counted],
      missingRoles: [...rule.missingRoles],
      met: rule.met,
    },
    ...(callerRoles === undefined ? {} : { callerRoles: [...callerRoles] }),
    history: run.versions
      .filter(
        (v) =>
          v.stepIndex === index &&
          (finished || row.state === "waiting" || v.number !== number),
      )
      .toSorted((a, b) => a.number - b.number)
      .map((v) => ({
        number: v.number,
        ran: v.ran,
        fields: v.fields.map(fieldView),
        files: filesView(v),
        generationFiles: generationFilesView(v),
        inputs: ofVersion(run.inputs, v.number).map((i) => ({
          person: i.person,
          field: i.field,
          value: i.value,
        })),
        comments: ofVersion(run.comments, v.number).map(commentView),
        reactions: ofVersion(run.reactions, v.number).map((r) =>
          reactionView(r, true),
        ),
      })),
    content:
      finishedStep?.version === undefined
        ? null
        : {
            number: finishedStep.version.number,
            fields: finishedStep.version.fields.map(fieldView),
            files: filesView(finishedStep.version),
            generationFiles: generationFilesView(finishedStep.version),
            approvals: finishedStep.approvals,
          },
    ...(reopen === undefined ? {} : { reopen }),
    actions,
  };
}

const commentView = ({ id, field, person, text, at, anchor }: Comment) => ({
  id,
  field,
  person,
  text,
  at,
  ...(anchor === undefined ? {} : { anchor }),
});

export function versionView(version: Version) {
  return {
    number: version.number,
    fields: version.fields.map(fieldView),
    files: filesView(version),
    generationFiles: generationFilesView(version),
  };
}

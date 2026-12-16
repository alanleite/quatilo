// What a round sends: the `session.run` work item, its input versions and its
// request (docs/architecture/studio.md, "What a round sends and gets back";
// specs/007-studio/contracts/round.md). Studio writes no sentence of its own:
// the instructions are the workspace's round text, if any, and the request as
// JSON (spec 012, FR-001).
import type { SessionModels } from "@quatilo/contracts";
import type { Catalog, Json } from "./catalog.ts";
import type { Field } from "./fields.ts";
import type { FieldDecl, StepDecl } from "./flow.ts";
import type {
  Artifact,
  FlowRun,
  GenerationFile,
  Reaction,
  RoundKind,
  Snapshot,
  Version,
  VersionManifest,
} from "./run.ts";
import type { StudioOptions } from "./workspace.ts";

/** `r<ordinal>-<step>-<number>`: unique in one request, at most 64 characters. */
export const versionName = (
  run: FlowRun,
  stepIndex: number,
  number: number,
): string => `r${run.ordinal}-${run.flow.steps[stepIndex]?.id}-${number}`;

/** Where the Runner lays out a round's files (docs/architecture/runner.md, "Folder layout"). */
export const versionsFolder = "/run/versions";
export const outputFolder = "/run/output/files";

export function captureManifests(
  artifact: Artifact,
): readonly VersionManifest[] {
  const excluded = new Set(
    artifact.library.files.filter((f) => !f.considered).map((f) => f.hash),
  );
  return artifact.runs.flatMap((run) =>
    run.versions.map((version) => ({
      name: versionName(run, version.stepIndex, version.number),
      files: version.files.filter(
        (file) =>
          /(^|\/)fields\.json$/i.test(file.path) ||
          /\.(html?|svg)$/i.test(file.path) ||
          !excluded.has(file.hash),
      ),
    })),
  );
}

/** The round text, without its trailing white space, a blank line, and the request as JSON; the JSON alone without a text. */
export const instructions = (text: string | null, request: unknown): string =>
  text === null
    ? JSON.stringify(request)
    : `${text.trimEnd()}\n\n${JSON.stringify(request)}`;

const plainField = (field: Field | FieldDecl, declared: boolean) => ({
  name: field.name,
  component: field.component,
  props: field.props,
  readOnly: field.readOnly,
  required: field.required,
  declared,
});

const withValues = (fields: readonly Field[]) =>
  fields.map((f) => ({
    name: f.name,
    component: f.component,
    props: f.props,
    readOnly: f.readOnly,
    required: f.required,
    ...(f.value === undefined ? {} : { value: f.value }),
  }));

const reactionOf = (r: Reaction) => ({
  person: r.person,
  reaction: r.kind,
  roles: [...r.roles],
  counts: r.counts,
  snapshot: r.snapshot as Json,
});

/** The approved version of a finished step and its approvers' snapshots. */
export function finishedContent(run: FlowRun, stepIndex: number) {
  const step = run.steps[stepIndex];
  const number = step?.currentVersion ?? null;
  const version = run.versions.find(
    (v) => v.stepIndex === stepIndex && v.number === number,
  );
  const onVersion = run.reactions.filter(
    (r) => r.stepIndex === stepIndex && r.number === number,
  );
  const revision = onVersion.at(-1)?.selectionRevision ?? 0;
  const reactions = onVersion.filter((r) => r.selectionRevision === revision);
  const last = reactions.filter(
    (r, i) => !reactions.slice(i + 1).some((l) => l.person === r.person),
  );
  return {
    version,
    approvals: last
      .filter((r) => r.kind === "approve")
      .map((r) => ({
        person: r.person,
        roles: [...r.roles],
        counts: r.counts,
        snapshot: r.snapshot as Snapshot,
      })),
  };
}

export type RoundRequest = Readonly<{
  artifact: Artifact;
  run: FlowRun;
  stepIndex: number;
  kind: RoundKind;
  catalog: Catalog;
  options: StudioOptions;
  models: SessionModels;
  problems: readonly string[] | null;
  workItem: string;
  time: string;
  generationFiles?: readonly GenerationFile[];
  versionManifests?: readonly VersionManifest[];
}>;

/** The `session.run` event of a round, in the written form. */
export function roundWork(
  request: RoundRequest,
): Readonly<Record<string, unknown>> {
  const { artifact, run, stepIndex, kind } = request;
  const step = run.flow.steps[stepIndex] as StepDecl;
  const current = run.steps[stepIndex]?.currentVersion ?? null;
  const number = (current ?? 0) + 1;
  const skill = (
    kind === "start" ? step.skills.start : step.skills.revision
  ) as string;
  // A superseded run's steps no longer stand; the run that superseded it
  // holds the ones carried over.
  const finished = artifact.runs
    .filter((r) => r.state !== "superseded")
    .flatMap((r) =>
      r.steps
        .filter((s) => s.state === "finished")
        .map((s) => ({
          run: r,
          stepIndex: s.index,
          ...finishedContent(r, s.index),
        })),
    );
  const earlier = run.versions
    .filter((v) => v.stepIndex === stepIndex)
    .toSorted((a, b) => a.number - b.number);
  const filesOf = (r: FlowRun, v: Version) =>
    request.versionManifests === undefined
      ? v.files
      : (request.versionManifests.find(
          (m) => m.name === versionName(r, v.stepIndex, v.number),
        )?.files ?? []);
  /** The absolute paths of a version's files, as the Runner lays them out. */
  const pathsOf = (r: FlowRun, v: Version | undefined) =>
    v === undefined
      ? []
      : filesOf(r, v).map(
          (f) =>
            `${versionsFolder}/${versionName(r, v.stepIndex, v.number)}/${f.path}`,
        );
  const withFiles = (r: FlowRun, v: Version) =>
    filesOf(r, v).length === 0
      ? []
      : [
          {
            name: versionName(r, v.stepIndex, v.number),
            version: v.number,
            files: filesOf(r, v).map((f) => ({ path: f.path, hash: f.hash })),
          },
        ];
  const currentVersion = earlier.find((v) => v.number === current);
  const declared = new Set(step.fields.map((f) => f.name));
  const input = {
    kind,
    artifact: artifact.id,
    flowRun: {
      id: run.id,
      flow: { id: run.flow.id, name: run.flow.name, version: run.flow.version },
    },
    step: { id: step.id, name: step.name, version: number },
    ...(run.reopened === null
      ? {}
      : {
          reopened: {
            flowRun: run.reopened.flowRun,
            step: run.flow.steps[run.reopened.step]?.id,
            reason: run.reopened.reason,
            by: run.startedBy,
          },
        }),
    catalog: request.catalog,
    fields:
      kind === "start" || currentVersion === undefined
        ? step.fields.map((f) => plainField(f, true))
        : currentVersion.fields.map((f) => plainField(f, declared.has(f.name))),
    finishedSteps: finished.map((f) => ({
      flowRun: f.run.id,
      flow: f.run.flow.id,
      step: f.run.flow.steps[f.stepIndex]?.id,
      number: f.version?.number ?? null,
      version:
        f.version === undefined
          ? null
          : versionName(f.run, f.stepIndex, f.version.number),
      fields: withValues(f.version?.fields ?? []),
      files: pathsOf(f.run, f.version),
      approvals:
        f.run.flow.steps[f.stepIndex]?.skills.start === undefined &&
        f.run.flow.steps[f.stepIndex]?.skills.revision === undefined
          ? f.approvals.filter((approval) => approval.counts)
          : f.approvals,
    })),
    history: earlier.map((v) => ({
      number: v.number,
      version: versionName(run, stepIndex, v.number),
      fields: withValues(v.fields),
      files: pathsOf(run, v),
      inputs: run.inputs
        .filter((i) => i.stepIndex === stepIndex && i.number === v.number)
        .map((i) => ({ person: i.person, field: i.field, value: i.value })),
      comments: run.comments
        .filter((c) => c.stepIndex === stepIndex && c.number === v.number)
        .map((c) => ({
          person: c.person,
          field: c.field,
          text: c.text,
          ...(c.anchor === undefined ? {} : { anchor: c.anchor }),
        })),
      reactions: run.reactions
        .filter((r) => r.stepIndex === stepIndex && r.number === v.number)
        .map(reactionOf),
    })),
    problems: request.problems === null ? null : [...request.problems],
    generationFiles: (request.generationFiles ?? []).map((file) => ({
      id: file.id,
      name: file.name,
      path: `${versionsFolder}/library/${file.id}/${file.name}`,
    })),
    ...(step.code === undefined
      ? {}
      : { repositories: "/run/input/repositories.json" }),
    output: outputFolder,
  };
  const versions = [
    ...((request.generationFiles?.length ?? 0) === 0
      ? []
      : [
          {
            name: "library",
            version: 1,
            files: (request.generationFiles ?? []).map((file) => ({
              path: `${file.id}/${file.name}`,
              hash: file.hash,
            })),
          },
        ]),
    ...finished.flatMap((f) =>
      f.version === undefined ? [] : withFiles(f.run, f.version),
    ),
    ...earlier.flatMap((v) => withFiles(run, v)),
  ];
  return {
    id: request.workItem,
    type: "session.run",
    version: 1,
    time: request.time,
    producer: "studio",
    actor: { kind: "component", id: "studio" },
    artifact: artifact.id,
    flowRun: run.id,
    payload: {
      session: {
        instructions: instructions(request.options.instructions, input),
        skill,
        model: request.models.model,
        ...(request.models.thinking === undefined
          ? {}
          : { thinking: request.models.thinking }),
        fallback: request.models.fallback,
        ...(request.models.image === undefined
          ? {}
          : { image: request.models.image }),
        contextLimit:
          step.session.contextLimit ?? request.options.session.contextLimit,
        timeoutSeconds:
          step.session.timeoutSeconds ?? request.options.session.timeoutSeconds,
      },
      versions,
      input,
      ...(step.code === undefined
        ? {}
        : {
            readCode:
              step.code.services === undefined
                ? {}
                : { services: step.code.services },
          }),
    },
  };
}

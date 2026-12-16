// Only approved work runs (constitution III; docs/architecture/
// orchestrator.md, "Only approved work runs"; specs/016-orchestrator/
// research.md R2): from an artifact's facts, the finished flow step versions
// a session receives, each checked to be exactly the version people
// approved, or why not.

import { filePathConflicts, filePathProblem } from "@quatilo/contracts";

/** The parts of a fact of the artifact the check reads. */
export type ArtifactFact = Readonly<{
  id: string;
  order: number;
  type: string;
  flowRun: string | null;
  actorKind: string;
  actorId: string;
  /** The fact this one answers, when it names one. */
  causedBy?: string | null;
  payload: Readonly<Record<string, unknown>>;
}>;

import { contentHashPattern } from "@quatilo/contracts";

export type FileRef = Readonly<{ path: string; hash: string }>;

export type RolloutIdentity = Readonly<{
  flowRun: string;
  flow: string;
  step: string;
  version: number;
  specHash: string;
  rolloutHash: string;
}>;

export function sameRolloutIdentity(
  a: RolloutIdentity,
  b: RolloutIdentity,
): boolean {
  return (
    a.flowRun === b.flowRun &&
    a.flow === b.flow &&
    a.step === b.step &&
    a.version === b.version &&
    a.specHash === b.specHash &&
    a.rolloutHash === b.rolloutHash
  );
}

/** The step request's rule for a version's name. */
const versionNamePattern = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** A finished flow step's version, as a session receives it. */
export type ApprovedVersion = Readonly<{
  /** `<flow>-<step>`. */
  name: string;
  flow: string;
  step: string;
  /** The flow run whose `step.finished` approved it. */
  flowRun: string;
  version: number;
  files: readonly FileRef[];
}>;

export type Approval =
  | Readonly<{ versions: readonly ApprovedVersion[] }>
  | Readonly<{ refused: string }>;

export const isRefusedApproval = (
  a: Approval,
): a is Readonly<{ refused: string }> => "refused" in a;

const stepOf = (f: ArtifactFact) => String(f.payload.step ?? "");
const numberOf = (f: ArtifactFact) => Number(f.payload.number ?? 0);

const isFileList = (value: unknown): value is readonly FileRef[] =>
  Array.isArray(value) &&
  value.every(
    (f) =>
      typeof f === "object" &&
      f !== null &&
      typeof (f as FileRef).path === "string" &&
      typeof (f as FileRef).hash === "string",
  );

const selectionOf = (
  value: unknown,
): Readonly<{ revision: number; files: readonly FileRef[] }> | null => {
  if (typeof value !== "object" || value === null) return null;
  const selection = value as { revision?: unknown; files?: unknown };
  return Number.isSafeInteger(selection.revision) &&
    Number(selection.revision) >= 0 &&
    isFileList(selection.files)
    ? { revision: Number(selection.revision), files: selection.files }
    : null;
};

/** The flow id of each flow run, from its `flow-run.started`. */
const flowsOf = (facts: readonly ArtifactFact[]): ReadonlyMap<string, string> =>
  new Map(
    facts
      .filter((f) => f.type === "flow-run.started" && f.flowRun !== null)
      .map((f) => [
        f.flowRun as string,
        String((f.payload.flow as { id?: unknown } | undefined)?.id ?? ""),
      ]),
  );

/**
 * The `step.finished` facts that still hold, in order: a reopening's
 * `version.approval-lost` cancels every earlier `step.finished` of the same
 * flow and step, whichever flow run recorded it (specs/110-reopen-step).
 * So a session receives the new flow run's approvals and the approvals
 * carried over from before the reopened step, never the lost ones.
 */
export function holdingFinishes(
  facts: readonly ArtifactFact[],
): readonly ArtifactFact[] {
  const ordered = facts.toSorted((a, b) => a.order - b.order);
  const flowOf = flowsOf(ordered);
  const flowStep = (f: ArtifactFact) =>
    `${flowOf.get(f.flowRun ?? "") ?? ""}\u0000${stepOf(f)}`;
  const lost = ordered.filter((f) => f.type === "version.approval-lost");
  return ordered.filter(
    (f) =>
      f.type === "step.finished" &&
      !lost.some((l) => l.order > f.order && flowStep(l) === flowStep(f)),
  );
}

/** Checks every finished step of the artifact; the first problem refuses them all. */
export function approvedVersions(facts: readonly ArtifactFact[]): Approval {
  const ordered = facts.toSorted((a, b) => a.order - b.order);
  const flowOf = flowsOf(ordered);
  const finished = holdingFinishes(ordered);
  if (finished.length === 0)
    return { refused: "the artifact has no finished flow step to execute" };
  const checked = finished.map((f): ApprovedVersion | string => {
    const flow = flowOf.get(f.flowRun ?? "") ?? "";
    const step = stepOf(f);
    const number = numberOf(f);
    const where = `the step ${step} of the flow ${flow || "(unknown)"}, version ${number}`;
    if (flow === "") return `${where}: its flow run's start is not recorded`;
    if (f.actorKind !== "person")
      return `${where}: it was not finished by a person`;
    const sameStep = (g: ArtifactFact) =>
      g.flowRun === f.flowRun && stepOf(g) === step;
    const later = ordered.filter(
      (g) =>
        g.type === "version.recorded" && sameStep(g) && numberOf(g) > number,
    );
    if (later.length > 0)
      return `${where}: a later version ${numberOf(later[0] as ArtifactFact)} was recorded, so the approval is stale`;
    const reactions = ordered.filter(
      (g) =>
        (g.type === "version.approved" ||
          g.type === "version.revision-requested") &&
        sameStep(g) &&
        g.actorKind === "person" &&
        g.payload.counts === true,
    );
    const selection =
      f.payload.selection === undefined
        ? null
        : selectionOf(f.payload.selection);
    if (f.payload.selection !== undefined && selection === null)
      return `${where}: the approved library selection is invalid`;
    const onVersion = reactions.filter((g) => {
      if (numberOf(g) !== number) return false;
      const reacted = g.payload.selection as
        | { revision?: unknown; hashes?: unknown }
        | undefined;
      if (selection === null) return reacted === undefined;
      return reacted?.revision === selection.revision;
    });
    const approvals = onVersion.filter((g) => g.type === "version.approved");
    if (approvals.length === 0) {
      const elsewhere = reactions
        .filter((g) => g.type === "version.approved")
        .map(numberOf);
      return elsewhere.length > 0
        ? `${where}: the approvals point to version ${elsewhere.join(", ")}, not to the version that finished`
        : `${where}: no counted approval by a person`;
    }
    const people = [...new Set(onVersion.map((g) => g.actorId))];
    const revising = people.filter(
      (p) =>
        onVersion.filter((g) => g.actorId === p).at(-1)?.type ===
        "version.revision-requested",
    );
    if (revising.length > 0)
      return `${where}: the last counted reaction of ${revising.join(", ")} requests a revision`;
    if (selection !== null) {
      const hashes = selection.files.map((file) => file.hash).toSorted();
      const mismatch = onVersion.some((reaction) => {
        const selected = reaction.payload.selection as { hashes?: unknown };
        return (
          !Array.isArray(selected.hashes) ||
          !selected.hashes.every((hash) => typeof hash === "string") ||
          JSON.stringify([...selected.hashes].toSorted()) !==
            JSON.stringify(hashes)
        );
      });
      if (mismatch)
        return `${where}: reactions do not match the approved library selection`;
    }
    if (!isFileList(f.payload.files))
      return `${where}: it finished before Studio recorded its files`;
    const files = [...f.payload.files, ...(selection?.files ?? [])];
    if (
      files.some((file) => filePathProblem(file.path) !== null) ||
      filePathConflicts(files.map((file) => file.path)).length > 0
    )
      return `${where}: its approved files have unsafe or conflicting paths`;
    return {
      name: `${flow}-${step}`,
      flow,
      step,
      flowRun: f.flowRun ?? "",
      version: number,
      files: files.map((x) => ({ path: x.path, hash: x.hash })),
    };
  });
  const problem = checked.find((c) => typeof c === "string");
  if (typeof problem === "string") return { refused: problem };
  const versions = checked as readonly ApprovedVersion[];
  const unsafe = versions.find((v) => !versionNamePattern.test(v.name));
  if (unsafe !== undefined)
    return {
      refused: `the version name ${unsafe.name} is not a safe name of at most 64 characters`,
    };
  const repeated = versions.find(
    (v, i) => versions.findIndex((w) => w.name === v.name) !== i,
  );
  if (repeated !== undefined)
    return {
      refused: `two finished steps share the version name ${repeated.name}`,
    };
  return { versions };
}

export function selectedRollout(
  facts: readonly ArtifactFact[],
  selection: Readonly<{ flow: string; step: string }>,
): RolloutIdentity | Readonly<{ refused: string }> {
  const approved = approvedVersions(facts);
  if (isRefusedApproval(approved)) return approved;
  const flowRuns = facts
    .filter(
      (fact) =>
        fact.type === "flow-run.started" &&
        (fact.payload.flow as { id?: unknown } | undefined)?.id ===
          selection.flow &&
        fact.flowRun !== null,
    )
    .map((fact) => fact.flowRun);
  const finished = holdingFinishes(facts).filter(
    (fact) =>
      flowRuns.includes(fact.flowRun) && stepOf(fact) === selection.step,
  );
  if (finished.length !== 1)
    return { refused: "the selected rollout step is missing or ambiguous" };
  const fact = finished[0] as ArtifactFact;
  if (fact.flowRun === null || fact.payload.rollout !== true)
    return {
      refused: "the selected step did not require a rollout definition",
    };
  if (!isFileList(fact.payload.files))
    return { refused: "the selected rollout files are missing" };
  const spec = fact.payload.files.filter((file) => file.path === "spec.md");
  const rollout = fact.payload.files.filter(
    (file) => file.path === "rollout.json",
  );
  if (
    spec.length !== 1 ||
    rollout.length !== 1 ||
    !contentHashPattern.test(spec[0]?.hash ?? "") ||
    !contentHashPattern.test(rollout[0]?.hash ?? "")
  )
    return { refused: "the selected rollout files or hashes are invalid" };
  return {
    flowRun: fact.flowRun,
    flow: selection.flow,
    step: selection.step,
    version: numberOf(fact),
    specHash: (spec[0] as FileRef).hash,
    rolloutHash: (rollout[0] as FileRef).hash,
  };
}

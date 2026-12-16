// Studio's fact reader handles each fact in its transaction: a Runner's
// `run.attempt-ended` for a round's work item records how the round went
// (docs/architecture/studio.md, "Recording a version"), and its
// `run.validated` records which Runner holds the round's attempt (spec 012,
// FR-006). Every other fact, Studio's own included, changes nothing.
import type { Ran } from "@quatilo/contracts";
import {
  type AttemptEnded,
  type AttemptStarted,
  type Observed,
  recordAttemptEnd,
  recordAttemptStart,
  roundOfItem,
} from "../domain/decisions.ts";
import {
  isDelivery,
  validateGeneratedLibraryFile,
} from "../domain/library-file.ts";
import type { FileRef } from "../domain/run.ts";
import { contextOf, perform, type StudioPorts } from "./context.ts";
import { checkRollout } from "./rollout.ts";

/** The parts of a `run.attempt-ended` fact Studio reads. */
export function attemptEndedOf(
  fact: Readonly<Record<string, unknown>>,
): AttemptEnded | null {
  if (fact.type !== "run.attempt-ended" || typeof fact.causedBy !== "string")
    return null;
  const payload = fact.payload as {
    item: AttemptEnded["item"];
    result: {
      attempt: number;
      outcome: string;
      output: { files: FileRef[] } | null;
      ran?: Ran | null;
    } | null;
    attempts: AttemptEnded["attempts"];
  };
  const completed =
    payload.item === "completed" && payload.result?.outcome === "succeeded";
  return {
    workItem: fact.causedBy,
    item: payload.item,
    attempt: completed ? (payload.result?.attempt ?? null) : null,
    files: completed ? (payload.result?.output?.files ?? []) : null,
    ran: completed ? (payload.result?.ran ?? null) : null,
    attempts: payload.attempts,
  };
}

/** The parts of a Runner's `run.validated` fact Studio reads. */
export function attemptStartedOf(
  fact: Readonly<Record<string, unknown>>,
): AttemptStarted | null {
  if (fact.type !== "run.validated" || typeof fact.causedBy !== "string")
    return null;
  const attempt = (fact.payload as { attempt?: unknown } | null)?.attempt;
  const actor = (fact.actor as { id?: unknown } | null)?.id;
  if (
    typeof attempt !== "number" ||
    typeof actor !== "string" ||
    !actor.startsWith("runner/")
  )
    return null;
  return {
    workItem: fact.causedBy,
    attempt,
    runner: actor.slice("runner/".length),
  };
}

export async function observe<Tx>(
  ports: StudioPorts<Tx>,
  files: readonly FileRef[],
  selected: boolean,
): Promise<
  Observed & {
    generated: {
      files: readonly (FileRef & { name: string; mediaType: string })[];
      problems: readonly string[];
    };
  }
> {
  const missing = await ports.content.missing(files.map((f) => f.hash));
  const rolloutProblems = selected
    ? await checkRollout(ports.content, files)
    : undefined;
  const generated: {
    files: (FileRef & { name: string; mediaType: string })[];
    problems: string[];
  } = { files: [], problems: [] };
  for (const entry of files) {
    if (!isDelivery(entry.path)) continue;
    if (missing.includes(entry.hash)) {
      generated.problems.push(`the content of ${entry.path} is not stored`);
      continue;
    }
    const read = await ports.content.read(entry.hash).catch(() => ({
      kind: "failed" as const,
    }));
    if (read.kind !== "found") {
      generated.problems.push(`the content of ${entry.path} is ${read.kind}`);
      continue;
    }
    if (read.bytes.byteLength !== entry.size) {
      generated.problems.push(
        `the size of ${entry.path} does not match its content`,
      );
      continue;
    }
    if (ports.content.hash(read.bytes) !== entry.hash) {
      generated.problems.push(
        `the hash of ${entry.path} does not match its content`,
      );
      continue;
    }
    const name = entry.path.split("/").at(-1) ?? "";
    const validation = validateGeneratedLibraryFile(name, read.bytes);
    if (validation.kind === "invalid")
      generated.problems.push(`${entry.path}: ${validation.reason}`);
    else if (validation.kind === "valid")
      generated.files.push({ ...entry, name, mediaType: validation.mediaType });
  }
  const file = files.find((f) => f.path === "fields.json");
  if (file === undefined || missing.includes(file.hash))
    return {
      missing,
      generated,
      fields: { problem: "it is not in the output" },
      rolloutProblems,
    };
  const read = await ports.content.read(file.hash);
  if (read.kind !== "found")
    return {
      missing,
      generated,
      fields: { problem: `its content is ${read.kind}` },
      rolloutProblems,
    };
  if (read.bytes.byteLength !== file.size)
    return {
      missing,
      generated,
      fields: { problem: "its size does not match its content" },
      rolloutProblems,
    };
  if (ports.content.hash(read.bytes) !== file.hash)
    return {
      missing,
      generated,
      fields: { problem: "its hash does not match its content" },
      rolloutProblems,
    };
  try {
    return {
      missing,
      generated,
      fields: { parsed: JSON.parse(new TextDecoder().decode(read.bytes)) },
      rolloutProblems,
    };
  } catch {
    return {
      missing,
      generated,
      fields: { problem: "it is not JSON" },
      rolloutProblems,
    };
  }
}

export async function handleFact<Tx>(
  ports: StudioPorts<Tx>,
  fact: Readonly<Record<string, unknown>>,
  tx: Tx,
): Promise<void> {
  const started = attemptStartedOf(fact);
  if (started !== null) {
    const id = await ports.store.artifactOfWorkItem(tx, started.workItem);
    const artifact =
      id === null ? null : await ports.store.loadArtifact(tx, id, true);
    if (artifact !== null) {
      const decided = recordAttemptStart(artifact, started);
      if (artifact.archivedAt !== null && decided.changes.length > 0)
        throw new Error("a Runner attempt reached an archived artifact");
      await perform(ports, tx, artifact.id, decided);
    }
    return;
  }
  const ended = attemptEndedOf(fact);
  if (ended === null || ended.item === "waiting") return;
  const id = await ports.store.artifactOfWorkItem(tx, ended.workItem);
  if (id === null) return;
  const artifact = await ports.store.loadArtifact(tx, id, true);
  if (artifact === null) return;
  const found = roundOfItem(artifact, ended.workItem);
  if (found === undefined) return;
  const observed =
    ended.files === null
      ? null
      : await observe(
          ports,
          ended.files,
          found.run.flow.steps[found.round.stepIndex]?.rollout === true,
        );
  const decided = recordAttemptEnd(
    artifact,
    ended,
    observed,
    await contextOf(ports, 40),
  );
  if (
    artifact.archivedAt !== null &&
    (decided.changes.length > 0 ||
      decided.facts.length > 0 ||
      decided.work.length > 0)
  )
    throw new Error("a Runner result reached an archived artifact");
  await perform(ports, tx, artifact.id, decided);
}

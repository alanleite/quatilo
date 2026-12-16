// The artifact's tags, which only the flows of its flow runs change: a flow's
// tags when its run starts, a step's when it finishes (docs/architecture/
// studio.md, "The parts"; specs/109-artifact-tags). The run's copy of its
// flow decides, so a later edit of the flow file changes nothing in a run.
import { type Actor, tagsChanged } from "./facts.ts";
import type { TagChange } from "./flow.ts";
import { type Artifact, type Decided, findRun, nothing } from "./run.ts";

/** The set after applying then removing, sorted; applying a tag it has or removing one it lacks changes nothing. */
export function nextTags(
  current: readonly string[],
  change: TagChange,
): readonly string[] {
  return [...new Set([...current, ...change.apply])]
    .filter((tag) => !change.remove.includes(tag))
    .toSorted();
}

/**
 * Changes the artifact's tags as the run's flow declares, at its start
 * (`stepIndex` null) or when that step finishes, with one
 * `artifact.tags-changed` fact; nothing when the set stays as it was.
 */
export function retag(
  artifact: Artifact,
  runId: string,
  stepIndex: number | null,
  env: Readonly<{ id: () => string; time: string; actor: Actor }>,
): Decided {
  const run = findRun(artifact, runId);
  if (run === undefined) return nothing;
  const change: TagChange | undefined =
    stepIndex === null
      ? run.flow.tags === undefined
        ? undefined
        : { apply: run.flow.tags, remove: [] }
      : run.flow.steps[stepIndex]?.tags;
  if (change === undefined) return nothing;
  const tags = nextTags(artifact.tags, change);
  const added = tags.filter((tag) => !artifact.tags.includes(tag));
  const removed = artifact.tags.filter((tag) => !tags.includes(tag));
  if (added.length === 0 && removed.length === 0) return nothing;
  return {
    changes: [{ kind: "set-artifact-tags", artifact: artifact.id, tags }],
    facts: [
      tagsChanged(
        { id: env.id(), time: env.time, actor: env.actor, run },
        { stepIndex, added, removed, tags },
      ),
    ],
    work: [],
  };
}

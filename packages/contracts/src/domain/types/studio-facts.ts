import { z } from "zod";
import { defineEventType } from "../define";
import { launchChoice } from "../managed-launch";
import { contentHashPattern, safeNamePattern } from "../runner/step-request";
import { tag } from "../workspace/tags";

/**
 * Studio's facts (docs/architecture/studio.md, "Facts Studio writes";
 * specs/007-studio/research.md R5). Each is owned by Studio, version 1, and
 * names the flow run; the ones about a version also name the artifact
 * version, `<flow run>/<step>/<number>`.
 */
const step = z.string().regex(safeNamePattern);
const number = z.number().int().positive();
const roles = z.array(z.string().regex(safeNamePattern));
const count = z.number().int().nonnegative();
const selection = z.strictObject({
  revision: count,
  hashes: z.array(z.string().regex(contentHashPattern)),
});

const studioFact = <const T extends string, S extends z.ZodRawShape>(
  type: T,
  input: Readonly<{
    requires: readonly ("artifact" | "artifactVersion" | "flowRun")[];
    person?: boolean;
    component?: boolean;
    payload: S;
  }>,
) =>
  defineEventType({
    type,
    kind: "fact",
    owners: ["studio"],
    envelope: {
      requires: input.requires,
      actorKinds: input.person
        ? ["person"]
        : input.component
          ? ["component"]
          : ["person", "component"],
    },
    versions: [{ version: 1, payload: z.strictObject(input.payload) }],
    converters: {},
  });

const reaction = {
  step,
  number,
  roles,
  counts: z.boolean(),
  /** What the person filled or engaged in the version's inputs, by field. */
  snapshot: z.record(z.string(), z.json()),
  selection: selection.optional(),
};

/**
 * A person approved one exact version of a step. The database refuses it
 * from any actor but a person, and from any database user but Studio's.
 */
export const versionApproved = studioFact("version.approved", {
  requires: ["artifact", "artifactVersion", "flowRun"],
  person: true,
  payload: reaction,
});

export const studioFactTypes = [
  studioFact("artifact-file.added", {
    requires: ["artifact", "flowRun"],
    component: true,
    payload: {
      file: z.uuid(),
      name: z.string().min(1),
      step,
      round: z.uuid(),
    },
  }),
  studioFact("artifact.file-changed", {
    requires: ["artifact"],
    person: true,
    payload: {
      file: z.uuid(),
      name: z.string().min(1),
      action: z.enum(["attached", "considered", "disregarded"]),
    },
  }),
  studioFact("artifact.title-changed", {
    requires: ["artifact"],
    person: true,
    payload: { title: z.string().min(1) },
  }),
  /**
   * Studio changed the artifact's tags as the flow run's copy of its flow
   * declares: the flow's tags when the run starts, without `step`, or a
   * step's tags when it finishes. `tags` is the whole set after the change,
   * sorted; a change that leaves the set as it was is not recorded
   * (specs/109-artifact-tags).
   */
  studioFact("artifact.tags-changed", {
    requires: ["artifact", "flowRun"],
    component: true,
    payload: {
      flow: step,
      step: step.optional(),
      added: z.array(tag),
      removed: z.array(tag),
      tags: z.array(tag),
    },
  }),
  /** A person archived the artifact: who and when are the actor and the time. */
  studioFact("artifact.archived", {
    requires: ["artifact"],
    person: true,
    payload: {},
  }),
  /** A person brought the artifact back from the archive. */
  studioFact("artifact.unarchived", {
    requires: ["artifact"],
    person: true,
    payload: {},
  }),
  studioFact("flow-run.started", {
    requires: ["artifact", "flowRun"],
    person: true,
    payload: {
      flow: z.strictObject({
        id: step,
        name: z.string().min(1),
        version: number,
      }),
    },
  }),
  studioFact("version.recorded", {
    requires: ["artifact", "artifactVersion", "flowRun"],
    payload: {
      step,
      number,
      round: z.uuid().nullable(),
      fields: count,
      files: count,
    },
  }),
  versionApproved,
  studioFact("version.revision-requested", {
    requires: ["artifact", "artifactVersion", "flowRun"],
    person: true,
    payload: reaction,
  }),
  studioFact("round.failed", {
    requires: ["artifact", "flowRun"],
    payload: {
      step,
      round: z.uuid(),
      attempts: count,
      problems: z.array(z.string()),
    },
  }),
  studioFact("step.finished", {
    requires: ["artifact", "artifactVersion", "flowRun"],
    person: true,
    payload: {
      step,
      number,
      rollout: z.literal(true).optional(),
      /**
       * The files of the finished version, which the Orchestrator hands to
       * a session (specs/016-orchestrator/research.md R1); absent on facts
       * written before it.
       */
      files: z
        .array(
          z.strictObject({
            path: z.string().min(1),
            hash: z.string().regex(contentHashPattern),
          }),
        )
        .optional(),
      selection: z
        .strictObject({
          revision: count,
          files: z.array(
            z.strictObject({
              path: z.string().min(1),
              hash: z.string().regex(contentHashPattern),
            }),
          ),
        })
        .optional(),
    },
  }),
  studioFact("flow-run.finished", {
    requires: ["artifact", "flowRun"],
    person: true,
    payload: {
      flow: step,
      /**
       * The artifact's title when the flow run finished, null while it has
       * none; absent on facts written before it (specs/110-reopen-step).
       */
      title: z.string().min(1).nullable().optional(),
    },
  }),
  /**
   * A person holding one of the roles the flow names under `reopen`
   * reopened a finished step of the artifact's newest flow run, with a
   * reason. The envelope names the reopened run and the step's approved
   * version; `newFlowRun` is the flow run the reopening started from that
   * step, and the reopened run is superseded (specs/110-reopen-step).
   */
  studioFact("step.reopened", {
    requires: ["artifact", "artifactVersion", "flowRun"],
    person: true,
    payload: {
      step,
      number,
      reason: z.string().min(1).max(10_000),
      roles,
      newFlowRun: z.uuid(),
    },
  }),
  /**
   * A reopening took the approval of a finished step away: the reopened
   * step itself and every step after it. It names the version that lost
   * its approval and the people whose approvals counted for it
   * (specs/110-reopen-step).
   */
  studioFact("version.approval-lost", {
    requires: ["artifact", "artifactVersion", "flowRun"],
    component: true,
    payload: {
      step,
      number,
      reopenedStep: step,
      approvals: z.array(z.strictObject({ person: z.string().min(1), roles })),
    },
  }),
  /**
   * A person holding one of the roles an execution names under `restart`
   * asked to run one of its execution runs again, with the roles they held
   * (docs/architecture/studio.md, "Running again, with a note";
   * specs/036-rerun-execution). It names the artifact only: the Orchestrator
   * takes the flow run from the execution run it names. `continue` belongs
   * to the design, and Studio refuses it until it is delivered.
   */
  studioFact("execution-run.restart-requested", {
    requires: ["artifact"],
    person: true,
    payload: {
      executionRun: z.uuid(),
      execution: step,
      mode: z.enum(["from-scratch", "continue"]),
      note: z.string().min(1).max(10_000).nullable(),
      roles,
    },
  }),
  studioFact("execution-run.resolution-requested", {
    requires: ["artifact"],
    person: true,
    payload: {
      executionRun: z.uuid(),
      execution: step,
      note: z.string().min(1).max(10_000),
      roles,
    },
  }),
  studioFact("launch.decision-requested", {
    requires: ["artifact"],
    person: true,
    payload: {
      launch: z.uuid(),
      request: z.uuid(),
      action: launchChoice,
      roles: roles.min(1),
      note: z.string().max(10_000),
    },
  }),
] as const;

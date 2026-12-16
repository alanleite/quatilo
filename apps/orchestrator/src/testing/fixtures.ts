// Test data shared by the fast tests, the contract suites and the end-to-end
// test: an execution, a listener, two services, and Studio's facts of a
// finished `change` flow run, as Studio writes them.

import { type Decided, startRun } from "../domain/decisions.ts";
import type { Event } from "../domain/facts.ts";
import {
  type Execution,
  type Listener,
  loadExecutions,
} from "../domain/workspace.ts";

export const modelsYaml = {
  version: 1,
  default: { model: "openrouter/vendor/default", thinking: "high" },
  fallback: { model: "openrouter/vendor/fallback", thinking: "low" },
};
export const opencodeJson = { provider: { openrouter: {} } };

export const implementYaml = {
  version: 1,
  id: "implement",
  name: "Implement the approved plan",
  restart: { roles: ["engineering"] },
  steps: [
    {
      id: "implement",
      session: {
        skill: "implement-plan",
        model: "openrouter/vendor/model-a",
        contextLimit: 200000,
      },
    },
    {
      id: "validate",
      session: {
        skill: "validate-change",
        model: "openrouter/vendor/model-b",
        contextLimit: 100000,
      },
      onFail: { backTo: "implement", max: 3 },
    },
    { id: "merge", merge: {}, onFail: { backTo: "implement" } },
  ],
};

export const skills = ["implement-plan", "validate-change"];

export const listenerYaml = {
  version: 1,
  id: "implement-after-change",
  on: "flow-run.finished",
  flow: "change",
  do: [{ execute: "implement" }],
};

export const listener: Listener = {
  id: "implement-after-change",
  on: "flow-run.finished",
  flow: "change",
  execute: "implement",
};

export const apiRepository = "https://github.com/example/api.git";
export const webRepository = "https://github.com/example/web.git";

export const apiYaml = {
  version: 1,
  id: "api",
  repository: apiRepository,
  branch: "main",
};

export const webYaml = {
  version: 1,
  id: "web",
  repository: webRepository,
  branch: "main",
  dependsOn: ["api"],
};

export function executionOf(raw: unknown = implementYaml): Execution {
  const loaded = loadExecutions(
    [{ file: "implement.yaml", content: { parsed: raw } }],
    new Set(skills),
  );
  const execution = [...loaded.byId.values()][0];
  if (execution === undefined) throw new Error(loaded.problems.join("; "));
  return execution;
}

export const execution = executionOf();

export const hashOf = (n: number) =>
  `sha256:${n.toString(16).padStart(64, "0")}`;

export const isoAt = (second: number) =>
  new Date(
    Date.parse("2026-12-08T10:00:00.000Z") + second * 1000,
  ).toISOString();

/** A UUID numbered for a test. */
export const uuid = (n: number) =>
  `10000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

export const context = (now = isoAt(0), from = 1000) => ({
  now,
  ids: Array.from({ length: 16 }, (_, i) => uuid(from + i)),
});

/** A run started from the listener, before its first dispatch. */
export function started(artifact = "art-1", flowRun = "fr-change"): Decided {
  return startRun(
    { listener, execution, artifact, flowRun, fact: uuid(1) },
    context(),
  );
}

type StudioStep = Readonly<{
  step: string;
  /** The versions recorded, the last one finished unless `finished` says otherwise. */
  versions?: number;
  finished?: number;
  approvedVersion?: number;
  /** Whether the person's last counted reaction is a revision request. */
  revisionLast?: boolean;
  files?: readonly { path: string; hash: string }[] | null;
}>;

/**
 * Studio's facts of a flow run on an artifact, as Studio writes them: the
 * start, each step's versions, approvals by `ana` and its finish, and the
 * flow run's finish. Each option breaks one rule of the approval check.
 */
export function studioFlowFacts(
  input: Readonly<{
    artifact: string;
    flowRun: string;
    flow: string;
    steps: readonly StudioStep[];
    from?: number;
    finishedFlow?: boolean;
  }>,
): readonly Event[] {
  let n = input.from ?? 100;
  let second = 0;
  const base = (type: string, person: boolean) => {
    n += 1;
    second += 1;
    return {
      id: uuid(n),
      type,
      version: 1,
      time: isoAt(second),
      producer: "studio",
      actor: person
        ? { kind: "person", id: "ana" }
        : { kind: "component", id: "studio" },
      artifact: input.artifact,
      flowRun: input.flowRun,
    };
  };
  const versionOf = (step: string, number: number) =>
    `${input.flowRun}/${step}/${number}`;
  const events: Event[] = [
    {
      ...base("flow-run.started", true),
      payload: { flow: { id: input.flow, name: input.flow, version: 1 } },
    },
  ];
  for (const s of input.steps) {
    const versions = s.versions ?? 1;
    const finished = s.finished ?? versions;
    const approved = s.approvedVersion ?? finished;
    for (let v = 1; v <= versions; v += 1) {
      events.push({
        ...base("version.recorded", false),
        artifactVersion: versionOf(s.step, v),
        payload: {
          step: s.step,
          number: v,
          round: null,
          fields: 1,
          files: 1,
        },
      });
      if (v === approved)
        events.push({
          ...base("version.approved", true),
          artifactVersion: versionOf(s.step, v),
          payload: {
            step: s.step,
            number: v,
            roles: ["engineering"],
            counts: true,
            snapshot: {},
          },
        });
      if (v === approved && s.revisionLast)
        events.push({
          ...base("version.revision-requested", true),
          artifactVersion: versionOf(s.step, v),
          payload: {
            step: s.step,
            number: v,
            roles: ["engineering"],
            counts: true,
            snapshot: {},
          },
        });
      if (v === finished)
        events.push({
          ...base("step.finished", true),
          artifactVersion: versionOf(s.step, v),
          payload: {
            step: s.step,
            number: v,
            ...(s.files === null
              ? {}
              : {
                  files: s.files ?? [{ path: "fields.json", hash: hashOf(n) }],
                }),
          },
        });
    }
  }
  if (input.finishedFlow ?? true)
    events.push({
      ...base("flow-run.finished", true),
      payload: { flow: input.flow },
    });
  return events;
}

/**
 * Studio's facts of a person reopening a step of `flowRun`, as Studio
 * writes them (specs/110-reopen-step): the `step.reopened`, then one
 * `version.approval-lost` for each step in `lost`, the reopened one first.
 * The new flow run's own facts follow from `studioFlowFacts`.
 */
export function reopenFacts(
  input: Readonly<{
    artifact: string;
    flowRun: string;
    newFlowRun: string;
    step: string;
    number?: number;
    lost: readonly Readonly<{ step: string; number: number }>[];
    person?: string;
    from: number;
  }>,
): readonly Event[] {
  const base = (n: number, type: string, step: string, number: number) => ({
    id: uuid(input.from + n),
    type,
    version: 1,
    time: isoAt(500 + n),
    producer: "studio",
    artifact: input.artifact,
    artifactVersion: `${input.flowRun}/${step}/${number}`,
    flowRun: input.flowRun,
  });
  return [
    {
      ...base(0, "step.reopened", input.step, input.number ?? 1),
      actor: { kind: "person", id: input.person ?? "ana" },
      payload: {
        step: input.step,
        number: input.number ?? 1,
        reason: "The plan misses the Safari case.",
        roles: ["engineering"],
        newFlowRun: input.newFlowRun,
      },
    },
    ...input.lost.map((l, i) => ({
      ...base(i + 1, "version.approval-lost", l.step, l.number),
      actor: { kind: "component", id: "studio" },
      payload: {
        step: l.step,
        number: l.number,
        reopenedStep: input.step,
        approvals: [{ person: "ana", roles: ["engineering"] }],
      },
    })),
  ];
}

/** A finished `change` flow run with an approved spec and plan. */
export const approvedChange = (artifact: string, flowRun = `fr-${artifact}`) =>
  studioFlowFacts({
    artifact,
    flowRun,
    flow: "change",
    steps: [{ step: "spec" }, { step: "plan" }],
  });

// The rows a contract test stores before reading them back, and the state of
// the database it asks for.
import type {
  ArtifactSummary,
  CommentRow,
  FileActionRow,
  FlowRunRow,
  LibraryFileRow,
  ReactionRow,
  StepStateRow,
  VersionFieldRow,
  VersionFileRow,
  VersionRow,
} from "../domain/artifacts.ts";
import type {
  ExecutionRow,
  LaunchFactRow,
  LaunchRow,
} from "../domain/launches.ts";
import type {
  AttemptRow,
  FactRow,
  ReaderRow,
  TableNames,
  WorkItemRow,
} from "../domain/rows.ts";

export type SeedContent = Readonly<{ hash: string; bytes: Uint8Array }>;

/** Studio's rows; comments, reactions and library actions in insertion order, their seqs from 1. */
export type StudioSeed = Readonly<{
  artifacts: readonly Pick<
    ArtifactSummary,
    | "id"
    | "title"
    | "createdBy"
    | "createdAt"
    | "updatedAt"
    | "archivedAt"
    | "archivedBy"
    | "selectionRevision"
    | "currentFlowRun"
  >[];
  flowRuns: readonly (FlowRunRow & Readonly<{ artifact: string }>)[];
  steps: readonly StepStateRow[];
  versions: readonly VersionRow[];
  files: readonly VersionFileRow[];
  fields: readonly VersionFieldRow[];
  comments: readonly Omit<CommentRow, "seq">[];
  reactions: readonly Omit<ReactionRow, "seq">[];
  library: readonly (LibraryFileRow & Readonly<{ artifact: string }>)[];
  actions: readonly (Omit<FileActionRow, "seq"> &
    Readonly<{ artifact: string }>)[];
}>;

/** Facts and items in insertion order: their order numbers and seqs count from 1. */
export type Seed = Readonly<{
  facts: readonly Omit<FactRow, "order">[];
  items: readonly Omit<WorkItemRow, "seq" | "flowOrdinal">[];
  attempts: readonly AttemptRow[];
  contents: readonly SeedContent[];
  readers: readonly ReaderRow[];
  studio?: StudioSeed;
  orchestrator?: OrchestratorSeed;
}>;

/** The Orchestrator's rows; launch facts in insertion order, their sequence from 1. */
export type OrchestratorSeed = Readonly<{
  executions: readonly Omit<ExecutionRow, "artifactTitle">[];
  launches: readonly Omit<LaunchRow, "rollout" | "artifactTitle">[];
  launchFacts: readonly Omit<LaunchFactRow, "sequence">[];
}>;

export type Situation = Readonly<{
  /** Tables that do not exist, as after a recreate without their SQL. */
  missing?: readonly (keyof TableNames)[];
  /** The database cannot be reached at all. */
  unreachable?: boolean;
}>;

const hashOf = (digit: string) => `sha256:${digit.repeat(64)}`;

export const ids = {
  itemA: "00000000-0000-4000-8000-00000000000a",
  itemB: "00000000-0000-4000-8000-00000000000b",
  fact1: "00000000-0000-4000-8000-000000000001",
  fact2: "00000000-0000-4000-8000-000000000002",
  fact3: "00000000-0000-4000-8000-000000000003",
  fact4: "00000000-0000-4000-8000-000000000004",
  fact5: "00000000-0000-4000-8000-000000000005",
} as const;

export const hashes = {
  spec: hashOf("1"),
  brief: hashOf("2"),
  binary: hashOf("3"),
  unknown: hashOf("f"),
} as const;

const fact = (
  id: string,
  type: string,
  time: string,
  payload: unknown,
  causedBy: string | null,
  producer = "runner",
): Omit<FactRow, "order"> => ({
  id,
  type,
  version: 1,
  time,
  producer,
  actorKind: producer === "runner" ? "component" : "person",
  actorId: producer === "runner" ? "runner" : "person-ana",
  artifact: causedBy === null ? "plan-42" : null,
  artifactVersion: causedBy === null ? "plan-42@3" : null,
  flowRun: "flow-run-7",
  causedBy,
  payload,
});

const item = (
  id: string,
  state: string,
  attempt: number,
  enqueuedAt: string,
  leaseEndsAt: string | null,
  payload: unknown,
): Omit<WorkItemRow, "seq" | "flowOrdinal"> => ({
  id,
  type: "session.run",
  producer: "studio",
  actorId: "studio",
  artifact: "brief",
  flowRun: "flow-run-7",
  causedBy: null,
  payload,
  enqueuedAt,
  state,
  attempt,
  failedAttempts: state === "claimed" ? 1 : 0,
  leaseEndsAt,
});

/** A completed run (item A), a claimed retry (item B) and an approval. */
export const standardSeed: Seed = {
  facts: [
    fact(
      ids.fact1,
      "run.validated",
      "2026-12-07T10:00:01.000Z",
      { attempt: 1 },
      ids.itemA,
    ),
    fact(
      ids.fact2,
      "run.place-taken",
      "2026-12-07T10:00:02.000Z",
      { attempt: 1, place: 2 },
      ids.itemA,
    ),
    fact(
      ids.fact3,
      "run.container-started",
      "2026-12-07T10:00:03.000Z",
      { attempt: 1, container: "quatilo-run-1" },
      ids.itemA,
    ),
    fact(
      ids.fact4,
      "run.finished",
      "2026-12-07T10:05:00.000Z",
      {
        attempt: 1,
        outcome: "completed",
        files: [{ path: "spec.md", hash: hashes.spec }],
      },
      ids.itemA,
    ),
    fact(
      ids.fact5,
      "plan.approved",
      "2026-12-07T10:06:00.000Z",
      { comment: "ok" },
      null,
      "studio",
    ),
  ],
  items: [
    item(ids.itemA, "completed", 1, "2026-12-07T10:00:00.000Z", null, {
      session: { skill: "write-spec" },
    }),
    item(
      ids.itemB,
      "claimed",
      2,
      "2026-12-07T10:07:00.000Z",
      "2026-12-07T10:30:00.000Z",
      {
        versions: [
          { name: "brief", files: [{ path: "brief.md", hash: hashes.brief }] },
        ],
      },
    ),
  ],
  attempts: [
    {
      itemId: ids.itemA,
      attempt: 1,
      claimedAt: "2026-12-07T10:00:01.000Z",
      leaseEndsAt: "2026-12-07T10:10:00.000Z",
      endedAt: "2026-12-07T10:05:00.000Z",
      ending: "completed",
      diagnostic: null,
      extra: {},
    },
    {
      itemId: ids.itemB,
      attempt: 1,
      claimedAt: "2026-12-07T10:07:01.000Z",
      leaseEndsAt: "2026-12-07T10:17:00.000Z",
      endedAt: "2026-12-07T10:08:00.000Z",
      ending: "failed",
      diagnostic: "session-unreachable",
      extra: {},
    },
    {
      itemId: ids.itemB,
      attempt: 2,
      claimedAt: "2026-12-07T10:20:00.000Z",
      leaseEndsAt: "2026-12-07T10:30:00.000Z",
      endedAt: null,
      ending: null,
      diagnostic: null,
      extra: {},
    },
  ],
  contents: [
    { hash: hashes.spec, bytes: new TextEncoder().encode("# Spec\n") },
    { hash: hashes.brief, bytes: new TextEncoder().encode('{"goal":"x"}') },
    { hash: hashes.binary, bytes: new Uint8Array([137, 80, 0, 255]) },
  ],
  readers: [
    { reader: "studio", lastOrder: "0" },
    { reader: "orchestrator", lastOrder: "2" },
  ],
};

/** Identifiers for the synthetic Studio seed. */
export const studioIds = {
  artifact: "f1000001-0000-4000-8000-000000000001",
  flowRun: "f2000001-0000-4000-8000-000000000001",
  round: "f3000001-0000-4000-8000-000000000001",
  failedRound: "f3000002-0000-4000-8000-000000000001",
  item: "f4000001-0000-4000-8000-000000000001",
} as const;

const studioFactId = (n: number) =>
  `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;

const studioFact = (
  n: number,
  type: string,
  actor: string | null,
  version: string | null,
  payload: unknown,
): Omit<FactRow, "order"> => ({
  id: studioFactId(n),
  type,
  version: 1,
  time: `2026-12-08T12:${String(n).padStart(2, "0")}:00.000Z`,
  producer: "studio",
  actorKind: actor === null ? "component" : "person",
  actorId: actor ?? "studio",
  artifact: studioIds.artifact,
  artifactVersion: version === null ? null : `${studioIds.flowRun}/${version}`,
  flowRun: studioIds.flowRun,
  causedBy: null,
  payload,
});

const reaction = (
  step: string,
  roles: readonly string[],
  counts: boolean,
  snapshot: unknown,
) => ({ step, number: 1, roles, counts, snapshot });

/**
 * One flow run of "Idea" as Studio writes it: a form step "register" and a
 * step "frame" whose round, a `session.run` item, wrote version 1. Every fact
 * is in the form `@quatilo/contracts` accepts.
 */
export const studioSeed: Seed = {
  facts: [
    studioFact(1, "flow-run.started", "mina", null, {
      flow: { id: "idea", name: "Idea", version: 1 },
    }),
    studioFact(2, "version.recorded", "mina", "register/1", {
      step: "register",
      number: 1,
      round: null,
      fields: 4,
      files: 0,
    }),
    studioFact(
      3,
      "version.approved",
      "mina",
      "register/1",
      reaction("register", ["product", "engineering"], true, {
        who: "Players",
        note: "api_key=sk-live-1234567890abcdef",
      }),
    ),
    studioFact(4, "step.finished", "mina", "register/1", {
      step: "register",
      number: 1,
    }),
    studioFact(6, "round.failed", null, null, {
      step: "frame",
      round: studioIds.failedRound,
      attempts: 3,
      problems: ["fields.json: field hypothesis is missing", "second"],
    }),
    studioFact(8, "version.recorded", null, "frame/1", {
      step: "frame",
      number: 1,
      round: studioIds.round,
      fields: 9,
      files: 1,
    }),
    studioFact(
      9,
      "version.revision-requested",
      "revisor",
      "frame/1",
      reaction("frame", ["analyst"], false, {}),
    ),
    studioFact(
      10,
      "version.approved",
      "mina",
      "frame/1",
      reaction("frame", ["product", "engineering"], true, {}),
    ),
    studioFact(11, "step.finished", "mina", "frame/1", {
      step: "frame",
      number: 1,
    }),
    studioFact(12, "flow-run.finished", "mina", null, { flow: "idea" }),
  ],
  items: [
    {
      id: studioIds.item,
      type: "session.run",
      producer: "studio",
      actorId: "studio",
      artifact: studioIds.artifact,
      flowRun: studioIds.flowRun,
      causedBy: null,
      payload: {
        session: { skill: "frame-bet", model: "opencode-go/model-a" },
        versions: [],
        input: {
          kind: "start",
          artifact: studioIds.artifact,
          flowRun: {
            id: studioIds.flowRun,
            flow: { id: "idea", name: "Idea", version: 1 },
          },
          step: { id: "frame", name: "Frame the bet", version: 1 },
        },
      },
      enqueuedAt: "2026-12-08T12:07:00.000Z",
      state: "completed",
      attempt: 1,
      failedAttempts: 0,
      leaseEndsAt: null,
    },
  ],
  attempts: [
    {
      itemId: studioIds.item,
      attempt: 1,
      claimedAt: "2026-12-08T12:07:01.000Z",
      leaseEndsAt: "2026-12-08T12:17:00.000Z",
      endedAt: "2026-12-08T12:07:50.000Z",
      ending: "completed",
      diagnostic: null,
      extra: {},
    },
  ],
  contents: [],
  readers: [],
};

/** Ids of the library seed. */
export const libraryIds = {
  checkout: "a0000000-0000-4000-8000-000000000001",
  archived: "a0000000-0000-4000-8000-000000000002",
  flowRun: "f0000000-0000-4000-8000-000000000001",
  round: "c0000000-0000-4000-8000-000000000001",
  notes: "b0000000-0000-4000-8000-000000000001",
  sketch: "b0000000-0000-4000-8000-000000000002",
  research: "b0000000-0000-4000-8000-000000000003",
} as const;

const at = (step: number, number = 1) => ({
  flowRun: libraryIds.flowRun,
  stepIndex: step,
  number,
});

/**
 * The standard seed with two artifacts as Studio stores them: "Checkout v2",
 * whose flow run "Change" recorded version 1 of its step "Spec" with a mockup,
 * two comments pinned to it and one loose, two reactions, and a library of
 * three files with their history; and an archived one with nothing else.
 */
export const librarySeed: Seed = {
  ...standardSeed,
  contents: [
    ...standardSeed.contents,
    { hash: hashOf("4"), bytes: new TextEncoder().encode("# Notes") },
    { hash: hashOf("5"), bytes: new Uint8Array([137, 80, 78, 71]) },
    { hash: hashOf("6"), bytes: new TextEncoder().encode("# Research") },
  ],
  studio: {
    artifacts: [
      {
        id: libraryIds.checkout,
        title: "Checkout v2",
        createdBy: "ana",
        createdAt: "2026-12-07T09:00:00.000Z",
        updatedAt: "2026-12-07T10:10:00.000Z",
        archivedAt: null,
        archivedBy: null,
        selectionRevision: 3,
        currentFlowRun: null,
      },
      {
        id: libraryIds.archived,
        title: "Gift cards",
        createdBy: "alan",
        createdAt: "2026-12-06T09:00:00.000Z",
        updatedAt: "2026-12-07T08:00:00.000Z",
        archivedAt: "2026-12-07T08:00:00.000Z",
        archivedBy: "alan",
        selectionRevision: 0,
        currentFlowRun: null,
      },
    ],
    flowRuns: [
      {
        id: libraryIds.flowRun,
        artifact: libraryIds.checkout,
        ordinal: 1,
        flow: {
          id: "change",
          name: "Change",
          steps: [
            { id: "spec", name: "Spec" },
            { id: "plan", name: "Plan" },
          ],
        },
        state: "running",
        currentStep: 1,
        startedBy: "ana",
        startedAt: "2026-12-07T09:05:00.000Z",
        finishedAt: null,
      },
    ],
    steps: [
      {
        flowRun: libraryIds.flowRun,
        stepIndex: 0,
        state: "finished",
        currentVersion: 1,
      },
      {
        flowRun: libraryIds.flowRun,
        stepIndex: 1,
        state: "writing",
        currentVersion: null,
      },
    ],
    versions: [
      {
        ...at(0),
        round: libraryIds.round,
        recordedAt: "2026-12-07T09:30:00.000Z",
        ran: { model: "provider/model-a", thinking: null, fallback: null },
      },
    ],
    files: [
      { ...at(0), path: "mockup.html", hash: hashOf("7"), size: 300 },
      { ...at(0), path: "spec.md", hash: hashes.spec, size: 7 },
    ],
    fields: [
      {
        ...at(0),
        name: "title",
        position: 0,
        component: "text",
        value: "Checkout v2",
      },
      {
        ...at(0),
        name: "mockup",
        position: 1,
        component: "mockup",
        value: "mockup.html",
      },
    ],
    comments: [
      {
        ...at(0),
        field: "mockup",
        person: "ana",
        text: "Show the card brand here.",
        createdAt: "2026-12-07T09:40:00.000Z",
        anchor: { file: "mockup.html", data: { x: 0.25, y: 0.5 } },
      },
      {
        ...at(0),
        field: "mockup",
        person: "bruno",
        text: "token=abcd1234efgh in the hint",
        createdAt: "2026-12-07T09:41:00.000Z",
        anchor: { file: "mockup.html", data: { x: 1.5, y: "top" } },
      },
      {
        ...at(0),
        field: "mockup",
        person: "alan",
        text: "Looks fine overall.",
        createdAt: "2026-12-07T09:42:00.000Z",
        anchor: null,
      },
    ],
    reactions: [
      {
        ...at(0),
        person: "ana",
        kind: "approve",
        roles: ["product"],
        counts: true,
        selectionRevision: 3,
        createdAt: "2026-12-07T09:50:00.000Z",
      },
      {
        ...at(0),
        person: "bruno",
        kind: "request-revision",
        roles: ["engineering"],
        counts: false,
        selectionRevision: 2,
        createdAt: "2026-12-07T09:45:00.000Z",
      },
    ],
    library: [
      {
        id: libraryIds.notes,
        artifact: libraryIds.checkout,
        hash: hashOf("4"),
        name: "notes.md",
        mediaType: "text/markdown",
        size: 7,
        considered: true,
      },
      {
        id: libraryIds.sketch,
        artifact: libraryIds.checkout,
        hash: hashOf("5"),
        name: "sketch.png",
        mediaType: "image/png",
        size: 4,
        considered: false,
      },
      {
        id: libraryIds.research,
        artifact: libraryIds.checkout,
        hash: hashOf("6"),
        name: "research.md",
        mediaType: "text/markdown",
        size: 10,
        considered: true,
      },
    ],
    actions: [
      {
        artifact: libraryIds.checkout,
        file: libraryIds.notes,
        person: "ana",
        round: null,
        action: "attached",
        createdAt: "2026-12-07T09:01:00.000Z",
        flowRun: null,
        stepIndex: null,
        version: null,
      },
      {
        artifact: libraryIds.checkout,
        file: libraryIds.sketch,
        person: "ana",
        round: null,
        action: "attached",
        createdAt: "2026-12-07T09:02:00.000Z",
        flowRun: null,
        stepIndex: null,
        version: null,
      },
      {
        artifact: libraryIds.checkout,
        file: libraryIds.sketch,
        person: "alan",
        round: null,
        action: "disregarded",
        createdAt: "2026-12-07T09:20:00.000Z",
        flowRun: libraryIds.flowRun,
        stepIndex: 0,
        version: null,
      },
      {
        artifact: libraryIds.checkout,
        file: libraryIds.research,
        person: null,
        round: libraryIds.round,
        action: "added",
        createdAt: "2026-12-07T09:30:00.000Z",
        flowRun: libraryIds.flowRun,
        stepIndex: 0,
        version: 1,
      },
    ],
  },
};

/** Ids of the launch seed. */
export const launchIds = {
  stopped: "e0000000-0000-4000-8000-000000000001",
  resolved: "e0000000-0000-4000-8000-000000000002",
  launched: "e0000000-0000-4000-8000-000000000003",
  queued: "e0000000-0000-4000-8000-000000000004",
  stopFact: "d0000000-0000-4000-8000-000000000001",
  request: "d0000000-0000-4000-8000-000000000002",
  resolvedFact: "d0000000-0000-4000-8000-000000000003",
  decision: "d0000000-0000-4000-8000-000000000004",
  pending: "d0000000-0000-4000-8000-000000000005",
} as const;

const orchestratorFact = (
  id: string,
  type: string,
  time: string,
  payload: unknown,
  person: string | null = null,
): Omit<FactRow, "order"> => ({
  id,
  type,
  version: 1,
  time,
  producer: person ? "studio" : "orchestrator",
  actorKind: person ? "person" : "component",
  actorId: person ?? "orchestrator",
  artifact: libraryIds.checkout,
  artifactVersion: null,
  flowRun: libraryIds.flowRun,
  causedBy: null,
  payload,
});

const executionDocument = (
  id: string,
  state: string,
  ended: unknown,
  extra: Record<string, unknown> = {},
) => ({
  id,
  artifact: libraryIds.checkout,
  execution: {
    id: "implement",
    name: "Implement",
    steps: [
      { kind: "session", id: "code" },
      { kind: "merge", id: "merge" },
    ],
  },
  state,
  step: 1,
  starts: [{ step: "code", outcome: "done" }],
  merge: {
    pulls: [
      {
        service: "api",
        number: 41,
        url: "https://example.com/api/41",
        state: "merged",
      },
      {
        service: "web",
        number: 18,
        url: "https://example.com/web/18",
        state: "refused",
      },
    ],
  },
  ended,
  ...extra,
});

const rolloutPolicy = {
  version: 1,
  area: "checkout",
  service: "api",
  environment: "production",
  flag: "checkout-v2",
  minimumWindowMinutes: 10,
  checkEveryMinutes: 2,
};

/**
 * The library seed with the Orchestrator's work on "Checkout v2": an
 * execution stopped by a partial merge, one a person Resolved, one finished
 * whose launch awaits a comparison with a person's decision refused, and one
 * whose launch waits for its area.
 */
export const launchSeed: Seed = {
  ...librarySeed,
  facts: [
    ...librarySeed.facts,
    orchestratorFact(
      launchIds.stopFact,
      "execution-run.stopped",
      "2026-12-07T10:20:00.000Z",
      {
        executionRun: launchIds.resolved,
        kind: "merge-unknown",
        reason: "the merge of web #12 could not be checked",
      },
    ),
    orchestratorFact(
      launchIds.request,
      "execution-run.resolution-requested",
      "2026-12-07T10:21:00.000Z",
      {
        executionRun: launchIds.resolved,
        note: "Merged by hand",
        roles: ["engineering"],
      },
      "alan",
    ),
    orchestratorFact(
      launchIds.resolvedFact,
      "execution-run.resolved",
      "2026-12-07T10:22:00.000Z",
      {
        executionRun: launchIds.resolved,
        request: launchIds.request,
      },
    ),
    orchestratorFact(
      "d0000000-0000-4000-8000-000000000006",
      "execution-run.stopped",
      "2026-12-07T10:23:00.000Z",
      {
        executionRun: launchIds.stopped,
        kind: "partial-merge",
        reason: "web #18 was refused",
      },
    ),
    orchestratorFact(
      launchIds.decision,
      "launch.decision-requested",
      "2026-12-07T10:40:00.000Z",
      {
        launch: launchIds.launched,
        request: launchIds.pending,
        action: "promote",
        roles: ["product"],
        note: "Looks good",
      },
      "bruno",
    ),
  ],
  orchestrator: {
    executions: [
      {
        id: launchIds.stopped,
        artifact: libraryIds.checkout,
        state: "stopped",
        inMerge: false,
        startedAt: "2026-12-07T10:15:00.000Z",
        revision: 4,
        document: executionDocument(launchIds.stopped, "stopped", {
          kind: "partial-merge",
          reason: "web #18 was refused",
        }),
      },
      {
        id: launchIds.resolved,
        artifact: libraryIds.checkout,
        state: "cancelled",
        inMerge: false,
        startedAt: "2026-12-07T10:10:00.000Z",
        revision: 6,
        document: executionDocument(launchIds.resolved, "cancelled", {
          kind: "merge-unknown",
          reason: "the merge of web #12 could not be checked",
        }),
      },
      {
        id: launchIds.launched,
        artifact: libraryIds.checkout,
        state: "finished",
        inMerge: false,
        startedAt: "2026-12-07T10:05:00.000Z",
        revision: 5,
        document: executionDocument(
          launchIds.launched,
          "finished",
          { kind: "finished" },
          {
            rollout: {
              flowRun: libraryIds.flowRun,
              step: "spec",
              version: 1,
              specHash: hashes.spec,
              rolloutHash: hashes.brief,
            },
          },
        ),
      },
      {
        id: launchIds.queued,
        artifact: libraryIds.archived,
        state: "finished",
        inMerge: false,
        startedAt: "2026-12-07T10:00:00.000Z",
        revision: 5,
        document: executionDocument(launchIds.queued, "finished", {
          kind: "finished",
        }),
      },
    ],
    launches: [
      {
        id: launchIds.launched,
        admissionOrder: "10",
        stage: "awaiting-comparison",
        dueAt: "2026-12-07T10:45:00.000Z",
        document: {
          artifact: libraryIds.checkout,
          view: {
            launch: launchIds.launched,
            stage: "awaiting-comparison",
            area: "checkout",
            service: "api",
            environment: "production",
            reason: "Review the product metric comparison.",
            exposedAt: "2026-12-07T10:28:00.000Z",
            windowEnd: "2026-12-07T10:38:00.000Z",
            nextCheckAt: "2026-12-07T10:40:00.000Z",
            pending: {
              id: launchIds.pending,
              kind: "comparison",
              reason: "Review the product metric comparison.",
              actions: ["promote", "disable", "recheck"],
            },
          },
          policy: rolloutPolicy,
          claimed: true,
          breached: false,
          effects: { configure: "confirmed", target: "confirmed" },
          comparison: {
            status: "ready",
            experiment: "checkout-v2",
            metric: "checkout-completed",
            criteria: "Promote only after a valid comparison.",
            groups: [
              { variant: "control", value: 0.31, sampleCount: 1200 },
              { variant: "treatment", value: 0.34, sampleCount: 1190 },
            ],
            difference: 0.03,
            observedAt: "2026-12-07T10:38:20.000Z",
          },
        },
      },
      {
        id: launchIds.queued,
        admissionOrder: "11",
        stage: "queued",
        dueAt: "2026-12-07T10:45:01.000Z",
        document: {
          artifact: libraryIds.archived,
          view: {
            launch: launchIds.queued,
            stage: "queued",
            area: "checkout",
            reason: "An earlier launch is holding this area.",
            pending: null,
          },
          policy: null,
          claimed: false,
          effects: {},
          comparison: null,
        },
      },
    ],
    launchFacts: [
      {
        launch: launchIds.launched,
        type: "launch.effect-recorded",
        time: "2026-12-07T10:28:00.000Z",
        payload: {
          launch: launchIds.launched,
          effect: "target",
          outcome: "confirmed",
          reason: null,
        },
      },
      {
        launch: launchIds.launched,
        type: "launch.protection-checked",
        time: "2026-12-07T10:30:00.000Z",
        payload: {
          launch: launchIds.launched,
          windowStart: "2026-12-07T10:28:00.000Z",
          windowEnd: "2026-12-07T10:30:00.000Z",
          groupBreach: false,
          serviceBreach: false,
          readings: [
            {
              metric: "checkout-errors",
              variant: "treatment",
              worseWhen: "higher",
              limit: 0.01,
              value: 0.004,
              sampleCount: 1500,
              minimumSample: 1000,
              problem: null,
            },
            {
              metric: "api-errors",
              variant: null,
              worseWhen: "higher",
              limit: 0.02,
              value: null,
              sampleCount: null,
              minimumSample: 100,
              problem: "not-configured",
            },
          ],
        },
      },
      {
        launch: launchIds.launched,
        type: "launch.decision-answered",
        time: "2026-12-07T10:40:01.000Z",
        payload: {
          launch: launchIds.launched,
          request: launchIds.pending,
          decision: launchIds.decision,
          accepted: false,
          reason: "The recorded roles do not authorize this decision.",
        },
      },
    ],
  },
};

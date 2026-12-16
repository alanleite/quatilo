// The Studio API's bodies as the page reads them
// (specs/007-studio/contracts/api.md, with step.fields from
// specs/008-studio-web/contracts/api-change.md), and the refusal every call
// may answer instead.

export type Json =
  | null
  | boolean
  | number
  | string
  | readonly Json[]
  | { readonly [key: string]: Json };

export type ArtifactEvent = Readonly<{
  position: string;
  type: string;
  time: string;
  artifact: string;
  [key: string]: Json;
}>;

export type Session = Readonly<{
  token: string;
  username: string;
  expiresAt: string;
}>;

export type PropType = Readonly<{
  type?: string;
  schema?: Json;
  required?: boolean;
  values?: readonly Json[];
  items?: PropType;
}>;

export type Catalog = Readonly<{
  components: Readonly<
    Record<
      string,
      Readonly<{
        description: string;
        value: string;
        props: Readonly<Record<string, PropType>>;
      }>
    >
  >;
}>;

export type FlowField = Readonly<{
  name: string;
  component: string;
  props: Readonly<Record<string, Json>>;
  readOnly: boolean;
  required: boolean;
}>;

export type Flow = Readonly<{
  id: string;
  name: string;
  version: number;
  /** The flows that must have finished on an artifact before this one starts there; never on a new artifact when not empty. */
  requires: readonly string[];
  steps: readonly Readonly<{
    id: string;
    name: string;
    skills: Readonly<{ start?: string; revision?: string }>;
    fields: readonly FlowField[];
    rule: Readonly<{ minPeople: number; roles: readonly string[] }>;
  }>[];
}>;

export type Flows = Readonly<{
  flows: readonly Flow[];
  refused: readonly Readonly<{ file: string; problems: readonly string[] }>[];
}>;

export type StepState = "waiting" | "writing" | "open" | "failed" | "finished";

export type Library = Readonly<{
  selectionRevision: number;
  files: readonly Readonly<{
    id: string;
    name: string;
    mediaType: string;
    size: number;
    considered: boolean;
  }>[];
  history: readonly Readonly<{
    file: string;
    person: string | null;
    round?: string | null;
    action: string;
    at: string;
    flowRun?: string | null;
    stepIndex?: number | null;
    version?: number | null;
  }>[];
}>;

/**
 * Whether the caller may reopen a finished step of the artifact's newest
 * flow run now, and why not (specs/110-reopen-step).
 */
export type ReopenOption =
  | Readonly<{ canReopen: true }>
  | Readonly<{
      canReopen: false;
      reason: Readonly<{ code: string; message: string }>;
    }>;

/** Where a flow run a reopening started came from: the superseded run, its step, why, who and when. */
export type Reopened = Readonly<{
  flowRun: string;
  step: string;
  reason: string;
  by: string;
  at: string;
}>;

export type FlowRun = Readonly<{
  id: string;
  ordinal: number;
  flow: Readonly<{ id: string; name: string; version: number }>;
  /** `superseded` once a reopening started a newer run from it (specs/110-reopen-step). */
  state: "running" | "finished" | "superseded";
  startedBy: string;
  startedAt: string;
  finishedAt: string | null;
  /** Set on a run a reopening started; absent reads as null. */
  reopened?: Reopened | null;
  /** The run that replaced this one, once it is superseded; absent reads as null. */
  supersededBy?: string | null;
  steps: readonly Readonly<{
    id: string;
    name: string;
    state: StepState;
    version: number | null;
    /** Only on a finished step of the artifact's newest flow run. */
    reopen?: ReopenOption;
  }>[];
}>;

/** Whether a flow can start on an artifact now, and why not (specs/009-flow-requires). */
export type StartOption = Readonly<{
  id: string;
  name: string;
  canStart: boolean;
  reason?: Readonly<{
    code: string;
    message: string;
    missing?: readonly string[];
  }>;
}>;

/** The ways to run an execution again; Studio delivers only `from-scratch`. */
export type RestartMode = "from-scratch" | "continue";

export type LaunchChoice =
  | "recheck"
  | "disable"
  | "service-reversal"
  | "promote";
export type LaunchComparison = Readonly<{
  experiment: string;
  metric: string;
  windowStart: string;
  windowEnd: string;
  criteria: string;
}> &
  (
    | Readonly<{
        status: "ready";
        groups: readonly [LaunchProductReading, LaunchProductReading];
        difference: number;
        observedAt: string;
      }>
    | Readonly<{
        status: "unavailable";
        reason: "unavailable" | "invalid" | "stale";
      }>
  );
type LaunchProductReading = Readonly<{
  variant: string;
  value: number;
  sampleCount: number;
}>;
export type LaunchView = Readonly<{
  launch: string;
  stage:
    | "queued"
    | "starting"
    | "observing"
    | "held"
    | "awaiting-comparison"
    | "promoting"
    | "promoted"
    | "protecting"
    | "protected";
  area: string | null;
  service: string | null;
  environment: string | null;
  reason: string | null;
  exposedAt: string | null;
  nextCheckAt: string | null;
  windowEnd: string | null;
  pending: Readonly<{
    id: string;
    reason: string;
    actions: readonly LaunchChoice[];
  }> | null;
  canDecide: boolean;
  decisionPending: boolean;
  decisionRejection: string | null;
  comparison?: LaunchComparison | null;
  readings: readonly Readonly<{
    metric: string;
    variant: string | null;
    value: number | null;
    sampleCount: number | null;
    observedAt: string | null;
    problem: string | null;
  }>[];
  effects: readonly Readonly<{ effect: string; outcome: string }>[];
}>;

/** An execution run of the artifact, as reading one artifact gives it. */
export type ExecutionRunView = Readonly<{
  id: string;
  execution: Readonly<{ id: string; name: string; version: number }>;
  state: "going" | "finished" | "cancelled" | "stopped" | "resolved";
  kind: string | null;
  reason?: string | null;
  canResolve?: boolean;
  resolutionPending?: boolean;
  rolloutWait?: Readonly<{
    kind: "resource-check" | "external-merge";
    reason: string;
  }>;
  startedAt: string;
  endedAt: string | null;
  restart:
    | Readonly<{ canRestart: true }>
    | Readonly<{
        canRestart: false;
        reason: Readonly<{ code: string; message: string }>;
      }>;
}>;

export type Artifact = Readonly<{
  id: string;
  title?: string | null;
  createdBy: string;
  createdAt: string;
  /** Whether a person archived the artifact, who and when (specs/037-artifact-archive); absent reads as active. */
  archived?: boolean;
  archivedAt?: string | null;
  archivedBy?: string | null;
  /** The tags the artifact's flows gave it, sorted (specs/109-artifact-tags); absent reads as none. */
  tags?: readonly string[];
  /** Each flow that ran on the artifact, and whether one of its runs finished. */
  flows: readonly Readonly<{ id: string; name: string; finished: boolean }>[];
  flowRuns: readonly FlowRun[];
  /** Given when one artifact is read: every flow and whether it can start there now. */
  startable?: readonly StartOption[];
  /**
   * Given when one artifact is read: its execution runs, in the order they
   * started, and whether the caller may run each again now and why not
   * (specs/036-rerun-execution).
   */
  executionRuns?: readonly ExecutionRunView[];
  launches?: readonly LaunchView[];
}>;

/** A field of a version; `input` is the caller's own value of an input on an open version. */
export type Field = FlowField &
  Readonly<{
    value?: Json;
    input?: Json;
  }>;

export type FileEntry = Readonly<{ path: string; size: number }>;
export type GenerationFile = Readonly<{ id: string; name: string }>;

export type CommentAnchor = Readonly<{
  data: Readonly<Record<string, Json>>;
  file?: string;
}>;

export type Comment = Readonly<{
  id: string;
  field: string;
  person: string;
  text: string;
  at: string;
  anchor?: CommentAnchor;
}>;

export type ReactionKind = "approve" | "request-revision";

export type Reaction = Readonly<{
  person: string;
  reaction: ReactionKind;
  roles: readonly string[];
  counts: boolean;
  at: string;
  snapshot?: Json;
}>;

export type Action =
  | "save-input"
  | "comment"
  | "approve"
  | "request-revision"
  | "retry"
  | "reopen";

/**
 * The model and thinking a round's session ran on, and why it moved to the
 * workspace's fallback model when it did (specs/018-workspace-models); null
 * on a version no round wrote.
 */
export type Ran = Readonly<{
  model: string;
  thinking: string | null;
  fallback: string | null;
}>;

export type HistoryVersion = Readonly<{
  number: number;
  generationFiles?: readonly GenerationFile[] | null;
  ran: Ran | null;
  fields: readonly Field[];
  files: readonly FileEntry[];
  inputs: readonly Readonly<{ person: string; field: string; value: Json }>[];
  comments: readonly Comment[];
  reactions: readonly Reaction[];
}>;

export type Step = Readonly<{
  artifact: string;
  flowRun: string;
  selectionRevision?: number;
  consideredFiles?: readonly Readonly<{
    id: string;
    name: string;
    size: number;
  }>[];
  step: Readonly<{
    id: string;
    name: string;
    state: StepState;
    fields: readonly string[];
    skills: Readonly<{ start?: string; revision?: string }>;
  }>;
  current: Readonly<{
    number: number;
    generationFiles?: readonly GenerationFile[] | null;
    ran: Ran | null;
    fields: readonly Field[];
    files: readonly FileEntry[];
    comments: readonly Comment[];
    reactions: readonly Reaction[];
  }> | null;
  round: Readonly<{
    state: string;
    attempts: number;
    problems?: readonly string[];
    /** When Studio created the round (spec 012). */
    startedAt: string;
    /** The attempt running now, across the round's work items. */
    attempt: number;
    attemptLimit: number;
    /** The Runner that took the attempt, or null while none has. */
    runner: string | null;
  }> | null;
  rule: Readonly<{
    minPeople: number;
    roles: readonly string[];
    counted: readonly string[];
    missingRoles: readonly string[];
    met: boolean;
  }>;
  callerRoles?: readonly string[];
  history: readonly HistoryVersion[];
  content: Readonly<{
    number: number;
    generationFiles?: readonly GenerationFile[] | null;
    fields?: readonly Field[];
    files?: readonly FileEntry[];
    approvals: readonly Readonly<{
      person: string;
      roles: readonly string[];
      counts: boolean;
      snapshot: Json;
    }>[];
  }> | null;
  actions: readonly Action[];
  /** Only on a finished step of the artifact's newest flow run (specs/110-reopen-step). */
  reopen?: ReopenOption;
}>;

/** A refusal the API answered, or `unreachable` (status 0) when Studio did not answer. */
export type ApiRefusal = Readonly<{
  kind: "api-refusal";
  status: number;
  code: string;
  message: string;
  problems: readonly string[];
}>;

export const apiRefusal = (
  status: number,
  code: string,
  message: string,
  problems: readonly string[] = [],
): ApiRefusal => ({ kind: "api-refusal", status, code, message, problems });

export const unreachable = (message = "Studio does not answer"): ApiRefusal =>
  apiRefusal(0, "unreachable", message);

export const isApiRefusal = (value: unknown): value is ApiRefusal =>
  typeof value === "object" &&
  value !== null &&
  (value as { kind?: unknown }).kind === "api-refusal";

/** A refusal from an answer's status and body, whatever shape the body has. */
export function refusalOf(status: number, body: unknown): ApiRefusal {
  const error = (body as { error?: unknown } | null)?.error as
    | { code?: unknown; message?: unknown; problems?: unknown }
    | undefined;
  const code = typeof error?.code === "string" ? error.code : `http-${status}`;
  const message =
    typeof error?.message === "string" ? error.message : `HTTP ${status}`;
  const problems = Array.isArray(error?.problems)
    ? error.problems.filter((p): p is string => typeof p === "string")
    : [];
  return apiRefusal(status, code, message, problems);
}

/** What the updates stream says: it opened, it is still there, or the artifact changed. */
export type UpdateEvent = "open" | "alive" | "changed";

/** Which artifacts a versioned list holds by archive state (specs/053-studio-list-queries). */
export type ArchiveFilter = "active" | "archived" | "all";

/** The parameters of `GET /v1/artifacts`; only those given are sent. */
export type ListQuery = Readonly<{
  archive?: ArchiveFilter;
  flow?: string;
  /** Only with `flow`. */
  step?: string;
  needsMe?: boolean;
  /** Only artifacts with an unresolved stopped execution. */
  executionStopped?: boolean;
  /** A UTC ISO instant. */
  updatedSince?: string;
  limit?: number;
  cursor?: string;
}>;

/** One artifact as the versioned list answers it: no history, its current or latest flow run. */
export type ArtifactSummary = Readonly<{
  id: string;
  title: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  archived: boolean;
  archivedAt: string | null;
  archivedBy: string | null;
  /** The tags the artifact's flows gave it, sorted (specs/109-artifact-tags); absent reads as none. */
  tags?: readonly string[];
  /** The flow runs that finished on the artifact, in the order they finished; absent reads as none. */
  finishedFlowRuns?: readonly Readonly<{
    id: string;
    flow: Readonly<{ id: string; name: string; version: number }>;
    finishedAt: string;
  }>[];
  /** The artifact's unresolved stopped executions, when it has any. */
  stoppedExecutions?: readonly Readonly<{
    executionRun: string;
    kind: string;
    reason: string;
  }>[];
  pendingLaunches?: readonly Readonly<{
    launch: string;
    execution: string;
    reason: string;
  }>[];
  flowRun: Readonly<{
    id: string;
    flow: Readonly<{ id: string; name: string; version: number }>;
    /** The newest run, so never `superseded` in Studio's answer; the type allows what a flow run reads. */
    state: FlowRun["state"];
    step: Readonly<{
      id: string;
      name: string;
      state: StepState;
      version: number | null;
    }> | null;
  }> | null;
}>;

/** One page of the versioned list; only a null cursor means the end. */
export type ArtifactPage = Readonly<{
  artifacts: readonly ArtifactSummary[];
  nextCursor: string | null;
}>;

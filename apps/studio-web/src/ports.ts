// The web app's one port: Studio's public API (specs/008-studio-web/research.md R5).
import type {
  ApiRefusal,
  Artifact,
  ArtifactEvent,
  ArtifactPage,
  Catalog,
  CommentAnchor,
  Flows,
  Json,
  LaunchChoice,
  Library,
  ListQuery,
  ReactionKind,
  RestartMode,
  Session,
  Step,
  StepState,
  UpdateEvent,
} from "./domain/api.ts";

type Answer<T> = Promise<T | ApiRefusal>;

/** Every call answers its body or the refusal; `unreachable` when Studio did not answer. */
export type StudioApi = Readonly<{
  signIn: (username: string, password: string) => Answer<Session>;
  signOut: (token: string) => Answer<null>;
  catalog: (token: string) => Answer<Catalog>;
  flows: (token: string) => Answer<Flows>;
  startFlowRun: (
    token: string,
    flow: string,
    artifact: string | null,
  ) => Answer<Readonly<{ artifact: string; flowRun: string }>>;
  /** The active artifacts, or only the archived ones when `archived`. */
  artifacts: (token: string, archived?: boolean) => Answer<readonly Artifact[]>;
  /** One bounded page of artifact summaries (specs/053-studio-list-queries). */
  artifactList: (token: string, query: ListQuery) => Answer<ArtifactPage>;
  /**
   * The collection stream: `open` once it is ready, `alive` for each
   * keep-alive, `changed` after a change to any artifact; a refusal when it
   * could not open.
   */
  listUpdates: (
    token: string,
    signal: AbortSignal,
  ) => AsyncIterable<UpdateEvent | ApiRefusal>;
  /** Archives an artifact; refused while a flow run is going on it. */
  archiveArtifact: (token: string, artifact: string) => Answer<null>;
  /** Brings an archived artifact back to the active ones. */
  unarchiveArtifact: (token: string, artifact: string) => Answer<null>;
  renameArtifact: (
    token: string,
    artifact: string,
    title: string,
  ) => Answer<null>;
  artifact: (token: string, id: string) => Answer<Artifact>;
  library: (token: string, artifact: string) => Answer<Library>;
  attachFile: (
    token: string,
    artifact: string,
    file: File,
    operationId: string,
  ) => Answer<
    Readonly<{ id: string; considered: boolean; selectionRevision: number }>
  >;
  considerFile: (
    token: string,
    artifact: string,
    file: string,
    considered: boolean,
    operationId: string,
  ) => Answer<
    Readonly<{ id: string; considered: boolean; selectionRevision: number }>
  >;
  downloadFile: (token: string, artifact: string, file: string) => Answer<Blob>;
  artifactEvents: (
    token: string,
    artifact: string,
  ) => Answer<Readonly<{ events: readonly ArtifactEvent[]; position: string }>>;
  artifactEventStream: (
    token: string,
    artifact: string,
    after: string,
    signal: AbortSignal,
  ) => AsyncIterable<ArtifactEvent | ApiRefusal>;
  step: (token: string, flowRun: string, step: string) => Answer<Step>;
  versionFile: (
    token: string,
    flowRun: string,
    step: string,
    version: number,
    path: string,
  ) => Answer<string>;
  downloadVersionFile: (
    token: string,
    flowRun: string,
    step: string,
    version: number,
    path: string,
  ) => Answer<Blob>;
  saveInput: (
    token: string,
    flowRun: string,
    step: string,
    field: string,
    version: number,
    value: Json,
  ) => Answer<null>;
  comment: (
    token: string,
    flowRun: string,
    step: string,
    version: number,
    field: string,
    text: string,
    anchor?: CommentAnchor,
  ) => Answer<Readonly<{ id: string }>>;
  react: (
    token: string,
    flowRun: string,
    step: string,
    version: number,
    reaction: ReactionKind,
    selectionRevision?: number,
  ) => Answer<Readonly<{ state: StepState }>>;
  retry: (
    token: string,
    flowRun: string,
    step: string,
  ) => Answer<Readonly<{ state: StepState }>>;
  /**
   * Reopens a finished step of the artifact's newest flow run with a reason:
   * Studio supersedes that run and answers the new one, which starts again
   * from the step (specs/110-reopen-step).
   */
  reopenStep: (
    token: string,
    flowRun: string,
    step: string,
    reason: string,
  ) => Answer<Readonly<{ artifact: string; flowRun: string }>>;
  /**
   * Asks to run an execution run of the artifact again, with an optional
   * note; Studio records the request and the Orchestrator starts a new run
   * (specs/036-rerun-execution).
   */
  restartExecutionRun: (
    token: string,
    artifact: string,
    executionRun: string,
    mode: RestartMode,
    note: string | null,
  ) => Answer<Readonly<{ executionRun: string; mode: RestartMode }>>;
  resolveExecutionRun: (
    token: string,
    artifact: string,
    executionRun: string,
    note: string,
  ) => Answer<Readonly<{ executionRun: string }>>;
  decideLaunch: (
    token: string,
    artifact: string,
    launch: string,
    request: string,
    action: LaunchChoice,
    note: string,
  ) => Answer<Readonly<{ launch: string }>>;
  /**
   * The artifact's updates stream: `open` once it is connected, `alive` for
   * each keep-alive, `changed` after each change. It ends when the stream ends
   * or `signal` aborts; a refusal when it could not open.
   */
  updates: (
    token: string,
    artifact: string,
    signal: AbortSignal,
  ) => AsyncIterable<UpdateEvent | ApiRefusal>;
}>;

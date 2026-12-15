// Studio's artifacts as Studio stores them, and what the Artifacts view shows
// of them: each artifact's flows, steps and versions, its library against the
// limits Studio applies (docs/architecture/artifacts.md), the history of the
// library, and the mockups with the comments pinned to them.
import { mask } from "./mask.ts";
import { failed, ok, type Read } from "./rows.ts";

/** One artifact in the list, with what the list shows of its flow and library. */
export type ArtifactSummary = Readonly<{
  id: string;
  title: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string | null;
  archivedAt: string | null;
  archivedBy: string | null;
  selectionRevision: number;
  currentFlowRun: string | null;
  /** The newest flow run's flow name, state, current step name and state. */
  flowName: string | null;
  flowRunState: string | null;
  stepName: string | null;
  stepState: string | null;
  flowRuns: number;
  files: number;
  considered: number;
  libraryBytes: number;
  comments: number;
}>;

export type ArtifactsRead = Readonly<{
  total: number;
  archived: number;
  rows: readonly ArtifactSummary[];
}>;

export type FlowRunRow = Readonly<{
  id: string;
  ordinal: number;
  flow: unknown;
  state: string;
  currentStep: number;
  startedBy: string;
  startedAt: string;
  finishedAt: string | null;
}>;

export type StepStateRow = Readonly<{
  flowRun: string;
  stepIndex: number;
  state: string;
  currentVersion: number | null;
}>;

export type VersionRow = Readonly<{
  flowRun: string;
  stepIndex: number;
  number: number;
  round: string | null;
  recordedAt: string;
  ran: unknown;
}>;

export type VersionFileRow = Readonly<{
  flowRun: string;
  stepIndex: number;
  number: number;
  path: string;
  hash: string;
  size: number;
}>;

export type VersionFieldRow = Readonly<{
  flowRun: string;
  stepIndex: number;
  number: number;
  name: string;
  position: number;
  component: string;
  value: unknown;
}>;

export type CommentRow = Readonly<{
  seq: string;
  flowRun: string;
  stepIndex: number;
  number: number;
  field: string;
  person: string;
  text: string;
  createdAt: string;
  anchor: unknown;
}>;

export type ReactionRow = Readonly<{
  seq: string;
  flowRun: string;
  stepIndex: number;
  number: number;
  person: string;
  kind: string;
  roles: readonly string[];
  counts: boolean;
  selectionRevision: number;
  createdAt: string;
}>;

export type LibraryFileRow = Readonly<{
  id: string;
  hash: string;
  name: string;
  mediaType: string;
  size: number;
  considered: boolean;
}>;

export type FileActionRow = Readonly<{
  seq: string;
  file: string;
  /** The person who acted, or null for a file a round added. */
  person: string | null;
  round: string | null;
  action: string;
  createdAt: string;
  flowRun: string | null;
  stepIndex: number | null;
  version: number | null;
}>;

export type ArtifactRead = Readonly<{
  artifact: ArtifactSummary;
  flowRuns: readonly FlowRunRow[];
  steps: readonly StepStateRow[];
  versions: readonly VersionRow[];
  files: readonly VersionFileRow[];
  fields: readonly VersionFieldRow[];
  comments: readonly CommentRow[];
  reactions: readonly ReactionRow[];
  library: readonly LibraryFileRow[];
  actions: readonly FileActionRow[];
}>;

/** Studio's library limits, as docs/architecture/artifacts.md states them. */
export const libraryLimits = {
  fileBytes: 10_000_000,
  considered: 20,
  totalBytes: 100_000_000,
} as const;

export const artifactListLimit = 200;
/** The most comments, reactions and library actions one artifact read returns. */
export const artifactDetailLimit = 500;

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** An artifact id from a request, or a problem for one no artifact can have. */
export function artifactIdOf(id: string | null): Read<string> {
  const text = (id ?? "").trim().toLowerCase();
  return uuidPattern.test(text)
    ? ok(text)
    : failed({
        kind: "error",
        code: null,
        message: "not an artifact id: a UUID",
      });
}

/**
 * The read with every stored text masked, at any depth: a field's value also
 * by the field's name, and a version file's path the same way as the mockup
 * field that names it, so the two still match.
 */
export const maskedArtifact = (read: ArtifactRead): ArtifactRead =>
  mask({
    ...read,
    fields: read.fields.map((f) => ({ ...f, value: mask(f.value, f.name) })),
  }) as ArtifactRead;

export const maskedSummary = (row: ArtifactSummary): ArtifactSummary =>
  mask(row) as ArtifactSummary;

/* ---------- the library ---------- */

export type LibraryFileView = LibraryFileRow &
  Readonly<{
    /** Who brought the file in: a person who attached it or a round that added it. */
    origin: FileActionRow | null;
    /** The newest action on the file. */
    last: FileActionRow | null;
    tooLarge: boolean;
  }>;

export type LibraryView = Readonly<{
  files: readonly LibraryFileView[];
  considered: number;
  disregarded: number;
  bytes: number;
  consideredLimit: number;
  bytesLimit: number;
  fileBytesLimit: number;
  /** Fractions of each limit used, from 0, above 1 when Studio's rules were broken. */
  consideredShare: number;
  bytesShare: number;
  history: readonly FileActionRow[];
}>;

/**
 * The library against Studio's limits: considered files first, then
 * disregarded, each by name, with the action that brought it in and its
 * newest action; the history newest first.
 */
export function libraryView(
  files: readonly LibraryFileRow[],
  actions: readonly FileActionRow[],
): LibraryView {
  const ordered = actions.toSorted((a, b) =>
    Number(BigInt(a.seq) - BigInt(b.seq)),
  );
  const views = files
    .map(
      (file): LibraryFileView => ({
        ...file,
        origin:
          ordered.find(
            (action) =>
              action.file === file.id &&
              (action.action === "attached" || action.action === "added"),
          ) ?? null,
        last: ordered.findLast((action) => action.file === file.id) ?? null,
        tooLarge: file.size > libraryLimits.fileBytes,
      }),
    )
    .toSorted(
      (a, b) =>
        Number(b.considered) - Number(a.considered) ||
        (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    );
  const considered = files.filter((file) => file.considered).length;
  const bytes = files.reduce((sum, file) => sum + file.size, 0);
  return {
    files: views,
    considered,
    disregarded: files.length - considered,
    bytes,
    consideredLimit: libraryLimits.considered,
    bytesLimit: libraryLimits.totalBytes,
    fileBytesLimit: libraryLimits.fileBytes,
    consideredShare: considered / libraryLimits.considered,
    bytesShare: bytes / libraryLimits.totalBytes,
    history: ordered.toReversed(),
  };
}

/* ---------- flows, steps and versions ---------- */

export type StepView = Readonly<{
  index: number;
  id: string;
  name: string;
  state: string | null;
  currentVersion: number | null;
  versions: readonly VersionView[];
}>;

export type VersionView = Readonly<{
  number: number;
  recordedAt: string;
  model: string | null;
  fallback: string | null;
  byRound: boolean;
  files: readonly VersionFileRow[];
  fields: readonly VersionFieldRow[];
  comments: number;
  /** The artifact's comments were cut at the newest `artifactDetailLimit`, so the count is a minimum. */
  commentsAtLeast: boolean;
  approvals: readonly ReactionRow[];
  revisions: readonly ReactionRow[];
}>;

export type FlowRunView = Readonly<{
  id: string;
  ordinal: number;
  flowId: string;
  flowName: string;
  state: string;
  currentStep: number;
  startedBy: string;
  startedAt: string;
  finishedAt: string | null;
  steps: readonly StepView[];
}>;

const record = (value: unknown): Readonly<Record<string, unknown>> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const text = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value : null;

/** A name as a label from an id: dashes and underscores as spaces, first letter capitalised. */
const labelOf = (id: string) => {
  const words = id.replace(/[-_.]+/g, " ").trim();
  return words === "" ? id : words[0]?.toUpperCase() + words.slice(1);
};

/** Each flow run with its steps, named from the flow it froze, and their versions. */
export function flowRunsView(read: ArtifactRead): readonly FlowRunView[] {
  return read.flowRuns
    .toSorted((a, b) => b.ordinal - a.ordinal)
    .map((run): FlowRunView => {
      const flow = record(run.flow);
      const declared = Array.isArray(flow.steps) ? flow.steps : [];
      const stored = read.steps.filter((step) => step.flowRun === run.id);
      const count = Math.max(
        declared.length,
        ...stored.map((step) => step.stepIndex + 1),
        0,
      );
      const flowId = text(flow.id) ?? "flow";
      return {
        id: run.id,
        ordinal: run.ordinal,
        flowId,
        flowName: text(flow.name) ?? labelOf(flowId),
        state: run.state,
        currentStep: run.currentStep,
        startedBy: run.startedBy,
        startedAt: run.startedAt,
        finishedAt: run.finishedAt,
        steps: Array.from({ length: count }, (_, index): StepView => {
          const step = record(declared[index]);
          const id = text(step.id) ?? `step ${index + 1}`;
          const state = stored.find((s) => s.stepIndex === index);
          const at = (row: { flowRun: string; stepIndex: number }) =>
            row.flowRun === run.id && row.stepIndex === index;
          return {
            index,
            id,
            name: text(step.name) ?? labelOf(id),
            state: state?.state ?? null,
            currentVersion: state?.currentVersion ?? null,
            versions: read.versions
              .filter(at)
              .toSorted((a, b) => b.number - a.number)
              .map((version): VersionView => {
                const of = (row: {
                  flowRun: string;
                  stepIndex: number;
                  number: number;
                }) => at(row) && row.number === version.number;
                const ran = record(version.ran);
                const reactions = read.reactions.filter(of);
                return {
                  number: version.number,
                  recordedAt: version.recordedAt,
                  model: text(ran.model),
                  fallback: text(ran.fallback),
                  byRound: version.round !== null,
                  files: read.files
                    .filter(of)
                    .toSorted((a, b) => (a.path < b.path ? -1 : 1)),
                  fields: read.fields
                    .filter(of)
                    .toSorted((a, b) => a.position - b.position),
                  comments: read.comments.filter(of).length,
                  commentsAtLeast: read.comments.length >= artifactDetailLimit,
                  approvals: reactions.filter((r) => r.kind === "approve"),
                  revisions: reactions.filter(
                    (r) => r.kind === "request-revision",
                  ),
                };
              }),
          };
        }),
      };
    });
}

/* ---------- mockups and comments ---------- */

export type Pin = Readonly<{
  comment: CommentRow;
  /** Where on the mockup, as fractions of its width and height, or null when the anchor does not say. */
  x: number | null;
  y: number | null;
}>;

export type MockupView = Readonly<{
  flowRun: string;
  stepIndex: number;
  number: number;
  field: string;
  path: string;
  /** The version file the field names, or null when the version has none at that path. */
  file: VersionFileRow | null;
  pins: readonly Pin[];
  /** Comments on the field that are not pinned to this file. */
  loose: readonly CommentRow[];
}>;

const fraction = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(Math.max(value, 0), 1)
    : null;

/**
 * Every mockup field of every version, with the comments pinned to its file:
 * a comment on that version whose anchor names the file, at the fractions its
 * anchor's data gives.
 */
export function mockupsOf(read: ArtifactRead): readonly MockupView[] {
  return read.fields
    .filter(
      (field) =>
        field.component === "mockup" && typeof field.value === "string",
    )
    .map((field): MockupView => {
      const path = field.value as string;
      const of = (row: {
        flowRun: string;
        stepIndex: number;
        number: number;
      }) =>
        row.flowRun === field.flowRun &&
        row.stepIndex === field.stepIndex &&
        row.number === field.number;
      const comments = read.comments
        .filter(of)
        .toSorted((a, b) => Number(BigInt(a.seq) - BigInt(b.seq)));
      const pinned = comments.filter(
        (comment) => record(comment.anchor).file === path,
      );
      return {
        flowRun: field.flowRun,
        stepIndex: field.stepIndex,
        number: field.number,
        field: field.name,
        path,
        file: read.files.find((file) => of(file) && file.path === path) ?? null,
        pins: pinned.map((comment) => {
          const data = record(record(comment.anchor).data);
          return { comment, x: fraction(data.x), y: fraction(data.y) };
        }),
        loose: comments.filter(
          (comment) =>
            comment.field === field.name && !pinned.includes(comment),
        ),
      };
    })
    .toSorted(
      (a, b) =>
        ordinalOf(b.flowRun) - ordinalOf(a.flowRun) ||
        a.stepIndex - b.stepIndex ||
        b.number - a.number,
    );
  function ordinalOf(flowRun: string) {
    return read.flowRuns.find((run) => run.id === flowRun)?.ordinal ?? 0;
  }
}

/**
 * A mockup's stored HTML as the preview frame's document: a policy that
 * allows inline styles and data images only, and no refresh, which a policy
 * cannot stop and would load another page into the frame.
 */
export const previewDocument = (html: string): string =>
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'">${html.replace(/<meta\b[^>]*http-equiv\s*=\s*["']?\s*refresh[^>]*>/gi, "")}`;

/* ---------- the list ---------- */

export type ArtifactFilter = Readonly<{
  show: "active" | "archived" | "all";
  query: string;
}>;

export const allArtifacts: ArtifactFilter = { show: "active", query: "" };

const plain = (value: string) =>
  value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Whether an artifact passes the list's filter: archived or not, and words in its title, id, flow or people. */
export function artifactMatches(
  row: ArtifactSummary,
  filter: ArtifactFilter,
): boolean {
  if (filter.show === "active" && row.archivedAt !== null) return false;
  if (filter.show === "archived" && row.archivedAt === null) return false;
  const query = plain(filter.query.trim());
  if (query === "") return true;
  return [row.title ?? "", row.id, row.flowName ?? "", row.createdBy]
    .map(plain)
    .some((field) => field.includes(query));
}

// What a step's page shows and offers, decided from Studio's answer, the
// flow run it belongs to, the person and their drafts. The buttons follow the
// `actions` Studio returns; the page only explains what is missing, and
// Studio checks every action again when it arrives.
import type {
  Comment,
  FileEntry,
  FlowRun,
  HistoryVersion,
  Json,
  Ran,
  ReactionKind,
  Step,
} from "./api.ts";
import { stateLabel, stateTone, type Tone } from "./artifacts.ts";
import {
  currentValue,
  type Drafts,
  draftsOf,
  type FieldView,
  fieldView,
  invalidInputs,
  isUnsaved,
  missingInputs,
} from "./fields.ts";

/** The most attempts a round has before it fails (docs/architecture/studio.md). */
export const roundAttempts = 3;

export type Banner =
  | Readonly<{ kind: "waiting"; text: string }>
  | Readonly<{
      kind: "writing";
      text: string;
      /** When the round started, to show how long it has run. */
      startedAt: string | null;
      /** Which Runner took the round, or that it waits for one. */
      runner: string;
      /** From the second attempt, that it is trying again; null before. */
      retry: string | null;
    }>
  | Readonly<{
      kind: "failed";
      text: string;
      problems: readonly string[];
      retry: boolean;
    }>
  | Readonly<{ kind: "finished"; text: string }>;

export type ButtonState = Readonly<{
  enabled: boolean;
  label: string;
  note: string | null;
}>;

/**
 * What the person's reaction did and what the rule still waits for, on an
 * open or writing step with a version shown (specs/011-reaction-feedback).
 */
export type Feedback = Readonly<{
  /** The person's current reaction on the shown version, or null. */
  mine: string | null;
  /** What the rule waits for, or that AI writes the next version. */
  status: string;
}>;

export type ReactionRow = Readonly<{
  person: string;
  reaction: ReactionKind;
  label: string;
  roles: readonly string[];
  counts: boolean;
  mine: boolean;
  at: string;
}>;

export type RuleView = Readonly<{
  counted: number;
  minPeople: number;
  roles: readonly Readonly<{ role: string; met: boolean }>[];
  met: boolean;
}>;

export type HistoryRow = Readonly<{
  number: number;
  /** Which model and thinking wrote the version, or null when no round wrote it. */
  writtenBy: string | null;
  comments: number;
  reactions: number;
  approved: boolean;
}>;

export type StepPage = Readonly<{
  title: string;
  flowName: string | null;
  position: Readonly<{ index: number; total: number }> | null;
  tag: Readonly<{ label: string; tone: Tone }>;
  banner: Banner | null;
  /** The version the fields belong to: the current one, or the approved one of a finished step. */
  version: number | null;
  /** Which model and thinking wrote that version, or null when no round wrote it. */
  writtenBy: string | null;
  fields: readonly FieldView[];
  files: readonly FileEntry[];
  comments: Readonly<Record<string, readonly Comment[]>>;
  canComment: boolean;
  canEdit: boolean;
  approve: ButtonState | null;
  approveNote: string | null;
  requestRevision: ButtonState | null;
  feedback: Feedback | null;
  rule: RuleView;
  reactions: readonly ReactionRow[];
  approvals: readonly ReactionRow[];
  /** On a finished step, what each approver had in each input, by field. */
  approvedInputs: Readonly<
    Record<string, readonly Readonly<{ person: string; value: Json }>[]>
  >;
  history: readonly HistoryRow[];
}>;

const fallbackLabels: Readonly<Record<string, string>> = {
  "credential-refused": "credential refused",
  "usage-limit": "usage limit",
  "rate-limit": "rate limit",
  "provider-unavailable": "provider unavailable",
};

/**
 * Which model wrote a version: "Written by provider/model · thinking low",
 * and, when the session moved to the workspace's fallback model, why, as
 * "on the fallback model: usage limit"; null when no round wrote it.
 */
export function writtenBy(ran: Ran | null | undefined): string | null {
  if (ran === null || ran === undefined) return null;
  const reason =
    ran.fallback === null
      ? null
      : (fallbackLabels[ran.fallback] ?? ran.fallback.replaceAll("-", " "));
  return [
    `Written by ${ran.model}`,
    ran.thinking === null ? null : `thinking ${ran.thinking}`,
    reason === null ? null : `on the fallback model: ${reason}`,
  ]
    .filter((part) => part !== null)
    .join(" · ");
}

const reactionLabel = (kind: ReactionKind): string =>
  kind === "approve" ? "Approved" : "Requested a revision";

const byField = (
  comments: readonly Comment[],
): Readonly<Record<string, readonly Comment[]>> =>
  Object.fromEntries(
    [...new Set(comments.map((c) => c.field))].map((field) => [
      field,
      comments.filter((c) => c.field === field),
    ]),
  );

/** Read-only fields first, then inputs, each group in the version's order. */
const ordered = (fields: readonly FieldView[]): readonly FieldView[] => [
  ...fields.filter((f) => f.readOnly),
  ...fields.filter((f) => !f.readOnly),
];

/**
 * How long a round has run, from its start to `nowMs`, never below zero when
 * the browser's clock is behind Studio's (spec 012, FR-007).
 */
export function runningFor(startedAt: string | null, nowMs: number): string {
  const start = startedAt === null ? Number.NaN : Date.parse(startedAt);
  if (Number.isNaN(start)) return "Running.";
  const seconds = Math.max(0, Math.floor((nowMs - start) / 1000));
  const minutes = Math.floor(seconds / 60);
  return minutes === 0
    ? `Running for ${seconds} s.`
    : `Running for ${minutes} min ${seconds % 60} s.`;
}

/** The number of the version a round writes now. */
const nextNumber = (step: Step): number =>
  Math.max(
    step.current?.number ?? 0,
    ...step.history.map((h) => h.number),
    step.content?.number ?? 0,
  ) + 1;

export type WritingBanner = Extract<Banner, { kind: "writing" }>;

/**
 * What a writing step says about its round: the version AI writes, since
 * when, which Runner took it and, from the second attempt, that it is trying
 * again (spec 012, FR-007); null when the step is not writing. The step
 * screen and the artifact's journey both show it.
 */
export function writingBanner(step: Step): WritingBanner | null {
  if (step.step.state !== "writing") return null;
  const round = step.round;
  const attempt = round?.attempt ?? 1;
  const limit = round?.attemptLimit ?? roundAttempts;
  return {
    kind: "writing",
    text: `AI is writing version ${nextNumber(step)}. The page shows it when it arrives.`,
    startedAt: round?.startedAt ?? null,
    runner:
      round?.runner === null || round?.runner === undefined
        ? "Waiting for a Runner to take it."
        : `Runner ${round.runner} took it.`,
    retry:
      attempt > 1
        ? `Trying again: attempt ${Math.min(attempt, limit)} of ${limit}.`
        : null,
  };
}

function bannerOf(step: Step): Banner | null {
  const next = nextNumber(step);
  switch (step.step.state) {
    case "waiting":
      return {
        kind: "waiting",
        text: "This step waits for the previous one to finish.",
      };
    case "writing":
      return writingBanner(step);
    case "failed":
      return {
        kind: "failed",
        text: `AI could not write version ${next} in ${roundAttempts} attempts.`,
        problems: step.round?.problems ?? [],
        retry: step.actions.includes("retry"),
      };
    case "finished":
      return {
        kind: "finished",
        text: `Finished with version ${step.content?.number ?? "?"}.`,
      };
    case "open":
      return null;
  }
}

const buttonLabels: Readonly<
  Record<
    ReactionKind,
    Readonly<{ first: string; done: string; again: string; instead: string }>
  >
> = {
  approve: {
    first: "Approve",
    done: "Approved",
    again: "Approve with your changes",
    instead: "Approve instead",
  },
  "request-revision": {
    first: "Request revision",
    done: "Revision requested",
    again: "Request revision with your changes",
    instead: "Request a revision instead",
  },
};

/**
 * A reaction button on an open step: what the person saved or typed decides
 * it, since Studio lists the reactions in `actions` only once the inputs are
 * saved, and the page saves them before reacting. The person's current
 * reaction cannot be repeated unless their inputs changed since, when Studio
 * records it again with them; the other reaction changes it.
 */
function buttonState(
  kind: ReactionKind,
  mine: Readonly<{ kind: ReactionKind; changed: boolean }> | null,
  missing: readonly string[],
  invalid: readonly string[],
  sending = false,
): ButtonState {
  const labels = sending
    ? {
        first: "Send for review",
        done: "Sent for review",
        again: "Send updated answers",
        instead: "Send for review",
      }
    : buttonLabels[kind];
  const label =
    mine === null
      ? labels.first
      : mine.kind !== kind
        ? labels.instead
        : mine.changed
          ? labels.again
          : labels.done;
  if (label === labels.done) return { enabled: false, label, note: null };
  if (invalid.length > 0)
    return {
      enabled: false,
      label,
      note: `Not a number: ${invalid.join(", ")}.`,
    };
  if (missing.length > 0)
    return {
      enabled: false,
      label,
      note: `Fill ${missing.join(", ")} before you react.`,
    };
  return { enabled: true, label, note: null };
}

/** Empty as Studio's snapshot leaves it out: absent, null, empty text or an empty list. */
const snapshotValue = (value: Json | undefined): Json | undefined =>
  value === undefined ||
  value === null ||
  value === "" ||
  (Array.isArray(value) && value.length === 0)
    ? undefined
    : value;

/** A value as JSON with object keys sorted, to compare two values. */
const canonical = (value: Json | undefined): string =>
  JSON.stringify(value, (_, v: unknown) =>
    typeof v === "object" && v !== null && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v).toSorted(([a], [b]) => a.localeCompare(b)),
        )
      : v,
  ) ?? "undefined";

/** Whether the person's inputs now, typed or saved, differ from what their reaction recorded. */
function changedSince(
  snapshot: Json | undefined,
  fields: readonly FieldView[],
  drafts: Drafts,
): boolean {
  const recorded =
    typeof snapshot === "object" &&
    snapshot !== null &&
    !Array.isArray(snapshot)
      ? (snapshot as Readonly<Record<string, Json>>)
      : {};
  return fields
    .filter((f) => !f.readOnly)
    .some(
      (f) =>
        canonical(snapshotValue(currentValue(f, drafts))) !==
        canonical(snapshotValue(recorded[f.name])),
    );
}

const listed = (items: readonly string[]): string =>
  items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/** What the rule still waits for, by number of people and roles by name. */
function waitingFor(rule: Step["rule"]): string {
  const people = Math.max(0, rule.minPeople - rule.counted.length);
  const parts = [
    ...(people > 0
      ? [`${people} more ${people === 1 ? "person" : "people"}`]
      : []),
    ...(rule.missingRoles.length === 0
      ? []
      : [
          `the ${rule.missingRoles.length === 1 ? "role" : "roles"} ${listed(rule.missingRoles)}`,
        ]),
  ];
  return parts.length === 0
    ? "Nothing is missing."
    : `Still missing: ${listed(parts)}.`;
}

function feedbackOf(step: Step, me: string): Feedback | null {
  const current = step.current;
  const state = step.step.state;
  if (current === null || (state !== "open" && state !== "writing"))
    return null;
  const own = current.reactions.find((r) => r.person === me);
  const mine =
    own === undefined
      ? null
      : `${
          own.reaction === "approve"
            ? `You approved version ${current.number}`
            : current.fields.some((f) => !f.readOnly)
              ? `You sent answers for review on version ${current.number}`
              : `You requested a revision on version ${current.number}`
        }. ${
          own.counts
            ? "It is recorded and counts toward the rule."
            : "It is recorded but does not count toward the rule: you hold none of its roles."
        }`;
  return {
    mine,
    status:
      state === "writing"
        ? `The rule is met with a revision request: AI is writing version ${nextNumber(step)}.`
        : waitingFor(step.rule),
  };
}

export type ApproveGate = Readonly<{ shown: boolean; note: string | null }>;

export function approveGate(step: Step, me: string): ApproveGate {
  const held = step.callerRoles;
  if (held === undefined) return { shown: true, note: null };
  const current = step.current;
  if (
    current?.reactions.some((r) => r.person === me && r.reaction === "approve")
  )
    return { shown: false, note: `You approved version ${current.number}` };
  const roles = step.rule.roles;
  if (roles.length > 0 && !roles.some((role) => held.includes(role)))
    return {
      shown: false,
      note: `You cannot approve this step: it needs one of the roles ${roles.join(", ")}.`,
    };
  return { shown: true, note: null };
}

export function stepPage(
  step: Step,
  run: FlowRun | null,
  me: string,
  known: readonly string[],
  drafts: Drafts,
): StepPage {
  const index = run?.steps.findIndex((s) => s.id === step.step.id) ?? -1;
  const finished = step.step.state === "finished";
  const shownFields =
    (finished ? step.content?.fields : step.current?.fields) ?? [];
  const fields = ordered(
    shownFields.map((f) => fieldView(f, step.step.fields, known)),
  );
  const version = finished
    ? (step.content?.number ?? null)
    : (step.current?.number ?? null);
  const mine = draftsOf(drafts, version);
  const open = step.step.state === "open";
  const missing = missingInputs(fields, mine);
  const invalid = invalidInputs(fields, mine);
  const hasInputs = fields.some((f) => !f.readOnly);
  const ownReaction = step.current?.reactions.find((r) => r.person === me);
  const own =
    ownReaction === undefined
      ? null
      : {
          kind: ownReaction.reaction,
          changed: changedSince(ownReaction.snapshot, fields, mine),
        };
  const gate = approveGate(step, me);
  const approvable = open && step.actions.includes("approve");
  const reaction = (r: Step["history"][number]["reactions"][number]) => ({
    person: r.person,
    reaction: r.reaction,
    label:
      hasInputs && r.reaction === "request-revision"
        ? "Sent for review"
        : reactionLabel(r.reaction),
    roles: r.roles,
    counts: r.counts,
    mine: r.person === me,
    at: r.at,
  });
  return {
    title: step.step.name,
    flowName: run?.flow.name ?? null,
    position:
      run !== null && index >= 0
        ? { index: index + 1, total: run.steps.length }
        : null,
    tag: {
      label:
        version === null
          ? stateLabel[step.step.state]
          : `v${version} · ${stateLabel[step.step.state]}`,
      tone: stateTone[step.step.state],
    },
    banner: bannerOf(step),
    version,
    writtenBy: writtenBy(
      finished
        ? step.history.find((h) => h.number === step.content?.number)?.ran
        : step.current?.ran,
    ),
    fields,
    files:
      (finished ? step.content?.files : step.current?.files) ??
      ([] as readonly FileEntry[]),
    comments: byField(
      (finished
        ? step.history.find((h) => h.number === step.content?.number)?.comments
        : step.current?.comments) ?? [],
    ),
    canComment: step.actions.includes("comment"),
    canEdit: step.actions.includes("save-input"),
    approve:
      approvable && gate.shown
        ? buttonState("approve", own, missing, invalid)
        : null,
    approveNote: approvable ? gate.note : null,
    requestRevision:
      open && step.step.skills.revision !== undefined
        ? buttonState("request-revision", own, missing, invalid, hasInputs)
        : null,
    feedback: (() => {
      const feedback = feedbackOf(step, me);
      return feedback !== null && open && missing.length > 0
        ? {
            ...feedback,
            status: `${feedback.status === "Nothing is missing." ? "" : `${feedback.status} `}Fill ${missing.join(", ")} before sending for review.`,
          }
        : feedback;
    })(),
    rule: {
      counted: step.rule.counted.length,
      minPeople: step.rule.minPeople,
      roles: step.rule.roles.map((role) => ({
        role,
        met: !step.rule.missingRoles.includes(role),
      })),
      met: step.rule.met,
    },
    reactions: (step.current?.reactions ?? []).map(reaction),
    approvals: (step.content?.approvals ?? []).map((a) => ({
      person: a.person,
      reaction: "approve" as const,
      label: reactionLabel("approve"),
      roles: a.roles,
      counts: a.counts,
      mine: a.person === me,
      at: "",
    })),
    approvedInputs: Object.fromEntries(
      fields
        .filter((f) => !f.readOnly)
        .map((f) => [
          f.name,
          (step.content?.approvals ?? []).flatMap((a) => {
            const value =
              typeof a.snapshot === "object" &&
              a.snapshot !== null &&
              !Array.isArray(a.snapshot)
                ? (a.snapshot as Readonly<Record<string, Json>>)[f.name]
                : undefined;
            return value === undefined ? [] : [{ person: a.person, value }];
          }),
        ]),
    ),
    history: step.history.map((h) => ({
      number: h.number,
      writtenBy: writtenBy(h.ran),
      comments: h.comments.length,
      reactions: h.reactions.length,
      approved: finished && step.content?.number === h.number,
    })),
  };
}

export type ReactionPlan = Readonly<{
  saves: readonly Readonly<{ field: string; value: Json }>[];
  react: ReactionKind;
  version: number;
}>;

export type PlanRefused = Readonly<{
  kind: "plan-refused";
  text: string;
}>;

export const isPlanRefused = (v: unknown): v is PlanRefused =>
  typeof v === "object" &&
  v !== null &&
  (v as { kind?: unknown }).kind === "plan-refused";

/**
 * What a reaction takes: first saving every input the person changed on the
 * shown version and not yet saved, in the page's order, then the reaction.
 * A draft typed on another version is left out; an invalid one refuses.
 */
export function reactionPlan(
  page: StepPage,
  drafts: Drafts,
  react: ReactionKind,
): ReactionPlan | PlanRefused {
  if (page.version === null)
    return { kind: "plan-refused", text: "There is no version to react to." };
  const mine = draftsOf(drafts, page.version);
  const invalid = invalidInputs(page.fields, mine);
  if (invalid.length > 0)
    return {
      kind: "plan-refused",
      text: `Not a number: ${invalid.join(", ")}.`,
    };
  return {
    saves: page.fields
      .filter((f) => !f.readOnly && isUnsaved(mine[f.name], f.value))
      .map((f) => ({ field: f.name, value: mine[f.name]?.value ?? null })),
    react,
    version: page.version,
  };
}

export function leavingSaves(
  page: StepPage,
  drafts: Drafts,
): ReactionPlan["saves"] {
  const version = page.version;
  if (version === null || !page.canEdit) return [];
  const mine = draftsOf(drafts, version);
  return page.fields.flatMap((f) => {
    const draft = mine[f.name];
    return !f.readOnly &&
      draft !== undefined &&
      draft.problem === null &&
      isUnsaved(draft, f.value)
      ? [{ field: f.name, value: draft.value }]
      : [];
  });
}

export type VersionPage = Readonly<{
  number: number;
  generationFiles: HistoryVersion["generationFiles"];
  /** Which model and thinking wrote the version, or null when no round wrote it. */
  writtenBy: string | null;
  fields: readonly Readonly<{
    view: FieldView;
    inputs: readonly Readonly<{ person: string; value: Json }>[];
  }>[];
  files: readonly FileEntry[];
  comments: Readonly<Record<string, readonly Comment[]>>;
  reactions: readonly ReactionRow[];
}>;

/** An earlier version of the step, read only, with everyone's inputs. */
export function versionPage(
  step: Step,
  number: number,
  known: readonly string[],
  me: string,
): VersionPage | null {
  const version: HistoryVersion | undefined = step.history.find(
    (h) => h.number === number,
  );
  if (version === undefined) return null;
  const views = ordered(
    version.fields.map((f) => fieldView(f, step.step.fields, known)),
  );
  return {
    number,
    generationFiles: version.generationFiles,
    writtenBy: writtenBy(version.ran),
    fields: views.map((view) => ({
      view,
      inputs: view.readOnly
        ? []
        : version.inputs
            .filter((i) => i.field === view.name)
            .map((i) => ({ person: i.person, value: i.value })),
    })),
    files: version.files,
    comments: byField(version.comments),
    reactions: version.reactions.map((r) => ({
      person: r.person,
      reaction: r.reaction,
      label: reactionLabel(r.reaction),
      roles: r.roles,
      counts: r.counts,
      mine: r.person === me,
      at: r.at,
    })),
  };
}

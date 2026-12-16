// The cycle the navigation file names, decided from what Studio answers: the
// stage of an artifact, the counts, the boards, an artifact's journey and next
// action, the open steps a person can act on, titles and the thin-spec meter.
// Nothing here knows a flow, a step or a field by name.
import type {
  Artifact,
  ArtifactEvent,
  Catalog,
  ExecutionRunView,
  Flow,
  FlowRun,
  Flows,
  Json,
  ReactionKind,
  Step,
  StepState,
} from "./api.ts";
import {
  executionProgress,
  executionStateEvent,
  rolloutWait,
} from "./artifact-events.ts";
import { artifactName, currentStep } from "./artifacts.ts";
import { restartPending } from "./executions.ts";
import { isFilled, valueText } from "./fields.ts";
import {
  type Navigation,
  type PathRule,
  type Section,
  type Stage,
  type StartButton,
  stageFlows,
  stageOfFlow,
} from "./navigation.ts";

const flowName = (flows: Flows, id: string): string =>
  flows.flows.find((f) => f.id === id)?.name ?? id;

const isExecutionRule = (rule: PathRule): boolean =>
  Boolean(rule.executionStep) ||
  [rule.started, rule.finished].some(
    (type) =>
      type?.startsWith("execution-") ||
      type?.startsWith("pull-request.") ||
      type === "run.pull-request-ready",
  );

export type PillTone = "green" | "blue" | "grey" | "red";

export type Pill = Readonly<{
  label: string;
  state: string;
  tone: PillTone;
  current: boolean;
  description: string;
}>;

const stateWords: Readonly<Record<string, string>> = {
  done: "done",
  current: "in progress",
  blocked: "blocked",
  waiting: "not reached yet",
  unknown: "unknown",
};

export function stagePills(
  path: readonly string[],
  progress: readonly Readonly<{ label: string; state: string }>[],
): readonly Pill[] {
  const states = path.map(
    (label) =>
      progress.find((entry) => entry.label === label)?.state ?? "unknown",
  );
  const current = states.lastIndexOf("current");
  return path.map((label, index) => {
    const state = states[index] ?? "unknown";
    const isCurrent = index === current;
    const tone: PillTone =
      state === "done"
        ? "green"
        : isCurrent
          ? "blue"
          : state === "blocked"
            ? "red"
            : "grey";
    return {
      label,
      state,
      tone,
      current: isCurrent,
      description: `${label}: ${isCurrent ? "current stage" : (stateWords[state] ?? state)}`,
    };
  });
}

export function pathProgress(
  rules: readonly PathRule[],
  artifact: Artifact | null,
  events: readonly ArtifactEvent[] | null,
) {
  const latestExecution = events?.findLast(
    (event) =>
      event.type === "execution-run.started" &&
      typeof event.executionRun === "string",
  )?.executionRun;
  const pending = events !== null && restartPending(events);
  return rules.map((rule) => {
    if (pending && isExecutionRule(rule))
      return {
        label: rule.label,
        state: rule.started === "execution-run.started" ? "current" : "waiting",
      };
    const run = artifact?.flowRuns
      .filter((item) => item.flow.id === rule.flow)
      .toSorted((a, b) => b.ordinal - a.ordinal)[0];
    const step = run?.steps.find((item) => item.id === rule.step);
    const executionRule = isExecutionRule(rule);
    const relevant = executionRule
      ? latestExecution === undefined
        ? null
        : events?.filter((event) => event.executionRun === latestExecution)
      : events;
    const last = relevant?.findLast((event) =>
      rule.executionStep
        ? ((event.type === "execution-step.started" ||
            event.type === "execution-step.ended") &&
            event.step === rule.executionStep) ||
          (event.type === "execution-step.sent-back" &&
            event.from === rule.executionStep)
        : event.type === rule.started || event.type === rule.finished,
    );
    const ending = executionRule
      ? relevant?.findLast(executionStateEvent)
      : undefined;
    const stopped =
      ending?.type === "execution-run.cancelled" ||
      ending?.type === "execution-run.stopped" ||
      rolloutWait(ending) !== null
        ? ending
        : null;
    const sentBackAfter =
      rule.executionStep &&
      last &&
      relevant
        ?.slice(relevant.indexOf(last) + 1)
        .some((event) => event.type === "execution-step.sent-back");
    const state = step
      ? step.state === "failed"
        ? "blocked"
        : step.state === "finished"
          ? "done"
          : step.state === "waiting"
            ? "waiting"
            : "current"
      : !rule.started && !rule.finished && !rule.executionStep
        ? "unknown"
        : relevant == null
          ? "unknown"
          : stopped &&
              (last === undefined ||
                (rule.executionStep
                  ? last.type !== "execution-step.ended" ||
                    last.outcome !== "done"
                  : last.type !== rule.finished)) &&
              (last === undefined ||
                relevant.indexOf(stopped) > relevant.indexOf(last))
            ? "blocked"
            : last === undefined
              ? "waiting"
              : sentBackAfter
                ? "waiting"
                : rule.executionStep && last.type === "execution-step.sent-back"
                  ? "blocked"
                  : rule.executionStep && last.type === "execution-step.ended"
                    ? last.outcome === "done"
                      ? "done"
                      : "blocked"
                    : last.type === rule.finished
                      ? "done"
                      : last.type === "execution-review.wait-changed" &&
                          last.waiting !== true
                        ? "unknown"
                        : "current";
    return { label: rule.label, state };
  });
}

const stepName = (flows: Flows, flow: string, step: string): string =>
  flows.flows.find((f) => f.id === flow)?.steps.find((s) => s.id === step)
    ?.name ?? step;

/** A list of names: `A`, `A and B`, `A, B and C`. */
const names = (items: readonly string[]): string =>
  items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/** The artifact's latest flow run, by ordinal. */
export const latestRun = (artifact: Artifact): FlowRun | null =>
  artifact.flowRuns.toSorted((a, b) => b.ordinal - a.ordinal)[0] ?? null;

/** The stage of the artifact's latest flow, or null: no flow run, or a flow no stage names. */
export function stageOf(
  navigation: Navigation,
  artifact: Artifact,
): Stage | null {
  const run = latestRun(artifact);
  return run === null ? null : stageOfFlow(navigation, run.flow.id);
}

/** Newest first, as the generic list. */
const newestFirst = (artifacts: readonly Artifact[]): readonly Artifact[] =>
  artifacts.toSorted((a, b) =>
    a.createdAt === b.createdAt
      ? b.id.localeCompare(a.id)
      : b.createdAt.localeCompare(a.createdAt),
  );

/** Whether a start button may show: Studio starts on a new artifact only a flow that requires none. */
export const canStartNew = (flows: Flows, button: StartButton): boolean =>
  flows.flows.some((f) => f.id === button.flow && f.requires.length === 0);

/** What may come after a finished flow: the next journey flow, the journey's end, or nothing. */
export function afterFinished(
  navigation: Navigation,
  flows: Flows,
  flow: string,
): string {
  const index = navigation.journey.indexOf(flow);
  if (index < 0) return "Outside the journey";
  const next = navigation.journey[index + 1];
  return next === undefined
    ? "The journey ended here"
    : `Next: ${flowName(flows, next)}`;
}

export type BoardCard = Readonly<{
  artifact: string;
  title: string;
  flowRun: string;
  flow: string;
  flowName: string;
  /** The step the card opens, the current one or a finished flow's last. */
  step: string | null;
  stepName: string | null;
  state: StepState | "finished";
  version: number | null;
  note: string | null;
}>;

export type Column = Readonly<{
  id: string;
  label: string;
  note: string;
  cards: readonly BoardCard[];
}>;

/** An artifact's title as the screens show it: from the cache, else today's name. */
export type TitleOf = (artifact: Artifact) => string;

export function homeProgress(
  artifacts: readonly Artifact[],
  activity:
    | readonly Readonly<{
        artifact: string;
        events: readonly ArtifactEvent[] | null;
      }>[]
    | null,
) {
  return artifacts.map((artifact) => {
    const events = activity?.find(
      (entry) => entry.artifact === artifact.id,
    )?.events;
    const runs = events ? executionProgress(events) : [];
    const waiting = runs.some(
      (run) => run.status === "Waiting for review approval",
    );
    const active = runs.find(
      (run) =>
        run.status === "Running" ||
        run.status === "Waiting for review approval",
    );
    const flow = artifact.flowRuns.find((run) => run.state === "running");
    return {
      artifact,
      waiting,
      moving:
        active !== undefined ||
        (flow !== undefined && currentStep(flow)?.state !== "open"),
      status:
        active?.status ??
        (flow
          ? `${flow.flow.name} · ${currentStep(flow)?.name ?? "in progress"}`
          : ""),
      time: events?.at(-1)?.time ?? flow?.startedAt ?? artifact.createdAt,
      unread: activity !== null && events == null,
    };
  });
}

function card(
  navigation: Navigation,
  flows: Flows,
  artifact: Artifact,
  run: FlowRun,
  title: TitleOf,
): BoardCard {
  const step = currentStep(run);
  const finished = run.state === "finished";
  return {
    artifact: artifact.id,
    title: title(artifact),
    flowRun: run.id,
    flow: run.flow.id,
    flowName: run.flow.name,
    step: step?.id ?? null,
    stepName: step?.name ?? null,
    state: finished ? "finished" : (step?.state ?? "waiting"),
    version: step?.version ?? null,
    note: finished ? afterFinished(navigation, flows, run.flow.id) : null,
  };
}

/**
 * A stage's board: one column per step it names, Other steps for an
 * artifact of the stage at a step the board does not list, then Finished.
 * Other steps shows only when it holds a card.
 */
export function board(
  navigation: Navigation,
  stage: Stage,
  flows: Flows,
  artifacts: readonly Artifact[],
  title: TitleOf,
): readonly Column[] {
  const mine = newestFirst(artifacts).flatMap((a) => {
    const run = latestRun(a);
    return run !== null && stageFlows(stage).includes(run.flow.id)
      ? [{ artifact: a, run, card: card(navigation, flows, a, run, title) }]
      : [];
  });
  const running = mine.filter((m) => m.run.state === "running");
  const onBoard = (flow: string, step: string | null) =>
    stage.board.some((b) => b.flow === flow && b.step === step);
  const columns = stage.board.map((b) => ({
    id: `${b.flow}.${b.step}`,
    label: stepName(flows, b.flow, b.step),
    note: `${b.flow} · ${b.step}`,
    cards: running
      .filter((m) => m.run.flow.id === b.flow && m.card.step === b.step)
      .map((m) => m.card),
  }));
  const other = running
    .filter((m) => !onBoard(m.run.flow.id, m.card.step))
    .map((m) => m.card);
  const finished = mine
    .filter((m) => m.run.state === "finished")
    .map((m) => m.card);
  return [
    ...columns,
    ...(other.length > 0
      ? [
          {
            id: "other",
            label: "Other steps",
            note: "steps this board does not list",
            cards: other,
          },
        ]
      : []),
    {
      id: "finished",
      label: "Finished",
      note: "the stage's latest flow finished",
      cards: finished,
    },
  ];
}

export type StageCount = Readonly<{
  stage: Stage;
  /** Null for a coming stage, which shows no number. */
  total: number | null;
  rows: readonly Readonly<{ label: string; count: number }>[];
}>;

/** Per stage, the artifacts in it and how many sit in each column of its board. */
export function stageCounts(
  navigation: Navigation,
  flows: Flows,
  artifacts: readonly Artifact[],
): readonly StageCount[] {
  return navigation.stages.map((stage) => {
    if (stage.coming !== null) return { stage, total: null, rows: [] };
    const columns = board(navigation, stage, flows, artifacts, artifactName);
    return {
      stage,
      total: columns.reduce((sum, c) => sum + c.cards.length, 0),
      rows: columns.map((c) => ({ label: c.label, count: c.cards.length })),
    };
  });
}

/** The artifacts whose latest flow is one of the section's, newest first. */
export const sectionArtifacts = (
  section: Section,
  artifacts: readonly Artifact[],
): readonly Artifact[] =>
  newestFirst(artifacts).filter((a) => {
    const run = latestRun(a);
    return run !== null && section.flows.includes(run.flow.id);
  });

/** How many artifacts each section lists, by `stage/section`. */
export const sectionCounts = (
  navigation: Navigation,
  artifacts: readonly Artifact[],
): Readonly<Record<string, number>> =>
  Object.fromEntries(
    navigation.stages.flatMap((stage) =>
      stage.sections.map((section) => [
        `${stage.id}/${section.id}`,
        sectionArtifacts(section, artifacts).length,
      ]),
    ),
  );

export type JourneyState =
  | Readonly<{ kind: "finished"; finishedAt: string | null }>
  | Readonly<{
      kind: "running";
      step: Readonly<{
        id: string;
        name: string;
        state: StepState;
        version: number | null;
      }>;
      index: number;
      total: number;
    }>
  /** A run a reopening replaced (specs/110-reopen-step); `by` is the newer run. */
  | Readonly<{ kind: "superseded"; by: string | null }>
  | Readonly<{ kind: "can-start" }>
  | Readonly<{ kind: "blocked"; missing: readonly string[] }>
  | Readonly<{ kind: "waiting"; text: string }>
  | Readonly<{ kind: "unavailable"; text: string }>;

export type JourneyEntry = Readonly<{
  flow: string;
  name: string;
  state: JourneyState;
  flowRun: string | null;
  /** The step a click opens: the current one, or a finished run's last. */
  step: string | null;
}>;

export type Journey = Readonly<{
  entries: readonly JourneyEntry[];
  /** Flows that ran here and are not in the journey, such as a fast lane. */
  others: readonly JourneyEntry[];
}>;

function runEntry(run: FlowRun): JourneyEntry {
  const step = currentStep(run);
  const index = step === null ? 0 : run.steps.indexOf(step) + 1;
  return {
    flow: run.flow.id,
    name: run.flow.name,
    flowRun: run.id,
    step: step?.id ?? null,
    state:
      run.state === "superseded"
        ? { kind: "superseded", by: run.supersededBy ?? null }
        : run.state === "finished" || step === null
          ? { kind: "finished", finishedAt: run.finishedAt }
          : {
              kind: "running",
              step: {
                id: step.id,
                name: step.name,
                state: step.state,
                version: step.version,
              },
              index,
              total: run.steps.length,
            },
  };
}

/** The artifact's journey: each journey flow with its state, then the other flows that ran. */
export function journey(
  navigation: Navigation,
  flows: Flows,
  artifact: Artifact,
): Journey {
  const runOf = (id: string) =>
    artifact.flowRuns
      .filter((r) => r.flow.id === id)
      .toSorted((a, b) => b.ordinal - a.ordinal)[0];
  const entries = navigation.journey.map((id): JourneyEntry => {
    const run = runOf(id);
    if (run !== undefined) return runEntry(run);
    const option = artifact.startable?.find((o) => o.id === id);
    const base = {
      flow: id,
      name: flowName(flows, id),
      flowRun: null,
      step: null,
    };
    if (option === undefined)
      return {
        ...base,
        state: {
          kind: "unavailable",
          text: "Studio did not say whether it can start here.",
        },
      };
    if (option.canStart) return { ...base, state: { kind: "can-start" } };
    if (option.reason?.code === "requirements-unmet")
      return {
        ...base,
        state: {
          kind: "blocked",
          missing: (option.reason.missing ?? []).map((m) => flowName(flows, m)),
        },
      };
    if (option.reason?.code === "flow-run-going") {
      // Studio names the flow run going first; what the flow requires still shows.
      const missing = (
        flows.flows.find((f) => f.id === id)?.requires ?? []
      ).filter((r) => !artifact.flows.some((f) => f.id === r && f.finished));
      return missing.length > 0
        ? {
            ...base,
            state: {
              kind: "blocked",
              missing: missing.map((m) => flowName(flows, m)),
            },
          }
        : {
            ...base,
            state: {
              kind: "waiting",
              text: "Waits for the flow run going here to finish.",
            },
          };
    }
    return {
      ...base,
      state: {
        kind: "unavailable",
        text: option.reason?.message ?? "Studio does not allow it now.",
      },
    };
  });
  const others = artifact.flowRuns
    .filter((r) => !navigation.journey.includes(r.flow.id))
    .toSorted((a, b) => a.ordinal - b.ordinal)
    .map(runEntry);
  return { entries, others };
}

/** A journey state as the page words it. */
export function journeyText(state: JourneyState): string {
  switch (state.kind) {
    case "finished":
      return "Finished";
    case "superseded":
      return "Superseded by a reopening";
    case "running":
      return `${state.step.name} · step ${state.index} of ${state.total}`;
    case "can-start":
      return "Can start";
    case "blocked":
      return `Waits for ${names(state.missing)} to finish`;
    case "waiting":
    case "unavailable":
      return state.text;
  }
}

export type NextAction =
  | Readonly<{
      kind: "open" | "retry" | "wait";
      label: string;
      text: string;
      flowRun: string;
      step: string;
    }>
  | Readonly<{ kind: "start"; label: string; text: string; flow: string }>
  | Readonly<{ kind: "none"; text: string }>;

const acts = (step: Step | null): boolean =>
  step?.actions.some(
    (a) => a === "approve" || a === "request-revision" || a === "save-input",
  ) ?? false;

/**
 * What the person can do next on the artifact: act on the running flow's
 * current step, wait for it, or start the first journey flow that can start.
 * `read` is the current step's answer, when it could be read.
 */
export function nextAction(
  artifact: Artifact,
  path: Journey,
  read: Step | null,
): NextAction {
  const running = artifact.flowRuns.find((r) => r.state === "running");
  const step = running === undefined ? null : currentStep(running);
  if (running !== undefined && step !== null) {
    const at = { flowRun: running.id, step: step.id };
    switch (step.state) {
      case "open":
        return acts(read) || read === null
          ? {
              kind: "open",
              label: `Open ${step.name}`,
              text: `${step.name} is open: fill your inputs, comment and react.`,
              ...at,
            }
          : {
              kind: "wait",
              label: `Open ${step.name}`,
              text: `${step.name} is open for others to react.`,
              ...at,
            };
      case "failed":
        return read?.actions.includes("retry")
          ? {
              kind: "retry",
              label: "Ask AI again",
              text: `The round of ${step.name} failed.`,
              ...at,
            }
          : {
              kind: "wait",
              label: `Open ${step.name}`,
              text: `The round of ${step.name} failed; a person who may react can ask again.`,
              ...at,
            };
      case "writing":
        return {
          kind: "wait",
          label: `Open ${step.name}`,
          text: `AI is writing ${step.name}.`,
          ...at,
        };
      default:
        return {
          kind: "wait",
          label: `Open ${step.name}`,
          text: `${running.flow.name} is at ${step.name}.`,
          ...at,
        };
    }
  }
  const startable = path.entries.find((e) => e.state.kind === "can-start");
  if (startable !== undefined)
    return {
      kind: "start",
      label: `Start ${startable.name}`,
      text: `${startable.name} can start on this artifact.`,
      flow: startable.flow,
    };
  return path.entries.every((e) => e.state.kind === "finished")
    ? { kind: "none", text: "Every flow of the journey finished here." }
    : { kind: "none", text: "No flow of the journey can start here now." };
}

/** The rule's progress as one line: `1 of 2 people · missing engineering`. */
export function ruleProgress(step: Step): string {
  const { rule } = step;
  const counted = `${rule.counted.length} of ${rule.minPeople} ${rule.minPeople === 1 ? "person" : "people"}`;
  if (rule.met) return `${counted} · rule met`;
  return rule.missingRoles.length > 0
    ? `${counted} · missing ${names(rule.missingRoles)}`
    : counted;
}

export type OpenCandidate = Readonly<{
  artifact: string;
  flowRun: string;
  step: string;
}>;

/** The current steps that are open, one per artifact with a flow run going: what Home reads. */
export const openCandidates = (
  artifacts: readonly Artifact[],
): readonly OpenCandidate[] =>
  newestFirst(artifacts).flatMap((a) => {
    const run = a.flowRuns.find((r) => r.state === "running");
    const step = run === undefined ? null : currentStep(run);
    return run !== undefined && step !== null && step.state === "open"
      ? [{ artifact: a.id, flowRun: run.id, step: step.id }]
      : [];
  });

export type OpenItem = Readonly<{
  artifact: string;
  title: string;
  flowRun: string;
  flow: string;
  step: string;
  stepName: string;
  flowName: string;
  kind: "Questions" | "Approval" | "Revision" | "Retry";
  /** The flow's place in the journey, or null when it is not in it. */
  place: Readonly<{ index: number; total: number }> | null;
  /** The caller's reaction on the current version, or null. */
  mine: ReactionKind | null;
  status: string;
  rule: string;
  version: number | null;
  time: string;
}>;

/**
 * The open steps where Studio offers the caller a reaction or an input now,
 * those they have not reacted to first; `unread` counts the steps whose read
 * was refused.
 */
export function openForMe(
  navigation: Navigation,
  me: string,
  artifacts: readonly Artifact[],
  reads: readonly Readonly<{ candidate: OpenCandidate; step: Step | null }>[],
  title: TitleOf,
): Readonly<{ items: readonly OpenItem[]; unread: number }> {
  const items = reads.flatMap<OpenItem>(({ candidate, step }) => {
    const artifact = artifacts.find((a) => a.id === candidate.artifact);
    const run = artifact?.flowRuns.find((r) => r.id === candidate.flowRun);
    if (
      step === null ||
      artifact === undefined ||
      run === undefined ||
      !acts(step)
    )
      return [];
    const mine =
      step.current?.reactions.find((r) => r.person === me)?.reaction ?? null;
    const index = navigation.journey.indexOf(run.flow.id);
    const reacts = step.actions.some(
      (a) => a === "approve" || a === "request-revision",
    );
    const number = step.current?.number;
    return [
      {
        artifact: artifact.id,
        title: title(artifact),
        flowRun: run.id,
        flow: run.flow.id,
        step: step.step.id,
        stepName: step.step.name,
        flowName: run.flow.name,
        kind: step.current?.fields.some((field) => !field.readOnly)
          ? "Questions"
          : step.actions.includes("approve")
            ? "Approval"
            : "Revision",
        place:
          index < 0
            ? null
            : { index: index + 1, total: navigation.journey.length },
        mine,
        status:
          mine === "approve"
            ? `You approved version ${number}`
            : mine === "request-revision"
              ? `You requested a revision on version ${number}`
              : reacts
                ? "Not reacted yet"
                : "Fill your required inputs to react",
        rule: ruleProgress(step),
        version: number ?? null,
        time: run.startedAt,
      },
    ];
  });
  return {
    items: items
      .filter((i) => i.mine === null)
      .concat(items.filter((i) => i.mine !== null)),
    unread: reads.filter((r) => r.step === null).length,
  };
}

export type TitleRead = Readonly<{ title: string | null; final: boolean }>;

const titleText = (value: Json | undefined): string | null => {
  if (value === undefined || !isFilled(value)) return null;
  const line =
    valueText(value)
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l !== "") ?? "";
  if (line === "") return null;
  return line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line;
};

/**
 * An artifact's title from the step the navigation names: an approver's
 * snapshot of the finished step, the field's read-only value, the caller's
 * own input, or an input of the history; final once the step finished.
 */
export function titleOf(step: Step, field: string | null): TitleRead {
  const final = step.step.state === "finished";
  const name = field ?? step.step.fields[0];
  if (name === undefined) return { title: null, final };
  const fromSnapshots = (step.content?.approvals ?? []).map((a) => {
    const snapshot = a.snapshot;
    return typeof snapshot === "object" &&
      snapshot !== null &&
      !Array.isArray(snapshot)
      ? (snapshot as Readonly<Record<string, Json>>)[name]
      : undefined;
  });
  const current = step.current?.fields.find((f) => f.name === name);
  const fromHistory = step.history
    .toSorted((a, b) => b.number - a.number)
    .flatMap((h) =>
      h.inputs.filter((i) => i.field === name).map((i) => i.value),
    );
  const fromFields = (step.content?.fields ?? [])
    .filter((f) => f.name === name)
    .map((f) => f.value);
  const title =
    [
      ...fromFields,
      ...fromSnapshots,
      current?.value,
      current?.input,
      ...fromHistory,
    ]
      .map(titleText)
      .find((t) => t !== null) ?? null;
  return { title, final };
}

/** The step to read for an artifact's title: the latest run of the title's flow there, or null. */
export function titleRequest(
  navigation: Navigation,
  artifact: Artifact,
): OpenCandidate | null {
  const source = navigation.title;
  if (source === null) return null;
  const run = artifact.flowRuns
    .filter((r) => r.flow.id === source.flow)
    .toSorted((a, b) => b.ordinal - a.ordinal)[0];
  return run === undefined || !run.steps.some((s) => s.id === source.step)
    ? null
    : { artifact: artifact.id, flowRun: run.id, step: source.step };
}

export type TitleCache = Readonly<{
  account: string;
  titles: Readonly<Record<string, TitleRead>>;
}>;

/** The cache for `account`: empty when it held another account's titles. */
export const titlesFor = (
  cache: TitleCache | null,
  account: string,
): TitleCache =>
  cache !== null && cache.account === account ? cache : { account, titles: {} };

/** The title reads a screen change needs: every artifact without a final title. */
export const titlesToRead = (
  cache: TitleCache,
  navigation: Navigation,
  artifacts: readonly Artifact[],
): readonly OpenCandidate[] =>
  artifacts.flatMap((a) => {
    if (cache.titles[a.id]?.final === true) return [];
    const request = titleRequest(navigation, a);
    return request === null ? [] : [request];
  });

/**
 * The cache with new reads; a refused read (null) drops the title it held,
 * so today's name shows, and is not final, so it is read again.
 */
export const withTitles = (
  cache: TitleCache,
  reads: readonly Readonly<{ artifact: string; read: TitleRead | null }>[],
): TitleCache => ({
  account: cache.account,
  titles: {
    ...cache.titles,
    ...Object.fromEntries(
      reads.map((r) => [r.artifact, r.read ?? { title: null, final: false }]),
    ),
  },
});

/** The title the screens show: the cached one, else today's name. */
export const displayTitle =
  (cache: TitleCache | null): TitleOf =>
  (artifact) =>
    artifact.title?.trim()
      ? artifact.title
      : (cache?.titles[artifact.id]?.title ?? artifactName(artifact));

export type MeterView = Readonly<{
  fields: number;
  words: number;
  minutes: number;
  maxWords: number;
  thin: boolean;
  text: string;
}>;

const wordCount = (value: Json): number =>
  valueText(value)
    .split(/\s+/)
    .filter((w) => w !== "").length;

/**
 * The thin-spec meter of a step the navigation names: the read-only fields
 * that hold a value, their words and the reading time at 200 words a minute;
 * null for another step or a version with no value yet.
 */
export function meter(
  navigation: Navigation,
  flow: string,
  step: string,
  fields: readonly Readonly<{ readOnly: boolean; value: Json }>[],
): MeterView | null {
  const config = navigation.meters.find(
    (m) => m.flow === flow && m.step === step,
  );
  if (config === undefined) return null;
  const filled = fields.filter((f) => f.readOnly && isFilled(f.value));
  if (filled.length === 0) return null;
  const words = filled.reduce((sum, f) => sum + wordCount(f.value), 0);
  const minutes = Math.max(1, Math.ceil(words / 200));
  const thin = words <= config.maxWords;
  const counts = `${filled.length} ${filled.length === 1 ? "field" : "fields"} · ${words} ${words === 1 ? "word" : "words"} · ${minutes} min read`;
  return {
    fields: filled.length,
    words,
    minutes,
    maxWords: config.maxWords,
    thin,
    text: thin
      ? `Thin spec · ${counts}`
      : `Long spec · ${counts} · over ${config.maxWords} words`,
  };
}

/** A step's rule as one line: `2 people · product, engineering`. */
export const ruleText = (rule: Flow["steps"][number]["rule"]): string =>
  `${rule.minPeople} ${rule.minPeople === 1 ? "person" : "people"}${rule.roles.length > 0 ? ` · ${rule.roles.join(", ")}` : " · any role"}`;

export type FlowRow = Readonly<{
  id: string;
  name: string;
  version: number;
  requires: readonly string[];
  stage: string | null;
  /** The flow's place in the journey, from 1, or null. */
  place: number | null;
  /** Whether a start button names it while Studio never starts it on a new artifact. */
  hiddenStart: boolean;
  steps: readonly Readonly<{
    id: string;
    name: string;
    kind: string;
    rule: string;
  }>[];
}>;

/** The workspace's flows for How it works: journey flows in order, then the others by name. */
export function flowRows(
  flows: Flows,
  navigation: Navigation | null,
): readonly FlowRow[] {
  const journeyOrder = navigation?.journey ?? [];
  const place = (id: string) => {
    const i = journeyOrder.indexOf(id);
    return i < 0 ? null : i + 1;
  };
  const buttons = navigation
    ? [
        ...(navigation.primaryAction ? [navigation.primaryAction] : []),
        ...navigation.stages.flatMap((s) => s.start),
      ]
    : [];
  return flows.flows
    .toSorted((a, b) => {
      const pa = place(a.id);
      const pb = place(b.id);
      if (pa !== null && pb !== null) return pa - pb;
      if (pa !== null) return -1;
      if (pb !== null) return 1;
      return a.name.localeCompare(b.name);
    })
    .map((f) => ({
      id: f.id,
      name: f.name,
      version: f.version,
      requires: f.requires.map((r) => flowName(flows, r)),
      stage:
        navigation === null
          ? null
          : (stageOfFlow(navigation, f.id)?.label ?? null),
      place: place(f.id),
      hiddenStart:
        f.requires.length > 0 && buttons.some((b) => b.flow === f.id),
      steps: f.steps.map((s) => ({
        id: s.id,
        name: s.name,
        kind:
          s.skills.start === undefined && s.skills.revision === undefined
            ? "Form: people fill it"
            : "AI writes it",
        rule: ruleText(s.rule),
      })),
    }));
}

export type ComponentRow = Readonly<{
  name: string;
  description: string;
  props: string;
}>;

/** The catalog's components for How it works, by name. */
export const catalogRows = (catalog: Catalog): readonly ComponentRow[] =>
  Object.entries(catalog.components)
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([name, c]) => ({
      name,
      description: c.description,
      props: Object.entries(c.props)
        .map(
          ([prop, t]) =>
            `${prop} (${t.type ?? "JSON Schema"}${t.required ? ", required" : ""}${prop === c.value ? ", the value" : ""})`,
        )
        .join(", "),
    }));

/** An ended execution run the artifact page offers to run again, and whether the caller may now. */
export type RerunOption = Readonly<{
  run: string;
  label: string;
  state: string;
  canRestart: boolean;
  /** Why the caller may not run it again now; null when they may. */
  reason: string | null;
}>;

const endedLabel: Readonly<Record<ExecutionRunView["state"], string>> = {
  going: "Running",
  finished: "Finished",
  cancelled: "Cancelled",
  stopped: "Stopped",
  resolved: "Resolved",
};

/**
 * The execution runs the execution page may show "Run again" for, newest
 * first: every run that is not running, finished, cancelled or stopped
 * (specs/036-rerun-execution). Studio says whether the caller may run each
 * again now, and why not, such as a missing role or a run that holds the
 * artifact; the button is enabled only when it may.
 */
export function rerunOptions(artifact: Artifact): readonly RerunOption[] {
  return (artifact.executionRuns ?? [])
    .filter((run) => run.state !== "going")
    .toReversed()
    .map((run) => ({
      run: run.id,
      label: `${run.execution.name || run.execution.id} · ${run.id.slice(0, 8)}`,
      state: `${endedLabel[run.state]}${run.kind ? ` · ${run.kind}` : ""}`,
      canRestart: run.restart.canRestart,
      reason: run.restart.canRestart ? null : run.restart.reason.message,
    }));
}

export function latestRerun(artifact: Artifact): RerunOption | null {
  const latest = (artifact.executionRuns ?? []).at(-1);
  return latest === undefined || latest.state === "going"
    ? null
    : (rerunOptions({ ...artifact, executionRuns: [latest] })[0] ?? null);
}

// The navigation file a company edits when it copies the app
// (specs/014-app-cycle-view/contracts/navigation.md): its checks, and whether
// it matches the flows Studio answers. When it does not, the app shows its
// generic screens and says why.
import type { Flow, Flows } from "./api.ts";

export type StepRef = Readonly<{ flow: string; step: string }>;

export type Section = Readonly<{
  id: string;
  label: string;
  flows: readonly string[];
}>;

export type StartButton = Readonly<{ label: string; flow: string }>;

export type Stage = Readonly<{
  id: string;
  label: string;
  intro: string | null;
  /** The text of a stage shown as coming; such a stage has no section, board or start. */
  coming: string | null;
  sections: readonly Section[];
  board: readonly StepRef[];
  start: readonly StartButton[];
}>;

export type Meter = Readonly<{ flow: string; step: string; maxWords: number }>;
export type PathRule = Readonly<{
  label: string;
  flow?: string;
  step?: string;
  started?: string;
  finished?: string;
  executionStep?: string;
}>;

export type Navigation = Readonly<{
  primaryAction: StartButton | null;
  title: Readonly<{ flow: string; step: string; field: string | null }> | null;
  journey: readonly string[];
  stages: readonly Stage[];
  meters: readonly Meter[];
  path?: readonly string[];
  pathRules?: readonly PathRule[];
  workLabel?: string;
  executionLabel?: string;
  pathLabel?: string;
  reviewLabel?: string;
  reviewAction?: string;
  attention?: readonly Readonly<{
    flow: string;
    step: string;
    label: string;
    action: string;
  }>[];
  executionSteps?: readonly Readonly<{ id: string; label: string }>[];
}>;

export type Resolved =
  | Readonly<{ mode: "cycle"; navigation: Navigation }>
  | Readonly<{ mode: "generic"; problems: readonly string[] }>;

/** A value read from the file with the problems found reading it. */
type Checked<T> = Readonly<{ value: T; problems: readonly string[] }>;
type Obj = Readonly<Record<string, unknown>>;

const ok = <T>(value: T, problems: readonly string[] = []): Checked<T> => ({
  value,
  problems,
});

const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const idPattern = /^[a-z0-9][a-z0-9-]*$/;

const text = (value: unknown, at: string): Checked<string> =>
  typeof value === "string" && value.trim() !== ""
    ? ok(value)
    : ok("", [`${at}: a non-empty text is required`]);

const optionalText = (value: unknown, at: string): Checked<string | null> =>
  value === undefined ? ok(null) : text(value, at);

function list<T>(
  value: unknown,
  at: string,
  item: (v: unknown, where: string) => Checked<T>,
): Checked<readonly T[]> {
  if (value === undefined) return ok([]);
  if (!Array.isArray(value)) return ok([], [`${at}: a list is required`]);
  const items = value.map((v, i) => item(v, `${at}[${i}]`));
  return ok(
    items.map((c) => c.value),
    items.flatMap((c) => c.problems),
  );
}

/** The object at `at` and a problem for each key it holds outside `allowed`. */
function object(
  value: unknown,
  at: string,
  allowed: readonly string[],
): Checked<Obj> {
  if (!isObject(value)) return ok({}, [`${at}: an object is required`]);
  return ok(
    value,
    Object.keys(value)
      .filter((k) => !allowed.includes(k))
      .map((k) => `${at}.${k}: not a key of the navigation file`),
  );
}

const all = (...checked: readonly Checked<unknown>[]): readonly string[] =>
  checked.flatMap((c) => c.problems);

function stepRef(value: unknown, at: string): Checked<StepRef> {
  const o = object(value, at, ["flow", "step"]);
  const flow = text(o.value.flow, `${at}.flow`);
  const step = text(o.value.step, `${at}.step`);
  return ok({ flow: flow.value, step: step.value }, all(o, flow, step));
}

function attentionItem(value: unknown, at: string) {
  const o = object(value, at, ["flow", "step", "label", "action"]);
  const flow = text(o.value.flow, `${at}.flow`);
  const step = text(o.value.step, `${at}.step`);
  const label = text(o.value.label, `${at}.label`);
  const action = text(o.value.action, `${at}.action`);
  return ok(
    {
      flow: flow.value,
      step: step.value,
      label: label.value,
      action: action.value,
    },
    all(o, flow, step, label, action),
  );
}

function executionStep(value: unknown, at: string) {
  const o = object(value, at, ["id", "label"]);
  const id = text(o.value.id, `${at}.id`);
  const label = text(o.value.label, `${at}.label`);
  return ok({ id: id.value, label: label.value }, all(o, id, label));
}

function pathRule(value: unknown, at: string) {
  const o = object(value, at, [
    "label",
    "flow",
    "step",
    "started",
    "finished",
    "executionStep",
  ]);
  const label = text(o.value.label, `${at}.label`);
  const flow = optionalText(o.value.flow, `${at}.flow`);
  const step = optionalText(o.value.step, `${at}.step`);
  const started = optionalText(o.value.started, `${at}.started`);
  const finished = optionalText(o.value.finished, `${at}.finished`);
  const executionStep = optionalText(
    o.value.executionStep,
    `${at}.executionStep`,
  );
  return ok(
    {
      label: label.value,
      ...(flow.value === null ? {} : { flow: flow.value }),
      ...(step.value === null ? {} : { step: step.value }),
      ...(started.value === null ? {} : { started: started.value }),
      ...(finished.value === null ? {} : { finished: finished.value }),
      ...(executionStep.value === null
        ? {}
        : { executionStep: executionStep.value }),
    },
    [
      ...all(o, label, flow, step, started, finished, executionStep),
      ...(Boolean(flow.value) !== Boolean(step.value)
        ? [`${at}: flow and step must be given together`]
        : []),
    ],
  );
}

function startButton(value: unknown, at: string): Checked<StartButton> {
  const o = object(value, at, ["label", "flow"]);
  const label = text(o.value.label, `${at}.label`);
  const flow = text(o.value.flow, `${at}.flow`);
  return ok({ label: label.value, flow: flow.value }, all(o, label, flow));
}

const repeated = (ids: readonly string[], at: string): readonly string[] =>
  [...new Set(ids.filter((id, i) => id !== "" && ids.indexOf(id) !== i))].map(
    (id) => `${at}: "${id}" is used more than once`,
  );

function idProblems(ids: readonly string[], at: string): readonly string[] {
  const bad = ids
    .filter((id) => id !== "" && !idPattern.test(id))
    .map((id) => `${at}: "${id}" must be lowercase letters, digits and dashes`);
  return [...bad, ...repeated(ids, at)];
}

function section(value: unknown, at: string): Checked<Section> {
  const o = object(value, at, ["id", "label", "flows"]);
  const id = text(o.value.id, `${at}.id`);
  const label = text(o.value.label, `${at}.label`);
  const flows = list(o.value.flows, `${at}.flows`, text);
  const empty =
    flows.value.length === 0
      ? [`${at}.flows: at least one flow is required`]
      : [];
  return ok({ id: id.value, label: label.value, flows: flows.value }, [
    ...all(o, id, label, flows),
    ...empty,
  ]);
}

function stage(value: unknown, at: string): Checked<Stage> {
  const o = object(value, at, [
    "id",
    "label",
    "intro",
    "coming",
    "sections",
    "board",
    "start",
  ]);
  const v = o.value;
  const id = text(v.id, `${at}.id`);
  const label = text(v.label, `${at}.label`);
  const intro = optionalText(v.intro, `${at}.intro`);
  const coming = optionalText(v.coming, `${at}.coming`);
  const sections = list(v.sections, `${at}.sections`, section);
  const board = list(v.board, `${at}.board`, stepRef);
  const start = list(v.start, `${at}.start`, startButton);
  const comingWithMore =
    coming.value !== null &&
    (v.sections !== undefined || v.board !== undefined || v.start !== undefined)
      ? [`${at}: a coming stage has no sections, board or start buttons`]
      : [];
  return ok(
    {
      id: id.value,
      label: label.value,
      intro: intro.value,
      coming: coming.value,
      sections: sections.value,
      board: board.value,
      start: start.value,
    },
    [
      ...all(o, id, label, intro, coming, sections, board, start),
      ...comingWithMore,
      ...idProblems(
        sections.value.map((s) => s.id),
        `${at}.sections`,
      ),
      ...repeated(
        board.value.map((b) => `${b.flow}.${b.step}`),
        `${at}.board`,
      ),
    ],
  );
}

function meter(value: unknown, at: string): Checked<Meter> {
  const o = object(value, at, ["flow", "step", "maxWords"]);
  const flow = text(o.value.flow, `${at}.flow`);
  const step = text(o.value.step, `${at}.step`);
  const maxWords = o.value.maxWords;
  const valid =
    typeof maxWords === "number" && Number.isInteger(maxWords) && maxWords > 0;
  return ok(
    { flow: flow.value, step: step.value, maxWords: valid ? maxWords : 0 },
    [
      ...all(o, flow, step),
      ...(valid ? [] : [`${at}.maxWords: a positive integer is required`]),
    ],
  );
}

/** The flows a stage names in its sections, board and start buttons. */
export const stageFlows = (stage: Stage): readonly string[] => [
  ...new Set([
    ...stage.sections.flatMap((s) => s.flows),
    ...stage.board.map((b) => b.flow),
    ...stage.start.map((b) => b.flow),
  ]),
];

/** A problem for each flow two stages name: an artifact is in the stage of its latest flow. */
function sharedFlows(stages: readonly Stage[]): readonly string[] {
  return stages.flatMap((s, i) =>
    stageFlows(s).flatMap((flow) => {
      const earlier = stages
        .slice(0, i)
        .find((e) => e.id !== s.id && stageFlows(e).includes(flow));
      return earlier === undefined
        ? []
        : [
            `navigation.stages: the flow "${flow}" is named by the stages "${earlier.id}" and "${s.id}"; a flow belongs to one stage`,
          ];
    }),
  );
}

function parse(text: string): Checked<unknown> {
  try {
    return ok(JSON.parse(text) as unknown);
  } catch (error) {
    return ok(null, [
      `navigation: not valid JSON (${String((error as { message?: unknown } | null)?.message ?? error)})`,
    ]);
  }
}

export type NavigationRead =
  | Navigation
  | Readonly<{ problems: readonly string[] }>;

/** The file's own checks, before the workspace: the navigation, or every problem found. */
export function readNavigation(source: string): NavigationRead {
  const parsed = parse(source);
  if (parsed.problems.length > 0) return { problems: parsed.problems };
  const o = object(parsed.value, "navigation", [
    "version",
    "primaryAction",
    "title",
    "journey",
    "stages",
    "meters",
    "path",
    "pathRules",
    "workLabel",
    "executionLabel",
    "pathLabel",
    "reviewLabel",
    "reviewAction",
    "attention",
    "executionSteps",
  ]);
  if (!isObject(parsed.value)) return { problems: o.problems };
  const v = o.value;
  const version = v.version === 1 ? [] : ["navigation.version: must be 1"];
  const primaryAction =
    v.primaryAction === undefined
      ? ok(null)
      : startButton(v.primaryAction, "navigation.primaryAction");
  const titleObject =
    v.title === undefined
      ? null
      : object(v.title, "navigation.title", ["flow", "step", "field"]);
  const titleFlow = text(titleObject?.value.flow, "navigation.title.flow");
  const titleStep = text(titleObject?.value.step, "navigation.title.step");
  const titleField = optionalText(
    titleObject?.value.field,
    "navigation.title.field",
  );
  const title =
    titleObject === null
      ? ok(null)
      : ok(
          {
            flow: titleFlow.value,
            step: titleStep.value,
            field: titleField.value,
          },
          all(titleObject, titleFlow, titleStep, titleField),
        );
  const journey = list(v.journey, "navigation.journey", text);
  const stages = list(v.stages, "navigation.stages", stage);
  const meters = list(v.meters, "navigation.meters", meter);
  const path = list(v.path, "navigation.path", text);
  const pathRules = list(v.pathRules, "navigation.pathRules", pathRule);
  const workLabel = optionalText(v.workLabel, "navigation.workLabel");
  const executionLabel = optionalText(
    v.executionLabel,
    "navigation.executionLabel",
  );
  const attention = list(v.attention, "navigation.attention", attentionItem);
  const executionSteps = list(
    v.executionSteps,
    "navigation.executionSteps",
    executionStep,
  );
  const pathLabel = optionalText(v.pathLabel, "navigation.pathLabel");
  const reviewLabel = optionalText(v.reviewLabel, "navigation.reviewLabel");
  const reviewAction = optionalText(v.reviewAction, "navigation.reviewAction");
  const problems = [
    ...o.problems,
    ...version,
    ...all(
      primaryAction,
      title,
      journey,
      stages,
      meters,
      path,
      pathRules,
      workLabel,
      executionLabel,
      attention,
      executionSteps,
      pathLabel,
      reviewLabel,
      reviewAction,
    ),
    ...(journey.value.length === 0
      ? ["navigation.journey: at least one flow is required"]
      : []),
    ...(stages.value.length === 0
      ? ["navigation.stages: at least one stage is required"]
      : []),
    ...idProblems(
      stages.value.map((s) => s.id),
      "navigation.stages",
    ),
    ...repeated(journey.value, "navigation.journey"),
    ...sharedFlows(stages.value),
  ];
  return problems.length > 0
    ? { problems }
    : {
        primaryAction: primaryAction.value,
        title: title.value,
        journey: journey.value,
        stages: stages.value,
        meters: meters.value,
        ...(v.path === undefined ? {} : { path: path.value }),
        ...(v.pathRules === undefined ? {} : { pathRules: pathRules.value }),
        ...(workLabel.value === null ? {} : { workLabel: workLabel.value }),
        ...(executionLabel.value === null
          ? {}
          : { executionLabel: executionLabel.value }),
        ...(v.attention === undefined ? {} : { attention: attention.value }),
        ...(v.executionSteps === undefined
          ? {}
          : { executionSteps: executionSteps.value }),
        ...(pathLabel.value === null ? {} : { pathLabel: pathLabel.value }),
        ...(reviewLabel.value === null
          ? {}
          : { reviewLabel: reviewLabel.value }),
        ...(reviewAction.value === null
          ? {}
          : { reviewAction: reviewAction.value }),
      };
}

export const isNavigation = (value: NavigationRead): value is Navigation =>
  !("problems" in value);

/** Every flow id the navigation names, once, in the order it first names them. */
export function namedFlows(navigation: Navigation): readonly string[] {
  return [
    ...new Set([
      ...(navigation.primaryAction ? [navigation.primaryAction.flow] : []),
      ...(navigation.title ? [navigation.title.flow] : []),
      ...navigation.journey,
      ...navigation.stages.flatMap(stageFlows),
      ...navigation.meters.map((m) => m.flow),
      ...(navigation.attention ?? []).map((m) => m.flow),
      ...(navigation.pathRules ?? []).flatMap((m) => (m.flow ? [m.flow] : [])),
    ]),
  ];
}

function workspaceProblems(
  navigation: Navigation,
  flows: Flows,
): readonly string[] {
  const byId = new Map<string, Flow>(flows.flows.map((f) => [f.id, f]));
  const refused =
    flows.refused.length > 0
      ? ` (Studio refused ${flows.refused.map((r) => r.file).join(", ")})`
      : "";
  const missingFlows = namedFlows(navigation)
    .filter((id) => !byId.has(id))
    .map((id) => `the workspace has no valid flow "${id}"${refused}`);
  const refs: readonly StepRef[] = [
    ...(navigation.title ? [navigation.title] : []),
    ...navigation.stages.flatMap((s) => s.board),
    ...navigation.meters,
    ...(navigation.attention ?? []),
    ...(navigation.pathRules ?? []).flatMap((m) =>
      m.flow && m.step ? [{ flow: m.flow, step: m.step }] : [],
    ),
  ];
  const missingSteps = refs
    .filter((ref) => {
      const flow = byId.get(ref.flow);
      return flow !== undefined && !flow.steps.some((s) => s.id === ref.step);
    })
    .map((ref) => `the flow "${ref.flow}" has no step "${ref.step}"`);
  const title = navigation.title;
  const titleStep =
    title === null
      ? undefined
      : byId.get(title.flow)?.steps.find((s) => s.id === title.step);
  const missingField =
    title !== null &&
    title.field !== null &&
    titleStep !== undefined &&
    !titleStep.fields.some((f) => f.name === title.field)
      ? [
          `the step "${title.flow}.${title.step}" declares no field "${title.field}"`,
        ]
      : [];
  return [...new Set([...missingFlows, ...missingSteps, ...missingField])];
}

/**
 * The navigation when the file is valid and every flow, step and field it
 * names is in the flows Studio answers; else the generic screens, with each
 * problem. A partial match is never used: it would hide artifacts silently.
 */
export function resolveNavigation(source: string, flows: Flows): Resolved {
  const read = readNavigation(source);
  if (!isNavigation(read)) return { mode: "generic", problems: read.problems };
  const problems = workspaceProblems(read, flows);
  return problems.length > 0
    ? { mode: "generic", problems }
    : { mode: "cycle", navigation: read };
}

/** The stage of `id`, or null. */
export const stageById = (navigation: Navigation, id: string): Stage | null =>
  navigation.stages.find((s) => s.id === id) ?? null;

/** The stage whose sections, board or start buttons name `flow`, or null. */
export const stageOfFlow = (
  navigation: Navigation,
  flow: string,
): Stage | null =>
  navigation.stages.find((s) => stageFlows(s).includes(flow)) ?? null;

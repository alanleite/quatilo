// The workspace files the Orchestrator reads: listeners, executions, services,
// `orchestrator.yaml` and `.env` (specs/016-orchestrator/contracts/
// workspace.md). Each file is validated strictly and refused whole.
import {
  type LaunchGuardrail,
  type MergeMethod,
  previewPorts,
  tag,
  thinking,
  validateServices,
  workspaceModel,
} from "@quatilo/contracts";
import { z } from "zod";

export const safeNamePattern = /^[a-z0-9][a-z0-9-]{0,63}$/;
const safeName = z.string().regex(safeNamePattern, "must be a safe name");
const positive = z.number().int().positive();

export type Problems = Readonly<{ problems: readonly string[] }>;

export const isProblems = (value: unknown): value is Problems =>
  typeof value === "object" &&
  value !== null &&
  Array.isArray((value as { problems?: unknown }).problems);

/** Zod issues as `path: message` lines. */
export const issuesOf = (error: z.ZodError, prefix = ""): string[] =>
  error.issues.map((issue) => {
    const path = [prefix, ...issue.path.map(String)].filter(Boolean).join(".");
    return path === "" ? issue.message : `${path}: ${issue.message}`;
  });

/** A YAML file of a workspace folder, parsed or not. */
export type WorkspaceFile = Readonly<{
  file: string;
  content: Readonly<{ parsed: unknown }> | Readonly<{ unreadable: string }>;
}>;

const listenerSchema = z.strictObject({
  version: z.literal(1),
  id: safeName,
  on: z.literal("flow-run.finished"),
  flow: safeName,
  do: z.tuple([z.strictObject({ execute: safeName })]),
});

export type Listener = Readonly<{
  id: string;
  on: "flow-run.finished";
  flow: string;
  execute: string;
}>;

const onFailSchema = z.strictObject({
  backTo: safeName,
  max: positive.optional(),
});

const sessionStepSchema = z.strictObject({
  id: safeName,
  session: z.strictObject({
    skill: safeName,
    model: workspaceModel.optional(),
    thinking: thinking.optional(),
    contextLimit: positive,
    timeoutSeconds: positive.optional(),
    preview: previewPorts.optional(),
  }),
  onFail: onFailSchema.optional(),
});

const mergeStepSchema = z.strictObject({
  id: safeName,
  merge: z.strictObject({ waitMinutes: positive.optional() }),
  onFail: onFailSchema.optional(),
});

/** The longest prefix a pull request's title takes, after trimming. */
export const titlePrefixMaxLength = 32;

/**
 * A title prefix: one line of 1 to 32 characters after trimming, kept
 * trimmed (specs/110-reopen-step).
 */
const titlePrefix = z
  .string()
  .transform((text) => text.trim())
  .pipe(
    z
      .string()
      .min(1, "must not be empty")
      .max(
        titlePrefixMaxLength,
        `must be at most ${titlePrefixMaxLength} characters`,
      )
      .regex(/^[^\r\n\u2028\u2029\u0085\v\f]+$/, "must be one line"),
  );

const executionSchema = z.strictObject({
  version: positive,
  id: safeName,
  name: z.string().min(1),
  rollout: z.strictObject({ flow: safeName, step: safeName }).optional(),
  restart: z.strictObject({ roles: z.array(safeName).min(1) }),
  pullRequest: z
    .strictObject({
      titlePrefixes: z.record(tag, titlePrefix),
    })
    .optional(),
  steps: z.array(z.union([sessionStepSchema, mergeStepSchema])).min(1),
});

export type OnFail = Readonly<{ backTo: string }>;

export type SessionStep = Readonly<{
  kind: "session";
  id: string;
  skill: string;
  model?: string;
  thinking?: string;
  contextLimit: number;
  timeoutSeconds: number;
  preview?: readonly number[];
  onFail: OnFail | null;
}>;

export type MergeStep = Readonly<{
  kind: "merge";
  id: string;
  waitMinutes: number;
  onFail: OnFail | null;
}>;

export type Step = SessionStep | MergeStep;

export type Execution = Readonly<{
  id: string;
  version: number;
  name: string;
  rollout?: Readonly<{ flow: string; step: string }>;
  restartRoles: readonly string[];
  /**
   * The prefix of the title of the pull requests its sessions ensure, by
   * artifact tag; the first of the artifact's sorted tags with a prefix wins.
   */
  pullRequest?: Readonly<{
    titlePrefixes: Readonly<Record<string, string>>;
  }>;
  steps: readonly Step[];
  /** How many times the run may go back to each step that an `onFail` names. */
  limits: Readonly<Record<string, number>>;
}>;

export const defaultTimeoutSeconds = 1800;
export const defaultWaitMinutes = 60;

export type Service = Readonly<{
  id: string;
  repository: string;
  branch: string;
  dependsOn: readonly string[];
  merge?: Readonly<{ method: MergeMethod }>;
  launchGuardrail?: LaunchGuardrail;
}>;

const optionsSchema = z.strictObject({
  codeHost: z
    .strictObject({ apiUrl: z.url({ protocol: /^https?$/ }).optional() })
    .optional(),
  mergePollSeconds: z.number().positive().optional(),
});

export type Options = Readonly<{
  codeHostApiUrl: string;
  mergePollSeconds: number;
}>;

export const defaultOptions: Options = {
  codeHostApiUrl: "https://api.github.com",
  mergePollSeconds: 30,
};

function parseFile<T>(file: WorkspaceFile, schema: z.ZodType<T>): T | Problems {
  if ("unreadable" in file.content)
    return {
      problems: [`${file.file}: cannot be read: ${file.content.unreadable}`],
    };
  const parsed = schema.safeParse(file.content.parsed);
  return parsed.success
    ? parsed.data
    : { problems: issuesOf(parsed.error, file.file) };
}

/** What a folder of files gave: the valid entries by id, and every problem. */
export type Loaded<T> = Readonly<{
  byId: ReadonlyMap<string, T>;
  problems: readonly string[];
}>;

/** Every listener file; an invalid one is refused alone, with its problems. */
export function loadListeners(
  files: readonly WorkspaceFile[],
): Loaded<Listener> {
  const parsed = files.map((f) => ({
    file: f.file,
    value: parseFile(f, listenerSchema),
  }));
  const valid = parsed.flatMap((p) =>
    isProblems(p.value)
      ? []
      : [
          {
            file: p.file,
            listener: {
              id: p.value.id,
              on: p.value.on,
              flow: p.value.flow,
              execute: p.value.do[0].execute,
            } satisfies Listener,
          },
        ],
  );
  const duplicates = valid.filter((v) =>
    valid.some((w) => w !== v && w.listener.id === v.listener.id),
  );
  return {
    byId: new Map(
      valid
        .filter((v) => !duplicates.includes(v))
        .map((v) => [v.listener.id, v.listener]),
    ),
    problems: [
      ...parsed.flatMap((p) => (isProblems(p.value) ? p.value.problems : [])),
      ...duplicates.map(
        (d) => `${d.file}: the listener id ${d.listener.id} is used twice`,
      ),
    ],
  };
}

/** The problems of an execution's steps beyond its schema, such as an unknown skill. */
function executionProblems(
  file: string,
  raw: z.infer<typeof executionSchema>,
  skills: ReadonlySet<string>,
): readonly string[] {
  const ids = raw.steps.map((s) => s.id);
  const merges = raw.steps.flatMap((s, i) => ("merge" in s ? [i] : []));
  const maxes = new Map<string, readonly number[]>(
    ids.map((id) => [
      id,
      raw.steps.flatMap((s) =>
        s.onFail?.backTo === id && s.onFail.max !== undefined
          ? [s.onFail.max]
          : [],
      ),
    ]),
  );
  return [
    ...ids.flatMap((id, i) =>
      ids.indexOf(id) !== i ? [`${file}: the step id ${id} is used twice`] : [],
    ),
    ...(merges.length > 1
      ? [`${file}: an execution has at most one merge step`]
      : []),
    ...(raw.rollout !== undefined && merges.length === 0
      ? [`${file}: a rollout execution requires a merge step`]
      : []),
    ...(merges.length === 1 && merges[0] !== raw.steps.length - 1
      ? [`${file}: the merge step must be the last step`]
      : []),
    ...raw.steps.flatMap((s) =>
      "session" in s && !skills.has(s.session.skill)
        ? [
            `${file}: step ${s.id}: the skill ${s.session.skill} is not in the workspace`,
          ]
        : [],
    ),
    ...raw.steps.flatMap((s, i) => {
      if (s.onFail === undefined) return [];
      const target = ids.indexOf(s.onFail.backTo);
      if (target === -1 || target >= i)
        return [
          `${file}: step ${s.id}: onFail.backTo must name an earlier step`,
        ];
      const declared = maxes.get(s.onFail.backTo) ?? [];
      if (declared.length === 0)
        return [
          `${file}: step ${s.id}: no onFail gives the step ${s.onFail.backTo} a max`,
        ];
      return new Set(declared).size > 1
        ? [
            `${file}: step ${s.id}: the onFail naming ${s.onFail.backTo} disagree on max`,
          ]
        : [];
    }),
  ];
}

function toExecution(raw: z.infer<typeof executionSchema>): Execution {
  const steps = raw.steps.map((s): Step => {
    const onFail = s.onFail === undefined ? null : { backTo: s.onFail.backTo };
    return "session" in s
      ? {
          kind: "session",
          id: s.id,
          skill: s.session.skill,
          ...(s.session.model === undefined ? {} : { model: s.session.model }),
          ...(s.session.thinking === undefined
            ? {}
            : { thinking: s.session.thinking }),
          contextLimit: s.session.contextLimit,
          timeoutSeconds: s.session.timeoutSeconds ?? defaultTimeoutSeconds,
          ...(s.session.preview === undefined
            ? {}
            : { preview: s.session.preview }),
          onFail,
        }
      : {
          kind: "merge",
          id: s.id,
          waitMinutes: s.merge.waitMinutes ?? defaultWaitMinutes,
          onFail,
        };
  });
  return {
    id: raw.id,
    version: raw.version,
    name: raw.name,
    ...(raw.rollout === undefined ? {} : { rollout: raw.rollout }),
    restartRoles: raw.restart.roles,
    ...(raw.pullRequest === undefined
      ? {}
      : {
          pullRequest: { titlePrefixes: { ...raw.pullRequest.titlePrefixes } },
        }),
    steps,
    limits: Object.fromEntries(
      raw.steps.flatMap((s) =>
        s.onFail?.max === undefined ? [] : [[s.onFail.backTo, s.onFail.max]],
      ),
    ),
  };
}

/** Every execution file, each refused alone when invalid. */
export function loadExecutions(
  files: readonly WorkspaceFile[],
  skills: ReadonlySet<string>,
): Loaded<Execution> {
  type Checked =
    | Readonly<{ file: string; problems: readonly string[] }>
    | Readonly<{ file: string; execution: Execution }>;
  const checked = files.map((f): Checked => {
    const parsed = parseFile(f, executionSchema);
    if (isProblems(parsed)) return { file: f.file, problems: parsed.problems };
    const problems = executionProblems(f.file, parsed, skills);
    return problems.length > 0
      ? { file: f.file, problems }
      : { file: f.file, execution: toExecution(parsed) };
  });
  const valid = checked.flatMap((c) =>
    "execution" in c ? [{ file: c.file, execution: c.execution }] : [],
  );
  const duplicates = valid.filter((v) =>
    valid.some((w) => w !== v && w.execution.id === v.execution.id),
  );
  return {
    byId: new Map(
      valid
        .filter((v) => !duplicates.includes(v))
        .map((v) => [v.execution.id, v.execution]),
    ),
    problems: [
      ...checked.flatMap((c) => ("problems" in c ? c.problems : [])),
      ...duplicates.map(
        (d) => `${d.file}: the execution id ${d.execution.id} is used twice`,
      ),
    ],
  };
}

/** The services in dependency order, a service before those that depend on it; refused whole on any problem. */
export function loadServices(
  files: readonly WorkspaceFile[],
): readonly Service[] | Problems {
  const unreadable = files.flatMap((f) =>
    "unreadable" in f.content
      ? [`${f.file}: cannot be read: ${f.content.unreadable}`]
      : [],
  );
  if (unreadable.length > 0) return { problems: unreadable };
  const read = validateServices(
    files.map((f) => ({
      file: f.file,
      value: "parsed" in f.content ? f.content.parsed : null,
    })),
  );
  if (read.kind === "services-refused") return { problems: read.problems };
  const ordered = dependencyOrder(
    read.services.map((s) => ({
      id: s.id,
      repository: s.repository,
      branch: s.branch,
      dependsOn: s.dependsOn,
      ...(s.merge === undefined ? {} : { merge: s.merge }),
      ...(s.launchGuardrail === undefined
        ? {}
        : { launchGuardrail: s.launchGuardrail }),
    })),
  );
  return ordered === null
    ? { problems: ["the services' dependencies form a cycle"] }
    : ordered;
}

/** A topological order, ties broken by id; null on a cycle. */
export function dependencyOrder(
  services: readonly Service[],
): readonly Service[] | null {
  const step = (
    done: readonly Service[],
    left: readonly Service[],
  ): readonly Service[] | null => {
    if (left.length === 0) return done;
    const ready = left
      .filter((s) => s.dependsOn.every((d) => done.some((x) => x.id === d)))
      .toSorted((a, b) => a.id.localeCompare(b.id));
    const first = ready[0];
    if (first === undefined) return null;
    return step(
      [...done, first],
      left.filter((s) => s !== first),
    );
  };
  return step([], services);
}

/** `orchestrator.yaml`, which may be absent. */
export function parseOptions(file: WorkspaceFile | null): Options | Problems {
  if (file === null) return defaultOptions;
  const parsed = parseFile(file, optionsSchema);
  if (isProblems(parsed)) return parsed;
  return {
    codeHostApiUrl: parsed.codeHost?.apiUrl ?? defaultOptions.codeHostApiUrl,
    mergePollSeconds:
      parsed.mergePollSeconds ?? defaultOptions.mergePollSeconds,
  };
}

/** The variables of a `.env` text: `NAME=value`, blank and `#` lines skipped, one pair of quotes removed. */
export function parseEnv(text: string): Readonly<Record<string, string>> {
  return Object.fromEntries(
    text.split(/\r?\n/).flatMap((line) => {
      const trimmed = line.trim();
      if (trimmed === "" || trimmed.startsWith("#")) return [];
      const at = trimmed.indexOf("=");
      if (at <= 0) return [];
      const name = trimmed.slice(0, at).trim();
      const raw = trimmed.slice(at + 1).trim();
      const quoted =
        raw.length >= 2 &&
        (raw[0] === '"' || raw[0] === "'") &&
        raw[raw.length - 1] === raw[0];
      return [[name, quoted ? raw.slice(1, -1) : raw]];
    }),
  );
}

/** The variable that holds the code host's token. */
export const tokenVariable = "QUATILO_GITHUB_TOKEN";

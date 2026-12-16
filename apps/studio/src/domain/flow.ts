// A flow from the workspace's `flows/` folder, validated strictly against the
// catalog and refused whole on any problem (docs/architecture/studio.md, "The
// flow a run uses"; specs/007-studio/contracts/workspace.md).
import { tag, thinkingPattern } from "@quatilo/contracts";
import { z } from "zod";
import {
  type Catalog,
  componentOf,
  isProblems,
  isStringValue,
  issuesOf,
  type Json,
  type Problems,
  propsProblems,
  safeName,
  safeNamePattern,
  valueTypeOf,
} from "./catalog.ts";

const stepId = z
  .string()
  .regex(safeNamePattern, "must be a safe name")
  .max(48, "must be at most 48 characters");

const fieldSchema = z.strictObject({
  name: safeName,
  component: safeName,
  props: z.record(z.string(), z.json()).optional(),
  readOnly: z.boolean().optional(),
  required: z.boolean().optional(),
});

const modelSchema = z.string().regex(/^[^/]+\/.+$/, "must be provider/model");
const thinkingSchema = z
  .string()
  .regex(
    thinkingPattern,
    "must be lowercase letters, digits and dashes, at most 32 characters",
  );
const positive = z.number().int().positive();

const stepSchema = z.strictObject({
  id: stepId,
  name: z.string().min(1),
  rollout: z.literal(true).optional(),
  fields: z.array(fieldSchema).min(1),
  skills: z
    .strictObject({ start: safeName.optional(), revision: safeName.optional() })
    .optional(),
  session: z
    .strictObject({
      model: modelSchema.optional(),
      thinking: thinkingSchema.optional(),
      contextLimit: positive.optional(),
      timeoutSeconds: positive.optional(),
    })
    .optional(),
  code: z
    .strictObject({
      read: z.literal(true),
      services: z.array(safeName).min(1).optional(),
    })
    .optional(),
  rule: z
    .strictObject({
      minPeople: z.number().int().min(1),
      roles: z.array(safeName).optional(),
    })
    .optional(),
  tags: z
    .strictObject({
      apply: z.array(tag).min(1).optional(),
      remove: z.array(tag).min(1).optional(),
    })
    .optional(),
});

const flowSchema = z.strictObject({
  version: positive,
  id: stepId,
  name: z.string().min(1),
  requires: z.array(stepId).optional(),
  title: z.strictObject({ step: stepId, field: safeName }).optional(),
  tags: z.array(tag).min(1).optional(),
  reopen: z.strictObject({ roles: z.array(safeName) }).optional(),
  steps: z.array(stepSchema).min(1),
});

export type FieldDecl = Readonly<{
  name: string;
  component: string;
  props: Readonly<Record<string, Json>>;
  readOnly: boolean;
  required: boolean;
}>;

export type Rule = Readonly<{ minPeople: number; roles: readonly string[] }>;

export type StepDecl = Readonly<{
  id: string;
  name: string;
  rollout?: true;
  fields: readonly FieldDecl[];
  skills: Readonly<{ start?: string; revision?: string }>;
  session: Readonly<{
    model?: string;
    thinking?: string;
    contextLimit?: number;
    timeoutSeconds?: number;
  }>;
  code?: Readonly<{ read: true; services?: readonly string[] }>;
  rule: Rule;
  /** The tags the step applies to and removes from the artifact when it finishes. */
  tags?: TagChange;
}>;

export type TagChange = Readonly<{
  apply: readonly string[];
  remove: readonly string[];
}>;

export type Flow = Readonly<{
  version: number;
  id: string;
  name: string;
  /** The flows that must have a finished flow run on the artifact before this one starts. */
  requires: readonly string[];
  title?: Readonly<{ step: string; field: string }>;
  /** The tags the flow applies to the artifact when a run of it starts. */
  tags?: readonly string[];
  /** The roles that may reopen a finished step of a run of this flow; nobody may without it. */
  reopen?: Readonly<{ roles: readonly string[] }>;
  steps: readonly StepDecl[];
}>;

const repeated = (values: readonly string[]): string[] =>
  values.filter((v, i) => values.indexOf(v) !== i);

/** Validates one parsed flow file against the catalog. */
export function parseFlow(raw: unknown, catalog: Catalog): Flow | Problems {
  const parsed = flowSchema.safeParse(raw);
  if (!parsed.success) return { problems: issuesOf(parsed.error) };
  const flow = parsed.data;
  const titleStep = flow.steps.find((step) => step.id === flow.title?.step);
  const titleField = titleStep?.fields.find(
    (field) => field.name === flow.title?.field,
  );
  const titleComponent =
    titleField && componentOf(catalog, titleField.component);
  const problems = [
    ...(flow.title !== undefined &&
    (titleField === undefined ||
      !titleField.readOnly ||
      titleComponent === undefined ||
      !isStringValue(valueTypeOf(titleComponent)))
      ? ["title: must name a declared read-only string field"]
      : []),
    ...repeated(flow.requires ?? []).map(
      (id) => `requires: the flow id ${id} is repeated`,
    ),
    ...repeated(flow.tags ?? []).map((t) => `tags: the tag ${t} is repeated`),
    ...repeated(flow.reopen?.roles ?? []).map(
      (role) => `reopen.roles: the role ${role} is repeated`,
    ),
    ...repeated(flow.steps.map((s) => s.id)).map(
      (id) => `steps: the step id ${id} is repeated`,
    ),
    ...flow.steps.flatMap((step, s) => [
      ...(step.tags !== undefined &&
      step.tags.apply === undefined &&
      step.tags.remove === undefined
        ? [`steps.${s}.tags: names no tag to apply or remove`]
        : []),
      ...repeated(step.tags?.apply ?? []).map(
        (t) => `steps.${s}.tags.apply: the tag ${t} is repeated`,
      ),
      ...repeated(step.tags?.remove ?? []).map(
        (t) => `steps.${s}.tags.remove: the tag ${t} is repeated`,
      ),
      ...(step.tags?.apply ?? [])
        .filter((t) => step.tags?.remove?.includes(t))
        .map(
          (t) => `steps.${s}.tags: the tag ${t} is both applied and removed`,
        ),
      ...repeated(step.code?.services ?? []).map(
        (id) => `steps.${s}.code.services: the service id ${id} is repeated`,
      ),
      ...(step.skills?.start !== undefined && step.skills.revision === undefined
        ? [`steps.${s}.skills.revision: a revision skill is required`]
        : []),
      ...(step.rollout === true && step.skills?.start === undefined
        ? [`steps.${s}.skills.start: a rollout step requires a start skill`]
        : []),
      ...repeated(step.fields.map((f) => f.name)).map(
        (name) => `steps.${s}.fields: the field name ${name} is repeated`,
      ),
      ...repeated(step.rule?.roles ?? []).map(
        (role) => `steps.${s}.rule.roles: the role ${role} is repeated`,
      ),
      ...step.fields.flatMap((field, f) => {
        const at = `steps.${s}.fields.${f}`;
        const component = componentOf(catalog, field.component);
        if (component === undefined)
          return [`${at}.component: ${field.component} is not in the catalog`];
        return [
          ...propsProblems(component, field.props ?? {}, `${at}.props`),
          ...(field.readOnly &&
          field.required &&
          !step.skills?.start &&
          step.skills?.revision !== undefined
            ? [
                `${at}: a required read-only field needs a start skill to fill it`,
              ]
            : []),
        ];
      }),
    ]),
  ];
  if (problems.length > 0) return { problems };
  return {
    version: flow.version,
    id: flow.id,
    name: flow.name,
    requires: flow.requires ?? [],
    ...(flow.title === undefined ? {} : { title: flow.title }),
    ...(flow.tags === undefined ? {} : { tags: flow.tags }),
    ...(flow.reopen === undefined ? {} : { reopen: flow.reopen }),
    steps: flow.steps.map((step) => ({
      id: step.id,
      name: step.name,
      ...(step.rollout === undefined ? {} : { rollout: step.rollout }),
      fields: step.fields.map((field) => ({
        name: field.name,
        component: field.component,
        props: (field.props ?? {}) as Readonly<Record<string, Json>>,
        readOnly: field.readOnly ?? false,
        required: field.required ?? false,
      })),
      skills: step.skills ?? {},
      session: step.session ?? {},
      ...(step.code === undefined ? {} : { code: step.code }),
      rule: {
        minPeople: step.rule?.minPeople ?? 1,
        roles: step.rule?.roles ?? [],
      },
      ...(step.tags === undefined
        ? {}
        : {
            tags: {
              apply: step.tags.apply ?? [],
              remove: step.tags.remove ?? [],
            },
          }),
    })),
  };
}

/** A workspace file: its parsed YAML, or why it could not be read. */
export type WorkspaceFile =
  | Readonly<{ parsed: unknown }>
  | Readonly<{ unreadable: string }>;

export type FlowFile = Readonly<{ file: string; content: WorkspaceFile }>;

/** A workspace text file as it is, such as a round text, or why it cannot be read. */
export type WorkspaceText =
  | Readonly<{ text: string }>
  | Readonly<{ unreadable: string }>;

export type LoadedFlows = Readonly<{
  flows: readonly Flow[];
  refused: readonly Readonly<{ file: string; problems: readonly string[] }>[];
}>;

/** The requirement path from `from` back to itself, shortest first, or null when it is on no cycle. */
function cycleOf(
  from: string,
  requires: ReadonlyMap<string, readonly string[]>,
): readonly string[] | null {
  const next = (at: string) => requires.get(at) ?? [];
  const search = (
    frontier: readonly string[],
    parents: ReadonlyMap<string, string>,
  ): readonly string[] | null => {
    if (frontier.length === 0) return null;
    const back = frontier.find((at) => next(at).includes(from));
    if (back !== undefined) {
      const trail = (at: string): readonly string[] =>
        at === from ? [from] : [...trail(parents.get(at) as string), at];
      return [...trail(back), from];
    }
    const pairs = frontier.flatMap((at) =>
      next(at)
        .filter((id) => id !== from && requires.has(id) && !parents.has(id))
        .map((id) => [id, at] as const),
    );
    return search(
      [...new Set(pairs.map(([id]) => id))],
      new Map([...pairs.toReversed(), ...parents]),
    );
  };
  return search([from], new Map());
}

/**
 * Refuses every flow on a requirement cycle, then, until nothing changes,
 * every flow that requires an id that is not a loaded flow, so each loaded
 * flow's requirements are loaded flows.
 */
function requirementProblems(
  flows: readonly Flow[],
): ReadonlyMap<string, readonly string[]> {
  const requires = new Map(flows.map((f) => [f.id, f.requires]));
  const cascade = (
    refused: ReadonlyMap<string, readonly string[]>,
  ): ReadonlyMap<string, readonly string[]> => {
    const more = flows.flatMap((flow) => {
      if (refused.has(flow.id)) return [];
      const problems = flow.requires.flatMap((id) =>
        !requires.has(id)
          ? [`requires: no valid flow of the workspace has the id ${id}`]
          : refused.has(id)
            ? [`requires: the flow ${id} is refused`]
            : [],
      );
      return problems.length === 0 ? [] : [[flow.id, problems] as const];
    });
    return more.length === 0
      ? refused
      : cascade(new Map([...refused, ...more]));
  };
  return cascade(
    new Map(
      flows.flatMap((flow) => {
        const cycle = cycleOf(flow.id, requires);
        return cycle === null
          ? []
          : [
              [
                flow.id,
                [`requires: the flows form a cycle: ${cycle.join(" → ")}`],
              ] as const,
            ];
      }),
    ),
  );
}

/** Every flow of the folder: the valid ones, and each refused file with its problems. */
export function loadFlows(
  files: readonly FlowFile[],
  catalog: Catalog,
): LoadedFlows {
  const checked = files.map((file) => ({
    file: file.file,
    result:
      "unreadable" in file.content
        ? { problems: [`cannot be read: ${file.content.unreadable}`] }
        : parseFlow(file.content.parsed, catalog),
  }));
  const ids = checked.flatMap((c) =>
    isProblems(c.result) ? [] : [c.result.id],
  );
  const duplicated = new Set(repeated(ids));
  const parsed = checked.flatMap((c) =>
    isProblems(c.result) || duplicated.has(c.result.id) ? [] : [c.result],
  );
  const unmet = requirementProblems(parsed);
  const refused = checked.flatMap((c) =>
    isProblems(c.result)
      ? [{ file: c.file, problems: c.result.problems }]
      : duplicated.has(c.result.id)
        ? [
            {
              file: c.file,
              problems: [`id: another flow file uses the id ${c.result.id}`],
            },
          ]
        : unmet.has(c.result.id)
          ? [{ file: c.file, problems: unmet.get(c.result.id) ?? [] }]
          : [],
  );
  const flows = parsed.filter((f) => !unmet.has(f.id));
  return {
    flows: flows.toSorted((a, b) => a.id.localeCompare(b.id)),
    refused: refused.toSorted((a, b) => a.file.localeCompare(b.file)),
  };
}

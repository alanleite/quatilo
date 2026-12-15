// The workspace's catalog: the components a step's fields may use, each with
// its props and the prop that holds the value (docs/architecture/studio.md,
// "The catalog"; specs/007-studio/contracts/workspace.md).
import { z } from "zod";
import {
  catalogValueSchema,
  type SchemaValueType,
  schemaIsString,
  schemaValueProblems,
} from "./value-schema.ts";

export type { Json } from "./json.ts";

export const safeNamePattern = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const safeName = z
  .string()
  .regex(
    safeNamePattern,
    "must be lowercase letters, digits and hyphens, starting with a letter or digit, at most 64 characters",
  );

type ScalarType = Readonly<{
  type: "string" | "integer" | "number" | "boolean";
}>;
type ChoiceType = Readonly<{ type: "choice"; values: readonly string[] }>;
type ListType = Readonly<{ type: "list"; items: ValueType }>;

/** The type of a prop or a value, without whether it is required. */
export type ValueType = ScalarType | ChoiceType | ListType | SchemaValueType;

export type PropType = ValueType & Readonly<{ required?: boolean }>;

export type Component = Readonly<{
  description: string;
  value: string;
  props: Readonly<Record<string, PropType>>;
}>;

export type Catalog = Readonly<{
  components: Readonly<Record<string, Component>>;
}>;

const valueTypeSchema: z.ZodType<ValueType> = z.lazy(() =>
  z.union([
    z.strictObject({
      type: z.enum(["string", "integer", "number", "boolean"]),
    }),
    z.strictObject({
      type: z.literal("choice"),
      values: z.array(z.string().min(1)).min(1),
    }),
    z.strictObject({ type: z.literal("list"), items: valueTypeSchema }),
  ]),
);

const propTypeSchema = z.union([
  z.strictObject({
    schema: catalogValueSchema,
    required: z.boolean().optional(),
  }),
  z.strictObject({
    type: z.enum(["string", "integer", "number", "boolean"]),
    required: z.boolean().optional(),
  }),
  z.strictObject({
    type: z.literal("choice"),
    values: z.array(z.string().min(1)).min(1),
    required: z.boolean().optional(),
  }),
  z.strictObject({
    type: z.literal("list"),
    items: valueTypeSchema,
    required: z.boolean().optional(),
  }),
]);

const catalogSchema = z.strictObject({
  components: z.record(
    safeName,
    z.strictObject({
      description: z.string().min(1),
      value: z.string().min(1),
      props: z.record(z.string().min(1), propTypeSchema),
    }),
  ),
});

/** Zod issues as `path: message` lines. */
export const issuesOf = (error: z.ZodError, prefix = ""): string[] =>
  error.issues.map((issue) => {
    const path = [prefix, ...issue.path.map(String)].filter(Boolean).join(".");
    return path === "" ? issue.message : `${path}: ${issue.message}`;
  });

export type Problems = Readonly<{ problems: readonly string[] }>;

export const isProblems = (value: unknown): value is Problems =>
  typeof value === "object" &&
  value !== null &&
  Array.isArray((value as { problems?: unknown }).problems);

/** A component of the catalog by name, never an inherited property such as `constructor`. */
export const componentOf = (
  catalog: Catalog,
  name: string,
): Component | undefined =>
  Object.hasOwn(catalog.components, name)
    ? catalog.components[name]
    : undefined;

/** Validates a parsed `catalog.yaml`: each component's value names one of its props. */
export function parseCatalog(raw: unknown): Catalog | Problems {
  const parsed = catalogSchema.safeParse(raw);
  if (!parsed.success) return { problems: issuesOf(parsed.error, "catalog") };
  const problems = Object.entries(parsed.data.components).flatMap(
    ([name, component]) => [
      ...(Object.hasOwn(component.props, component.value)
        ? []
        : [
            `catalog.components.${name}.value: names ${component.value}, which is not one of its props`,
          ]),
      ...Object.entries(component.props)
        .filter(([key, prop]) => "schema" in prop && key !== component.value)
        .map(
          ([key]) =>
            `catalog.components.${name}.props.${key}: only the value prop can use a schema`,
        ),
    ],
  );
  return problems.length > 0 ? { problems } : parsed.data;
}

/** The type of a component's value, from the prop its `value` names. */
export function valueTypeOf(component: Component): ValueType {
  const { required: _, ...type } = component.props[component.value] as PropType;
  return type as ValueType;
}

export const isStringValue = (type: ValueType): boolean =>
  "schema" in type ? schemaIsString(type.schema) : type.type === "string";

/** Empty means absent, null, an empty string or an empty list. */
export const isEmpty = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  value === "" ||
  (Array.isArray(value) && value.length === 0);

/** Why a value is not of a type, or none. */
export function valueProblems(
  type: ValueType,
  value: unknown,
  at: string,
): string[] {
  if ("schema" in type) return schemaValueProblems(type.schema, value, at);
  switch (type.type) {
    case "string":
      return typeof value === "string" ? [] : [`${at}: must be a string`];
    case "integer":
      return Number.isInteger(value) ? [] : [`${at}: must be an integer`];
    case "number":
      return typeof value === "number" && Number.isFinite(value)
        ? []
        : [`${at}: must be a number`];
    case "boolean":
      return typeof value === "boolean" ? [] : [`${at}: must be a boolean`];
    case "choice":
      return typeof value === "string" && type.values.includes(value)
        ? []
        : [`${at}: must be one of ${type.values.join(", ")}`];
    case "list":
      return Array.isArray(value)
        ? value.flatMap((item, i) =>
            valueProblems(type.items, item, `${at}.${i}`),
          )
        : [`${at}: must be a list`];
  }
}

/**
 * Why a field's props do not fit its component: a prop the component does
 * not have, the value prop, a prop of the wrong type, a required prop missing.
 */
export function propsProblems(
  component: Component,
  props: Readonly<Record<string, unknown>>,
  at: string,
): string[] {
  const unknown = Object.keys(props).flatMap((key) =>
    key === component.value
      ? [`${at}.${key}: is the value's prop; a field's value is not a prop`]
      : Object.hasOwn(component.props, key)
        ? []
        : [`${at}.${key}: is not a prop of the component`],
  );
  const typed = Object.entries(props).flatMap(([key, value]) => {
    const type = component.props[key];
    if (type === undefined || key === component.value) return [];
    const { required: _, ...valueType } = type;
    return valueProblems(valueType as ValueType, value, `${at}.${key}`);
  });
  const missing = Object.entries(component.props).flatMap(([key, type]) =>
    type.required && key !== component.value && !Object.hasOwn(props, key)
      ? [`${at}.${key}: is required`]
      : [],
  );
  return [...unknown, ...typed, ...missing];
}

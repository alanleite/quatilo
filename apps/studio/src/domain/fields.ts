// A version's field structure, and the checks of the `fields.json` a round
// returns (docs/architecture/studio.md, "Recording a version";
// specs/007-studio/data-model.md, "Validation of a round's result").
import { z } from "zod";
import {
  type Catalog,
  componentOf,
  isEmpty,
  type Json,
  propsProblems,
  safeNamePattern,
  type ValueType,
  valueProblems,
  valueTypeOf,
} from "./catalog.ts";
import type { FieldDecl } from "./flow.ts";
import { json } from "./json.ts";

/**
 * A field of a recorded version: its component, props and value type, copied
 * when the version is recorded, so the version never needs the catalog again.
 */
export type Field = Readonly<{
  name: string;
  component: string;
  props: Readonly<Record<string, Json>>;
  valueType: ValueType;
  readOnly: boolean;
  required: boolean;
  /** Only on a read-only field: what AI wrote. */
  value?: Json;
}>;

/** A step's declared fields as the fields of a version, with no value. */
export function declaredFields(
  fields: readonly FieldDecl[],
  catalog: Catalog,
): readonly Field[] | Readonly<{ problems: readonly string[] }> {
  const missing = fields.filter((f) => !componentOf(catalog, f.component));
  if (missing.length > 0)
    return {
      problems: missing.map(
        (f) => `field ${f.name}: ${f.component} is not in the catalog`,
      ),
    };
  return fields.map((f) => ({
    ...f,
    valueType: valueTypeOf(
      componentOf(catalog, f.component) as NonNullable<
        ReturnType<typeof componentOf>
      >,
    ),
  }));
}

const resultSchema = z.strictObject({
  fields: z.array(
    z.strictObject({
      name: z.string(),
      component: z.string(),
      props: z.record(z.string(), z.json()),
      readOnly: z.boolean(),
      required: z.boolean(),
      value: json.optional(),
    }),
  ),
});

/** Equal as JSON, whatever the order of object keys. */
export const sameJson = (a: unknown, b: unknown): boolean =>
  JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

const sorted = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(sorted)
    : typeof value === "object" && value !== null
      ? Object.fromEntries(
          Object.entries(value)
            .toSorted(([a], [b]) => a.localeCompare(b))
            .map(([k, v]) => [k, sorted(v)]),
        )
      : value;

export type FieldsCheck =
  | Readonly<{ ok: true; fields: readonly Field[] }>
  | Readonly<{ ok: false; problems: readonly string[] }>;

const hasOutputValue = (
  value: Json | undefined,
  type: ValueType,
): value is Json =>
  value !== undefined && ("schema" in type || !isEmpty(value));

function outputProblems(
  field: z.infer<typeof resultSchema>["fields"][number],
  type: ValueType,
  at: string,
): string[] {
  if (!field.readOnly)
    return field.value === undefined
      ? []
      : [`${at}: an input has no value; only read-only fields do`];
  if (field.required && isEmpty(field.value))
    return [`${at}: a required read-only field needs a value`];
  return hasOutputValue(field.value, type)
    ? valueProblems(type, field.value, `${at} value`)
    : [];
}

/**
 * Checks the parsed `fields.json` of a round against the step's declared
 * fields and the catalog. Every problem is named; a field an earlier round
 * added may be kept, changed or dropped.
 */
export function checkFields(
  parsed: unknown,
  declared: readonly FieldDecl[],
  catalog: Catalog,
): FieldsCheck {
  const shape = resultSchema.safeParse(parsed);
  if (!shape.success)
    return {
      ok: false,
      problems: shape.error.issues.map(
        (i) =>
          `fields.json ${["", ...i.path.map(String)].join(".").slice(1) || "document"}: ${i.message}`,
      ),
    };
  const fields = shape.data.fields;
  const names = fields.map((f) => f.name);
  const problems = [
    ...fields.flatMap((field, i) => {
      const at = `fields.json field ${field.name || i}`;
      const component = componentOf(catalog, field.component);
      return [
        ...(safeNamePattern.test(field.name)
          ? []
          : [
              `${at}: the name must be a safe name: 1 to 64 lowercase letters, digits and dashes, starting with a letter or digit, such as which-partner`,
            ]),
        ...(names.indexOf(field.name) !== i
          ? [`${at}: the name is repeated`]
          : []),
        ...(component === undefined
          ? [`${at}: the component ${field.component} is not in the catalog`]
          : [
              ...propsProblems(component, field.props, `${at} props`),
              ...outputProblems(field, valueTypeOf(component), at),
            ]),
      ];
    }),
    ...declared.flatMap((d) => {
      const field = fields.find((f) => f.name === d.name);
      if (field === undefined)
        return [`fields.json: the declared field ${d.name} is missing`];
      return [
        ...(field.component === d.component
          ? []
          : [
              `fields.json field ${d.name}: the component must stay ${d.component}`,
            ]),
        ...(sameJson(field.props, d.props)
          ? []
          : [`fields.json field ${d.name}: the props must stay as declared`]),
        ...((!d.readOnly || field.readOnly) && field.required === d.required
          ? []
          : [
              `fields.json field ${d.name}: readOnly and required must stay as declared`,
            ]),
      ];
    }),
  ];
  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    fields: fields.map((f) => {
      const component = componentOf(catalog, f.component) as NonNullable<
        ReturnType<typeof componentOf>
      >;
      const valueType = valueTypeOf(component);
      return {
        name: f.name,
        component: f.component,
        props: f.props as Readonly<Record<string, Json>>,
        valueType,
        readOnly: f.readOnly,
        required: f.required,
        ...(f.readOnly && hasOutputValue(f.value, valueType)
          ? { value: f.value }
          : {}),
      };
    }),
  };
}

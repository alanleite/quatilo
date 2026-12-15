// How the page shows a version's fields: their labels, whether the component
// map holds their component, whether AI added them, the value shown, and the
// drafts a person types into their own inputs. Nothing here knows a flow, a
// step or a field by name: everything comes from the version's structure.
import type { Field, Json } from "./api.ts";

export type FieldView = Readonly<{
  name: string;
  label: string;
  component: string;
  props: Field["props"];
  known: boolean;
  readOnly: boolean;
  required: boolean;
  added: boolean;
  /** A read-only field's value, or the caller's own input; null when empty. */
  value: Json;
  placeholder: string | null;
  maxLength: number | null;
}>;

const text = (value: Json | undefined): string | null =>
  typeof value === "string" && value.trim() !== "" ? value : null;

/**
 * A field as the page shows it. An input shows only the caller's own value,
 * `input`: never another person's, whatever else the response holds.
 */
export function fieldView(
  field: Field,
  declared: readonly string[],
  known: readonly string[],
): FieldView {
  const maxLength = field.props.maxLength;
  return {
    name: field.name,
    label: text(field.props.label) ?? field.name,
    component: field.component,
    props: field.props,
    known: known.includes(field.component),
    readOnly: field.readOnly,
    required: field.required,
    added: !declared.includes(field.name),
    value: (field.readOnly ? field.value : field.input) ?? null,
    placeholder: text(field.props.placeholder),
    maxLength:
      typeof maxLength === "number" && Number.isInteger(maxLength)
        ? maxLength
        : null,
  };
}

/** Whether a value counts as filled: not null and not blank text. */
export const isFilled = (value: Json): boolean =>
  value !== null &&
  !(typeof value === "string" && value.trim() === "") &&
  !(Array.isArray(value) && value.length === 0);

/** A value as one line of text, for an input's box and for data shown as is. */
export function valueText(value: Json): string {
  if (value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean")
    return String(value);
  return JSON.stringify(value, null, 2);
}

/**
 * What a person typed into an input and has not saved: the version it was
 * typed on, the text, and its parsed value or a problem.
 */
export type Draft = Readonly<
  | { version: number; text: string; value: Json; problem: null }
  | { version: number; text: string; value: null; problem: string }
>;

export const valueDraft = (value: Json, version: number): Draft => ({
  version,
  text: valueText(value),
  value,
  problem: null,
});

/** An optional minus sign, digits, and optionally a point and more digits. */
const decimal = /^-?\d+(\.\d+)?$/;

/** The value a component's input gives for the text typed; blank text clears the input. */
export function parseInput(
  component: string,
  typed: string,
  version: number,
): Draft {
  if (typed.trim() === "")
    return { version, text: typed, value: null, problem: null };
  if (component === "number")
    return decimal.test(typed.trim())
      ? { version, text: typed, value: Number(typed.trim()), problem: null }
      : { version, text: typed, value: null, problem: "Not a number" };
  return { version, text: typed, value: typed, problem: null };
}

export type Drafts = Readonly<Record<string, Draft>>;

/** The drafts typed on `version`; a draft of another version is dropped, never saved. */
export const draftsOf = (drafts: Drafts, version: number | null): Drafts =>
  Object.fromEntries(
    Object.entries(drafts).filter(([, d]) => d.version === version),
  );

/** A draft that differs from the saved value: it still needs saving. */
export const isUnsaved = (draft: Draft | undefined, saved: Json): boolean =>
  draft !== undefined &&
  (draft.problem !== null || orderedJson(draft.value) !== orderedJson(saved));

function orderedJson(value: Json): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item !== null && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .toSorted()
            .map((key) => [
              key,
              (item as Readonly<Record<string, unknown>>)[key],
            ]),
        )
      : item,
  );
}

/** The value an input holds now for the person: their draft when they typed one, else what they saved. */
export const currentValue = (field: FieldView, drafts: Drafts): Json => {
  const draft = drafts[field.name];
  return draft === undefined ? field.value : draft.value;
};

/** Required inputs the person has left empty or invalid, by label. */
export function missingInputs(
  fields: readonly FieldView[],
  drafts: Drafts,
): readonly string[] {
  return fields
    .filter((f) => !f.readOnly && f.required)
    .filter(
      (f) =>
        (drafts[f.name]?.problem ?? null) !== null ||
        !isFilled(currentValue(f, drafts)),
    )
    .map((f) => f.label);
}

/** Inputs whose draft is not a valid value, by label. */
export const invalidInputs = (
  fields: readonly FieldView[],
  drafts: Drafts,
): readonly string[] =>
  fields
    .filter((f) => !f.readOnly && (drafts[f.name]?.problem ?? null) !== null)
    .map((f) => f.label);

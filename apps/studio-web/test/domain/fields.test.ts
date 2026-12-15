import { expect, test } from "bun:test";
import type { Field } from "../../src/domain/api.ts";
import {
  currentValue,
  draftsOf,
  fieldView,
  invalidInputs,
  isFilled,
  isUnsaved,
  missingInputs,
  parseInput,
  valueDraft,
  valueText,
} from "../../src/domain/fields.ts";

const known = ["text", "textarea", "number"];

const input: Field = {
  name: "partner",
  component: "text",
  props: { label: "Which partner?", placeholder: "A name", maxLength: 80 },
  readOnly: false,
  required: true,
  input: "Mine",
  value: "should never show",
};

test("an input shows only the caller's own value, never anything else the field holds (CI-001)", () => {
  const view = fieldView(input, ["partner"], known);
  expect(view.value).toBe("Mine");
  expect(fieldView({ ...input, input: null }, [], known).value).toBeNull();
  expect(fieldView({ ...input, input: undefined }, [], known).value).toBeNull();
});

test("a field's label, placeholder, length, component and whether AI added it", () => {
  expect(fieldView(input, ["partner"], known)).toEqual({
    name: "partner",
    label: "Which partner?",
    component: "text",
    props: input.props,
    known: true,
    readOnly: false,
    required: true,
    added: false,
    value: "Mine",
    placeholder: "A name",
    maxLength: 80,
  });
  const bare = fieldView(
    {
      name: "score",
      component: "rating",
      props: { label: 3, maxLength: 1.5 },
      readOnly: true,
      required: false,
      value: { stars: 4 },
    },
    ["partner"],
    known,
  );
  expect(bare).toMatchObject({
    label: "score",
    known: false,
    added: true,
    value: { stars: 4 },
    placeholder: null,
    maxLength: null,
  });
});

test("structured component drafts retain JSON types and ignore object key order", () => {
  const value = { ready: false, point: [0, 1] };
  const draft = valueDraft(value, 3);
  expect(draft.value).toEqual(value);
  expect(draft.version).toBe(3);
  expect(isUnsaved(draft, { point: [0, 1], ready: false })).toBe(false);
  expect(isUnsaved(draft, { point: [0, 1], ready: "false" })).toBe(true);
  expect(isFilled([])).toBe(false);
});

test("a number input accepts only a decimal number; blank clears", () => {
  expect(parseInput("number", "12", 1)).toEqual({
    version: 1,
    text: "12",
    value: 12,
    problem: null,
  });
  expect(parseInput("number", " -3 ", 1).value).toBe(-3);
  expect(parseInput("number", "2.5", 1).value).toBe(2.5);
  for (const text of ["1e3", "0x10", "Infinity", "abc", "1.", ".5", "--1"])
    expect(parseInput("number", text, 1)).toEqual({
      version: 1,
      text,
      value: null,
      problem: "Not a number",
    });
  expect(parseInput("number", "  ", 1)).toEqual({
    version: 1,
    text: "  ",
    value: null,
    problem: null,
  });
  expect(parseInput("textarea", "Hello", 2)).toEqual({
    version: 2,
    text: "Hello",
    value: "Hello",
    problem: null,
  });
});

test("drafts belong to their version; another version's drafts are dropped", () => {
  const drafts = {
    a: parseInput("text", "x", 1),
    b: parseInput("text", "y", 2),
  };
  expect(Object.keys(draftsOf(drafts, 2))).toEqual(["b"]);
  expect(draftsOf(drafts, null)).toEqual({});
});

test("required inputs empty or invalid in what was saved or typed", () => {
  const fields = [
    fieldView({ ...input, input: null }, [], known),
    fieldView(
      {
        name: "n",
        component: "number",
        props: { label: "N" },
        readOnly: false,
        required: true,
        input: 4,
      },
      [],
      known,
    ),
    fieldView(
      {
        name: "o",
        component: "text",
        props: { label: "Optional" },
        readOnly: false,
        required: false,
        input: null,
      },
      [],
      known,
    ),
    fieldView(
      {
        name: "r",
        component: "text",
        props: { label: "AI" },
        readOnly: true,
        required: true,
        value: null,
      },
      [],
      known,
    ),
  ];
  expect(missingInputs(fields, {})).toEqual(["Which partner?"]);
  expect(
    missingInputs(fields, { partner: parseInput("text", "Typed", 1) }),
  ).toEqual([]);
  expect(
    missingInputs(fields, {
      n: parseInput("number", " ", 1),
      partner: parseInput("text", "x", 1),
    }),
  ).toEqual(["N"]);
  expect(invalidInputs(fields, { n: parseInput("number", "four", 1) })).toEqual(
    ["N"],
  );
  expect(currentValue(fields[1] as never, {})).toBe(4);
  expect(
    currentValue(fields[1] as never, { n: parseInput("number", "", 1) }),
  ).toBeNull();
});

test("filled, unsaved and shown values", () => {
  expect([null, "", "  ", "x", 0, false].map(isFilled)).toEqual([
    false,
    false,
    false,
    true,
    true,
    true,
  ]);
  expect(isUnsaved(undefined, "x")).toBe(false);
  expect(isUnsaved(parseInput("text", "x", 1), "x")).toBe(false);
  expect(isUnsaved(parseInput("text", "y", 1), "x")).toBe(true);
  expect(isUnsaved(parseInput("number", "z", 1), null)).toBe(true);
  expect(valueText(null)).toBe("");
  expect(valueText(3)).toBe("3");
  expect(valueText({ a: 1 })).toBe('{\n  "a": 1\n}');
});

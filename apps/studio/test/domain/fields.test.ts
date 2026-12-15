// The checks of a round's fields.json, one case per problem (SC-003).
import { describe, expect, test } from "bun:test";
import { checkFields } from "../../src/domain/fields.ts";
import { catalog, idea } from "../../src/testing/fixtures.ts";

const declared = idea.steps[1]?.fields ?? [];
const problem = {
  name: "problem",
  component: "textarea",
  props: { label: "Problem" },
  readOnly: true,
  required: true,
  value: "Slow",
};
const audience = {
  name: "audience",
  component: "textarea",
  props: { label: "Audience" },
  readOnly: true,
  required: true,
  value: "Buyers",
};
const check = (fields: unknown[]) => checkFields({ fields }, declared, catalog);
const problems = (fields: unknown[]) => {
  const result = check(fields);
  return result.ok ? [] : result.problems;
};

describe("a round's fields.json", () => {
  test("a declared input may become read-only with a value", () => {
    const input = {
      name: "answer",
      component: "text",
      props: { label: "Answer" },
      readOnly: false,
      required: true,
    };
    expect(
      checkFields(
        { fields: [{ ...input, readOnly: true, value: "Answer" }] },
        [input],
        catalog,
      ).ok,
    ).toBe(true);
  });

  test("the declared fields with values pass, and an added catalog field is kept with its value type", () => {
    const result = check([
      problem,
      audience,
      {
        name: "size",
        component: "number",
        props: { label: "Size" },
        readOnly: true,
        required: false,
        value: 3,
      },
    ]);
    expect(result.ok).toBe(true);
    if (result.ok)
      expect(result.fields[2]).toMatchObject({
        name: "size",
        valueType: { type: "number" },
        value: 3,
      });
  });

  const cases: [string, unknown[], string][] = [
    [
      "a dropped declared field",
      [problem],
      "the declared field audience is missing",
    ],
    [
      "a changed component",
      [problem, { ...audience, component: "text" }],
      "the component must stay textarea",
    ],
    [
      "changed props",
      [problem, { ...audience, props: { label: "Who" } }],
      "the props must stay as declared",
    ],
    [
      "a changed readOnly",
      [problem, { ...audience, readOnly: false, value: undefined }],
      "readOnly and required must stay as declared",
    ],
    [
      "a component not in the catalog",
      [
        problem,
        audience,
        {
          name: "x",
          component: "slider",
          props: {},
          readOnly: false,
          required: false,
        },
      ],
      "the component slider is not in the catalog",
    ],
    [
      "a prop the component does not have",
      [
        problem,
        audience,
        {
          name: "x",
          component: "text",
          props: { label: "X", color: "red" },
          readOnly: false,
          required: false,
        },
      ],
      "x props.color: is not a prop of the component",
    ],
    [
      "a required prop missing",
      [
        problem,
        audience,
        {
          name: "x",
          component: "text",
          props: {},
          readOnly: false,
          required: false,
        },
      ],
      "x props.label: is required",
    ],
    [
      "a prop of the wrong type",
      [
        problem,
        audience,
        {
          name: "x",
          component: "textarea",
          props: { label: "X", maxLength: "ten" },
          readOnly: false,
          required: false,
        },
      ],
      "maxLength: must be an integer",
    ],
    [
      "a required read-only field without a value",
      [problem, { ...audience, value: "" }],
      "a required read-only field needs a value",
    ],
    [
      "a value of the wrong type",
      [problem, { ...audience, value: 42 }],
      "value: must be a string",
    ],
    [
      "a value on an input",
      [
        problem,
        audience,
        {
          name: "q",
          component: "text",
          props: { label: "Q" },
          readOnly: false,
          required: true,
          value: "x",
        },
      ],
      "an input has no value",
    ],
    [
      "an inherited property as a component",
      [
        problem,
        audience,
        {
          name: "x",
          component: "constructor",
          props: {},
          readOnly: false,
          required: false,
        },
      ],
      "the component constructor is not in the catalog",
    ],
    ["a repeated name", [problem, audience, audience], "the name is repeated"],
    [
      "an unsafe name",
      [
        problem,
        audience,
        {
          name: "Bad Name",
          component: "text",
          props: { label: "Q" },
          readOnly: false,
          required: false,
        },
      ],
      "the name must be a safe name: 1 to 64 lowercase letters, digits and dashes",
    ],
  ];
  for (const [name, fields, says] of cases)
    test(`${name} is refused`, () => {
      expect(problems(fields).join("\n")).toContain(says);
    });

  test("a document that is not { fields: [...] } is refused", () => {
    const result = checkFields([1], declared, catalog);
    expect(result.ok).toBe(false);
    expect(checkFields({ fields: [], extra: 1 }, [], catalog).ok).toBe(false);
  });
});

import { expect, test } from "bun:test";
import {
  isEmpty,
  isProblems,
  parseCatalog,
  valueProblems,
  valueTypeOf,
} from "../src/domain/catalog.ts";

const catalogFor = (schema: unknown) =>
  parseCatalog({
    components: {
      shape: {
        description: "Custom data",
        value: "data",
        props: { data: { schema } },
      },
    },
  });

function checked(schema: unknown, value: unknown) {
  const catalog = catalogFor(schema);
  if (isProblems(catalog)) throw new Error(catalog.problems.join("\n"));
  const component = catalog.components.shape;
  if (!component) throw new Error("missing test component");
  return valueProblems(valueTypeOf(component), value, "value");
}

test("supported JSON Schema constraints retain their meaning", () => {
  for (const [schema, accepted, refused] of [
    [{ type: "object" }, { extra: true }, []],
    [{ type: "object", additionalProperties: false }, {}, { extra: true }],
    [
      {
        type: "object",
        properties: { ready: { type: "boolean" } },
        required: ["ready"],
      },
      { ready: false },
      {},
    ],
    [{ type: "integer", minimum: 0, maximum: 2 }, 0, 1.5],
    [{ type: "number", minimum: 0, maximum: 2 }, 0.5, 3],
    [{ type: "string", minLength: 1, maxLength: 1 }, "🖼", "aa"],
    [
      { type: "array", items: { type: "boolean" }, minItems: 1, maxItems: 1 },
      [false],
      [],
    ],
    [
      {
        type: "object",
        properties: { values: { type: "array", maxItems: 0 } },
      },
      { values: [] },
      { values: [false] },
    ],
    [{ type: "null" }, null, "null"],
    [{ enum: [false, "a"] }, false, true],
    [{ const: 0 }, 0, 1],
  ] as const) {
    expect(checked(schema, accepted)).toEqual([]);
    expect(checked(schema, refused)).not.toEqual([]);
  }
  expect(checked(true, {})).toEqual([]);
  expect(checked(false, {})).not.toEqual([]);
  expect([null, "", [], false, 0, {}].map(isEmpty)).toEqual([
    true,
    true,
    true,
    false,
    false,
    false,
  ]);
});

test("JSON object properties do not inherit values from Object.prototype", () => {
  const nested = {
    type: "object",
    properties: { constructor: { type: "string" } },
  };
  const schema = { type: "array", items: nested };
  expect(checked(schema, [{}, { constructor: "own value" }])).toEqual([]);
  expect(checked(schema, [{ constructor: 2 }])).not.toEqual([]);
  expect(checked({ ...nested, required: ["constructor"] }, {})).not.toEqual([]);
});

test("unsupported schemas are refused at catalog load", () => {
  for (const schema of [
    { type: "object", additionalProperties: { type: "string" } },
    { type: "object", required: ["missing"] },
    { type: "string", enum: ["one"] },
    { $ref: "https://example.invalid/schema" },
    { $ref: "#/$defs/a" },
    { type: "string", pattern: "a" },
    { type: ["null", "string"] },
    { $schema: "http://json-schema.org/draft-07/schema#", type: "string" },
    { type: "string", minLength: -1 },
  ]) {
    expect(isProblems(catalogFor(schema))).toBe(true);
  }
  expect(
    checked(
      {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "string",
      },
      "value",
    ),
  ).toEqual([]);
});

test("schema and value byte limits count UTF-8 JSON and nesting is bounded", () => {
  const prefix = JSON.stringify({ const: "é" });
  const filled = "é".padEnd(
    1 + 16 * 1024 - new TextEncoder().encode(prefix).length,
    "x",
  );
  expect(isProblems(catalogFor({ const: filled }))).toBe(false);
  expect(isProblems(catalogFor({ const: `${filled}x` }))).toBe(true);
  const value = "é".padEnd(64 * 1024 - 3, "x");
  expect(checked(true, value)).toEqual([]);
  expect(checked(true, `${value}x`)).not.toEqual([]);
  const nested = (
    value: unknown,
    levels: number,
    wrap: (value: unknown) => unknown,
  ) =>
    Array.from({ length: levels }).reduce<unknown>(
      (inner) => wrap(inner),
      value,
    );
  expect(
    checked(
      true,
      nested(false, 16, (x) => [x]),
    ),
  ).toEqual([]);
  expect(
    checked(
      true,
      nested(false, 17, (x) => [x]),
    ),
  ).not.toEqual([]);
  expect(
    isProblems(
      catalogFor(nested(true, 17, (items) => ({ type: "array", items }))),
    ),
  ).toBe(true);
});

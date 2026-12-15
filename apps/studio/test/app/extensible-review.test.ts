import { expect, test } from "bun:test";
import { catalogYaml, reviewYaml } from "../../src/testing/fixtures.ts";
import { studio } from "./harness.ts";

const point = {
  name: "point",
  component: "point",
  props: { label: "Point" },
  readOnly: false,
  required: true,
};
const preview = {
  name: "preview",
  component: "text",
  props: { label: "Preview" },
  readOnly: true,
  required: true,
  value: "A preview",
};

const pointSchema = {
  type: "object",
  properties: { x: { type: "number" }, visible: { type: "boolean" } },
  required: ["x", "visible"],
};

const catalogWith = (schema: unknown) => ({
  parsed: {
    components: {
      ...catalogYaml.components,
      point: {
        description: "A point",
        value: "value",
        props: { label: { type: "string", required: true }, value: { schema } },
      },
    },
  },
});

async function review(
  fields: readonly unknown[],
  start = false,
  schema: unknown = pointSchema,
) {
  const s = studio();
  s.workspace.files.catalog = catalogWith(schema);
  s.workspace.files.flows = [
    {
      file: "review.yaml",
      content: {
        parsed: {
          ...reviewYaml,
          steps: [
            {
              id: "spec",
              name: "Specify",
              skills: {
                ...(start ? { start: "write-spec" } : {}),
                revision: "revise-spec",
              },
              fields,
            },
          ],
        },
      },
    },
  ];
  await s.signIn("ana");
  const started = await s.call("POST", "/flow-runs", "ana", { flow: "review" });
  expect(started.status).toBe(201);
  return { s, step: `/flow-runs/${started.body.flowRun}/steps/spec` };
}

test("structured inputs keep the recorded validation after the catalog changes", async () => {
  const { s, step } = await review([point]);
  s.workspace.files.catalog = catalogWith({ type: "string" });
  const put = (value: unknown) =>
    s.call("PUT", `${step}/inputs/point`, "ana", { version: 1, value });
  expect((await put("new catalog would allow this")).body.error?.code).toBe(
    "invalid-value",
  );
  expect(
    (await put({ x: 0, visible: false, label: "\0" })).body.error?.code,
  ).toBe("invalid-value");
  expect(
    (await put({ x: 0, visible: false, label: "\ud800" })).body.error?.code,
  ).toBe("invalid-value");
  expect((await put({ x: 0, visible: false, sketch: "🖼" })).status).toBe(204);
  expect((await put(null)).status).toBe(204);
  const react = () =>
    s.call("POST", `${step}/reactions`, "ana", {
      version: 1,
      reaction: "request-revision",
    });
  expect((await react()).body.error?.code).toBe("required-input");
  const value = { x: 0, visible: false, sketch: "🖼" };
  expect((await put(value)).status).toBe(204);
  expect((await s.call("GET", step, "ana")).body.current).toMatchObject({
    fields: [{ name: "point", input: value }],
  });
  expect((await react()).status).toBe(201);
  expect(s.work().at(-1)?.event.payload).toMatchObject({
    input: { history: [{ reactions: [{ snapshot: { point: value } }] }] },
  });
});

test("a round refuses structured output that does not match its catalog", async () => {
  const { s, step } = await review([{ ...point, readOnly: true }], true);
  for (const value of [
    { x: "wrong", visible: false },
    { x: 0, visible: false, label: "\0" },
    { x: 0, visible: false, note: "🖼" },
  ]) {
    await s.endItem(s.work().at(-1)?.event.id as string, {
      kind: "completed",
      files: {
        "fields.json": JSON.stringify({
          fields: [{ ...point, readOnly: true, value }],
        }),
      },
    });
  }
  expect((await s.call("GET", step, "ana")).body.current).toMatchObject({
    number: 1,
    fields: [{ value: { x: 0, visible: false, note: "🖼" } }],
  });
  expect(s.work()).toHaveLength(3);
});

test("a round validates supplied empty values of optional schema-backed fields", async () => {
  const field = { ...point, required: false, readOnly: true };
  for (const { schema, empty, valid } of [
    { schema: { type: "array", minItems: 1 }, empty: [], valid: [0] },
    { schema: { type: "string", minLength: 1 }, empty: "", valid: "a" },
  ]) {
    const { s, step } = await review([field], true, schema);
    const complete = (value: unknown) =>
      s.endItem(s.work().at(-1)?.event.id as string, {
        kind: "completed",
        files: {
          "fields.json": JSON.stringify({ fields: [{ ...field, value }] }),
        },
      });
    await complete(empty);
    expect((await s.call("GET", step, "ana")).body.current).toBeNull();
    await complete(valid);
    expect((await s.call("GET", step, "ana")).body.current).toMatchObject({
      fields: [{ value: valid }],
    });
  }
});

test("a round preserves empty JSON when an optional schema accepts it", async () => {
  const fields = ["list", "text", "null", "omitted"].map((name) => ({
    ...point,
    name,
    required: false,
    readOnly: true,
  }));
  const { s, step } = await review(fields, true, true);
  const values = [[], "", null];
  await s.endItem(s.work().at(-1)?.event.id as string, {
    kind: "completed",
    files: {
      "fields.json": JSON.stringify({
        fields: fields.map((field, i) => ({ ...field, value: values[i] })),
      }),
    },
  });
  expect((await s.call("GET", step, "ana")).body.current).toMatchObject({
    fields: [
      { value: [] },
      { value: "" },
      { value: null },
      { name: "omitted" },
    ],
  });
});

test("comment anchors follow only their own version and survive revision history", async () => {
  const { s, step } = await review(
    [
      {
        name: preview.name,
        component: preview.component,
        props: preview.props,
        readOnly: true,
        required: true,
      },
    ],
    true,
  );
  const complete = (path: string) =>
    s.endItem(s.work().at(-1)?.event.id as string, {
      kind: "completed",
      files: {
        "fields.json": JSON.stringify({ fields: [preview] }),
        [path]: "<p>A preview</p>",
      },
    });
  const revise = (version: number) =>
    s.call("POST", `${step}/reactions`, "ana", {
      version,
      reaction: "request-revision",
    });
  const comment = (version: number, extra: Record<string, unknown> = {}) =>
    s.call("POST", `${step}/comments`, "ana", {
      version,
      field: "preview",
      text: "A note 🖼",
      ...extra,
    });
  await complete("screens/old.html");
  const anchor = {
    file: "screens/old.html",
    data: { x: 0, y: 0.5, label: "🖼" },
  };
  expect((await comment(1, { anchor })).status).toBe(201);
  expect((await comment(1)).status).toBe(201);
  expect((await revise(1)).status).toBe(201);
  expect(s.work().at(-1)?.event.payload).toMatchObject({
    input: { history: [{ comments: [{ anchor }, { text: "A note 🖼" }] }] },
  });
  await complete("screens/new.html");
  expect((await comment(1, { anchor })).body.error?.code).toBe("stale-version");
  expect((await comment(2, { anchor })).body.error?.code).toBe("not-found");
  expect(
    (await comment(2, { field: "missing", anchor })).body.error?.code,
  ).toBe("not-found");
  for (const data of [
    [],
    { label: "\0" },
    { label: "\ud800" },
    { label: `é${"a".repeat(4083)}` },
  ]) {
    expect((await comment(2, { anchor: { data } })).body.error?.code).toBe(
      "invalid-request",
    );
  }
  for (const text of ["\0", "\ud800"]) {
    expect((await comment(2, { text })).body.error?.code).toBe(
      "invalid-request",
    );
  }
  const bounded = { data: { label: `é${"a".repeat(4082)}` } };
  expect((await comment(2, { anchor: bounded })).status).toBe(201);
  const result = (await s.call("GET", step, "ana")).body;
  expect(result.current).toMatchObject({
    number: 2,
    comments: [{ anchor: bounded }],
  });
  expect(result.history).toMatchObject([
    { number: 1, comments: [{ anchor }, { text: "A note 🖼" }] },
  ]);
  expect(
    (result.history as { comments: Record<string, unknown>[] }[])[0]
      ?.comments[1],
  ).not.toHaveProperty("anchor");
});

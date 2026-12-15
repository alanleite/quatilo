// Reactions, inputs, comments and refusals through the API on the fakes
// (User Stories 2, 3 and 8; SC-002, SC-006, SC-007; CI-002, CI-003, CI-005).
import { describe, expect, test } from "bun:test";
import { handleFact } from "../../src/app/handle-fact.ts";
import { attachFile, setFileConsidered } from "../../src/app/library.ts";
import { reviewYaml } from "../../src/testing/fixtures.ts";
import { ideaAtShape, type Studio, shapedFields, studio } from "./harness.ts";

/** The review flow: one step, product and engineering, at least two people. */
async function review(s: Studio, ...people: string[]) {
  for (const p of people) await s.signIn(p);
  const started = await s.call("POST", "/flow-runs", people[0] ?? "ana", {
    flow: "review",
  });
  const flowRun = started.body.flowRun as string;
  return { flowRun, step: `/flow-runs/${flowRun}/steps/spec` };
}

async function reviewReadOnly(s: Studio, ...people: string[]) {
  const flow = structuredClone(reviewYaml);
  const steps = flow.steps.map((step) => ({
    ...step,
    fields: step.fields.map((field) => ({ ...field, readOnly: true })),
  }));
  s.workspace.files.flows = s.workspace.files.flows.map((file) =>
    file.file === "review.yaml"
      ? { ...file, content: { parsed: { ...flow, steps } } }
      : file,
  );
  return review(s, ...people);
}

const react = async (
  s: Studio,
  step: string,
  person: string,
  reaction: string,
  version = 1,
) => {
  const current = await s.call("GET", step, person);
  return s.call("POST", `${step}/reactions`, person, {
    version,
    reaction,
    selectionRevision: current.body.selectionRevision,
  });
};

const rollout = JSON.stringify({
  version: 1,
  area: "checkout",
  service: "api",
  environment: "production",
  flag: "checkout-v2",
  experiment: {
    name: "checkout-v2",
    variants: ["control", "treatment"],
    allocations: [50, 50],
    treatment: "treatment",
  },
  productMetric: { name: "completed", minimumSample: 1, anomalyRules: [] },
  protectionMetrics: [
    {
      name: "errors",
      worseWhen: "higher",
      absoluteLimit: 0,
      minimumSample: 1,
      anomalyRules: [],
    },
  ],
  minimumWindowDays: 7,
  checkEveryHours: 24,
  decisionCriteria: "Compare",
  irreversibleEffects: [],
});

async function selected(s: Studio) {
  const flow = structuredClone(reviewYaml);
  s.workspace.files.flows = [
    {
      file: "review.yaml",
      content: {
        parsed: {
          ...flow,
          steps: [
            {
              ...flow.steps[0],
              rollout: true,
              skills: { start: "write", revision: "revise" },
              fields: flow.steps[0].fields.map((field) => ({
                ...field,
                readOnly: true,
              })),
            },
          ],
        },
      },
    },
  ];
  return review(s, "ana", "bea");
}

const selectedFields = JSON.stringify({
  fields: reviewYaml.steps[0].fields.map((field) => ({
    ...field,
    readOnly: true,
    required: false,
  })),
});

describe("selected rollout approval", () => {
  test.each([
    ["missing pair", {}],
    ["incomplete rollout", { "spec.md": "draft", "rollout.json": "{}" }],
  ])(
    "a question with %s reaches the person, is revised and then approved",
    async (_name, files) => {
      const s = studio();
      const { step } = await selected(s);
      const questionFields = JSON.stringify({
        fields: [
          ...JSON.parse(selectedFields).fields,
          {
            name: "flag-name",
            component: "text",
            props: { label: "What is the flag?" },
            readOnly: false,
            required: true,
          },
        ],
      });
      await s.endItem(s.work()[0]?.event.id as string, {
        kind: "completed",
        files: { "fields.json": questionFields, ...files },
      });
      const view = (await s.call("GET", step, "ana")).body;
      expect(view.current).toMatchObject({
        number: 1,
        fields: expect.arrayContaining([
          expect.objectContaining({ name: "flag-name", readOnly: false }),
        ]),
      });
      expect(s.work()).toHaveLength(1);
      expect((await react(s, step, "ana", "approve")).body.error?.code).toBe(
        "inputs-require-review",
      );
      expect(
        (
          await s.call("PUT", `${step}/inputs/flag-name`, "ana", {
            version: 1,
            value: "checkout-v2",
          })
        ).status,
      ).toBe(204);
      expect((await react(s, step, "ana", "approve")).body.error?.code).toBe(
        "inputs-require-review",
      );
      expect((await react(s, step, "ana", "request-revision")).body).toEqual({
        state: "open",
      });
      await s.call("PUT", `${step}/inputs/flag-name`, "bea", {
        version: 1,
        value: "checkout-v2",
      });
      expect((await react(s, step, "bea", "request-revision")).body).toEqual({
        state: "writing",
      });
      await s.endItem(s.work().at(-1)?.event.id as string, {
        kind: "completed",
        files: {
          "fields.json": selectedFields,
          "spec.md": "completed spec",
          "rollout.json": rollout,
        },
      });
      expect((await react(s, step, "ana", "approve", 2)).body).toEqual({
        state: "open",
      });
      expect((await react(s, step, "bea", "approve", 2)).body).toEqual({
        state: "finished",
      });
    },
  );

  test.each(["spec.md", "rollout.json"])(
    "an editable version with missing %s content is retried without recording a version",
    async (path) => {
      const s = studio();
      await selected(s);
      const fields = JSON.stringify({
        fields: [
          ...JSON.parse(selectedFields).fields,
          {
            name: "question",
            component: "text",
            props: { label: "Question" },
            readOnly: false,
            required: false,
          },
        ],
      });
      const files = [
        {
          path: "fields.json",
          hash: s.content.put(fields),
          size: fields.length,
        },
        { path, hash: `sha256:${"f".repeat(64)}`, size: 10 },
      ];
      await s.ports.store.transaction(async (tx) => {
        await handleFact(
          s.ports,
          {
            type: "run.attempt-ended",
            causedBy: s.work()[0]?.event.id,
            payload: {
              item: "completed",
              result: { attempt: 1, outcome: "succeeded", output: { files } },
              attempts: null,
            },
          },
          tx,
        );
        return { commit: true, result: null };
      });
      expect(s.work()).toHaveLength(2);
      expect(
        s.committed().facts.some((f) => f.type === "version.recorded"),
      ).toBe(false);
      const payload = s.work().at(-1)?.event.payload as {
        input: { problems: string[] };
      };
      expect(payload.input.problems).toContain(
        `the content of ${path} is not stored`,
      );
    },
  );

  test.each([
    ["missing spec", { "rollout.json": rollout }],
    ["missing rollout", { "spec.md": "spec" }],
    [
      "nested files",
      { "nested/spec.md": "spec", "nested/rollout.json": rollout },
    ],
    ["empty spec", { "spec.md": "", "rollout.json": rollout }],
    ["malformed JSON", { "spec.md": "spec", "rollout.json": "{" }],
    ["invalid schema", { "spec.md": "spec", "rollout.json": "{}" }],
    [
      "mixed schedule",
      {
        "spec.md": "spec",
        "rollout.json": JSON.stringify({
          ...JSON.parse(rollout),
          checkEveryMinutes: 2,
        }),
      },
    ],
  ])("invalid round: %s", async (_name, files) => {
    const s = studio();
    await selected(s);
    await s.endItem(s.work()[0]?.event.id as string, {
      kind: "completed",
      files: { "fields.json": selectedFields, ...files },
    });
    expect(
      [...s.committed().artifacts.values()][0]?.runs[0]?.steps[0]?.state,
    ).toBe("writing");
    expect(s.work()).toHaveLength(2);
    expect(s.committed().facts.some((f) => f.type === "version.recorded")).toBe(
      false,
    );
  });

  test.each([
    ["duplicate spec", "duplicate"],
    ["mismatched content", "mismatch"],
    ["missing content", "missing"],
    ["invalid spec UTF-8", "spec-utf8"],
    ["invalid rollout UTF-8", "rollout-utf8"],
    ["failed read", "failed"],
  ])("refuses a round with %s", async (_name, failure) => {
    const s = studio();
    await selected(s);
    const files = [
      {
        path: "fields.json",
        hash: s.content.put(selectedFields),
        size: Buffer.byteLength(selectedFields),
      },
      { path: "spec.md", hash: s.content.put("spec"), size: 4 },
      {
        path: "rollout.json",
        hash: s.content.put(rollout),
        size: rollout.length,
      },
    ];
    const spec = files[1];
    const definition = files[2];
    if (!spec || !definition) throw new Error("missing fixture");
    if (failure === "duplicate") files.push({ ...spec });
    if (failure === "mismatch")
      s.content.plant(spec.hash, new TextEncoder().encode("other"));
    if (failure === "missing") spec.hash = `sha256:${"f".repeat(64)}`;
    if (failure === "spec-utf8")
      spec.hash = s.content.put(new Uint8Array([0xff]));
    if (failure === "rollout-utf8")
      definition.hash = s.content.put(new Uint8Array([0xff]));
    const content = s.ports.content;
    const ports =
      failure === "failed"
        ? {
            ...s.ports,
            content: {
              ...content,
              read: async (hash: string) => {
                if (hash === spec.hash) throw new Error("secret");
                return content.read(hash);
              },
            },
          }
        : s.ports;
    await ports.store.transaction(async (tx) => {
      await handleFact(
        ports,
        {
          type: "run.attempt-ended",
          causedBy: s.work()[0]?.event.id,
          payload: {
            item: "completed",
            result: { attempt: 1, outcome: "succeeded", output: { files } },
            attempts: null,
          },
        },
        tx,
      );
      return { commit: true, result: null };
    });
    expect(s.work()).toHaveLength(2);
    expect(
      s.committed().facts.some((fact) => fact.type === "version.recorded"),
    ).toBe(false);
    expect(JSON.stringify(s.committed().work)).not.toContain("secret");
  });

  test("frozen marker, every approval rechecks bytes and revision remains possible", async () => {
    const s = studio();
    const { flowRun, step } = await selected(s);
    s.workspace.files.flows = [];
    await s.endItem(s.work()[0]?.event.id as string, {
      kind: "completed",
      files: {
        "fields.json": selectedFields,
        "spec.md": "spec",
        "rollout.json": rollout,
      },
    });
    const run = [...s.committed().artifacts.values()][0]?.runs[0];
    expect(run?.flow.steps[0]?.rollout).toBe(true);
    const spec = run?.versions[0]?.files.find(
      (file) => file.path === "spec.md",
    );
    if (!spec) throw new Error("missing spec");
    expect((await react(s, step, "ana", "approve")).body).toEqual({
      state: "open",
    });
    s.content.plant(spec.hash, new TextEncoder().encode("corrupt"));
    const before = s.committed().facts.length;
    expect(
      (await react(s, step, "bea", "approve")).status,
    ).toBeGreaterThanOrEqual(400);
    expect(
      (await react(s, step, "ana", "approve")).status,
    ).toBeGreaterThanOrEqual(400);
    expect(s.committed().facts).toHaveLength(before);
    expect((await react(s, step, "ana", "request-revision")).body).toEqual({
      state: "open",
    });
    expect((await react(s, step, "bea", "request-revision")).body).toEqual({
      state: "writing",
    });
    await s.endItem(s.work().at(-1)?.event.id as string, {
      kind: "completed",
      files: {
        "fields.json": selectedFields,
        "spec.md": "new spec",
        "rollout.json": rollout,
      },
    });
    expect((await react(s, step, "ana", "approve", 1)).body.error?.code).toBe(
      "stale-version",
    );
    expect((await react(s, step, "ana", "approve", 2)).body).toEqual({
      state: "open",
    });
    expect((await react(s, step, "bea", "approve", 2)).body).toEqual({
      state: "finished",
    });
    const fact = s.committed().facts.find((f) => f.type === "step.finished");
    expect(fact?.payload).toMatchObject({
      step: "spec",
      number: 2,
      rollout: true,
      files: expect.arrayContaining([
        expect.objectContaining({ path: "spec.md" }),
        expect.objectContaining({ path: "rollout.json" }),
      ]),
    });
    expect(fact?.flowRun).toBe(flowRun);
  });

  test("approval refuses any missing file listed by the selected version", async () => {
    const s = studio();
    const { flowRun } = await selected(s);
    await s.endItem(s.work()[0]?.event.id as string, {
      kind: "completed",
      files: {
        "fields.json": selectedFields,
        "spec.md": "spec",
        "rollout.json": rollout,
        "evidence.txt": "evidence",
      },
    });
    const extra = [
      ...s.committed().artifacts.values(),
    ][0]?.runs[0]?.versions[0]?.files.find(
      (file) => file.path === "evidence.txt",
    );
    if (!extra) throw new Error("missing evidence fixture");
    const content = s.ports.content;
    const { reactTo } = await import("../../src/app/operations.ts");
    const before = s.committed().facts.length;
    const result = await reactTo(
      {
        ...s.ports,
        content: {
          ...content,
          missing: async (hashes) =>
            hashes.includes(extra.hash) ? [extra.hash] : [],
        },
      },
      {
        flowRun,
        step: "spec",
        version: 1,
        person: "ana",
        kind: "approve",
        selectionRevision: [...s.committed().artifacts.values()][0]?.library
          .revision,
      },
    );
    expect(result).toMatchObject({
      kind: "refusal",
      code: "invalid-value",
      problems: ["a version file is not stored"],
    });
    expect(s.committed().facts).toHaveLength(before);
  });

  test.each(["missing", "failed"])(
    "approval refuses a %s content read without recording a reaction",
    async (failure) => {
      const s = studio();
      const { flowRun } = await selected(s);
      await s.endItem(s.work()[0]?.event.id as string, {
        kind: "completed",
        files: {
          "fields.json": selectedFields,
          "spec.md": "spec",
          "rollout.json": rollout,
        },
      });
      const content = s.ports.content;
      const ports = {
        ...s.ports,
        content: {
          ...content,
          read: async () => {
            if (failure === "failed") throw new Error("secret");
            return { kind: "missing" } as const;
          },
        },
      };
      const { reactTo } = await import("../../src/app/operations.ts");
      const before = s.committed().facts.length;
      const result = await reactTo(ports, {
        flowRun,
        step: "spec",
        version: 1,
        person: "ana",
        kind: "approve",
        selectionRevision: [...s.committed().artifacts.values()][0]?.library
          .revision,
      });
      expect(result).toMatchObject({
        kind: "refusal",
        code: "invalid-value",
        problems: ["spec.md cannot be read", "rollout.json cannot be read"],
      });
      expect(JSON.stringify(result)).not.toContain("secret");
      expect(s.committed().facts).toHaveLength(before);
    },
  );
});

describe("the rule through the API", () => {
  test("restoring the same files does not restore old approvals", async () => {
    const s = studio();
    const { step } = await reviewReadOnly(s, "ana", "bea");
    const artifact = s.committed().artifacts.values().next().value;
    if (!artifact) throw new Error("missing artifact");
    const attached = await attachFile(s.ports, {
      artifact: artifact.id,
      person: "ana",
      operationId: "upload",
      name: "reference.txt",
      declaredType: "text/plain",
      bytes: new TextEncoder().encode("reference"),
    });
    if ("kind" in attached) throw new Error("attach refused");
    const reactAt = (person: string, selectionRevision: number) =>
      s.call("POST", `${step}/reactions`, person, {
        version: 1,
        reaction: "approve",
        selectionRevision,
      });
    expect((await reactAt("ana", 1)).body.state).toBe("open");
    for (const [operationId, considered] of [
      ["off", false],
      ["on", true],
    ] as const)
      await setFileConsidered(s.ports, {
        artifact: artifact.id,
        file: attached.id,
        person: "ana",
        operationId,
        considered,
      });
    expect((await reactAt("bea", 3)).body.state).toBe("open");
    expect((await reactAt("ana", 3)).body.state).toBe("finished");
  });

  test("a changed library selection invalidates earlier reactions", async () => {
    const s = studio();
    const { flowRun, step } = await reviewReadOnly(s, "ana", "bea");
    const artifact = s.committed().artifacts.values().next().value;
    if (!artifact) throw new Error("missing artifact");
    const approve = (person: string, selectionRevision: number) =>
      s.call("POST", `${step}/reactions`, person, {
        version: 1,
        reaction: "approve",
        selectionRevision,
      });
    expect((await approve("ana", 0)).status).toBe(201);
    expect(
      (await s.call("GET", "/v1/artifacts?needsMe=true", "ana")).body.artifacts,
    ).toHaveLength(0);
    await s.ports.store.transaction(async (tx) => {
      await s.ports.store.apply(tx, artifact.id, [
        {
          kind: "put-library-file",
          artifact: artifact.id,
          revision: 1,
          file: {
            id: "589d7b1a-8f06-4a77-89d5-680319a094c8",
            artifact: artifact.id,
            hash: `sha256:${"a".repeat(64)}`,
            name: "reference.txt",
            mediaType: "text/plain",
            size: 1,
            considered: true,
          },
        },
      ]);
      return { commit: true, result: null };
    });
    expect(
      (await s.call("GET", "/v1/artifacts?needsMe=true", "ana")).body.artifacts,
    ).toHaveLength(1);
    expect((await approve("bea", 0)).body.error?.code).toBe("stale-selection");
    expect((await approve("bea", 1)).body.state).toBe("open");
    expect((await approve("ana", 1)).body.state).toBe("finished");
    expect(
      s.committed().facts.find((fact) => fact.type === "step.finished")
        ?.payload,
    ).toMatchObject({
      selection: {
        revision: 1,
        files: [
          {
            path: "library/589d7b1a-8f06-4a77-89d5-680319a094c8/reference.txt",
            hash: `sha256:${"a".repeat(64)}`,
          },
        ],
      },
    });
    const stored = s.committed().artifacts.get(artifact.id);
    expect(
      stored?.runs.find((run) => run.id === flowRun)?.reactions,
    ).toHaveLength(3);
    const file = stored?.library.files[0];
    if (!file) throw new Error("missing file");
    await s.ports.store.transaction(async (tx) => {
      await s.ports.store.apply(tx, artifact.id, [
        {
          kind: "put-library-file",
          artifact: artifact.id,
          revision: 2,
          file: { ...file, considered: false },
        },
      ]);
      return { commit: true, result: null };
    });
    const finished = await s.call("GET", step, "ana");
    expect(finished.body.consideredFiles).toMatchObject([
      { id: file.id, name: file.name },
    ]);
    expect(finished.body.selectionRevision).toBe(1);
  });

  for (const added of [false, true]) {
    for (const required of [false, true]) {
      for (const filled of [false, true]) {
        test(`approval refuses ${added ? "added" : "declared"} ${required ? "required" : "optional"} input ${filled ? "filled" : "empty"}`, async () => {
          const s = studio();
          const flow = structuredClone(reviewYaml);
          const field = {
            name: "notes",
            component: "text",
            props: { label: "Notes" },
            readOnly: added,
            required: added ? false : required,
          };
          s.workspace.files.flows = s.workspace.files.flows.map((file) =>
            file.file === "review.yaml"
              ? {
                  ...file,
                  content: {
                    parsed: {
                      ...flow,
                      steps: [{ ...flow.steps[0], fields: [field] }],
                    },
                  },
                }
              : file,
          );
          const { step } = await review(s, "ana", "bea");
          let version = 1;
          if (added) {
            await react(s, step, "ana", "request-revision");
            await react(s, step, "bea", "request-revision");
            const item = s.work().at(-1);
            if (!item) throw new Error("missing revision work");
            await s.endItem(item.event.id as string, {
              kind: "completed",
              files: {
                "fields.json": JSON.stringify({
                  fields: [
                    field,
                    {
                      name: "question",
                      component: "text",
                      props: { label: "Question" },
                      readOnly: false,
                      required,
                    },
                  ],
                }),
              },
            });
            version = 2;
          }
          if (filled) {
            expect(
              (
                await s.call(
                  "PUT",
                  `${step}/inputs/${added ? "question" : "notes"}`,
                  "ana",
                  { version, value: "Answer" },
                )
              ).status,
            ).toBe(204);
          }
          expect(
            (await react(s, step, "ana", "approve", version)).body.error?.code,
          ).toBe("inputs-require-review");
        });
      }
    }
  }

  test("a version with editable fields cannot be approved", async () => {
    const s = studio();
    const { step } = await review(s, "ana", "bea");
    const actions = (await s.call("GET", step, "ana")).body.actions as string[];
    expect(actions).not.toContain("approve");
    expect(actions).toContain("request-revision");
    expect(
      (await react(s, step, "ana", "approve")).status,
    ).toBeGreaterThanOrEqual(400);
    expect(s.work()).toEqual([]);
  });

  test("a filled declared input still blocks approval and is submitted for review", async () => {
    const s = studio();
    const { step } = await review(s, "ana", "bea");
    await s.call("PUT", `${step}/inputs/notes`, "ana", {
      version: 1,
      value: "Observed",
    });
    expect((await react(s, step, "ana", "approve")).body.error?.code).toBe(
      "inputs-require-review",
    );
    expect((await react(s, step, "ana", "request-revision")).body).toEqual({
      state: "open",
    });
    expect((await react(s, step, "bea", "request-revision")).body).toEqual({
      state: "writing",
    });
    const payload = s.work()[0]?.event.payload as {
      input: {
        history: { reactions: { person: string; snapshot: unknown }[] }[];
      };
    };
    expect(payload.input.history[0]?.reactions).toMatchObject([
      { person: "ana", snapshot: { notes: "Observed" } },
      { person: "bea", snapshot: {} },
    ]);
  });

  test("repeated inputs are reviewed again before the read-only version is approved", async () => {
    const s = studio();
    const { step } = await review(s, "ana", "bea");
    for (const version of [1, 2]) {
      expect(
        (
          await s.call("PUT", `${step}/inputs/notes`, "ana", {
            version,
            value: `Answer ${version}`,
          })
        ).status,
      ).toBe(204);
      expect(
        (await react(s, step, "ana", "request-revision", version)).body,
      ).toEqual({ state: "open" });
      expect(
        (await react(s, step, "bea", "request-revision", version)).body,
      ).toEqual({ state: "writing" });
      const item = s.work().at(-1);
      if (!item) throw new Error("missing revision work");
      await s.endItem(item.event.id as string, {
        kind: "completed",
        files: {
          "fields.json": JSON.stringify({
            fields: [
              {
                name: "notes",
                component: "text",
                props: { label: "Notes" },
                readOnly: version === 2,
                required: false,
                ...(version === 2 ? { value: "Consolidated" } : {}),
              },
              {
                name: "size",
                component: "number",
                props: { label: "Size" },
                readOnly: true,
                required: false,
              },
            ],
          }),
        },
      });
    }
    expect((await react(s, step, "ana", "approve", 3)).body).toEqual({
      state: "open",
    });
    expect((await react(s, step, "bea", "approve", 3)).body).toEqual({
      state: "finished",
    });
  });

  test("one person per role finishes the step; a person with both roles alone does not", async () => {
    const s = studio();
    const { step } = await reviewReadOnly(s, "caio", "ana", "bea");
    expect((await react(s, step, "caio", "approve")).body).toEqual({
      state: "open",
    });
    expect((await s.call("GET", step, "ana")).body.rule).toMatchObject({
      counted: ["caio"],
      met: false,
    });
    expect((await react(s, step, "ana", "approve")).body).toEqual({
      state: "finished",
    });
  });

  test("a reaction from someone without a required role is recorded, not counted, and holds nothing", async () => {
    const s = studio();
    const { step } = await reviewReadOnly(s, "dan", "ana", "bea");
    expect((await react(s, step, "dan", "request-revision")).body).toEqual({
      state: "open",
    });
    const read = await s.call("GET", step, "dan");
    expect(
      (read.body.current as { reactions: unknown[] }).reactions,
    ).toMatchObject([
      { person: "dan", reaction: "request-revision", roles: [], counts: false },
    ]);
    await react(s, step, "ana", "approve");
    expect((await react(s, step, "bea", "approve")).body).toEqual({
      state: "finished",
    });
    expect(s.work()).toEqual([]);
  });

  test("once the rule is met with a counted revision request, a round writes the next version and no reaction is taken meanwhile", async () => {
    const s = studio();
    const { step } = await reviewReadOnly(s, "ana", "bea");
    await react(s, step, "ana", "request-revision");
    expect((await react(s, step, "bea", "approve")).body).toEqual({
      state: "writing",
    });
    expect(s.work()).toHaveLength(1);
    expect((await react(s, step, "bea", "approve")).body.error?.code).toBe(
      "round-writing",
    );
  });

  test("a changed reaction: only the last one counts", async () => {
    const s = studio();
    const { step } = await reviewReadOnly(s, "ana", "bea");
    await react(s, step, "ana", "request-revision");
    await react(s, step, "ana", "approve");
    expect((await react(s, step, "bea", "approve")).body).toEqual({
      state: "finished",
    });
  });

  describe("a repeated reaction (specs/011-reaction-feedback)", () => {
    const reactionFacts = (s: Studio) =>
      s
        .committed()
        .facts.filter(
          (f) =>
            f.type === "version.approved" ||
            f.type === "version.revision-requested",
        );
    const reactionsOf = (s: Studio) =>
      [...s.committed().artifacts.values()].flatMap((a) =>
        a.runs.flatMap((r) => r.reactions),
      );

    test("the same reaction again with the same inputs and roles records nothing and answers the state", async () => {
      const s = studio();
      const { step } = await review(s, "caio", "ana");
      await react(s, step, "caio", "request-revision");
      const before = s.committed();
      expect((await react(s, step, "caio", "request-revision")).body).toEqual({
        state: "open",
      });
      expect(reactionFacts(s)).toHaveLength(1);
      expect(reactionsOf(s)).toHaveLength(1);
      expect(s.committed().facts).toEqual(before.facts);
      expect(s.work()).toEqual([]);
    });

    test("changing to the other reaction is recorded and counts", async () => {
      const s = studio();
      const { step } = await reviewReadOnly(s, "caio", "ana");
      await react(s, step, "caio", "request-revision");
      await react(s, step, "caio", "request-revision");
      await react(s, step, "caio", "approve");
      expect(reactionFacts(s).map((f) => f.type)).toEqual([
        "version.revision-requested",
        "version.approved",
      ]);
      expect((await react(s, step, "ana", "approve")).body).toEqual({
        state: "finished",
      });
    });

    test("the same reaction after changing an input is recorded with the new snapshot", async () => {
      const s = studio();
      const { step } = await review(s, "caio", "ana");
      const note = (value: string) =>
        s.call("PUT", `${step}/inputs/notes`, "caio", { version: 1, value });
      await note("First");
      await react(s, step, "caio", "request-revision");
      await note("Second");
      await react(s, step, "caio", "request-revision");
      await react(s, step, "caio", "request-revision");
      expect(reactionsOf(s).map((r) => r.snapshot)).toEqual([
        { notes: "First" },
        { notes: "Second" },
      ]);
      expect(reactionFacts(s)).toHaveLength(2);
    });

    test("the same reaction after the person's roles changed is recorded with the roles held now", async () => {
      const s = studio();
      const { step } = await review(s, "ana", "bea");
      await react(s, step, "ana", "request-revision");
      s.roles.set({ ana: ["engineering", "product"], bea: ["engineering"] });
      await react(s, step, "ana", "request-revision");
      s.roles.set({ ana: ["product", "engineering"], bea: ["engineering"] });
      await react(s, step, "ana", "request-revision");
      expect(reactionsOf(s).map((r) => r.roles)).toEqual([
        ["product"],
        ["engineering", "product"],
      ]);
    });

    test("a repeated reaction is refused as any other once the step finished or a round writes", async () => {
      const s = studio();
      const { step } = await reviewReadOnly(s, "caio", "ana");
      await react(s, step, "caio", "approve");
      await react(s, step, "ana", "approve");
      expect((await react(s, step, "caio", "approve")).body.error?.code).toBe(
        "step-finished",
      );
      const { step: other } = await reviewReadOnly(s, "caio", "ana");
      await react(s, other, "caio", "request-revision");
      await react(s, other, "ana", "approve");
      expect(
        (await react(s, other, "caio", "request-revision")).body.error?.code,
      ).toBe("round-writing");
    });
  });

  test("a form with a revision skill sends its answers", async () => {
    const s = studio();
    await s.signIn("ana");
    const started = await s.call("POST", "/flow-runs", "ana", { flow: "idea" });
    const step = `/flow-runs/${started.body.flowRun}/steps/describe`;
    await s.call("PUT", `${step}/inputs/idea`, "ana", {
      version: 1,
      value: "x",
    });
    expect((await react(s, step, "ana", "request-revision")).body).toEqual({
      state: "writing",
    });
  });
});

describe("inputs, snapshots and comments", () => {
  test("each person reads only their own input while the version is open; the history shows everyone's", async () => {
    const s = studio();
    const { step } = await review(s, "ana", "bea");
    await s.call("PUT", `${step}/inputs/notes`, "ana", {
      version: 1,
      value: "Ana's",
    });
    await s.call("PUT", `${step}/inputs/notes`, "bea", {
      version: 1,
      value: "Bea's",
    });
    const fieldOf = (b: Record<string, unknown>) =>
      (
        b.current as { fields: { name: string; input?: unknown }[] }
      ).fields.find((f) => f.name === "notes");
    const ana = (await s.call("GET", step, "ana")).body;
    const bea = (await s.call("GET", step, "bea")).body;
    expect(fieldOf(ana)?.input).toBe("Ana's");
    expect(fieldOf(bea)?.input).toBe("Bea's");
    expect(JSON.stringify(ana)).not.toContain("Bea's");
    await react(s, step, "bea", "request-revision");
    expect(
      JSON.stringify((await s.call("GET", step, "ana")).body),
    ).not.toContain("Bea's");
    await react(s, step, "ana", "request-revision");
    await s.endItem(s.work()[0]?.event.id as string, {
      kind: "completed",
      files: {
        "fields.json": JSON.stringify({
          fields: [
            {
              name: "notes",
              component: "text",
              props: { label: "Notes" },
              readOnly: false,
              required: false,
            },
            {
              name: "size",
              component: "number",
              props: { label: "Size" },
              readOnly: false,
              required: false,
            },
          ],
        }),
      },
    });
    const after = (await s.call("GET", step, "ana")).body;
    expect(fieldOf(after)?.input).toBeNull();
    const [earlier] = after.history as {
      inputs: unknown[];
      reactions: { person: string; snapshot: unknown }[];
    }[];
    expect(earlier?.inputs).toEqual([
      { person: "ana", field: "notes", value: "Ana's" },
      { person: "bea", field: "notes", value: "Bea's" },
    ]);
    expect(earlier?.reactions.map((r) => [r.person, r.snapshot])).toEqual([
      ["bea", { notes: "Bea's" }],
      ["ana", { notes: "Ana's" }],
    ]);
  });

  test("a reaction records the roles and a snapshot of the filled inputs only, in its fact too", async () => {
    const s = studio();
    const { step } = await review(s, "caio");
    await s.call("PUT", `${step}/inputs/notes`, "caio", {
      version: 1,
      value: "",
    });
    await s.call("PUT", `${step}/inputs/size`, "caio", {
      version: 1,
      value: 3,
    });
    await react(s, step, "caio", "request-revision");
    const fact = s
      .committed()
      .facts.find((f) => f.type === "version.revision-requested");
    expect(fact?.payload).toEqual({
      step: "spec",
      number: 1,
      roles: ["engineering", "product"],
      counts: true,
      snapshot: { size: 3 },
      selection: { revision: 0, hashes: [] },
    });
    expect(fact?.actor).toEqual({ kind: "person", id: "caio" });
  });

  test("comments show who wrote them, to everyone, and cannot be edited", async () => {
    const s = studio();
    const { step } = await review(s, "ana", "bea");
    expect(
      (
        await s.call("POST", `${step}/comments`, "ana", {
          version: 1,
          field: "notes",
          text: "Why?",
        })
      ).status,
    ).toBe(201);
    expect((await s.call("GET", step, "bea")).body.current).toMatchObject({
      comments: [{ person: "ana", field: "notes", text: "Why?" }],
    });
    expect(
      (await s.call("PUT", `${step}/comments`, "ana", { version: 1 })).body
        .error?.code,
    ).toBe("not-found");
    expect(
      (
        await s.call("POST", `${step}/comments`, "ana", {
          version: 1,
          field: "nope",
          text: "x",
        })
      ).body.error?.code,
    ).toBe("not-found");
  });

  test("an input of the wrong type, a read-only field and a missing field are refused", async () => {
    const s = studio();
    await s.signIn("ana");
    const { flowRun } = await ideaAtShape(s);
    await s.endItem(s.work()[0]?.event.id as string, {
      kind: "completed",
      files: { "fields.json": shapedFields() },
    });
    const shape = `/flow-runs/${flowRun}/steps/shape`;
    expect(
      (
        await s.call("PUT", `${shape}/inputs/problem`, "ana", {
          version: 1,
          value: "x",
        })
      ).body.error?.code,
    ).toBe("not-an-input");
    expect(
      (
        await s.call("PUT", `${shape}/inputs/ghost`, "ana", {
          version: 1,
          value: "x",
        })
      ).body.error?.code,
    ).toBe("not-found");
    const { step } = await review(s);
    expect(
      (
        await s.call("PUT", `${step}/inputs/size`, "ana", {
          version: 1,
          value: "three",
        })
      ).body.error?.code,
    ).toBe("invalid-value");
  });
});

describe("review round 1 regressions", () => {
  test("a finished step keeps its approved version's comments and every reaction in its history", async () => {
    const s = studio();
    const { step } = await reviewReadOnly(s, "ana", "bea", "dan");
    await s.call("POST", `${step}/comments`, "dan", {
      version: 1,
      field: "notes",
      text: "Kept?",
    });
    await react(s, step, "dan", "request-revision");
    await react(s, step, "ana", "approve");
    await react(s, step, "bea", "approve");
    const read = (await s.call("GET", step, "dan")).body;
    const [approved] = read.history as {
      number: number;
      comments: { text: string }[];
      reactions: { person: string }[];
    }[];
    expect(approved?.number).toBe(1);
    expect(approved?.comments.map((c) => c.text)).toEqual(["Kept?"]);
    expect(approved?.reactions.map((r) => r.person)).toEqual([
      "dan",
      "ana",
      "bea",
    ]);
  });

  test("a required input named like an object's own property still has to be filled", async () => {
    const s = studio();
    s.workspace.files.flows = [
      ...s.workspace.files.flows,
      {
        file: "odd.yaml",
        content: {
          parsed: {
            version: 1,
            id: "odd",
            name: "Odd",
            steps: [
              {
                id: "form",
                name: "Form",
                skills: { revision: "revise-form" },
                fields: [
                  {
                    name: "constructor",
                    component: "text",
                    props: { label: "C" },
                    required: true,
                  },
                ],
                rule: { minPeople: 1 },
              },
            ],
          },
        },
      },
    ];
    await s.signIn("ana");
    const started = await s.call("POST", "/flow-runs", "ana", { flow: "odd" });
    const step = `/flow-runs/${started.body.flowRun}/steps/form`;
    expect((await s.call("GET", step, "ana")).body.actions).toEqual([
      "save-input",
      "comment",
    ]);
    expect(
      (await react(s, step, "ana", "request-revision")).body.error?.code,
    ).toBe("required-input");
  });
});

describe("writes that are refused (FR-009, in its order)", () => {
  test("on a finished step every write is refused and nothing changes", async () => {
    const s = studio();
    const { step } = await reviewReadOnly(s, "ana", "bea");
    await react(s, step, "ana", "approve");
    await react(s, step, "bea", "approve");
    const before = JSON.stringify(s.committed());
    for (const [method, path, body] of [
      ["PUT", `${step}/inputs/notes`, { version: 1, value: "late" }],
      [
        "POST",
        `${step}/comments`,
        { version: 1, field: "notes", text: "late" },
      ],
      [
        "POST",
        `${step}/reactions`,
        { version: 1, reaction: "request-revision" },
      ],
      ["POST", `${step}/reactions`, { version: 2, reaction: "approve" }],
    ] as const)
      expect((await s.call(method, path, "ana", body)).body.error?.code).toBe(
        "step-finished",
      );
    expect(
      (await s.call("POST", `${step}/retry`, "ana")).body.error?.code,
    ).toBe("round-not-failed");
    expect(JSON.stringify(s.committed())).toBe(before);
  });

  test("a stale version is refused; a waiting step before it", async () => {
    const s = studio();
    await s.signIn("ana");
    const { flowRun } = await ideaAtShape(s);
    const shape = `/flow-runs/${flowRun}/steps/shape`;
    expect((await react(s, shape, "ana", "approve", 9)).body.error?.code).toBe(
      "round-writing",
    );
    await s.endItem(s.work()[0]?.event.id as string, {
      kind: "completed",
      files: { "fields.json": shapedFields() },
    });
    expect((await react(s, shape, "ana", "approve", 2)).body.error?.code).toBe(
      "stale-version",
    );
    const s2 = studio();
    await s2.signIn("ana");
    const started = await s2.call("POST", "/flow-runs", "ana", {
      flow: "idea",
    });
    expect(
      (
        await react(
          s2,
          `/flow-runs/${started.body.flowRun}/steps/shape`,
          "ana",
          "approve",
        )
      ).body.error?.code,
    ).toBe("step-waiting");
  });
});

describe("the flow a run uses", () => {
  test("a flow changed after its run started leaves the run on its copy, for reading and for the next round", async () => {
    const s = studio();
    await s.signIn("ana");
    const started = await s.call("POST", "/flow-runs", "ana", { flow: "idea" });
    s.workspace.files.flows = s.workspace.files.flows.map((f) =>
      f.file === "idea.yaml"
        ? {
            file: f.file,
            content: {
              parsed: {
                ...(f.content as { parsed: Record<string, unknown> }).parsed,
                name: "Changed",
                steps: [reviewYaml.steps[0]],
              },
            },
          }
        : f,
    );
    const step = `/flow-runs/${started.body.flowRun}/steps/describe`;
    expect((await s.call("GET", step, "ana")).body.step).toMatchObject({
      name: "Describe the idea",
    });
    await s.call("PUT", `${step}/inputs/idea`, "ana", {
      version: 1,
      value: "x",
    });
    expect((await react(s, step, "ana", "request-revision")).body).toEqual({
      state: "writing",
    });
    const payload = s.work()[0]?.event.payload as {
      session: { skill: string };
      input: { flowRun: { flow: { name: string } } };
    };
    expect(payload.session.skill).toBe("revise-idea");
    expect(payload.input.flowRun.flow.name).toBe("Idea");
  });
});

describe("authentication and the API's answers", () => {
  test("every operation but signing in needs a valid token", async () => {
    const s = studio();
    expect((await s.call("GET", "/flows", null)).status).toBe(401);
    expect((await s.call("GET", "/flows", "nobody")).status).toBe(401);
    expect((await s.call("POST", "/flow-runs", null, { nope: 1 })).status).toBe(
      401,
    );
    await s.signIn("ana");
    expect((await s.call("GET", "/flows", "ana")).status).toBe(200);
  });

  test("a wrong password and an unknown username get the same answer", async () => {
    const s = studio();
    await s.signIn("ana");
    const wrong = await s.call("POST", "/sessions", null, {
      username: "ana",
      password: "nope",
    });
    const unknown = await s.call("POST", "/sessions", null, {
      username: "zoe",
      password: "nope",
    });
    expect(wrong).toEqual(unknown);
    expect(wrong.status).toBe(401);
  });

  test("a token stops signing in after seven days", async () => {
    const s = studio();
    await s.signIn("ana");
    s.clock.advance(7 * 24 * 60 * 60 * 1000);
    expect((await s.call("GET", "/flows", "ana")).status).toBe(401);
  });

  test("an unknown flow, artifact or step is not found; an invalid catalog is reported", async () => {
    const s = studio();
    await s.signIn("ana");
    expect(
      (await s.call("POST", "/flow-runs", "ana", { flow: "nope" })).status,
    ).toBe(404);
    expect(
      (
        await s.call("POST", "/flow-runs", "ana", {
          flow: "idea",
          artifact: "00000000-0000-4000-8000-0000000000ff",
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await s.call(
          "GET",
          "/flow-runs/00000000-0000-4000-8000-0000000000ff/steps/x",
          "ana",
        )
      ).status,
    ).toBe(404);
    s.workspace.files.catalog = { unreadable: "no such file" };
    expect((await s.call("GET", "/catalog", "ana")).body.error?.code).toBe(
      "workspace-invalid",
    );
    expect((await s.call("GET", "/flows", "ana")).body.error?.code).toBe(
      "workspace-invalid",
    );
  });

  test("flows and the catalog are listed, with refused files", async () => {
    const s = studio();
    await s.signIn("ana");
    s.workspace.files.flows = [
      ...s.workspace.files.flows,
      { file: "bad.yaml", content: { parsed: { id: "bad" } } },
    ];
    const flows = (await s.call("GET", "/flows", "ana")).body;
    expect((flows.flows as { id: string }[]).map((f) => f.id)).toEqual([
      "idea",
      "review",
    ]);
    expect((flows.refused as { file: string }[]).map((r) => r.file)).toEqual([
      "bad.yaml",
    ]);
    expect(
      Object.keys(
        ((await s.call("GET", "/catalog", "ana")).body.components ??
          {}) as object,
      ),
    ).toEqual(["text", "textarea", "number"]);
  });

  test("a version and its files are read by step and number", async () => {
    const s = studio();
    await s.signIn("ana");
    const { flowRun } = await ideaAtShape(s);
    await s.endItem(s.work()[0]?.event.id as string, {
      kind: "completed",
      files: { "fields.json": shapedFields(), "notes/idea.md": "# Idea" },
    });
    const base = `/flow-runs/${flowRun}/steps/shape/versions/1`;
    expect((await s.call("GET", base, "ana")).body).toMatchObject({
      number: 1,
      files: [{ path: "fields.json" }, { path: "notes/idea.md" }],
    });
    expect(
      (await s.call("GET", `${base}/files/notes/idea.md`, "ana")).body,
    ).toEqual({ file: "# Idea" });
    expect((await s.call("GET", `${base}/files/none.md`, "ana")).status).toBe(
      404,
    );
    expect(
      (
        await s.call(
          "GET",
          `/flow-runs/${flowRun}/steps/shape/versions/5`,
          "ana",
        )
      ).status,
    ).toBe(404);
    expect(JSON.stringify(s.answers)).not.toContain("sha256:");
  });
});

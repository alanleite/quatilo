// The catalog, flows, teams and options as Studio validates them (User Story 5).
import { describe, expect, test } from "bun:test";
import {
  isProblems,
  parseCatalog,
  valueProblems,
} from "../../src/domain/catalog.ts";
import { loadFlows, parseFlow } from "../../src/domain/flow.ts";
import { parseOptions, parseTeams } from "../../src/domain/workspace.ts";
import {
  catalog,
  catalogYaml,
  ideaYaml,
  optionsYaml,
  reviewYaml,
  teamYaml,
} from "../../src/testing/fixtures.ts";

const problemsOf = (value: unknown) =>
  isProblems(value) ? value.problems.join("\n") : "";

describe("the catalog", () => {
  test("a component's value must name one of its props", () => {
    expect(
      problemsOf(
        parseCatalog({
          components: {
            t: {
              description: "x",
              value: "content",
              props: { label: { type: "string" } },
            },
          },
        }),
      ),
    ).toContain("names content");
  });
  test("an unknown key and an unknown type are refused", () => {
    expect(isProblems(parseCatalog({ ...catalogYaml, extra: 1 }))).toBe(true);
    expect(
      isProblems(
        parseCatalog({
          components: {
            t: { description: "x", value: "v", props: { v: { type: "date" } } },
          },
        }),
      ),
    ).toBe(true);
  });
  test("choice and list values are checked", () => {
    expect(
      valueProblems({ type: "choice", values: ["a", "b"] }, "c", "v"),
    ).toEqual(["v: must be one of a, b"]);
    expect(
      valueProblems(
        { type: "list", items: { type: "integer" } },
        [1, 2.5],
        "v",
      ),
    ).toEqual(["v.1: must be an integer"]);
    expect(valueProblems({ type: "boolean" }, true, "v")).toEqual([]);
  });
});

describe("flows", () => {
  test("rollout is an optional true-only step marker", () => {
    const marked = {
      ...reviewYaml,
      steps: [
        {
          ...reviewYaml.steps[0],
          skills: { start: "write", revision: "revise" },
          rollout: true,
        },
      ],
    };
    expect(parseFlow(marked, catalog)).toMatchObject({
      steps: [{ rollout: true }],
    });
    expect(parseFlow(reviewYaml, catalog)).not.toHaveProperty(
      "steps.0.rollout",
    );
    for (const rollout of [false, "true", null])
      expect(
        isProblems(
          parseFlow(
            { ...reviewYaml, steps: [{ ...reviewYaml.steps[0], rollout }] },
            catalog,
          ),
        ),
      ).toBe(true);
    expect(
      isProblems(
        parseFlow(
          {
            ...reviewYaml,
            steps: [{ ...reviewYaml.steps[0], skills: {}, rollout: true }],
          },
          catalog,
        ),
      ),
    ).toBe(true);
  });
  test("step code access selects all or named services and rejects invalid declarations", () => {
    const withCode = (code: unknown) => ({
      ...ideaYaml,
      steps: ideaYaml.steps.map((step, index) =>
        index === 0 ? { ...step, code } : step,
      ),
    });
    expect(isProblems(parseFlow(withCode({ read: true }), catalog))).toBe(
      false,
    );
    expect(
      isProblems(
        parseFlow(withCode({ read: true, services: ["web"] }), catalog),
      ),
    ).toBe(false);
    for (const code of [
      { read: false },
      { read: true, services: [] },
      { read: true, services: ["web", "web"] },
      { read: true, services: ["../web"] },
    ])
      expect(isProblems(parseFlow(withCode(code), catalog))).toBe(true);
  });
  test("title source must name a read-only string field", () => {
    const valid = { ...ideaYaml, title: { step: "shape", field: "problem" } };
    expect(parseFlow(valid, catalog)).toMatchObject({ title: valid.title });
    expect(
      isProblems(
        parseFlow(
          { ...valid, title: { step: "missing", field: "problem" } },
          catalog,
        ),
      ),
    ).toBe(true);
    const numeric = {
      ...valid,
      steps: valid.steps.map((step) =>
        step.id !== "shape"
          ? step
          : {
              ...step,
              fields: [
                {
                  name: "amount",
                  component: "number",
                  props: { label: "Amount" },
                  readOnly: true,
                },
              ],
            },
      ),
      title: { step: "shape", field: "amount" },
    };
    expect(isProblems(parseFlow(numeric, catalog))).toBe(true);
    expect(
      isProblems(
        parseFlow(
          { ...valid, title: { step: "describe", field: "idea" } },
          catalog,
        ),
      ),
    ).toBe(true);
    expect(
      isProblems(
        parseFlow(
          { ...valid, title: { step: "shape", field: "missing" } },
          catalog,
        ),
      ),
    ).toBe(true);
  });
  test("a step with a start skill but no revision skill is refused", () => {
    expect(
      problemsOf(
        parseFlow(
          {
            ...ideaYaml,
            steps: [{ ...ideaYaml.steps[0], skills: { start: "start" } }],
          },
          catalog,
        ),
      ),
    ).toContain("a revision skill is required");
  });

  test("skill-free fields and an omitted rule are accepted", () => {
    const result = parseFlow(
      {
        ...ideaYaml,
        steps: [
          {
            ...ideaYaml.steps[0],
            rule: undefined,
            skills: {},
            fields: [
              {
                name: "answer",
                component: "text",
                props: { label: "Answer" },
                readOnly: true,
                required: true,
              },
            ],
          },
        ],
      },
      catalog,
    );
    expect(result).toMatchObject({
      steps: [{ skills: {}, rule: { minPeople: 1, roles: [] } }],
    });
  });

  test("a skill-free read-only title field is accepted", () => {
    const result = parseFlow(
      {
        ...ideaYaml,
        title: { step: "describe", field: "title" },
        steps: [
          {
            ...ideaYaml.steps[0],
            skills: {},
            fields: [
              {
                name: "title",
                component: "text",
                props: { label: "Title" },
                readOnly: true,
                required: true,
              },
            ],
          },
        ],
      },
      catalog,
    );
    expect(isProblems(result)).toBe(false);
  });

  test("a flow with an unknown key, an unknown component, an unknown prop, a missing prop or no people is refused whole", () => {
    const bad = (change: (step: Record<string, unknown>) => unknown) =>
      problemsOf(
        parseFlow(
          {
            ...ideaYaml,
            steps: [
              change(
                structuredClone(ideaYaml.steps[0]) as Record<string, unknown>,
              ),
            ],
          },
          catalog,
        ),
      );
    expect(
      problemsOf(parseFlow({ ...ideaYaml, owner: "x" }, catalog)),
    ).toContain("owner");
    expect(
      bad((s) => ({ ...s, fields: [{ name: "x", component: "slider" }] })),
    ).toContain("slider is not in the catalog");
    expect(
      bad((s) => ({
        ...s,
        fields: [
          { name: "x", component: "text", props: { label: "X", size: 3 } },
        ],
      })),
    ).toContain("is not a prop");
    expect(
      bad((s) => ({ ...s, fields: [{ name: "x", component: "text" }] })),
    ).toContain("label: is required");
    expect(bad((s) => ({ ...s, rule: { minPeople: 0 } }))).toContain(
      "minPeople",
    );
    expect(
      bad((s) => ({
        ...s,
        fields: [
          { name: "x", component: "text", props: { label: "X", value: "v" } },
        ],
      })),
    ).toContain("is the value's prop");
  });
  test("a required read-only field in a step without a start skill is refused", () => {
    expect(
      problemsOf(
        parseFlow(
          {
            ...ideaYaml,
            steps: [
              {
                ...ideaYaml.steps[0],
                fields: [
                  {
                    name: "x",
                    component: "text",
                    props: { label: "X" },
                    readOnly: true,
                    required: true,
                  },
                ],
              },
            ],
          },
          catalog,
        ),
      ),
    ).toContain("needs a start skill");
  });
  test("repeated step ids and field names are refused", () => {
    expect(
      problemsOf(
        parseFlow(
          { ...ideaYaml, steps: [ideaYaml.steps[0], ideaYaml.steps[0]] },
          catalog,
        ),
      ),
    ).toContain("step id describe is repeated");
  });
  test("a role nobody holds is valid", () => {
    expect(
      isProblems(
        parseFlow(
          {
            ...reviewYaml,
            steps: [
              {
                ...reviewYaml.steps[0],
                rule: { minPeople: 1, roles: ["legal"] },
              },
            ],
          },
          catalog,
        ),
      ),
    ).toBe(false);
  });
  test("a folder: valid flows listed, invalid and duplicated ones refused by file", () => {
    const loaded = loadFlows(
      [
        { file: "a.yaml", content: { parsed: ideaYaml } },
        { file: "b.yaml", content: { parsed: reviewYaml } },
        { file: "c.yaml", content: { parsed: reviewYaml } },
        { file: "d.yaml", content: { unreadable: "not YAML" } },
      ],
      catalog,
    );
    expect(loaded.flows.map((f) => f.id)).toEqual(["idea"]);
    expect(loaded.refused.map((r) => r.file)).toEqual([
      "b.yaml",
      "c.yaml",
      "d.yaml",
    ]);
  });
});

describe("flows that require others (specs/009-flow-requires, User Story 2)", () => {
  const flow = (id: string, requires?: unknown) => ({
    file: `${id}.yaml`,
    content: {
      parsed: {
        ...ideaYaml,
        id,
        ...(requires === undefined ? {} : { requires }),
      },
    },
  });
  const load = (...files: ReturnType<typeof flow>[]) => {
    const loaded = loadFlows(files, catalog);
    return {
      loaded: loaded.flows.map((f) => f.id),
      refused: Object.fromEntries(
        loaded.refused.map((r) => [r.file, r.problems.join("\n")]),
      ),
    };
  };

  test("no requires is an empty one; a valid chain loads", () => {
    const loaded = loadFlows(
      [flow("a"), flow("b", ["a"]), flow("c", ["b", "a"])],
      catalog,
    );
    expect(loaded.refused).toEqual([]);
    expect(loaded.flows.map((f) => [f.id, f.requires])).toEqual([
      ["a", []],
      ["b", ["a"]],
      ["c", ["b", "a"]],
    ]);
  });

  test("an id no valid flow has is refused; the others load (CI-003)", () => {
    expect(load(flow("a"), flow("b", ["missing"]))).toEqual({
      loaded: ["a"],
      refused: {
        "b.yaml": "requires: no valid flow of the workspace has the id missing",
      },
    });
  });

  test("a flow requiring itself, and two- and three-flow cycles, are refused whole (CI-003)", () => {
    expect(load(flow("a", ["a"])).refused).toEqual({
      "a.yaml": "requires: the flows form a cycle: a → a",
    });
    expect(load(flow("a", ["b"]), flow("b", ["a"]), flow("c"))).toEqual({
      loaded: ["c"],
      refused: {
        "a.yaml": "requires: the flows form a cycle: a → b → a",
        "b.yaml": "requires: the flows form a cycle: b → a → b",
      },
    });
    expect(
      load(flow("a", ["c"]), flow("b", ["a"]), flow("c", ["b"])).refused,
    ).toEqual({
      "a.yaml": "requires: the flows form a cycle: a → c → b → a",
      "b.yaml": "requires: the flows form a cycle: b → a → c → b",
      "c.yaml": "requires: the flows form a cycle: c → b → a → c",
    });
  });

  test("a flow that requires a refused flow is refused, down the chain", () => {
    const broken = { file: "a.yaml", content: { parsed: { id: "a" } } };
    expect(
      load(
        broken as unknown as ReturnType<typeof flow>,
        flow("b", ["a"]),
        flow("c", ["b"]),
        flow("d", ["x"]),
        flow("x", ["x"]),
      ),
    ).toMatchObject({
      loaded: [],
      refused: {
        "b.yaml": "requires: no valid flow of the workspace has the id a",
        "c.yaml": "requires: the flow b is refused",
        "d.yaml": "requires: the flow x is refused",
      },
    });
  });

  test("a repeated id and an id that is not a safe name are refused", () => {
    expect(load(flow("a"), flow("b", ["a", "a"])).refused).toEqual({
      "b.yaml": "requires: the flow id a is repeated",
    });
    expect(
      problemsOf(parseFlow({ ...ideaYaml, requires: ["Not Safe"] }, catalog)),
    ).toContain("requires.0");
    expect(
      problemsOf(parseFlow({ ...ideaYaml, requires: "idea" }, catalog)),
    ).toContain("requires");
  });
});

describe("teams and options", () => {
  test("members' roles by username; a repeated username is refused", () => {
    const members = parseTeams([
      { file: "t.yaml", content: { parsed: teamYaml } },
    ]);
    expect(isProblems(members) ? null : members.get("caio")).toEqual([
      "engineering",
      "product",
    ]);
    expect(
      problemsOf(
        parseTeams([
          { file: "a.yaml", content: { parsed: teamYaml } },
          { file: "b.yaml", content: { parsed: teamYaml } },
        ]),
      ),
    ).toContain("username ana is repeated");
  });
  test("options need every session value, and the model is no longer one", () => {
    expect(isProblems(parseOptions(optionsYaml))).toBe(false);
    expect(
      isProblems(parseOptions({ version: 1, session: { contextLimit: 1 } })),
    ).toBe(true);
    expect(
      problemsOf(
        parseOptions({
          version: 1,
          session: { ...optionsYaml.session, model: "x/y" },
        }),
      ),
    ).toContain("model");
  });
  test("options may name a round text by a relative path inside the workspace (spec 012, FR-002)", () => {
    expect(parseOptions(optionsYaml)).toEqual({
      session: optionsYaml.session,
      instructions: null,
    });
    expect(
      parseOptions({ ...optionsYaml, instructions: "texts/round.md" }),
    ).toEqual({ session: optionsYaml.session, instructions: "texts/round.md" });
    for (const path of [
      "/etc/round.md",
      "../round.md",
      "a/./b.md",
      "a\\b.md",
      "",
    ])
      expect(
        problemsOf(parseOptions({ ...optionsYaml, instructions: path })),
      ).toContain("studio.yaml");
  });
});

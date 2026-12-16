import { describe, expect, test } from "bun:test";
import { listenersFor } from "../../src/domain/listeners.ts";
import {
  isProblems,
  loadExecutions,
  loadListeners,
  loadServices,
  parseEnv,
  parseOptions,
  type Service,
} from "../../src/domain/workspace.ts";
import {
  apiYaml,
  implementYaml,
  listenerYaml,
  skills,
  webYaml,
} from "../../src/testing/fixtures.ts";

const file = (name: string, parsed: unknown) => ({
  file: name,
  content: { parsed },
});

describe("executions (FR-003)", () => {
  const load = (raw: unknown) =>
    loadExecutions([file("x.yaml", raw)], new Set(skills));

  test("the example execution loads with its limits and defaults", () => {
    const loaded = load(implementYaml);
    expect(loaded.problems).toEqual([]);
    const e = loaded.byId.get("implement");
    expect(e?.steps.map((s) => s.kind)).toEqual([
      "session",
      "session",
      "merge",
    ]);
    expect(e?.limits).toEqual({ implement: 3 });
    expect(e?.steps[0]).toMatchObject({ timeoutSeconds: 1800 });
    expect(e?.steps[0]).not.toHaveProperty("preview");
    expect(e?.steps[2]).toMatchObject({ waitMinutes: 60 });
  });

  test("title prefixes by tag: trimmed one-line prefixes of 1 to 32 characters, keyed by tags (spec 110)", () => {
    const loaded = load({
      ...implementYaml,
      pullRequest: { titlePrefixes: { feature: " feat: ", hotfix: "fix:" } },
    });
    expect(loaded.problems).toEqual([]);
    expect(loaded.byId.get("implement")?.pullRequest).toEqual({
      titlePrefixes: { feature: "feat:", hotfix: "fix:" },
    });
    expect(load(implementYaml).byId.get("implement")).not.toHaveProperty(
      "pullRequest",
    );
    for (const pullRequest of [
      { titlePrefixes: { Feature: "feat:" } },
      { titlePrefixes: { "bad tag": "feat:" } },
      { titlePrefixes: { feature: "   " } },
      { titlePrefixes: { feature: "x".repeat(33) } },
      { titlePrefixes: { feature: "feat:\nmore" } },
      { titlePrefixes: { feature: 1 } },
      { titlePrefixes: {}, extra: true },
      {},
    ]) {
      const refused = load({ ...implementYaml, pullRequest });
      expect(refused.byId.size).toBe(0);
      expect(refused.problems.join("\n")).toContain("x.yaml.pullRequest");
    }
  });

  test("only a valid session step can declare preview ports", () => {
    const step = implementYaml.steps[0];
    const withPreview = (preview: unknown) => ({
      ...implementYaml,
      steps: [{ ...step, session: { ...step?.session, preview } }],
    });
    expect(
      load(withPreview([3000])).byId.get("implement")?.steps[0],
    ).toMatchObject({ preview: [3000] });
    expect(load(withPreview([4096])).byId.size).toBe(0);
    expect(load(withPreview([3000, 3000])).byId.size).toBe(0);
    expect(
      load({
        ...implementYaml,
        steps: [{ id: "merge", merge: { preview: [3000] } }],
      }).problems,
    ).not.toEqual([]);
  });

  test("an execution can explicitly select the approved rollout step", () => {
    expect(
      load({
        ...implementYaml,
        rollout: { flow: "change", step: "spec" },
      }).byId.get("implement")?.rollout,
    ).toEqual({ flow: "change", step: "spec" });
    expect(load(implementYaml).byId.get("implement")?.rollout).toBeUndefined();
    expect(
      load({
        ...implementYaml,
        rollout: { flow: "bad name", step: "spec" },
      }).byId.size,
    ).toBe(0);
    expect(
      load({
        ...implementYaml,
        rollout: { flow: "change", step: "spec" },
        steps: [implementYaml.steps[0]],
      }).problems.join(" "),
    ).toContain("a rollout execution requires a merge step");
  });

  const steps = implementYaml.steps;
  const cases: [string, unknown, string][] = [
    ["an unknown key", { ...implementYaml, extra: 1 }, "Unrecognized key"],
    [
      "a skill missing from the workspace",
      {
        ...implementYaml,
        steps: [
          { ...steps[0], session: { ...steps[0]?.session, skill: "nope" } },
        ],
      },
      "the skill nope is not in the workspace",
    ],
    [
      "a merge step that is not last",
      { ...implementYaml, steps: [steps[2], steps[0]] },
      "the merge step must be the last step",
    ],
    [
      "two merge steps",
      {
        ...implementYaml,
        steps: [steps[0], { id: "m1", merge: {} }, { id: "m2", merge: {} }],
      },
      "at most one merge step",
    ],
    [
      "onFail naming a later step",
      {
        ...implementYaml,
        steps: [
          { ...steps[0], onFail: { backTo: "validate", max: 1 } },
          steps[1],
        ],
      },
      "onFail.backTo must name an earlier step",
    ],
    [
      "a target no onFail gives a max",
      {
        ...implementYaml,
        steps: [steps[0], { ...steps[1], onFail: { backTo: "implement" } }],
      },
      "no onFail gives the step implement a max",
    ],
    [
      "two limits that disagree",
      {
        ...implementYaml,
        steps: [
          steps[0],
          steps[1],
          { id: "merge", merge: {}, onFail: { backTo: "implement", max: 5 } },
        ],
      },
      "disagree on max",
    ],
    [
      "a duplicate step id",
      { ...implementYaml, steps: [steps[0], steps[0]] },
      "is used twice",
    ],
  ];
  for (const [name, raw, problem] of cases)
    test(`refused whole: ${name}`, () => {
      const loaded = load(raw);
      expect(loaded.byId.size).toBe(0);
      expect(loaded.problems.join("\n")).toContain(problem);
    });
});

describe("listeners (FR-002)", () => {
  test("a valid listener loads; an invalid one is refused alone", () => {
    const loaded = loadListeners([
      file("a.yaml", listenerYaml),
      file("b.yaml", { ...listenerYaml, id: "other", on: "step.finished" }),
    ]);
    expect([...loaded.byId.keys()]).toEqual(["implement-after-change"]);
    expect(loaded.problems.join("\n")).toContain("b.yaml");
  });

  test("two files with the same id are both refused, and both named", () => {
    const listeners = loadListeners([
      file("a.yaml", listenerYaml),
      file("b.yaml", listenerYaml),
    ]);
    expect(listeners.byId.size).toBe(0);
    expect(listeners.problems.join("\n")).toContain("a.yaml");
    expect(listeners.problems.join("\n")).toContain("b.yaml");
    const executions = loadExecutions(
      [file("a.yaml", implementYaml), file("b.yaml", implementYaml)],
      new Set(skills),
    );
    expect(executions.byId.size).toBe(0);
    expect(executions.problems).toHaveLength(2);
  });

  test("a flow-run.finished of the named flow matches; another flow or fact does not", () => {
    const loaded = loadListeners([file("a.yaml", listenerYaml)]).byId.values();
    const all = [...loaded];
    expect(
      listenersFor(
        { type: "flow-run.finished", payload: { flow: "change" } },
        all,
      ),
    ).toHaveLength(1);
    expect(
      listenersFor(
        { type: "flow-run.finished", payload: { flow: "idea" } },
        all,
      ),
    ).toHaveLength(0);
    expect(
      listenersFor({ type: "step.finished", payload: { flow: "change" } }, all),
    ).toHaveLength(0);
  });
});

describe("services (FR-004)", () => {
  test("they come in dependency order, a service before those that depend on it", () => {
    const loaded = loadServices([
      file("web.yaml", webYaml),
      file("api.yaml", apiYaml),
    ]);
    expect(isProblems(loaded)).toBe(false);
    expect((loaded as readonly Service[]).map((s) => s.id)).toEqual([
      "api",
      "web",
    ]);
  });

  test("a cycle, an unknown dependency or a repeated repository refuses them all", () => {
    const cycle = loadServices([
      file("a.yaml", { ...apiYaml, dependsOn: ["web"] }),
      file("w.yaml", webYaml),
    ]);
    expect(JSON.stringify(cycle)).toContain("the dependencies form a cycle");
    const unknown = loadServices([file("w.yaml", webYaml)]);
    expect(JSON.stringify(unknown)).toContain("which no service declares");
    const twice = loadServices([
      file("a.yaml", apiYaml),
      file("b.yaml", { ...webYaml, repository: apiYaml.repository }),
    ]);
    expect(JSON.stringify(twice)).toContain("is also declared by");
  });
});

describe("options and .env", () => {
  test("defaults without orchestrator.yaml; an unknown key is refused", () => {
    expect(parseOptions(null)).toEqual({
      codeHostApiUrl: "https://api.github.com",
      mergePollSeconds: 30,
    });
    expect(
      isProblems(parseOptions(file("orchestrator.yaml", { other: 1 }))),
    ).toBe(true);
  });

  test(".env lines, comments and one pair of quotes", () => {
    expect(
      parseEnv(
        "# token\nQUATILO_GITHUB_TOKEN=\"abc\"\n\nOTHER=x=y\nSINGLE='q'\nbroken\n",
      ),
    ).toEqual({ QUATILO_GITHUB_TOKEN: "abc", OTHER: "x=y", SINGLE: "q" });
  });
});

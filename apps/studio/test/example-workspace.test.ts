// The repository's example workspace is valid as Studio reads it (T032,
// spec 013): its catalog, the five flows of the bet cycle with each step's
// fields, skills and rule, its team and Studio's options, and a skill for
// every skill a flow names, written to the outline the skills share; and,
// from spec 012, the round text `studio.yaml` names, which holds what every
// round shares so a skill says only what is particular to its step.
import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  declaredProviders,
  isModelProblems,
  parseModels,
} from "@quatilo/contracts";
import { load } from "js-yaml";
import { isProblems, parseCatalog } from "../src/domain/catalog.ts";
import { type Flow, loadFlows } from "../src/domain/flow.ts";
import { progress } from "../src/domain/rule.ts";
import { parseOptions, parseTeams } from "../src/domain/workspace.ts";
import { studio } from "./app/harness.ts";

const root = resolve(import.meta.dir, "../../../examples/workspace");
const yaml = (path: string) => load(readFileSync(join(root, path), "utf8"));
const skillsRoot = join(root, ".opencode/skills");

function examples(): readonly Flow[] {
  const catalog = parseCatalog(yaml("catalog.yaml"));
  if (isProblems(catalog)) throw new Error(catalog.problems.join("; "));
  const flows = loadFlows(
    readdirSync(join(root, "flows")).map((file) => ({
      file,
      content: { parsed: yaml(`flows/${file}`) },
    })),
    catalog,
  );
  expect(flows.refused).toEqual([]);
  return flows.flows;
}

/** Each step as `flow.step`, its skills, its rule and its fields as `name component RO|IN req|opt`. */
const expected: Record<string, string[]> = {
  "idea.register": [
    "skills: -, structure-idea",
    "rule: 1 product",
    "title text RO opt",
    "seen textarea IN req",
    "who textarea IN req",
    "evidence textarea IN opt",
    "evidence-strength text IN opt",
  ],
  "idea.frame": [
    "skills: frame-bet, revise-bet-card",
    "rule: 1 product",
    "problem textarea RO req",
    "who textarea RO req",
    "evidence textarea RO req",
    "we-believe textarea RO req",
    "will-result-in textarea RO req",
    "we-will-know-when textarea RO req",
    "riskiest-assumption textarea RO req",
    "appetite text RO req",
    "non-goals textarea RO req",
  ],
  "bet.evidence": [
    "skills: plan-evidence, revise-evidence",
    "rule: 1 product engineering",
    "riskiest-assumption textarea RO req",
    "cheapest-test textarea RO req",
    "materials textarea RO req",
    "observed textarea IN req",
    "verdict text IN req",
  ],
  "bet.decision": [
    "skills: consolidate-decision, revise-decision",
    "rule: 1 product engineering",
    "evidence-vs-hypothesis textarea RO req",
    "divergence textarea RO req",
    "decision text RO req",
    "rationale textarea RO req",
  ],
  "change.spec": [
    "skills: write-spec, revise-spec",
    "rule: 1 product engineering",
    "what-changes textarea RO req",
    "primary-metric textarea RO req",
    "guardrails textarea RO req",
    "rollback-threshold textarea RO req",
    "observation-window text RO req",
    "acceptance-examples textarea RO req",
    "non-goals textarea RO req",
    "irreversible-effects textarea RO req",
    "experiment textarea RO req",
    "mockup mockup RO opt",
  ],
  "change.plan": [
    "skills: write-plan, revise-plan",
    "rule: 1 engineering",
    "approach textarea RO req",
    "services textarea RO req",
    "risk-flags textarea RO req",
  ],
  "learning.read": [
    "skills: -, read-result",
    "rule: 1 product",
    "measured-result textarea IN opt",
    "own-reading textarea IN opt",
    "outcome text RO opt",
    "reading textarea RO opt",
    "what-changes textarea RO opt",
    "next-bets textarea RO opt",
  ],
  "fix.describe": [
    "skills: -, structure-fix",
    "rule: 1",
    "what-happens textarea IN req",
    "where textarea IN req",
    "metric text IN req",
  ],
  "fix.plan": [
    "skills: plan-fix, revise-fix-plan",
    "rule: 1 engineering",
    "cause textarea RO req",
    "fix textarea RO req",
    "metric textarea RO req",
    "rollback textarea RO req",
    "services textarea RO req",
    "risk-flags textarea RO req",
  ],
  "feedback.record": ["skills: -, -", "rule: 1", "feedback textarea IN req"],
};

test("the example workspace loads: catalog, team and options", () => {
  const catalog = parseCatalog(yaml("catalog.yaml"));
  if (isProblems(catalog)) throw new Error(catalog.problems.join("; "));
  expect(Object.keys(catalog.components)).toEqual([
    "text",
    "textarea",
    "number",
    "mockup",
  ]);
  const teams = parseTeams([
    { file: "team.yaml", content: { parsed: yaml("teams/team.yaml") } },
  ]);
  expect(isProblems(teams)).toBe(false);
  expect(isProblems(parseOptions(yaml("studio.yaml")))).toBe(false);
  expect(existsSync(join(root, ".opencode/.gitignore"))).toBe(true);
});

test("the example models file parses with the providers its opencode.json declares", () => {
  const providers = declaredProviders(
    JSON.parse(readFileSync(join(root, "opencode.json"), "utf8")),
  );
  if (isModelProblems(providers))
    throw new Error(providers.problems.join("; "));
  expect(providers).toEqual(["openrouter", "opencode-go"]);
  expect(parseModels(yaml("models.yaml"), providers)).toEqual({
    version: 1,
    default: {
      model: "openrouter/anthropic/claude-haiku-5.5",
      thinking: "low",
    },
    fallback: { model: "opencode-go/claude-haiku-5-5", thinking: "low" },
  });
});

test("the bet cycle and standalone examples load with their prerequisites", () => {
  const flows = examples();
  expect(flows.map((f) => [f.id, f.requires])).toEqual([
    ["bet", ["idea"]],
    ["change", ["bet"]],
    ["feedback", []],
    ["fix", []],
    ["idea", []],
    ["learning", ["change"]],
  ]);
  expect(flows.map((f) => [f.id, f.tags ?? []])).toEqual([
    ["bet", []],
    ["change", ["feature"]],
    ["feedback", []],
    ["fix", ["hotfix"]],
    ["idea", []],
    ["learning", []],
  ]);
  expect(flows.map((f) => [f.id, f.reopen?.roles ?? []])).toEqual([
    ["bet", []],
    ["change", ["engineering"]],
    ["feedback", []],
    ["fix", ["engineering"]],
    ["idea", []],
    ["learning", []],
  ]);
});

test("a fix carries the tag hotfix from the start of its run", async () => {
  const s = studio();
  s.workspace.files.catalog = { parsed: yaml("catalog.yaml") };
  s.workspace.files.flows = [
    { file: "fix.yaml", content: { parsed: yaml("flows/fix.yaml") } },
  ];
  await s.signIn("ana");
  const started = await s.call("POST", "/flow-runs", "ana", { flow: "fix" });
  expect(started.status).toBe(201);
  expect(
    (await s.call("GET", `/artifacts/${started.body.artifact}`, "ana")).body
      .tags,
  ).toEqual(["hotfix"]);
  expect(
    (
      (await s.call("GET", "/v1/artifacts?tag=hotfix", "ana")).body
        .artifacts as { id: string }[]
    ).map((a) => a.id),
  ).toEqual([started.body.artifact as string]);
});

test("the example form approves a saved required input without scheduling a skill", async () => {
  const s = studio();
  s.workspace.files.catalog = { parsed: yaml("catalog.yaml") };
  s.workspace.files.flows = [
    { file: "feedback.yaml", content: { parsed: yaml("flows/feedback.yaml") } },
  ];
  await s.signIn("ana");
  const started = await s.call("POST", "/flow-runs", "ana", {
    flow: "feedback",
  });
  expect(started.status).toBe(201);
  const step = `/flow-runs/${started.body.flowRun}/steps/record`;
  const approve = () =>
    s.call("POST", `${step}/reactions`, "ana", {
      version: 1,
      reaction: "approve",
    });
  expect((await approve()).body.error?.code).toBe("required-input");
  expect(
    (
      await s.call("PUT", `${step}/inputs/feedback`, "ana", {
        version: 1,
        value: "The new label is easier to find.",
      })
    ).status,
  ).toBe(204);
  expect((await approve()).body).toEqual({ state: "finished" });
  expect(s.work()).toEqual([]);
});

test("only change.spec selects rollout, and implement selects that approved step", () => {
  const flows = readdirSync(join(root, "flows")).map((file) =>
    yaml(`flows/${file}`),
  ) as { id: string; steps: { id: string; rollout?: boolean }[] }[];
  expect(
    flows.flatMap((flow) =>
      flow.steps
        .filter((step) => step.rollout !== undefined)
        .map((step) => [flow.id, step.id, step.rollout]),
    ),
  ).toEqual([["change", "spec", true]]);
  expect(yaml("executions/implement.yaml")).toMatchObject({
    rollout: { flow: "change", step: "spec" },
  });
});

test("spec skills write and revise the paired rollout files without invented answers", () => {
  for (const skill of ["write-spec", "revise-spec"]) {
    const text = readFileSync(join(skillsRoot, skill, "SKILL.md"), "utf8");
    for (const required of [
      "fields.json",
      "spec.md",
      "rollout.json",
      "version",
      "area",
      "service",
      "environment",
      "flag",
      "experiment",
      "variants",
      "allocations",
      "treatment",
      "productMetric",
      "protectionMetrics",
      "minimumSample",
      "anomalyRules",
      "worseWhen",
      "absoluteLimit",
      "minimumWindowDays",
      "checkEveryHours",
      "decisionCriteria",
      "irreversibleEffects",
      "description",
      "responsible",
    ])
      expect(`${skill} ${required} ${text.includes(required)}`).toBe(
        `${skill} ${required} true`,
      );
    expect(text).toContain("Never invent");
    expect(text).toContain("request revision");
    expect(text).toContain("input");
    expect(text).toContain("editable input in `fields.json`");
    expect(text).toContain("answer and request revision");
    expect(text).toContain("After the answers suffice");
    expect(text).toContain(
      "write `mockup.html` in this version's output files",
    );
  }
  const revision = readFileSync(
    join(skillsRoot, "revise-spec", "SKILL.md"),
    "utf8",
  );
  expect(revision).toContain("last entry");
  expect(revision).toContain("files");
  expect(revision).toContain("snapshot");
});

test("spec consumers read the approved files alongside the existing fields", () => {
  for (const skill of [
    "write-plan",
    "revise-plan",
    "read-result",
    "implement-plan",
    "validate-change",
  ]) {
    const text = readFileSync(join(skillsRoot, skill, "SKILL.md"), "utf8");
    expect(text).toContain("spec.md");
    expect(text).toContain("rollout.json");
    expect(text).toContain("fields");
  }
});

test("every step declares the fields, skills and rule of the bet cycle", () => {
  const actual = Object.fromEntries(
    examples().flatMap((flow) =>
      flow.steps.map((step) => [
        `${flow.id}.${step.id}`,
        [
          `skills: ${step.skills.start ?? "-"}, ${step.skills.revision ?? "-"}`,
          ["rule:", step.rule.minPeople, ...step.rule.roles].join(" "),
          ...step.fields.map(
            (f) =>
              `${f.name} ${f.component} ${f.readOnly ? "RO" : "IN"} ${f.required ? "req" : "opt"}`,
          ),
        ],
      ]),
    ),
  );
  expect(actual).toEqual(expected);
});

test("one person holding every role finishes each step; separate roles still take one person each", () => {
  const approve = (person: string, roles: readonly string[]) => ({
    person,
    kind: "approve" as const,
    roles,
    counts: true,
  });
  for (const flow of examples())
    for (const step of flow.steps) {
      const at = `${flow.id}.${step.id}`;
      const roles = step.rule.roles;
      expect(`${at} ${progress(step.rule, [approve("solo", roles)]).met}`).toBe(
        `${at} true`,
      );
      if (roles.length < 2) continue;
      for (const role of roles)
        expect(
          `${at} ${progress(step.rule, [approve(role, [role])]).met}`,
        ).toBe(`${at} false`);
      expect(
        `${at} ${
          progress(
            step.rule,
            roles.map((role) => approve(role, [role])),
          ).met
        }`,
      ).toBe(`${at} true`);
    }
});

test("every skill a flow names follows the outline, names its step's read-only fields and no other skill", () => {
  const folders = readdirSync(skillsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  const named = new Set<string>();
  for (const flow of examples())
    for (const step of flow.steps)
      for (const skill of [step.skills.start, step.skills.revision]) {
        if (skill === undefined) continue;
        named.add(skill);
        const path = join(skillsRoot, skill, "SKILL.md");
        expect(existsSync(path)).toBe(true);
        const text = readFileSync(path, "utf8");
        expect(text).toMatch(new RegExp(`^---\\nname: ${skill}\\n`));
        for (const heading of [
          "**Source.**",
          "**Fields.**",
          "**Questions.**",
          "**Files.**",
        ])
          expect(`${skill} ${text.includes(heading)}`).toBe(`${skill} true`);
        expect(text).toContain("fields.json");
        expect(`${skill} ${text.includes("input.json")}`).toBe(
          `${skill} false`,
        );
        for (const field of step.fields.filter((f) => f.readOnly))
          expect(`${skill} ${text.includes(`\`${field.name}\``)}`).toBe(
            `${skill} true`,
          );
        const body = text.replace(/^---\n[\s\S]*?\n---\n/, "");
        for (const other of folders.filter((f) => f !== skill))
          expect(
            `${skill} names ${other}: ${new RegExp(`(^|[^a-z-])${other}($|[^a-z-])`).test(body)}`,
          ).toBe(`${skill} names ${other}: false`);
      }
  // The other skills are the Orchestrator's, which its executions name
  // (apps/orchestrator/test/example-workspace.test.ts).
  const executionSkills = readdirSync(join(root, "executions")).flatMap(
    (file) =>
      readFileSync(join(root, "executions", file), "utf8")
        .split("\n")
        .flatMap((line) => /^\s+skill: ([a-z0-9-]+)$/.exec(line)?.[1] ?? []),
  );
  expect([...named, ...executionSkills].toSorted()).toEqual(folders.toSorted());
});

test("studio.yaml names the round text, which says what the request holds and what to write (spec 012)", () => {
  const options = parseOptions(yaml("studio.yaml"));
  if (isProblems(options)) throw new Error(options.problems.join("; "));
  expect(options.instructions).toBe("round.md");
  const text = readFileSync(join(root, "round.md"), "utf8");
  for (const key of [
    "`kind`",
    "`step`",
    "`fields`",
    "`catalog.components`",
    "`finishedSteps`",
    "`history`",
    "`problems`",
    "`output`",
    "`fields.json`",
    "`files/`",
  ])
    expect(`${key} ${text.includes(key)}`).toBe(`${key} true`);
});

test("revision instructions preserve earlier answers across clarification and read-only reactions", () => {
  const round = readFileSync(join(root, "round.md"), "utf8");
  expect(round).toContain(
    "latest submitted reaction snapshot within each version",
  );
  expect(round).toContain("an empty snapshot does not erase earlier answers");
  for (const skill of [
    "structure-idea",
    "structure-fix",
    "revise-evidence",
    "read-result",
    "revise-bet-card",
  ]) {
    const text = readFileSync(join(skillsRoot, skill, "SKILL.md"), "utf8");
    expect(text).toContain("each version");
    expect(text).toContain("snapshot is empty");
  }
});

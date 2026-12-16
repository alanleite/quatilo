// The example workspace's listener, execution and services load, and the
// listener starts `implement` when the flow `change` finishes (FR-023).
import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { load } from "js-yaml";
import { githubRepository } from "../src/domain/github.ts";
import { listenersFor } from "../src/domain/listeners.ts";
import {
  isProblems,
  loadExecutions,
  loadListeners,
  loadServices,
  type Service,
} from "../src/domain/workspace.ts";

const root = resolve(import.meta.dir, "../../../examples/workspace");
const folder = (name: string) =>
  readdirSync(join(root, name))
    .filter((f) => f.endsWith(".yaml"))
    .toSorted()
    .map((file) => ({
      file,
      content: { parsed: load(readFileSync(join(root, name, file), "utf8")) },
    }));
const skills = () =>
  readdirSync(join(root, ".opencode/skills")).filter((s) =>
    existsSync(join(root, ".opencode/skills", s, "SKILL.md")),
  );
const ws = {
  listeners: async () => folder("listeners"),
  executions: async () => folder("executions"),
  services: async () => folder("services"),
  skills: async () => skills(),
};

test("the listener starts implement when change finishes", async () => {
  const listeners = loadListeners(await ws.listeners());
  expect(listeners.problems).toEqual([]);
  const matched = listenersFor(
    { type: "flow-run.finished", payload: { flow: "change" } },
    listeners.byId.values(),
  );
  expect(matched.map((l) => l.execute)).toEqual(["implement"]);
  const flow = readFileSync(join(root, "flows/change.yaml"), "utf8");
  expect(flow).toMatch(/^id: change$/m);
});

test("implement: implement, validate with a skill and up to three returns, then merge", async () => {
  const executions = loadExecutions(
    await ws.executions(),
    new Set(await ws.skills()),
  );
  expect(executions.problems).toEqual([]);
  const implement = executions.byId.get("implement");
  expect(implement?.steps.map((s) => `${s.id}:${s.kind}`)).toEqual([
    "implement:session",
    "validate:session",
    "merge:merge",
  ]);
  expect(implement?.limits).toEqual({ implement: 3 });
  expect(implement?.steps[2]?.onFail).toEqual({ backTo: "implement" });
  expect(implement?.restartRoles).toEqual(["engineering"]);
  expect(implement?.pullRequest).toEqual({
    titlePrefixes: { feature: "feat:", hotfix: "fix:" },
  });
});

test("the services load in dependency order, on example repositories only", async () => {
  const services = loadServices(await ws.services());
  expect(isProblems(services)).toBe(false);
  const list = services as readonly Service[];
  expect(list.map((s) => s.id)).toEqual(["api", "web"]);
  for (const s of list)
    expect(githubRepository(s.repository)?.owner).toBe("example-company");
});

test("each execution skill says how to write the outcome file, and .gitignore names .env", async () => {
  for (const skill of ["implement-plan", "validate-change"]) {
    const text = readFileSync(
      join(root, ".opencode/skills", skill, "SKILL.md"),
      "utf8",
    );
    expect(text).toMatch(new RegExp(`^---\\nname: ${skill}\\n`));
    expect(text).toContain("/run/output/files/outcome.json");
    for (const outcome of ['"done"', '"failed"', '"needs"'])
      expect(text).toContain(outcome);
  }
  expect(readFileSync(join(root, ".gitignore"), "utf8").split("\n")).toContain(
    ".env",
  );
  expect(existsSync(join(root, ".env"))).toBe(false);
});

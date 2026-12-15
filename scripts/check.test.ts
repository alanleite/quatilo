import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  budgetSeconds,
  checksFor,
  overBudget,
  testFileTimes,
  timingTable,
} from "./check.ts";

const root = join(import.meta.dir, "..");
const scripts = (
  JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
    scripts: Record<string, string>;
  }
).scripts;
const all = [...new Set([...checksFor(false), ...checksFor(true)])];

test("the full check runs the contracts drift check", () => {
  expect(checksFor(false)).toContain("contracts:check");
});

test("the fast check, run by the commit hook, runs the contracts drift check", () => {
  expect(checksFor(true)).toContain("contracts:check");
});

test("the full and fast checks run the architecture check right after typecheck", () => {
  for (const fast of [false, true]) {
    const order = checksFor(fast);
    expect(order[order.indexOf("typecheck") + 1]).toBe("architecture:check");
  }
});

test("the fast check runs fast tests and skips the docs build", () => {
  expect(checksFor(true)).toContain("test:fast");
  expect(checksFor(true)).not.toContain("test");
  expect(checksFor(true)).not.toContain("docs:check");
});

test("every check is a script in package.json", () => {
  for (const check of all) expect(scripts[check]).toBeDefined();
});

test("the Checks section of How we work cites every check", () => {
  const page = readFileSync(
    join(root, "docs/contributing/how-we-work.md"),
    "utf8",
  );
  const section = page.split(/^## Checks$/m)[1]?.split(/^## /m)[0] ?? "";
  expect(section).not.toBe("");
  const missing = all.filter(
    (check) =>
      !section.includes(`\`${check}\``) &&
      !section.includes(`\`bun run ${check}\``),
  );
  expect(missing).toEqual([]);
});

test("the synthetic suite skips integration tests", () => {
  expect(scripts["test:synthetic"]).toContain(
    "--path-ignore-patterns '**/integration/**'",
  );
  expect(scripts["test:fast"]).toContain(
    "--path-ignore-patterns '**/integration/**'",
  );
});

const junit = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="3" time="9.5">
  <testsuite name="a.test.ts" file="a.test.ts" tests="2" time="1.25">
    <testsuite name="a group" file="a.test.ts" tests="2" time="7.0">
      <testcase name="x" time="1.0" file="a.test.ts" />
    </testsuite>
  </testsuite>
  <testsuite name="b.test.ts" file="b.test.ts" tests="1" time="8.25">
    <testcase name="y" time="8.25" file="b.test.ts" />
  </testsuite>
</testsuites>`;

test("the slowest test files come from the JUnit report, one row per file, slowest first", () => {
  expect(testFileTimes(junit)).toEqual([
    { name: "b.test.ts", seconds: 8.25 },
    { name: "a.test.ts", seconds: 1.25 },
  ]);
});

test("a run within its budget passes and one over it fails naming the slowest files", () => {
  const slowest = testFileTimes(junit);
  expect(overBudget("fast", budgetSeconds.fast, slowest)).toBeNull();
  const verdict = overBudget("fast", budgetSeconds.fast + 1, slowest);
  expect(verdict).toContain(
    `check:fast took ${budgetSeconds.fast + 1} s, over its budget of ${budgetSeconds.fast} s`,
  );
  expect(verdict).toContain("8.3 s  b.test.ts");
  expect(verdict).toContain("same pull request");
  expect(overBudget("full", budgetSeconds.full + 1, [])).toContain(
    `check took ${budgetSeconds.full + 1} s`,
  );
});

test("the fast budget stays below the full one", () => {
  expect(budgetSeconds.fast).toBeLessThan(budgetSeconds.full);
});

test("the timing table lists each check, the total against the budget and the slowest files", () => {
  const table = timingTable(
    "full",
    [
      { name: "lint", seconds: 1, ok: true },
      { name: "test", seconds: 9.5, ok: false },
    ],
    testFileTimes(junit),
    10.5,
  );
  expect(table).toContain(
    `Check timing (full): 10.5 s of a ${budgetSeconds.full} s budget`,
  );
  expect(table).toContain("| test (failed) | 9.5 |");
  expect(table).toContain("| b.test.ts | 8.3 |");
});

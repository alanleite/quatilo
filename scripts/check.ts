/**
 * The single registry of checks, in the order they run. `bun run check` runs
 * each `script`; `bun run check:fast`, which the commit hook runs, runs `fast`
 * instead when it is set, and skips the check when `fast` is null.
 * docs/contributing/how-we-work.md must cite every script named here (check.test.ts).
 *
 * Each run prints how long each check and the slowest test files took, writes
 * the same table to `.check/timing-<full|fast>.md` for the pull request, and
 * fails when the whole run took longer than its budget.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

export const checks: readonly { script: string; fast?: string | null }[] = [
  { script: "lint" },
  { script: "format:check" },
  { script: "typecheck" },
  { script: "architecture:check" },
  { script: "database:check" },
  { script: "markdown:check" },
  { script: "contracts:check" },
  { script: "test:suites" },
  { script: "test", fast: "test:fast" },
  { script: "docs:check", fast: null },
  { script: "skills:check" },
  { script: "pstack:models:test" },
];

/** The most each run may take, in seconds of wall time; How we work says why. */
export const budgetSeconds = { fast: 60, full: 480 } as const;

/** The scripts `bun run check` runs, in order; `fast` is the commit hook's subset. */
export function checksFor(fast: boolean): string[] {
  return checks.flatMap(({ script, fast: fastScript }) => {
    if (!fast || fastScript === undefined) return [script];
    return fastScript === null ? [] : [fastScript];
  });
}

export type Timed = Readonly<{ name: string; seconds: number }>;

const attribute = (tag: string, name: string) =>
  tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1] ?? "";

/** Each test file of a `bun test` JUnit report with its time, slowest first. */
export function testFileTimes(junit: string): Timed[] {
  return [...junit.matchAll(/<testsuite [^>]*>/g)]
    .map(([tag]) => tag)
    .filter(
      (tag) =>
        attribute(tag, "file") !== "" &&
        attribute(tag, "name") === attribute(tag, "file"),
    )
    .map((tag) => ({
      name: attribute(tag, "file"),
      seconds: Number(attribute(tag, "time")),
    }))
    .toSorted((a, b) => b.seconds - a.seconds);
}

/** The verdict on a run: null within the budget, otherwise the message that fails it. */
export function overBudget(
  mode: "fast" | "full",
  total: number,
  slowest: readonly Timed[],
): string | null {
  const budget = budgetSeconds[mode];
  if (total <= budget) return null;
  const files = slowest
    .slice(0, 5)
    .map((f) => `  ${f.seconds.toFixed(1)} s  ${f.name}`);
  return [
    `check${mode === "fast" ? ":fast" : ""} took ${total.toFixed(0)} s, over its budget of ${budget} s.`,
    ...(files.length > 0 ? ["Slowest test files:", ...files] : []),
    "A change that pushes the check over its budget fixes the time in the same pull request (docs/contributing/how-we-work.md, Time budget).",
  ].join("\n");
}

/** The timing table: each check, the total against the budget, and the slowest test files. */
export function timingTable(
  mode: "fast" | "full",
  steps: readonly (Timed & { ok: boolean })[],
  slowest: readonly Timed[],
  total: number,
): string {
  const lines = [
    `Check timing (${mode}): ${total.toFixed(1)} s of a ${budgetSeconds[mode]} s budget`,
    "",
    "| Check | Seconds |",
    "| --- | ---: |",
    ...steps.map(
      (s) =>
        `| ${s.name}${s.ok ? "" : " (failed)"} | ${s.seconds.toFixed(1)} |`,
    ),
  ];
  if (slowest.length > 0)
    lines.push(
      "",
      "| Slowest test files | Seconds |",
      "| --- | ---: |",
      ...slowest
        .slice(0, 10)
        .map((f) => `| ${f.name} | ${f.seconds.toFixed(1)} |`),
    );
  return lines.join("\n");
}

if (import.meta.main) {
  const checkStarted = performance.now();
  const mode = process.argv.includes("--fast") ? "fast" : "full";
  const folder = join(import.meta.dir, "..", ".check");
  mkdirSync(folder, { recursive: true });
  const junit = join(folder, `junit-${mode}-${process.pid}.xml`);
  rmSync(junit, { force: true });
  const steps: (Timed & { ok: boolean })[] = [];
  let failed = 0;
  for (const check of checksFor(mode === "fast")) {
    console.log(`\n==> ${check}`);
    const tests = check === "test" || check === "test:fast";
    const started = performance.now();
    const result = Bun.spawnSync(
      [
        "bun",
        "run",
        check,
        ...(tests ? ["--reporter=junit", `--reporter-outfile=${junit}`] : []),
      ],
      { stdin: "inherit", stdout: "inherit", stderr: "inherit" },
    );
    steps.push({
      name: check,
      seconds: (performance.now() - started) / 1000,
      ok: result.exitCode === 0,
    });
    if (result.exitCode !== 0) {
      failed = result.exitCode || 1;
      break;
    }
  }
  const slowest = existsSync(junit)
    ? testFileTimes(readFileSync(junit, "utf8"))
    : [];
  rmSync(junit, { force: true });
  const total = (performance.now() - checkStarted) / 1000;
  const table = timingTable(mode, steps, slowest, total);
  writeFileSync(join(folder, `timing-${mode}.md`), `${table}\n`);
  console.log(`\n${table}\n\nWritten to .check/timing-${mode}.md`);
  if (failed !== 0) process.exit(failed);
  const verdict = overBudget(
    mode,
    (performance.now() - checkStarted) / 1000,
    slowest,
  );
  if (verdict !== null) {
    console.error(`\n${verdict}`);
    process.exit(1);
  }
}

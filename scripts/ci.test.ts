import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { load } from "js-yaml";

const root = join(import.meta.dir, "..");

const workflow = load(
  readFileSync(join(root, ".github/workflows/check.yml"), "utf8"),
) as {
  jobs: {
    synthetic: { steps: { run?: string }[] };
    integration: { steps: { run?: string }[] };
    check: { if: string; needs: string[]; steps: { run?: string }[] };
  };
};

test("the synthetic job runs bun run check", () => {
  expect(workflow.jobs.synthetic.steps.map((step) => step.run)).toContain(
    "bun run check",
  );
});

test("the Docker job pulls the pinned image before running each integration shard", () => {
  const commands = workflow.jobs.integration.steps.map((step) => step.run);
  const image = commands.indexOf("bun run runner:image");
  const integration = commands.findIndex((command) =>
    command?.includes("bun run test:integration"),
  );
  expect(image).toBeGreaterThanOrEqual(0);
  expect(integration).toBeGreaterThan(image);
  expect(commands[integration]).toContain('--shard="$SHARD"');
  expect(commands[integration]).toContain(
    "--timings=.github/integration-timings.json",
  );
  expect(commands[integration]).toContain("--update-timings");
  const timings = JSON.parse(
    readFileSync(join(root, ".github/integration-timings.json"), "utf8"),
  ) as { version: number; files: Record<string, number> };
  expect(timings.version).toBe(1);
  expect(Object.keys(timings.files).length).toBeGreaterThan(0);
  expect(commands[integration]).toContain(
    "apps/cli/test/integration/installed-release.test.ts",
  );
  expect(commands[integration]).toContain(
    "--path-ignore-patterns '**/installed-release.test.*'",
  );
});

test("the required check runs even after failures and requires both suites", () => {
  const check = workflow.jobs.check;
  expect(check.if).toBe("always()");
  expect(check.needs).toEqual(["synthetic", "integration"]);
  expect(check.steps.map((step) => step.run)).toContain(
    'test "$SYNTHETIC" = success && test "$INTEGRATION" = success',
  );
});

test("a failed installed upgrade proof blocks release publication", () => {
  const release = load(
    readFileSync(join(root, ".github/workflows/release.yml"), "utf8"),
  ) as {
    jobs: {
      publish: {
        needs: string | string[];
        steps: Readonly<Record<string, unknown>>[];
      };
    };
  };
  const { needs, steps } = release.jobs.publish;
  const proof = steps.findIndex((step) =>
    String(step.run).includes("release-upgrade-proof.ts"),
  );
  const publish = steps.findIndex((step) =>
    String(step.run).includes("scripts/release-publish.ts"),
  );
  expect(proof).toBeGreaterThanOrEqual(0);
  expect(publish).toBeGreaterThan(proof);
  expect([needs].flat()).toContain("build");
  expect(String(steps[proof].run)).toContain("set -euo pipefail");
  expect(String(steps[proof].run)).not.toMatch(/\|\|\s*true|set\s+\+e/);
  for (const step of [release.jobs.publish, steps[proof], steps[publish]]) {
    expect(step).not.toHaveProperty("continue-on-error");
    expect(step).not.toHaveProperty("if");
  }
});

test("every workflow pins each action to a commit and names its version", () => {
  const folder = join(root, ".github/workflows");
  const uses = readdirSync(folder)
    .filter((name) => name.endsWith(".yml"))
    .flatMap((name) =>
      readFileSync(join(folder, name), "utf8")
        .split("\n")
        .filter((line) => /^\s*(?:-\s+)?uses:/.test(line))
        .map((line) => `${name}: ${line.trim()}`),
    );
  expect(uses.length).toBeGreaterThan(0);
  expect(
    uses.filter(
      (line) =>
        !/uses: [\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(line),
    ),
  ).toEqual([]);
});

test("merges publish test builds and version tags stable releases, both identified first", () => {
  const release = load(
    readFileSync(join(root, ".github/workflows/release.yml"), "utf8"),
  ) as {
    on: {
      push: { branches: string[]; tags: string[]; "paths-ignore": string[] };
    };
    jobs: Record<
      string,
      { needs?: string | string[]; steps: { run?: string }[] }
    >;
  };
  expect(release.on.push.branches).toEqual(["main"]);
  expect(release.on.push.tags).toEqual(["v*"]);
  expect(release.on.push["paths-ignore"]).toEqual(["docs/**", "*.md"]);
  expect(release.jobs.identify.steps.map((step) => step.run)).toContain(
    "bun scripts/release-version.ts",
  );
  expect([release.jobs.build.needs].flat()).toContain("identify");
  expect([release.jobs.publish.needs].flat()).toContain("identify");
  const publish = release.jobs.publish.steps.map((step) => step.run ?? "");
  expect(publish.join("\n")).not.toContain("refs/heads/main --source-digest");
  expect(publish.join("\n")).not.toContain("release-$GITHUB_SHA");
});

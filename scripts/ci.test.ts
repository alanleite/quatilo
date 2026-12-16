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

type Step = Readonly<Record<string, unknown>> & { run?: string; uses?: string };
type Job = {
  needs?: string | string[];
  if?: string;
  permissions?: Record<string, string>;
  steps: Step[];
};
const releaseWorkflow = () =>
  load(readFileSync(join(root, ".github/workflows/release.yml"), "utf8")) as {
    on: {
      push: { branches: string[]; tags: string[]; "paths-ignore": string[] };
      workflow_dispatch: { inputs: Record<string, unknown> };
    };
    jobs: Record<string, Job>;
  };

test("a failed installed upgrade proof blocks release publication", () => {
  const { prove, publish } = releaseWorkflow().jobs;
  const index = (name: string) =>
    prove.steps.findIndex((step) =>
      String(step.run ?? step.uses).includes(name),
    );
  const proof = index("release-upgrade-proof.ts");
  expect(index("attest-build-provenance")).toBeGreaterThanOrEqual(0);
  expect(proof).toBeGreaterThan(index("attest-build-provenance"));
  expect([prove.needs].flat()).toContain("build");
  expect([publish.needs].flat()).toEqual(["identify", "build", "prove"]);
  expect(String(prove.steps[proof].run)).toContain("set -euo pipefail");
  expect(String(prove.steps[proof].run)).not.toMatch(/\|\|\s*true|set\s+\+e/);
  expect(prove.if).toBe("needs.identify.outputs.mode != 'rehearsal'");
  for (const step of [prove, prove.steps[proof], publish])
    expect(step).not.toHaveProperty("continue-on-error");
  expect(prove.steps[proof]).not.toHaveProperty("if");
  expect(
    publish.steps.some((step) =>
      String(step.run).includes('scripts/release-publish.ts "$'),
    ),
  ).toBe(true);
});

test("only a version tag publishes; main proves with provenance and a rehearsal writes nothing", () => {
  const release = releaseWorkflow();
  const { identify, build, prove, publish, rehearse } = release.jobs;
  expect(release.on.push.branches).toEqual(["main"]);
  expect(release.on.push.tags).toEqual(["v*"]);
  expect(release.on.push["paths-ignore"]).toEqual(["docs/**", "*.md"]);
  expect(Object.keys(release.on.workflow_dispatch.inputs)).toEqual([
    "rehearse",
  ]);
  expect(identify.steps.map((step) => step.run)).toContain(
    "bun scripts/release-version.ts",
  );
  expect([build.needs].flat()).toContain("identify");
  expect(publish.if).toBe("needs.identify.outputs.mode == 'stable'");
  expect(publish.permissions).toEqual({ contents: "write" });
  expect(prove.permissions).toEqual({
    contents: "read",
    "id-token": "write",
    attestations: "write",
  });
  for (const job of [identify, rehearse])
    expect(job.permissions).toEqual({ contents: "read" });
  expect(rehearse.if).toBe("needs.identify.outputs.mode == 'rehearsal'");
  const rehearsal = rehearse.steps.map((step) => step.run ?? "").join("\n");
  expect(rehearsal).toContain("release-publish.ts --rehearsal");
  expect(rehearsal).not.toContain("release-upgrade-proof.ts");
  expect(JSON.stringify(rehearse)).not.toContain("attest-build-provenance");
  for (const job of [identify, build, prove])
    expect(JSON.stringify(job)).not.toContain("release-publish.ts");
  const steps = publish.steps.map((step) => step.run ?? "").join("\n");
  expect(steps).toContain("scripts/release-notes.ts");
  expect(steps).not.toContain("--rehearsal");
  expect(steps).not.toContain("refs/heads/main");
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

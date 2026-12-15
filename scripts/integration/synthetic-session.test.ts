import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");

function startFixture(fixture: string) {
  return Bun.spawn(
    [
      "bun",
      "-e",
      'import { runSyntheticSession } from "./scripts/synthetic-session/run.ts"; await runSyntheticSession(process.argv.slice(1), { queue: false });',
      "--",
      fixture,
    ],
    {
      cwd: root,
      stdout: "ignore",
      stderr: "ignore",
      env: { ...process.env, TEST_DATABASE_URL: "" },
    },
  );
}

test("an interrupted synthetic test run removes only its own network", async () => {
  const docker = process.env.QUATILO_REAL_DOCKER ?? Bun.which("docker");
  if (!docker) throw new Error("Docker is required");
  const tempRoot = join(root, ".runner-test");
  mkdirSync(tempRoot, { recursive: true });
  const folder = mkdtempSync(join(tempRoot, "interrupt-test-"));
  const marker = join(folder, "scope");
  const fixture = join(folder, "hold.test.ts");
  writeFileSync(
    fixture,
    `import {test} from "bun:test";\nimport {writeFileSync} from "node:fs";\ntest("hold", async () => { writeFileSync(${JSON.stringify(marker)}, process.env.QUATILO_SYNTHETIC_SCOPE); await Bun.sleep(120000); }, 130000);\n`,
  );
  const child = startFixture(fixture);
  let scope = "";
  try {
    const deadline = Date.now() + 60_000;
    while (
      !existsSync(marker) &&
      child.exitCode === null &&
      Date.now() < deadline
    )
      await Bun.sleep(100);
    expect(existsSync(marker)).toBe(true);
    scope = readFileSync(marker, "utf8");
    expect(scope).toMatch(/^[a-f0-9]{24}$/);
    child.kill("SIGINT");
    expect(await child.exited).toBe(130);
    expect(
      spawnSync(docker, ["network", "inspect", `quatilo-synthetic-${scope}`])
        .status,
    ).not.toBe(0);
    const outerScope = process.env.QUATILO_SYNTHETIC_SCOPE;
    if (outerScope)
      expect(
        spawnSync(docker, [
          "network",
          "inspect",
          `quatilo-synthetic-${outerScope}`,
        ]).status,
      ).toBe(0);
  } finally {
    if (child.exitCode === null) {
      child.kill("SIGINT");
      await child.exited;
    }
    rmSync(folder, { recursive: true, force: true });
  }
}, 90_000);

test("a failing synthetic test run removes its network", async () => {
  const docker = process.env.QUATILO_REAL_DOCKER ?? Bun.which("docker");
  if (!docker) throw new Error("Docker is required");
  const tempRoot = join(root, ".runner-test");
  mkdirSync(tempRoot, { recursive: true });
  const folder = mkdtempSync(join(tempRoot, "failure-test-"));
  const marker = join(folder, "scope");
  const fixture = join(folder, "fail.test.ts");
  writeFileSync(
    fixture,
    `import {test} from "bun:test";\nimport {writeFileSync} from "node:fs";\ntest("fail", () => { writeFileSync(${JSON.stringify(marker)}, process.env.QUATILO_SYNTHETIC_SCOPE); throw new Error("expected failure"); });\n`,
  );
  try {
    const child = startFixture(fixture);
    expect(await child.exited).toBe(1);
    const scope = readFileSync(marker, "utf8");
    expect(scope).toMatch(/^[a-f0-9]{24}$/);
    expect(
      spawnSync(docker, ["network", "inspect", `quatilo-synthetic-${scope}`])
        .status,
    ).not.toBe(0);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, 90_000);
